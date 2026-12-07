import { currentCatalogSnapshot } from '../catalog/service.mjs';
import { drinkPalette, drinkVisual } from './drink-visual.mjs';
import { drinkVisualRequests } from '../domain/drink-requests.mjs';

const mlPerOz = 29.5735295625;
const cupOunces = { short: 8, tall: 12, grande: 16, venti: 20, trenta: 30 };
const espressoSizes = { solo: 1, single: 1, doppio: 2, double: 2, triple: 3, quad: 4 };
const sizeLabels = { solo: 'Solo', single: 'Solo', doppio: 'Doppio', double: 'Doppio' };
const espressoFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'americano', 'espresso', 'shaken-espresso']);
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
  return extra;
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

function matchingRecipe(item, product, recipeId, size, temperature) {
  const catalogProduct = productsByIdentity.get(product?.identity) ?? productsByIdentity.get(item.identity)
    ?? productsByRecipe.get(`${recipeId}:${temperature}`);
  return catalogProduct?.sizes.find(option => option.size === size)?.recipe.defaults;
}

function recipeIdFor(family, name) {
  if (family === 'chocolate' && /mocha/.test(name)) return 'mocha';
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
  const iced = legacy.iced || (!structured && !form && /^(?:iced |.*cold brew)/.test(name));
  const temperature = blended ? 'blended' : iced ? 'iced' : 'hot';
  const drinkSize = normalizeSize(item.size || product?.defaultSize?.displayName || (family === 'espresso' ? 'doppio' : 'grande'));
  const size = normalizeSize(structured && item.cupSize && item.cupSize !== 'standard' ? item.cupSize : drinkSize);
  const sizeLabel = sizeLabels[size] ?? (size.charAt(0).toUpperCase() + size.slice(1));
  const supported = !['food', 'packaged-coffee', 'packaged-beverage', 'beverage'].includes(family);
  const capacityOz = supported ? volumeFor(size, iced || blended, family) : 0;
  const capacityMl = capacityOz * mlPerOz;
  const layers = [];
  const result = { supported, family, iced, size, sizeLabel, capacityOz, capacityMl, layers,
    ice: 'none', iceVolumeMl: 0, iceFraction: 0, whip: false, fillFraction: 0, shots: 0 };
  if (!supported) return result;

  const recipeId = product?.knownProductId ?? recipeIdFor(family, name);
  const recipe = structured ? undefined : matchingRecipe(item, product, recipeId, drinkSize, temperature);
  const requests = structured ? {} : compositionRequests(item.instructions);
  const defaultShots = baselineShotCount(recipe, family, name, drinkSize, iced);
  const shotRequest = structured ? item.shots : requests.shots?.total ?? defaultShots + (requests.shots?.delta ?? 0);
  const shotCount = Math.max(0, Math.floor(Number(shotRequest ?? defaultShots) || 0));
  const nitro = /\bnitro\b/.test(name);
  const defaultIce = iced && !blended && !nitro ? recipe?.ice ?? 'regular' : 'none';
  const ice = defaultIce === 'none' ? 'none' : (structured ? item.ice : requests.ice) ?? defaultIce;
  const servingMl = volumeFor(drinkSize, iced || blended, family) * mlPerOz;
  const ordinaryFill = servingMl * .92;
  const maxFill = capacityMl * .98;
  const baseIceVolume = defaultIce === 'none' ? 0 : servingMl * (family === 'espresso' ? .48 : .26);
  const iceVolumeMl = Math.min(maxFill, baseIceVolume * (iceScale[ice] ?? 0));
  const hotFoam = !iced && !blended;
  const sweetCream = !structured && sweetCreamColdBrews.has(name.trim());
  const defaultMilk = sweetCream || (recipe ? recipe.milk !== 'none'
    : milkFamilies.has(family) || (family === 'tea' && /latte/.test(name)));
  const milk = structured ? item.milk === 'none' ? 'none' : item.milkAmount ?? 'regular'
    : requests.milk ?? (defaultMilk ? 'regular' : 'none');
  const wantsFoam = hotFoam && (hotFoamFamilies.has(family) || (!structured && requests.foam && requests.foam !== 'none'));
  const foamShare = family === 'cappuccino' ? .33 : family === 'flat-white' ? .06 : .11;
  const defaultFoam = hotFoam && defaultMilk && hotFoamFamilies.has(family) ? servingMl * foamShare : 0;
  const foam = wantsFoam && milk !== 'none' ? (structured ? item.milkFoam : requests.foam) ?? 'regular' : 'none';
  const defaultColdFoam = recipe?.coldFoam?.id && recipe.coldFoam.id !== 'none' ? recipe.coldFoam.amount
    : /\bcold[ -]foam\b/.test(name) && !/\b(?:no|without)\b.*\bcold[ -]foam\b/.test(name) ? 'regular' : 'none';
  const coldFoam = structured ? item.coldFoam?.id !== 'none' ? item.coldFoam?.amount ?? 'none' : 'none'
    : requests.coldFoam ?? defaultColdFoam;

  const coldFoamShare = servingMl * .12;
  const baselineLiquid = Math.max(0, ordinaryFill - defaultShots * shotMl - baseIceVolume
    - defaultFoam - coldFoamShare * amountScale[defaultColdFoam]);
  const mixedBase = ['tea', 'chai', 'matcha', 'chocolate'].includes(family);
  const pureMilkBase = milkFamilies.has(family) && !mixedBase;
  const baselineMilk = pureMilkBase ? baselineLiquid * (family === 'shaken-espresso' ? .45 : 1)
    : defaultMilk && mixedBase ? baselineLiquid * .72 : baselineLiquid * .12;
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
    const [label, fallbackColor] = drinkPalette[kind];
    layers.push({ kind, label: sweetCream && kind === 'milk' ? 'Sweet cream' : label, color: colors[kind] ?? fallbackColor, volumeMl, fraction: volumeMl / capacityMl });
  };

  add('espresso', espresso);
  if (family === 'americano') add('water', take(baselineLiquid * (amountScale[structured ? item.water ?? 'regular' : 'regular'] ?? 0)));
  if (family === 'coffee' || family === 'cold-brew') add('coffee', take(baselineLiquid - (sweetCream ? baselineMilk : 0)));
  if (blended) add('blended', take(baselineLiquid));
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
    whip: structured ? legacy.whip : recipe?.whip ?? legacy.whip,
    fillFraction: (iceVolumeMl + layers.reduce((sum, layer) => sum + layer.volumeMl, 0)) / capacityMl,
    shots: Math.min(shotCount, Math.ceil(espresso / shotMl)),
  };
}
