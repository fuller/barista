import { currentCatalogSnapshot } from '../catalog/service.mjs';
import { getMenuRecipeIngredients } from '../catalog/menu-recipes.mjs';
import { INGREDIENTS } from './modifier-definitions.mjs';
import { countPattern, drinkRequestPhrases, readCount, withoutDrinkTarget } from './drink-requests.mjs';

const portions = { none: 0, light: 1, regular: 1, extra: 2 };
const groupNames = { syrups: 'syrup', sauces: 'sauce', sweeteners: 'sweetener', inclusions: 'inclusion', toppings: 'topping', coldFoams: 'cold foam' };
const nameKey = name => name.toLowerCase().normalize('NFD').replace(/\p{M}|[®™]/gu, '').replace(/[-–—]/g, ' ').replace(/\band\b/g, '&').replace(/\s+/g, ' ').trim();
const keyFor = ({ group, id }) => `${group}:${id}`;
const titleCase = name => name.charAt(0).toUpperCase() + name.slice(1);
const genericFoam = { group: 'coldFoams', id: 'cold-foam', label: 'Cold foam' };
const ingredients = new Map();
const aliasesByIngredient = new Map();
const aliases = new Map();

function addAlias(alias, ingredient, index = aliases) {
  const name = nameKey(alias);
  const choices = index.get(name) ?? [];
  if (!choices.some(choice => keyFor(choice) === keyFor(ingredient))) index.set(name, [...choices, ingredient]);
}

for (const [group, entries] of Object.entries(INGREDIENTS)) {
  for (const { id, label, unit } of entries) {
    if (id === 'none') continue;
    const suffix = ['syrups', 'sauces', 'coldFoams'].includes(group) ? ` ${groupNames[group]}` : '';
    const ingredient = { group, id, label: titleCase(label + suffix), unit };
    ingredients.set(keyFor(ingredient), ingredient);
    addAlias(label + suffix, ingredient);
    if (group !== 'coldFoams') addAlias(label, ingredient);
    if (group === 'inclusions') {
      addAlias(`${label} inclusions`, ingredient);
      addAlias(`${label} fruit inclusions`, ingredient);
    }
  }
}
ingredients.set(keyFor(genericFoam), genericFoam);
for (const name of ['cold foam', 'coldfoam']) addAlias(name, genericFoam);
for (const product of currentCatalogSnapshot.products) {
  for (const option of product.options) {
    const [field, id] = option.mapping ?? [];
    const group = field === 'coldFoam' ? 'coldFoams' : field;
    const ingredient = ingredients.get(keyFor({ group, id }));
    if (ingredient) addAlias(option.name, ingredient);
  }
}
addAlias('whip', ingredients.get('toppings:whipped-cream'));
addAlias('non-dairy vanilla sweet cream cold foam', ingredients.get('coldFoams:nondairy-vanilla'));
for (const [alias, choices] of aliases) {
  for (const choice of choices) {
    const key = keyFor(choice);
    const names = aliasesByIngredient.get(key) ?? [];
    names.push(alias);
    aliasesByIngredient.set(key, names);
  }
}

function addSourceAliases(ingredient, index) {
  const { group, label } = ingredient;
  addAlias(label, ingredient, index);
  const name = nameKey(label);
  if (group === 'coldFoams') {
    const shortFoam = name.replace(/ cream cold foam$/, ' cold foam');
    if (shortFoam !== name) addAlias(shortFoam, ingredient, index);
    return;
  }
  const suffix = group === 'source:creamer' ? 'creamer' : groupNames[group];
  if (!suffix) return;
  const shortLabel = name.replace(new RegExp(` ${suffix}s?$`), '');
  if (shortLabel !== name) addAlias(shortLabel, ingredient, index);
  if (group === 'toppings' && name.endsWith(' drizzle')) addAlias(name.slice(0, -8), ingredient, index);
}

const sourceAliases = new Map();
for (const entry of getMenuRecipeIngredients()) {
  if (entry.group in groupNames) addSourceAliases(entry, sourceAliases);
}

function compoundIngredientPatterns(names) {
  return [...names].filter(name => name.includes(' & ')).map(name => {
    const escaped = name.replace(/[.*+?^\${}()|[\]\\]/g, '\\$&');
    return new RegExp('\\b' + escaped.replace(/ & /g, ' and ') + '\\b', 'gi');
  });
}

const sourceCompoundPatterns = compoundIngredientPatterns(sourceAliases.keys());

const foamAliases = [...aliases.entries()]
  .filter(([, choices]) => choices.some(choice => choice.group === 'coldFoams'))
  .sort(([a], [b]) => b.length - a.length);
function namedFoam(productName) {
  const name = ` ${nameKey(productName)} `;
  return foamAliases.find(([alias]) => name.includes(` ${alias} `))?.[1][0];
}

