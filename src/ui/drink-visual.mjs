const families = [
  ['blended', /frappuccino|blended/],
  ['cappuccino', /cappuccino/],
  ['flat-white', /flat[ -]white/],
  ['cold-brew', /cold[ -]brew/],
  ['americano', /americano/],
  ['matcha', /matcha/],
  ['chai', /chai/],
  ['chocolate', /hot chocolate|mocha/],
  ['tea', /\btea\b|london fog|refresher/],
  ['latte', /latte|macchiato/],
  ['espresso', /espresso/],
  ['coffee', /brewed coffee|coffee traveler|pike place|\broast\b/],
];

const palette = {
  espresso: ['Espresso', '#623622'],
  milk: ['Milk', '#e7bc8d'],
  foam: ['Foam', '#fff0d6'],
  coldFoam: ['Cold foam', '#fff1de'],
  water: ['Water', '#b27d56'],
  coffee: ['Coffee', '#814627'],
  chocolate: ['Chocolate', '#995a43'],
  matcha: ['Matcha', '#819451'],
  chai: ['Chai', '#bd804c'],
  tea: ['Tea', '#c08755'],
  blended: ['Blended drink', '#be927a'],
};

const espressoFamilies = new Set(['latte', 'cappuccino', 'flat-white', 'americano', 'espresso']);

export function drinkVisual(item, product) {
  const structured = 'productId' in item;
  const form = String(product?.formCode || item.identity?.split(':').at(-1) || '').toLowerCase();
  const name = structured ? item.productId : (product?.knownProductId || item.name).toLowerCase();
  const productType = product?.productType?.toLowerCase();
  const food = productType === 'food';
  const packaged = productType === 'coffee' || ['whole-bean', 'via'].includes(form);
  const family = food ? 'food' : packaged ? 'packaged-coffee'
    : structured && item.temperature === 'blended' ? 'blended'
    : families.find(([, pattern]) => pattern.test(name))?.[0] ?? 'beverage';
  const iced = structured ? item.temperature === 'iced' : form === 'iced' && !food && !packaged;
  const milk = structured ? item.milk !== 'none' && item.milkAmount !== 'none'
    : ['latte', 'cappuccino', 'flat-white', 'matcha', 'chai', 'chocolate'].includes(family)
      || (family === 'tea' && name.includes('latte'));
  const hasEspresso = structured ? item.shots > 0 : espressoFamilies.has(family) || (family === 'chocolate' && name.includes('mocha'));
  const foam = structured ? item.milkFoam : family === 'cappuccino' ? 'extra' : 'regular';
  const layers = [];
  const add = (kind, height) => {
    const [label, color] = palette[kind];
    layers.push({ kind, label, color, height });
  };

  if (hasEspresso) {
    const baseHeight = family === 'espresso' ? 24 : 18;
    const additionalHeight = structured ? 5 * Math.min(item.shots - 1, 4) : 6;
    add('espresso', baseHeight + additionalHeight);
  }
  if (family === 'americano' && (!structured || item.water !== 'none')) add('water', 55);
  if (family === 'cold-brew' || family === 'coffee') add('coffee', 72);
  if (['tea', 'chai', 'matcha', 'chocolate', 'blended'].includes(family)) {
    add(family, milk && family !== 'blended' ? 36 : 72);
  }
  if (milk && family !== 'blended') {
    const defaultHeight = foam === 'extra' && !iced ? 32 : 48;
    const milkHeight = item.milkAmount === 'light' ? 20 : item.milkAmount === 'extra' ? 62 : defaultHeight;
    add('milk', milkHeight);
  }
  if (milk && !iced && espressoFamilies.has(family) && foam !== 'none') {
    add('foam', foam === 'extra' ? 26 : foam === 'light' ? 5 : 10);
  }
  if (structured && item.coldFoam?.id !== 'none' && item.coldFoam?.amount && item.coldFoam.amount !== 'none') {
    add('coldFoam', item.coldFoam.amount === 'extra' ? 24 : item.coldFoam.amount === 'light' ? 8 : 15);
  }
  const whip = structured ? Boolean(item.whip || item.toppings?.some(topping => topping.id === 'whipped-cream' && topping.amount !== 'none'))
    : ['blended', 'chocolate'].includes(family) && /mocha|hot chocolate/.test(name);
  const baselineIce = name.includes('nitro') ? 'none' : 'regular';
  return {
    family, iced, layers, whip,
    ice: iced && family !== 'blended' ? structured ? item.ice : baselineIce : 'none',
    size: String((structured && item.cupSize !== 'standard' ? item.cupSize : null) ?? item.size ?? product?.defaultSize?.displayName ?? '').toLowerCase(),
  };
}
