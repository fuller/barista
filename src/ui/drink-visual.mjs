import { drinkVisualRequests } from '../domain/drink-requests.mjs';

const families = [
  ['blended', /frappuccino|blended/],
  ['cappuccino', /cappuccino/],
  ['flat-white', /flat[ -]white/],
  ['cold-brew', /cold[ -]brew/],
  ['americano', /americano/],
  ['matcha', /matcha/],
  ['chai', /chai/],
  ['chocolate', /hot chocolate|mocha/],
  ['refreshment', /refreshers?|snowy apple|(?:pink|dragon|paradise) drink|lemonade|apple juice/],
  ['tea', /\btea\b|london fog/],
  ['latte', /latte|macchiato/],
  ['espresso', /espresso/],
  ['coffee', /brewed coffee|coffee traveler|pike place|\broast\b/],
];

export const drinkPalette = {
  espresso: ['Espresso', '#623622'],
  water: ['Water', '#b27d56'],
  coffee: ['Coffee', '#814627'],
  tea: ['Tea', '#c08755'],
  chai: ['Chai', '#bd804c'],
  matcha: ['Matcha', '#819451'],
  chocolate: ['Chocolate', '#995a43'],
  blended: ['Blended drink', '#be927a'],
  refreshment: ['Refresher base', '#db9391'],
  beverage: ['Drink base', '#c9af86'],
  milk: ['Milk', '#e7bc8d'],
  foam: ['Foam', '#fff0d6'],
  coldFoam: ['Cold foam', '#fff1de'],
};

const espressoFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'americano', 'espresso']);

const familyCapacities = {
  cappuccino: 82,
  espresso: 40,
  coffee: 72,
  'cold-brew': 72,
  chocolate: 108,
  blended: 72,
};

export function drinkVisual(item, product) {
  const structured = 'productId' in item;
  const form = String(product?.formCode || item.identity?.split(':').at(-1) || '').toLowerCase();
  const name = String(structured ? item.productId : product?.name ?? item.name ?? product?.knownProductId ?? '').toLowerCase();
  const productType = product?.productType?.toLowerCase();
  const food = productType === 'food';
  const packaged = productType === 'coffee' || ['whole-bean', 'via'].includes(form);
  const family = food ? 'food' : packaged ? 'packaged-coffee'
    : structured && item.temperature === 'blended' ? 'blended'
    : families.find(([, pattern]) => pattern.test(name))?.[0] ?? 'beverage';
  const iced = structured ? item.temperature === 'iced' : form === 'iced' && !food && !packaged;
  const baselineMilk = ['latte', 'cappuccino', 'flat-white', 'matcha', 'chai', 'chocolate'].includes(family)
    || (family === 'tea' && name.includes('latte'));
  const capacity = family === 'latte' || family === 'flat-white' ? (iced ? 72 : 82)
    : family === 'tea' ? (baselineMilk ? 84 : 72)
    : familyCapacities[family] ?? 84;
  const baselineShots = espressoFamilies.has(family) || (family === 'chocolate' && name.includes('mocha')) ? 2 : 0;
  const requests = structured || food || packaged ? {} : drinkVisualRequests(item.instructions, baselineShots, { productName: name, form });
  const milkAmount = structured ? item.milkAmount : requests.milk;
  const milk = milkAmount !== 'none' && (structured ? item.milk !== 'none' : Boolean(milkAmount || baselineMilk));
  const shots = structured ? item.shots : requests.shots?.total ?? baselineShots;
  const baselineFoam = family === 'cappuccino' ? 'extra' : 'regular';
  const foam = structured ? item.milkFoam : requests.foam ?? baselineFoam;
  const coldFoam = structured ? item.coldFoam?.id !== 'none' && item.coldFoam?.amount : requests.coldFoam;
  const layers = [];
  const add = (kind, height) => {
    const [label, color] = drinkPalette[kind];
    layers.push({ kind, label, color, height });
  };

  if (shots > 0) {
    const baseHeight = family === 'espresso' ? 24 : 18;
    const additionalHeight = structured ? 5 * Math.min(shots - 1, 4) : 6 * Math.min(shots - 1, 4);
    add('espresso', baseHeight + additionalHeight);
  }
  if (family === 'americano' && (!structured || item.water !== 'none')) add('water', 55);
  if (family === 'cold-brew' || family === 'coffee') add('coffee', 72);
  if (['tea', 'chai', 'matcha', 'chocolate', 'blended', 'refreshment'].includes(family)) {
    add(family, milk && family !== 'blended' ? 36 : 72);
  }
  if (milk && family !== 'blended') {
    const defaultHeight = (structured ? foam : baselineFoam) === 'extra' && !iced ? 32 : 48;
    const milkHeight = milkAmount === 'light' ? 20 : milkAmount === 'extra' ? 62 : defaultHeight;
    add('milk', milkHeight);
  }
  if (!iced && foam !== 'none' && ((milk && espressoFamilies.has(family)) || requests.foam)) {
    add('foam', foam === 'extra' ? 26 : foam === 'light' ? 5 : 10);
  }
  if (coldFoam && coldFoam !== 'none') {
    add('coldFoam', coldFoam === 'extra' ? 24 : coldFoam === 'light' ? 8 : 15);
  }
  const whip = structured ? Boolean(item.whip || item.toppings?.some(topping => topping.id === 'whipped-cream' && topping.amount !== 'none'))
    : ['blended', 'chocolate'].includes(family) && /mocha|hot chocolate/.test(name);
  const baselineIce = name.includes('nitro') ? 'none' : 'regular';
  return {
    family, iced, layers, whip, capacity,
    ice: iced && family !== 'blended' ? structured ? item.ice : requests.ice ?? baselineIce : 'none',
    size: String((structured && item.cupSize !== 'standard' ? item.cupSize : null) ?? item.size ?? product?.defaultSize?.displayName ?? '').toLowerCase(),
  };
}
