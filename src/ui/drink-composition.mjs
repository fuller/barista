import { getMenuRecipe } from '../catalog/menu-recipes.mjs';
import { currentCatalogSnapshot } from '../catalog/service.mjs';
import { drinkPalette, drinkVisual } from './drink-visual.mjs';
import { drinkRequestPhrases, drinkVisualRequests, withoutDrinkTarget } from '../domain/drink-requests.mjs';
import { drinkAccents, ingredientColor, refreshmentAppearance } from './drink-accents.mjs';

const mlPerOz = 29.5735295625;
const cupOunces = { short: 8, tall: 12, grande: 16, venti: 20, trenta: 30 };
const espressoSizes = { solo: 1, single: 1, doppio: 2, double: 2, triple: 3, quad: 4 };
const sizeLabels = { solo: 'Solo', single: 'Solo', doppio: 'Doppio', double: 'Doppio' };
const espressoFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'americano', 'espresso', 'shaken-espresso']);
const milkBaseFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'shaken-espresso']);
const milkFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'shaken-espresso', 'matcha', 'chai', 'chocolate']);
const sweetCreamColdBrews = new Set([
  'vanilla sweet cream cold brew',
  'nondairy vanilla sweet cream cold brew',
  'vanilla sweet cream nitro cold brew',
]);
const hotFoamFamilies = new Set(['latte', 'cappuccino', 'flat-white']);
const amountScale = { none: 0, light: .5, regular: 1, extra: 1.45 };
const iceScale = { none: 0, light: .5, regular: 1, extra: 1.4 };
const shotMl = .75 * mlPerOz;
const milkTerms = /(?<![\w-])(?:(half as much|half the|halve the|halve|less the|no extra|no|extra|more|light|less|half|regular|normal|standard|remove(?: the)?|omit(?: the)?|skip(?: the)?|without)\s+)?(?:(oat|almond|soy|coconut|whole|skim|nonfat|2\s*%)[ -]*)?milk\b(?![ -]foam)/gi;
const milkLabels = {
  oat: 'Oatmilk', almond: 'Almondmilk', soy: 'Soy Milk', coconut: 'Coconutmilk',
  whole: 'Whole Milk', skim: 'Nonfat Milk', nonfat: 'Nonfat Milk', '2%': '2% Milk',
};
const colors = { espresso: '#43251b', coffee: '#3f251c', milk: '#f3e9d8', foam: '#fffaf0' };
const productsByIdentity = new Map(currentCatalogSnapshot.products.map(product => [product.identity, product]));
const productsByRecipe = new Map(currentCatalogSnapshot.products.map(product => [`${product.productId}:${product.temperature}`, product]));

function compositionRequests(instructions = []) {
  const marked = amount => instructions.map(instruction => instruction.replace(milkTerms, (term, modifier, milkType) => {
    if (modifier && milkType && /^(?:no|without|remove|omit|skip)\b/i.test(modifier)) return term;
    if (modifier && (!milkType || !/^(?:regular|normal|standard)$/i.test(modifier))) return `${modifier.replace(/^halve(?: the)?$/i,'half')} milk`;
    return `${amount} milk`;
  }));
  const extra = drinkVisualRequests(marked('extra'));
  const light = drinkVisualRequests(marked('light'));
  if (extra.milk !== light.milk) extra.milk = 'regular';
  for (const phrase of drinkRequestPhrases(instructions)) {
    const match = /^(?:(?:add|use|with|extra|light|less|half|regular|normal|standard) )?(?:the )?(oat|almond|soy|coconut|whole|skim|nonfat|2\s*%)\s*-?\s*milk$/.exec(withoutDrinkTarget(phrase));
    if (match) extra.milkLabel = milkLabels[match[1].replace(/\s/g, '')];
  }
  return extra;
}

function ingredientLabel(value) {
  const label = value.trim().replace(/[.;]+$/, '');
  return label === label.toUpperCase() ? label.charAt(0) + label.slice(1).toLowerCase() : label;
}

function normalizeSize(value) {
  return String(value ?? '').trim().toLowerCase();
}

function volumeFor(size, iced, family) {
  if (family === 'espresso' && !iced && (size in espressoSizes || size === 'short')) return 3;
  if (size in espressoSizes) return 8;
  if (size === 'venti' && iced) return 24;
  return cupOunces[size] ?? 16;
}

function matchingRecipe(item, product, recipeId, name, size, temperature) {
  const candidate = productsByRecipe.get(`${recipeId}:${temperature}`);
  const catalogProduct = productsByIdentity.get(product?.identity) ?? productsByIdentity.get(item.identity)
    ?? (candidate?.name.toLowerCase() === name || product?.knownProductId ? candidate : undefined);
  return catalogProduct?.sizes.find(option => option.size === size)?.recipe.defaults;
}