const quantityPattern = new RegExp(`^${countPattern}(?: (extra|additional|more))?(?: (pumps?|scoops?|packets?|portions?|servings?))?(?: of)? (.+?)( (?:in )?total)?$`);
const levelPattern = /^(no extra|extra|more|light|less|half|regular|normal|standard) (?:the )?/;
const actionPattern = /^(add|remove|omit|skip|without|take out|include|use|put|with|restore|reset|no|set|reduce|increase)\s+/;
const requestPrefix = /^(?:i(?:'d| would) like|i want|make (?:it|them)(?: with)?|change (?:it|them) to|give (?:it|them))\s+/;
const setQuantity = new RegExp(`^(?:set|change|reduce|increase) (?:the )?(.+?) to ${countPattern} (pumps?|scoops?|packets?|portions?|servings?)$`);
const swapPattern = /^(?:swap|replace|substitute) (.+?) (for|with) (.+)$/;
const unitName = unit => unit?.replace(/s$/, '');
const amountFor = (quantity, requested) => quantity <= 0 ? 'none' : quantity > 1 ? 'extra' : requested === 'light' ? 'light' : 'regular';

function ingredientRequest(phrase, choicesFor) {
  phrase = phrase.replace(requestPrefix, '')
    .replace(/^(reset|restore) (?:the )?(.+?) to (?:the )?(?:default|regular|normal|standard)$/, '$1 $2');
  const setting = setQuantity.exec(phrase);
  if (setting) phrase = `set ${setting[2]} ${setting[3]} of ${setting[1]}`;
  const action = actionPattern.exec(phrase)?.[1];
  if (action && !phrase.startsWith('no extra ')) phrase = phrase.slice(action.length + 1);
  phrase = phrase.replace(/^the /, '');
  const level = levelPattern.exec(phrase)?.[1];
  if (level) phrase = phrase.replace(levelPattern, '');
  const quantity = quantityPattern.exec(phrase);
  const count = quantity ? readCount(quantity[1]) : undefined;
  if (quantity && !Number.isSafeInteger(count)) return null;

  const alias = quantity?.[4] ?? phrase;
  const choices = choicesFor(alias).filter(ingredient =>
    !quantity?.[3] || (ingredient.unit ?? 'portion') === unitName(quantity[3]).replace('serving', 'portion'));
  if (!action && !level && !quantity && choices.some(ingredient => ingredient.unit && nameKey(ingredient.label) !== nameKey(alias))) return null;
  if (choices.length !== 1) return null;
  return { ingredient: choices[0], action, count, level, relative: !!quantity?.[2], total: !!quantity?.[5] };
}

function writeIngredient(state, ingredient, quantity, amount, estimatedExtra = 0) {
  const key = keyFor(ingredient);
  const existing = state.get(key);
  const includedQuantity = existing ? existing.includedQuantity : quantity;
  const { group, id, label, unit } = ingredient;
  const entry = { ...existing, group, id, label, ...(unit ? { unit } : {}), quantity, includedQuantity, estimatedExtra };
  if (group === 'coldFoams' || group === 'toppings') {
    entry.includedAmount = existing?.includedAmount ?? amountFor(includedQuantity, amount);
    entry.amount = amountFor(quantity, amount);
  }
  state.set(key, entry);
}

function applyRequest(state, request, knownRecipe) {
  const { action, count, level, relative, total, substitute } = request;
  const isRemoval = ['remove', 'omit', 'skip', 'without', 'take out', 'no'].includes(action);
  const reset = ['restore', 'reset'].includes(action) || level === 'no extra'
    || (isRemoval && level === 'extra' && count === undefined);
  const regular = ['regular', 'normal', 'standard'].includes(level);
  const add = !total && ['add', 'include', 'put', 'increase'].includes(action);
  const activeFoam = [...state.values()].find(entry => entry.group === 'coldFoams' && entry.quantity > 0);
  const includedFoam = [...state.values()].find(entry => entry.group === 'coldFoams' && entry.includedQuantity > 0);
  const resetFoam = reset || regular;
  const ingredient = request.ingredient === genericFoam
    ? (resetFoam ? includedFoam ?? activeFoam : activeFoam) ?? request.ingredient : request.ingredient;
  const key = keyFor(ingredient);
  if (!state.has(key)) writeIngredient(state, ingredient, 0);
  const previous = state.get(key);
  const { includedQuantity } = previous;
  const previousQuantity = previous.quantity ?? 0;
  let quantity = previousQuantity;
  if (reset) quantity = includedQuantity;
  else if (isRemoval) quantity = count === undefined ? 0 : Math.max(0, quantity - count);
  else if (count !== undefined) {
    quantity = action === 'reduce' ? Math.max(0, quantity - count) : add || (relative && !total) ? quantity + count : count;
  } else if (regular) {
    quantity = includedQuantity || (ingredient.group === 'coldFoams' ? 1 : 0);
  } else if (level === 'half') quantity = Math.floor(quantity / 2);
  else if (level === 'less') quantity = Math.max(0, quantity - 1);
  else if (level === 'light') quantity = ingredient.unit ? Math.min(quantity || 1, 1) : 1;
  else if (level === 'extra' || level === 'more') quantity = ingredient.unit ? quantity + 1 : Math.max(2, includedQuantity + 1);
  else if (add) quantity = ingredient.unit ? quantity + 1 : quantity || 1;
  else quantity ||= 1;

  if (quantity !== null && !Number.isSafeInteger(quantity)) return;
  if (ingredient.group === 'coldFoams' && quantity > 0 && activeFoam && keyFor(activeFoam) !== key) {
    writeIngredient(state, activeFoam, 0);
  }
  const absolute = total || reset || regular || level === 'light'
    || (count !== undefined && !add && !relative && !isRemoval && action !== 'reduce');
  const increment = add || relative || level === 'extra' || level === 'more';
  let estimatedExtra = previous.estimatedExtra;
  if (includedQuantity !== null && (knownRecipe || (ingredient.group === 'coldFoams' && includedFoam))) {
    estimatedExtra = Math.max(0, quantity - includedQuantity);
  } else if (substitute) estimatedExtra = quantity ?? 0;
  else if (absolute) estimatedExtra = 0;
  else if (quantity < previousQuantity) estimatedExtra = Math.max(0, estimatedExtra + quantity - previousQuantity);
  else if (increment) estimatedExtra += Math.min(count ?? 1, quantity - previousQuantity);
  writeIngredient(state, ingredient, quantity, reset || regular ? previous.includedAmount : level || previous.amount, estimatedExtra);
}

export function resolveDrinkIngredients(instructions = [], defaults, { productName = '' } = {}) {
  const state = new Map();
  const sourced = Array.isArray(defaults?.ingredients);
  const knownRecipe = sourced ? defaults.status === 'available' : !!defaults;
  const localAliases = new Map();
  const choicesFor = alias => {
    const key = nameKey(alias);
    return localAliases.get(key) ?? aliases.get(key) ?? sourceAliases.get(key) ?? [];
  };
  if (sourced) {
    for (const entry of defaults.ingredients) {
      state.set(keyFor(entry), { ...entry, includedAmount: entry.amount, estimatedExtra: 0 });
      if (entry.group in groupNames || entry.group.startsWith('source:')) {
        addSourceAliases(entry, localAliases);
        for (const alias of aliasesByIngredient.get(keyFor(entry)) ?? []) addAlias(alias, entry, localAliases);
      }
    }
  } else {
    for (const group of Object.keys(groupNames)) {
      if (group === 'coldFoams') continue;
      for (const entry of defaults?.[group] ?? []) {
        const ingredient = ingredients.get(keyFor({ group, id: entry.id }));
        if (ingredient) writeIngredient(state, ingredient, entry.quantity ?? portions[entry.amount], entry.amount);
      }
    }
    const baselineFoam = defaults ? ingredients.get(keyFor({ group: 'coldFoams', id: defaults.coldFoam?.id })) : namedFoam(productName);
    if (baselineFoam) writeIngredient(state, baselineFoam, defaults ? portions[defaults.coldFoam.amount] : 1, defaults?.coldFoam?.amount);
  }
  const parseRequest = phrase => ingredientRequest(phrase, choicesFor);

  const compoundPatterns = [...sourceCompoundPatterns, ...compoundIngredientPatterns(localAliases.keys())];
  const requests = instructions.map(instruction => compoundPatterns.reduce((text, pattern) =>
    text.replace(pattern, match => match.replace(/ and /gi, ' & ')), instruction));
  for (const phrase of drinkRequestPhrases(requests)) {
    const swap = swapPattern.exec(phrase);
    if (swap) {
      const [, before, relation, after] = swap;
      const reversed = phrase.startsWith('substitute ') && relation === 'for';
      const remove = parseRequest(`remove ${reversed ? after : before}`);
      const replace = parseRequest(reversed ? before : after)
        ?? parseRequest(withoutDrinkTarget(reversed ? before : after));
      if (remove && replace) {
        applyRequest(state, remove, knownRecipe);
        applyRequest(state, { ...replace, substitute: true }, knownRecipe);
      }
      continue;
    }
    const request = parseRequest(phrase) ?? parseRequest(withoutDrinkTarget(phrase));
    if (request) applyRequest(state, request, knownRecipe);
    else {
      const removal = /^(?:no|remove|omit|skip|without) (?:the )?(.+)$/.exec(withoutDrinkTarget(phrase));
      const choices = removal ? choicesFor(removal[1]) : [];
      if (choices.length > 1) {
        for (const ingredient of choices) applyRequest(state, { ingredient, action: 'remove' }, knownRecipe);
      }
    }
  }
  return [...state.values()];
}
