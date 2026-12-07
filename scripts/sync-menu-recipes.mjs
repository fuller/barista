import {createHash} from 'node:crypto';
import {readFile, readdir, rename, writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {fileURLToPath, pathToFileURL} from 'node:url';
import {OPTION_MAP} from '../src/catalog/normalize-starbucks.mjs';

const sourceBase = 'https://www.starbucks.com/apiproxy/v1/ordering/';
const additionalMappings = {
  46: ['inclusions', 'java-chips'],
  2122719: ['inclusions', 'dragonfruit'],
};
const numericFields = new Set(['shots', 'syrups', 'sauces', 'sweeteners', 'inclusions']);
const portionFields = new Set(['ice', 'water', 'milkFoam', 'toppings', 'coldFoam']);
const portions = {no: 0, add: 1, light: 1, regular: 1, extra: 2};
const hash = value => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const slug = value => value.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const identityOf = item => `${item.productNumber}:${item.formCode}`;

function indexedOptions(nodes, paths = [], options = new Map()) {
  for (const node of nodes ?? []) {
    const sourcePath = [...paths, node.name];
    for (const product of node.products ?? []) {
      const {name, formCode, sizes} = product.form;
      const productNumber = String(product.productNumber);
      const key = `${productNumber}:${formCode}`;
      if (!options.has(key)) options.set(key, {name, sourcePath, sizeCodes: sizes?.map(size => size.sizeCode) ?? []});
    }
    indexedOptions(node.children, sourcePath, options);
  }
  return options;
}

function classify(sourcePath, formCode) {
  const [category, subcategory] = sourcePath;
  if (category === 'Flavors' && subcategory === 'Syrups') return ['syrups', 'pump'];
  if (category === 'Flavors' && subcategory === 'Sauces') return ['sauces', 'pump'];
  if (category === 'Flavors' && subcategory === 'Powders' && formCode === 'qty') return ['inclusions', 'scoop'];
  if (category === 'Milk' && subcategory === 'Milk Options') return ['milk'];
  if (sourcePath.some(part => /^cold foams?$/i.test(part))) return ['coldFoams'];
  if (category === 'Toppings') return ['toppings'];
  if (category === 'Sweeteners') return ['sweeteners', subcategory === 'Liquid Sweeteners' ? 'pump' : 'packet'];
  if (category === 'Add-ins' && formCode === 'qty' && /inclusions|fruit|powders|pearls/i.test(subcategory ?? '')) {
    return ['inclusions', 'scoop'];
  }
  if (category === 'Tea' && subcategory === 'Chai Teas' && formCode === 'qty') return ['source:chai-teas', 'pump'];
  if (category === 'Tea' && subcategory === 'Tea Powders' && formCode === 'qty') return ['source:tea-powders', 'scoop'];
  return [`source:${slug(subcategory ?? category ?? 'uncategorized')}`];
}

function ingredientMetadata(productNumber, formCode, {name, sourcePath = []} = {}) {
  const mapping = OPTION_MAP[productNumber] ?? additionalMappings[productNumber];
  const field = mapping?.[0];
  const expected = numericFields.has(field) ? 'qty' : portionFields.has(field) ? 'modifier' : 'one';
  const [classifiedGroup, unit] = classify(sourcePath, formCode);
  const mapped = mapping && formCode === expected;
  const group = mapped ? field === 'coldFoam' ? 'coldFoams' : field : classifiedGroup;
  const id = mapped ? mapping[1] ?? group : `starbucks-${productNumber}`;
  const knownUnit = {syrups: 'pump', sauces: 'pump', sweeteners: 'packet', inclusions: 'scoop'};
  const ingredientUnit = mapped ? knownUnit[group] : unit;
  return {group, id, label: name, ...(ingredientUnit ? {unit: ingredientUnit} : {}), productNumber, formCode, sourcePath};
}

function recipeIngredient(raw, options) {
  const productNumber = String(raw.productOption?.productNumber);
  const {formCode, sizeCode, quantity: sourceQuantity, skuName} = raw;
  if (!/^\d+$/.test(productNumber) || typeof formCode !== 'string' || typeof sizeCode !== 'string'
    || !Number.isSafeInteger(sourceQuantity) || sourceQuantity < 0 || typeof skuName !== 'string') {
    throw new Error(`Invalid recipe ingredient: ${JSON.stringify(raw)}`);
  }
  const option = options.get(`${productNumber}:${formCode}`);
  const recipeName = skuName.replace(/ Option$/, '');
  const metadata = ingredientMetadata(productNumber, formCode, {...option, name: option?.name || recipeName});
  if (metadata.group.startsWith('source:') && recipeName) metadata.label = recipeName;
  const quantity = sizeCode === 'no' ? 0 : formCode === 'qty' || sourceQuantity > 0 ? sourceQuantity
    : Object.hasOwn(portions, sizeCode) ? portions[sizeCode] : null;
  const amount = formCode === 'modifier' && sizeCode !== 'add' && Object.hasOwn(portions, sizeCode)
    ? sizeCode === 'no' ? 'none' : sizeCode : undefined;
  return {...metadata, skuName, sizeCode, sourceQuantity, quantity, includedQuantity: quantity, ...(amount ? {amount} : {})};
}

function positiveOunces(value) {
  const match = typeof value === 'string' && /^\s*(\d+(?:\.\d+)?)\s+fl\s+oz\s*$/i.exec(value);
  const ounces = match ? Number(match[1]) : 0;
  return Number.isFinite(ounces) && ounces > 0 ? ounces : undefined;
}

function normalizeSize(size, options, packaged, description) {
  if (typeof size.sizeCode !== 'string' || !size.sizeCode) throw new Error('Missing source size code');
  const rows = size.recipe?.default;
  if (rows != null && !Array.isArray(rows)) throw new Error(`Invalid default recipe for ${size.sizeCode}`);
  const status = packaged ? 'noncustomizable' : Array.isArray(rows) ? 'available' : 'unavailable';
  const servingOz = positiveOunces(size.nutrition?.servingSize?.displayValue);
  const containerVolume = size.sizeCode === 'Traveler' && typeof description === 'string'
    ? /\bcarrier filled with (\d+(?:\.\d+)? fl oz)\b/i.exec(description)
    : null;
  const containerOz = positiveOunces(containerVolume?.[1]);
  const baseIngredients = (size.ingredients ?? []).map(entry => entry.name)
    .filter(name => typeof name === 'string' && name.trim() && name !== 'Not available for this item');
  return {
    size: slug(size.name ?? size.sizeCode),
    name: size.name ?? null,
    sizeCode: size.sizeCode,
    sku: size.sku == null ? null : String(size.sku),
    status,
    ...(status === 'unavailable' ? {reason: 'missing-default-recipe'} : {}),
    ingredients: (rows ?? []).map(raw => recipeIngredient(raw, options)),
    baseIngredients,
    ...(servingOz === undefined ? {} : {servingOz}),
    ...(containerOz === undefined ? {} : {containerOz, containerOzEvidence: containerVolume[0]}),
  };
}

const publishedOptionAliases = {
  'Salted Caramel Cold Foam': 'Salted Caramel Cream Cold Foam',
};

function derivePublishedRecipe(size, listing, listings, products, description, options) {
  if (size.status !== 'available' || size.ingredients.length || typeof description !== 'string') return;
  const lines = description.split(/\r?\n/).map(line => line.trim()).filter(Boolean);
  const editStart = lines.findIndex(line => /^\([+-]\) /.test(line));
  if (editStart < 1) return;
  const header = lines[editStart - 1];
  const sizePrefix = `${size.name ?? size.sizeCode} `;
  if (!header.startsWith(sizePrefix)) return;
  const baseName = header.slice(sizePrefix.length);
  const matches = [...listings.values()].filter(product =>
    product.name === baseName && product.formCode === listing.formCode && product.identity !== listing.identity);
  if (matches.length !== 1) return;
  const base = matches[0];
  const baseSize = products[base.identity].sizes.find(entry => entry.sizeCode === size.sizeCode);
  if (baseSize?.status !== 'available') return;

  const ingredients = [...baseSize.ingredients];
  for (const line of lines.slice(editStart)) {
    const removal = /^\(-\) No (.+)$/.exec(line);
    const addition = /^\(\+\) (.+)$/.exec(line);
    if (removal) {
      const indexes = ingredients.flatMap((ingredient, index) => ingredient.label === removal[1] ? [index] : []);
      if (indexes.length !== 1) return;
      ingredients.splice(indexes[0], 1);
    } else if (addition) {
      const label = Object.hasOwn(publishedOptionAliases, addition[1]) ? publishedOptionAliases[addition[1]] : addition[1];
      const candidates = [...options].filter(([key, option]) =>
        key.endsWith(':modifier') && option.name === label && option.sizeCodes.includes('regular'));
      if (candidates.length !== 1) return;
      const [key, option] = candidates[0];
      const [number, form] = key.split(':');
      const metadata = ingredientMetadata(number, form, option);
      if (!['coldFoams', 'toppings'].includes(metadata.group) || ingredients.some(entry => entry.productNumber === number)) return;
      ingredients.push({...metadata, skuName: null, sizeCode: 'regular', sourceQuantity: null,
        quantity: 1, includedQuantity: 1, amount: 'regular'});
    } else return;
  }
  size.ingredients = ingredients;
  size.derivedFrom = {
    identity: base.identity,
    sizeCode: baseSize.sizeCode,
    source: products[base.identity].source,
    description,
  };
}

export function buildMenuRecipeSnapshot(directory, captures) {
  const beverages = directory.products.filter(product => product.productType === 'Beverage');
  const listings = new Map(beverages.map(product => [product.identity, product]));
  const details = new Map();
  const sources = new Map();
  for (const capture of captures) {
    const {data, fetchedAt, status, url} = capture;
    if (typeof url !== 'string' || !/^https:\/\/www\.starbucks\.com\/apiproxy\/v1\/ordering\/\d+\/[a-z-]+$/.test(url)
      || !Number.isFinite(Date.parse(fetchedAt)) || !Number.isInteger(status)) {
      throw new Error(`Invalid product capture: ${url}`);
    }
    const source = {url, fetchedAt, status, sha256: hash(data ?? null)};
    const [productNumber, formCode] = url.slice(sourceBase.length).split('/');
    const requestKey = `${productNumber}:${formCode}`;
    if (Date.parse(sources.get(requestKey)?.fetchedAt) <= Date.parse(fetchedAt) || !sources.has(requestKey)) {
      sources.set(requestKey, source);
    }
    if (status !== 200) continue;
    if (!Array.isArray(data?.products)) throw new Error(`Invalid product payload: ${url}`);
    for (const product of data.products) {
      const identity = identityOf(product);
      if (!listings.has(identity)) continue;
      if (Date.parse(details.get(identity)?.source.fetchedAt) > Date.parse(fetchedAt)) continue;
      if (!Array.isArray(product.sizes)) throw new Error(`Invalid product sizes: ${identity}`);
      details.set(identity, {product, source});
    }
  }
  const products = {};
  const ingredients = new Map();
  const optionIndex = new Map();
  for (const listing of beverages) {
    const detail = details.get(listing.identity);
    const source = detail?.source ?? sources.get(listing.identity.toLowerCase()) ?? null;
    const options = indexedOptions(detail?.product.productOptions);
    for (const [key, option] of options) {
      const [number, form] = key.split(':');
      const metadata = ingredientMetadata(number, form, option);
      if (!ingredients.has(key)) {
        ingredients.set(key, metadata);
        optionIndex.set(key, option);
      }
    }
    const detailSizes = detail?.product.sizes ?? [];
    const packaged = listing.formCode === 'Packaged';
    const sizes = detailSizes.map(size => normalizeSize(size, options, packaged, detail?.product.description));
    for (const {sizeCode} of listing.sizes) {
      if (!sizes.some(size => size.sizeCode === sizeCode)) sizes.push(normalizeSize({sizeCode}, options, packaged));
    }
    const defaultSizeCode = sizes.find(size => size.sku && size.sku === listing.defaultSize?.sku)?.sizeCode
      ?? sizes.find(size => size.name && size.name === listing.defaultSize?.displayName)?.sizeCode
      ?? sizes.find(size => size.sizeCode === listing.defaultSize?.displayName)?.sizeCode
      ?? (sizes.length === 1 ? sizes[0].sizeCode : null);
    products[listing.identity] = {defaultSizeCode, source, sizes};
  }
  for (const listing of beverages) {
    const description = details.get(listing.identity)?.product.description;
    for (const size of products[listing.identity].sizes) {
      derivePublishedRecipe(size, listing, listings, products, description, optionIndex);
    }
  }
  const content = {schemaVersion: 1, directoryVersion: directory.version, products, ingredients: [...ingredients.values()]};
  return {...content, version: `starbucks-recipes-${hash(content)}`};
}

async function main() {
  const defaultCaptureDir = new URL('../work/full-recipes/captures/', import.meta.url);
  const captureDirs = process.argv.slice(2).map(path => resolve(path));
  if (!captureDirs.length) captureDirs.push(fileURLToPath(defaultCaptureDir));
  const directoryLocation = new URL('../src/catalog/data/starbucks-menu-directory.json', import.meta.url);
  const snapshotLocation = new URL('../src/catalog/data/menu-recipes.json', import.meta.url);
  const temporaryLocation = new URL(`./menu-recipes.${process.pid}.tmp`, snapshotLocation);
  const directory = JSON.parse(await readFile(directoryLocation, 'utf8'));
  const fileGroups = await Promise.all(captureDirs.map(async dir =>
    (await readdir(dir)).filter(name => name.endsWith('.json')).sort().map(name => resolve(dir, name))));
  const files = fileGroups.flat();
  if (!files.length) throw new Error(`No product captures found in ${captureDirs.join(', ')}`);
  const captures = await Promise.all(files.map(async path => JSON.parse(await readFile(path, 'utf8'))));
  const snapshot = buildMenuRecipeSnapshot(directory, captures);
  const products = Object.values(snapshot.products);
  if (process.env.REQUIRE_RECIPE_CAPTURES === '1' && products.some(product => !product.source)) {
    throw new Error('Missing captures for one or more directory beverages');
  }
  const available = products.filter(product => product.sizes.some(size => size.status === 'available')).length;
  const noncustomizable = products.filter(product => product.sizes.every(size => size.status === 'noncustomizable')).length;
  const uncaptured = products.filter(product => !product.source).length;
  const result = [
    '{',
    `  "schemaVersion": ${snapshot.schemaVersion},`,
    `  "directoryVersion": ${JSON.stringify(snapshot.directoryVersion)},`,
    `  "version": ${JSON.stringify(snapshot.version)},`,
    '  "products": {',
    Object.entries(snapshot.products).map(([identity, product]) =>
      `    ${JSON.stringify(identity)}: ${JSON.stringify(product)}`).join(',\n'),
    '  },',
    '  "ingredients": [',
    snapshot.ingredients.map(entry => `    ${JSON.stringify(entry)}`).join(',\n'),
    '  ]',
    '}',
    '',
  ].join('\n');
  await writeFile(temporaryLocation, result);
  await rename(temporaryLocation, snapshotLocation);
  process.stdout.write(`Recipes available for ${available} of ${products.length} beverages. Packaged: ${noncustomizable}. Uncaptured: ${uncaptured}.\n`);
}

if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) await main();