function recipeIdFor(family, name) {
  if (family === 'chocolate' && /^(?:iced )?(?:caffè )?mocha$/.test(name)) return 'mocha';
  if (family === 'tea' && /black tea/.test(name)) return 'black-tea';
  if (espressoFamilies.has(family) || family === 'cold-brew') return family;
  return undefined;
}

function baselineShotCount(recipe, family, name, size, iced) {
  if (family === 'espresso' && Object.hasOwn(espressoSizes, size)) return espressoSizes[size];
  if (recipe) return recipe.shots;
  if (!espressoFamilies.has(family) && !(family === 'chocolate' && /mocha/.test(name))) return 0;
  if (family === 'espresso') return 2;
  if (family === 'americano') return { short: 1, tall: 2, grande: 3, venti: 4, trenta: 4 }[size] ?? 3;
  return { short: 1, tall: 1, grande: 2, venti: iced ? 3 : 2, trenta: 3 }[size] ?? 2;
}

export function drinkComposition(item, product) {
  const structured = 'productId' in item;
  const name = String(product?.name ?? item.name ?? item.productId ?? '').toLowerCase();
  const form = String(product?.formCode ?? item.identity?.split(':').at(-1) ?? '').toLowerCase();
  const legacy = drinkVisual({ ...item, instructions: [] }, product);
  const family = legacy.family === 'food' || legacy.family === 'packaged-coffee' ? legacy.family
    : /^packaged$/.test(form) ? 'packaged-beverage'
    : /shaken[ -]espresso/.test(name) ? 'shaken-espresso'
    : /^(?:iced )?espresso\b/.test(name) && legacy.family === 'latte' ? 'espresso'
    : legacy.family;
  const blended = family === 'blended';
  const refresher = family === 'refreshment';
  const genericDrink = family === 'beverage' && ['hot', 'iced'].includes(form);
  const iced = legacy.iced || (!structured && !form && /^(?:iced |.*cold brew)/.test(name));
  const temperature = blended ? 'blended' : iced ? 'iced' : 'hot';
  const source = structured ? undefined : getMenuRecipe(product?.identity ?? item.identity, item.size);
  const drinkSize = normalizeSize(source?.name || item.size || product?.defaultSize?.displayName || (family === 'espresso' ? 'doppio' : 'grande'));
  const size = normalizeSize(structured && item.cupSize && item.cupSize !== 'standard' ? item.cupSize : drinkSize);
  const sizeLabel = sizeLabels[size] ?? (size.charAt(0).toUpperCase() + size.slice(1));
  const supported = genericDrink || !['food', 'packaged-coffee', 'packaged-beverage', 'beverage'].includes(family);
  const sourceOunces = !Object.hasOwn(cupOunces, drinkSize) && !Object.hasOwn(espressoSizes, drinkSize)
    ? source?.containerOz ?? source?.servingOz : undefined;
  const capacityOz = supported ? sourceOunces ?? volumeFor(size, iced || blended, family) : 0;
  const capacityMl = capacityOz * mlPerOz;
  const layers = [];
  const result = { supported, family, iced, size, sizeLabel, capacityOz, capacityMl, layers,
    accents: [], baseIngredients: [], recipeUnavailable: false, ice: 'none', iceVolumeMl: 0, iceFraction: 0, whip: false, fillFraction: 0, shots: 0 };
  if (!supported) return result;

  const recipeId = product?.knownProductId ?? recipeIdFor(family, name);
  const legacyRecipe = structured ? undefined : matchingRecipe(item, product, recipeId, name, drinkSize, temperature);
  const sourced = source?.status === 'available';
  const recipe = sourced ? source : legacyRecipe;
  const sourceEntries = sourced ? source.ingredients : [];
  const statements = sourced ? (source.baseIngredients ?? []).map(ingredientLabel) : [];
  const declaredMilk = statements.find(label => /^(?:milk|oatmilk|coconutmilk|(?:nonfat|whole|2%|protein-boosted) milk)$/i.test(label));
  const refresherBase = statements.find(label => /refresher base$/i.test(label));
  const fixedBases = statements.filter(label => /(?:^protein powder$|frappuccino syrup$)/i.test(label));
  const explicit = group => sourceEntries.find(entry => entry.group === group);
  const included = group => sourceEntries.find(entry => entry.group === group && entry.includedQuantity > 0);
  const unknownRecipe = !recipe && (source?.status === 'unavailable' || Boolean(product?.identity));
  const sourceCream = included('source:creamer');
  const sourceMilk = included('milk') ?? sourceCream;
  const incompleteMilkBase = sourced && !sourceMilk && milkBaseFamilies.has(family);
  const requests = structured ? {} : compositionRequests(item.instructions);
  const specialty = drinkAccents(item, recipe ?? source, name);
  const defaultShots = sourced ? explicit('shots')?.includedQuantity ?? 0
    : unknownRecipe ? 0 : baselineShotCount(legacyRecipe, family, name, drinkSize, iced);
  const shotRequest = structured ? item.shots : requests.shots?.total ?? defaultShots + (requests.shots?.delta ?? 0);
  const shotCount = Math.max(0, Math.floor(Number(shotRequest ?? defaultShots) || 0));
  const nitro = /\bnitro\b/.test(name);
  const defaultIce = iced && !blended && !nitro ? explicit('ice')?.amount ?? legacyRecipe?.ice ?? 'regular' : 'none';
  const ice = defaultIce === 'none' ? 'none' : (structured ? item.ice : requests.ice) ?? defaultIce;
  const servingMl = (sourceOunces ?? volumeFor(drinkSize, iced || blended, family)) * mlPerOz;
  const ordinaryFill = servingMl * .92;
  const maxFill = capacityMl * .98;
  const baseIceVolume = defaultIce === 'none' ? 0 : servingMl * (family === 'espresso' ? .48 : .26);
  const iceVolumeMl = Math.min(maxFill, baseIceVolume * (iceScale[ice] ?? 0));
  const hotFoam = !iced && !blended;
  const sweetCream = sourced ? /sweet cream/i.test(sourceMilk?.label ?? '') : !unknownRecipe && !structured && sweetCreamColdBrews.has(name.trim());
  const coconutRefresher = !unknownRecipe && refresher && (/(?:pink|dragon|paradise) drink/.test(name)
    || product?.categories?.some(category => category.pathKey.endsWith('/coconutmilk-refreshers')));
  const defaultMilk = sourced ? Boolean(sourceMilk) : !unknownRecipe && (sweetCream || coconutRefresher
    || (legacyRecipe ? legacyRecipe.milk !== 'none' : milkFamilies.has(family) || (family === 'tea' && /latte/.test(name))));
  const milkLabel = sourced ? requests.milkLabel ?? sourceMilk?.label : undefined;
  const milk = structured ? item.milk === 'none' ? 'none' : item.milkAmount ?? 'regular'
    : requests.milk ?? (defaultMilk && (!sourceCream || specialty.creamer) ? 'regular' : 'none');
  const defaultFoamAmount = hotFoam
    ? sourced ? explicit('milkFoam')?.amount ?? 'none' : defaultMilk && hotFoamFamilies.has(family) ? 'regular' : 'none'
    : 'none';
  const foamShare = family === 'cappuccino' ? .33 : family === 'flat-white' ? .06 : .11;
  const defaultFoam = servingMl * foamShare * (amountScale[defaultFoamAmount] ?? 0);
  const foam = hotFoam && (milk !== 'none' || (defaultFoamAmount !== 'none' && requests.milk !== 'none'))
    ? (structured && !hotFoamFamilies.has(family) ? 'none' : (structured ? item.milkFoam : requests.foam) ?? defaultFoamAmount)
    : 'none';
  const defaultColdFoam = sourced ? (included('coldFoams')?.amount ?? (included('coldFoams') ? 'regular' : 'none'))
    : legacyRecipe?.coldFoam?.id && legacyRecipe.coldFoam.id !== 'none' ? legacyRecipe.coldFoam.amount
    : !unknownRecipe && /\bcold[ -]foam\b/.test(name) && !/\b(?:no|without)\b.*\bcold[ -]foam\b/.test(name) ? 'regular' : 'none';
  const coldFoam = structured ? item.coldFoam?.id !== 'none' ? item.coldFoam?.amount ?? 'none' : 'none'
    : specialty.coldFoam?.amount ?? (specialty.removedFoam ? 'none' : requests.coldFoam ?? defaultColdFoam);

  const coldFoamShare = servingMl * .12;
  const baselineLiquid = Math.max(0, ordinaryFill - defaultShots * shotMl - baseIceVolume
    - defaultFoam - coldFoamShare * amountScale[defaultColdFoam]);
  const mixedBase = ['tea', 'chai', 'matcha', 'chocolate', 'refreshment'].includes(family);
  const pureMilkBase = milkFamilies.has(family) && !mixedBase && (defaultMilk || structured);
  const baselineMilk = pureMilkBase ? baselineLiquid * (family === 'shaken-espresso' ? .45 : 1)
    : defaultMilk && mixedBase ? baselineLiquid * (refresher ? .42 : .72) : baselineLiquid * .12;
  const milkVolume = blended ? 0 : baselineMilk * (amountScale[milk] ?? 0);
  const foamVolume = servingMl * foamShare * (amountScale[foam] ?? 0);
  let remaining = maxFill - iceVolumeMl;
  const take = volume => {
    const limited = Math.max(0, Math.min(remaining, volume));
    remaining -= limited;
    return limited;
  };
  const espresso = take(Number.isFinite(shotCount) ? shotCount * shotMl : remaining);
  const coldCap = take(coldFoamShare * (amountScale[coldFoam] ?? 0));
  const cap = take(foamVolume);
  const milkPour = take(milkVolume);

  const add = (kind, volumeMl) => {
    if (volumeMl <= 0) return;
    let [label, color] = drinkPalette[kind];
    color = colors[kind] ?? color;
    if (kind === 'milk' && sweetCream) label = 'Sweet cream';
    if (kind === 'milk' && coconutRefresher) label = 'Coconutmilk';
    if (kind === 'milk' && milkLabel) label = milkLabel;
    if (kind === 'espresso' && included('roast')) label = included('roast').label;
    if (kind === 'refreshment') {
      [label, color] = refreshmentAppearance(name);
      if (refresherBase) label = refresherBase;
    }
    if (unknownRecipe && mixedBase && kind === family) label = 'Drink base';
    if (kind === 'coldFoam' && specialty.coldFoam) {
      label = specialty.coldFoam.label;
      color = /chocolate|cocoa/i.test(specialty.coldFoam.label) ? '#d0a188'
        : /caramel/i.test(specialty.coldFoam.label) ? '#efc89b' : color;
    }
    if (kind === 'blended' && (legacyRecipe?.productId === 'mocha-frappuccino' || item.productId === 'mocha-frappuccino')) {
      label = milk === 'none' ? 'Coffee blend' : 'Coffee & milk blend';
    }
    if (kind === 'blended' || (kind === 'chocolate' && /mocha/.test(name))) {
      const mocha = specialty.accents.find(entry => ['mocha', 'white-mocha'].includes(entry.id));
      if (kind === 'chocolate') label = 'Drink base';
      color = mocha ? ingredientColor(mocha.id, color) : kind === 'chocolate' ? colors.milk : color;
    }
    layers.push({ kind, label, color, volumeMl, fraction: volumeMl / capacityMl });
  };

  add('espresso', espresso);
  if (family === 'americano') {
    const water = structured ? item.water ?? 'regular' : explicit('water')?.amount ?? 'regular';
    add('water', take(baselineLiquid * (amountScale[water] ?? 0)));
  }
  if (family === 'coffee' || family === 'cold-brew') add('coffee', take(baselineLiquid - (sweetCream ? baselineMilk : 0)));
  if (blended) add('blended', take(baselineLiquid));
  if (genericDrink || incompleteMilkBase || (unknownRecipe && (milkBaseFamilies.has(family) || family === 'espresso'))) {
    add('beverage', take(baselineLiquid));
  }
  if (mixedBase) add(family, take(baselineLiquid - (defaultMilk ? baselineMilk : 0)));
  add('milk', milkPour);
  add('foam', cap);
  add('coldFoam', coldCap);
  const room = structured ? (amountScale[item.room] ?? 0) * capacityMl * .06 : 0;
  if (room) {
    const liquid = layers.find(layer => !['espresso', 'foam', 'coldFoam'].includes(layer.kind));
    if (liquid) {
      liquid.volumeMl = Math.max(0, liquid.volumeMl - room);
      liquid.fraction = liquid.volumeMl / capacityMl;
      if (liquid.volumeMl === 0) layers.splice(layers.indexOf(liquid), 1);
    }
  }

  return {
    ...result, ice, iceVolumeMl, iceFraction: iceVolumeMl / capacityMl,
    accents: specialty.accents,
    baseIngredients: [...new Set([
      ...specialty.baseIngredients,
      ...fixedBases,
      ...(!sourceMilk && declaredMilk && requests.milk !== 'none' ? [declaredMilk] : []),
      ...(family !== 'americano' && included('water') ? ['Water'] : []),
      ...(espresso > 0 && included('shotStyle') ? [included('shotStyle').label] : []),
      ...(blended && milk !== 'none' && milkLabel ? [milkLabel] : []),
    ])],
    recipeUnavailable: unknownRecipe,
    whip: specialty.whip ? specialty.whip.quantity > 0 : sourced || unknownRecipe ? false : structured ? legacy.whip : legacyRecipe?.whip ?? legacy.whip,
    fillFraction: (iceVolumeMl + layers.reduce((sum, layer) => sum + layer.volumeMl, 0)) / capacityMl,
    shots: Math.min(shotCount, Math.ceil(espresso / shotMl)),
  };
}
