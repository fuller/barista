import { resolveDrinkIngredients } from '../domain/drink-ingredients.mjs';

const accents = {
  syrups: '#ad723f', sauces: '#784731', sweeteners: '#d8b989',
  inclusions: '#a8555d', toppings: '#aa673c', flavor: '#b66c36',
};
const ingredientColors = [
  [/white[- ]mocha/, '#d2ad7d'],
  [/mocha|chocolate|java-chips|cocoa/, '#6f3d2e'],
  [/caramel|brown-sugar/, '#ac602c'],
  [/strawberry|cherry/, '#b44758'],
  [/dragonfruit|berry/, '#ad4972'],
  [/matcha/, '#718548'],
];

export function ingredientColor(id, fallback) {
  return ingredientColors.find(([pattern]) => pattern.test(id))?.[1] ?? fallback;
}

export function drinkAccents(item, defaults, name) {
  const structured = 'productId' in item;
  const ingredients = resolveDrinkIngredients(structured ? [] : item.instructions, structured ? item : defaults,
    structured ? {} : { productName: name });
  const visuals = ingredients.filter(entry => entry.quantity > 0 && entry.id !== 'whipped-cream' && Object.hasOwn(accents, entry.group))
    .map(entry => ({ ...entry, color: ingredientColor(entry.id, accents[entry.group]) }));

  if (!structured && !Array.isArray(defaults?.ingredients)) {
    for (const [id, pattern, label] of [
      ['caramel', /\bcaramel (?:snowy apple|macchiato|frappuccino|latte)\b/, 'Caramel'],
      ['white-mocha', /\bwhite chocolate mocha\b/, 'White mocha'],
      ['mocha', /\bmocha\b/, 'Mocha'],
    ]) {
      if (!pattern.test(name) || (id === 'mocha' && name.includes('white chocolate mocha'))) continue;
      const accountedFor = ingredients.some(entry => entry.id === id || entry.id === `${id}-drizzle`);
      if (!accountedFor) visuals.push({ group: 'flavor', id, label, color: ingredientColor(id, accents.flavor) });
    }
  }

  return {
    accents: visuals,
    baseIngredients: ingredients.filter(entry => entry.quantity > 0 && entry.group.startsWith('source:')
      && !/^(?:source:(?:cup|other|milk|shot|line-the-cup|personal-cup|temperature|ice|creamer))/.test(entry.group))
      .map(entry => entry.label),
    creamer: ingredients.find(entry => entry.group === 'source:creamer' && entry.quantity > 0),
    whip: ingredients.find(entry => entry.group === 'toppings' && entry.id === 'whipped-cream'),
    coldFoam: ingredients.find(entry => entry.group === 'coldFoams' && entry.quantity > 0),
    removedFoam: ingredients.some(entry => entry.group === 'coldFoams' && entry.quantity === 0),
  };
}

export function refreshmentAppearance(name) {
  if (/\bapple\b/.test(name)) return ['Apple base', '#dcae62'];
  if (/strawberry|pink drink/.test(name)) return ['Strawberry açaí base', '#d37582'];
  if (/dragonfruit|dragon drink/.test(name)) return ['Mango dragonfruit base', '#c46589'];
  if (/lemonade/.test(name)) return ['Lemonade', '#e1bd59'];
  return ['Refresher base', '#d89d81'];
}
