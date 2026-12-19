import { currentCatalogSnapshot } from '../catalog/service.mjs';
import { getMenuRecipe, getMenuRecipeIngredients } from '../catalog/menu-recipes.mjs';
import directory from '../catalog/data/starbucks-menu-directory.json' with { type: 'json' };
import { INGREDIENTS } from './modifier-definitions.mjs';
import { countPattern, drinkRequestLead, drinkRequestPhrases, projectDrinkCompositionRequest, readCount, withoutDrinkTarget } from './drink-requests.mjs';

const portions = { none: 0, light: 1, regular: 1, extra: 2 };
const groupNames = { syrups: 'syrup', sauces: 'sauce', sweeteners: 'sweetener', inclusions: 'inclusion', toppings: 'topping', coldFoams: 'cold foam' };
const nameKey = name => name.toLowerCase().normalize('NFD').replace(/\p{M}|[®™]/gu, '').replace(/[-–—]/g, ' ').replace(/\band\b/g, '&').replace(/\s+/g, ' ').trim();
const keyFor = ({ group, id }) => `${group}:${id}`;
const titleCase = name => name.charAt(0).toUpperCase() + name.slice(1);
const genericFoam = { group: 'coldFoams', id: 'cold-foam', label: 'Cold foam' };
const productsByIdentity = new Map(directory.products.map(product => [product.identity, product]));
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
    if (/\bvanilla\b.*\bcold foam$/.test(name)) addAlias('vanilla cold foam', ingredient, index);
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

const units = 'pumps?|scoops?|packets?|portions?|servings?';
const quantityPattern = new RegExp(`^${countPattern}(?: (extra|additional|more))?(?: (${units}))?(?: of)? (.+?)( (?:in )?total)?$`);
const quantityAfterIngredient = new RegExp(`^(${countPattern}(?: (?:extra|additional|more))?) (.+?) (${units})( (?:in )?total)?$`);
const unitAfterIngredient = new RegExp(`^(.+?) (${units})$`);
const levelPattern = /^(no extra|extra|more|light|less|half|regular|normal|standard) (?:the )?/;
const actionPattern = /^(add|remove|omit|skip|without|take out|include|use|put|with|restore|reset|no|set|reduce|increase)\s+/;
const setQuantity = new RegExp(`^(?:set|change|reduce|increase) (?:the )?(.+?) to ${countPattern} (${units})$`);
const swapPattern = /^(?:swap|replace|substitute) (.+?) (for|with) (.+)$/;
const unitName = unit => unit?.replace(/s$/, '');
const amountFor = (quantity, requested) => quantity <= 0 ? 'none' : quantity > 1 ? 'extra' : requested === 'light' ? 'light' : 'regular';

function ingredientRequest(phrase, choicesFor) {
  phrase = phrase.replace(drinkRequestLead, '')
    .replace(/^(reset|restore) (?:the )?(.+?) to (?:the )?(?:default|regular|normal|standard)$/, '$1 $2');
  const setting = setQuantity.exec(phrase);
  if (setting) phrase = `set ${setting[2]} ${setting[3]} of ${setting[1]}`;
  const action = actionPattern.exec(phrase)?.[1];
  if (action && !phrase.startsWith('no extra ')) phrase = phrase.slice(action.length + 1);
  phrase = phrase.replace(/^the /, '');
  const level = levelPattern.exec(phrase)?.[1];
  if (level) phrase = phrase.replace(levelPattern, '');
  let quantity = quantityPattern.exec(phrase);
  if (!quantity?.[3]) {
    const reversed = quantityAfterIngredient.exec(phrase);
    if (reversed) {
      const [, amount, , flavor, unit, total = ''] = reversed;
      quantity = quantityPattern.exec(`${amount} ${unit} of ${flavor}${total}`);
    }
  }
  const count = quantity ? readCount(quantity[1]) : undefined;
  if (quantity && !Number.isSafeInteger(count)) return null;

  const namedUnit = !quantity && (action || level) ? unitAfterIngredient.exec(phrase) : null;
  const alias = quantity?.[4] ?? namedUnit?.[1] ?? phrase;
  const unit = unitName(quantity?.[3] ?? namedUnit?.[2])?.replace('serving', 'portion');
  const choices = choicesFor(alias).filter(ingredient => !unit || (ingredient.unit ?? 'portion') === unit);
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
  const reset = ['restore', 'reset'].includes(action);
  const removeExtra = level === 'no extra' || (isRemoval && level === 'extra');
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
  const baselineKnown = includedQuantity !== null && (knownRecipe || (ingredient.group === 'coldFoams' && includedFoam));
  const previousQuantity = previous.quantity ?? 0;
  let quantity = previousQuantity;
  if (reset) quantity = includedQuantity;
  else if (removeExtra) {
    const extra = baselineKnown ? Math.max(0, quantity - includedQuantity) : previous.estimatedExtra;
    quantity -= Math.min(extra, count ?? extra);
  } else if (isRemoval) quantity = count === undefined ? 0 : Math.max(0, quantity - count);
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
  if (baselineKnown) {
    estimatedExtra = Math.max(0, quantity - includedQuantity);
  } else if (substitute) estimatedExtra = quantity ?? 0;
  else if (absolute) estimatedExtra = 0;
  else if (quantity < previousQuantity) estimatedExtra = Math.max(0, estimatedExtra + quantity - previousQuantity);
  else if (increment) estimatedExtra += Math.min(count ?? 1, quantity - previousQuantity);
  writeIngredient(state, ingredient, quantity, reset || regular || removeExtra ? previous.includedAmount : level || previous.amount, estimatedExtra);
  return true;
}

export function resolveDrinkRecipe(instructions = [], defaults, { productName = '', form, observeFrom = 0, shotBaseline, instructionOrigins } = {}) {
  let state = new Map();
  let composition = {};
  let recognized = false;
  const unresolved = new Set();
  const sourced = Array.isArray(defaults?.ingredients);
  const knownRecipe = sourced ? defaults.status === 'available' : !!defaults;
  const baseline = sourced && knownRecipe ? compositionDefaults(productName, form, defaults) : undefined;
  const includedShots = shotBaseline ?? baseline?.shots ?? defaults?.shots;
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
  function applyIngredientPhrase(phrase) {
    const swap = swapPattern.exec(phrase);
    if (swap) {
      const [, before, relation, after] = swap;
      const reversed = phrase.startsWith('substitute ') && relation === 'for';
      const remove = parseRequest(`remove ${reversed ? after : before}`);
      const replace = parseRequest(reversed ? before : after)
        ?? parseRequest(withoutDrinkTarget(reversed ? before : after));
      if (!remove || !replace) return false;
      const changed = new Map(state);
      if (!applyRequest(changed, remove, knownRecipe) || !applyRequest(changed, { ...replace, substitute: true }, knownRecipe)) return false;
      state = changed;
      return true;
    }
    const request = parseRequest(phrase) ?? parseRequest(withoutDrinkTarget(phrase));
    if (request) return applyRequest(state, request, knownRecipe);
    const removal = /^(?:no|remove|omit|skip|without|take out) (?:the )?(.+)$/.exec(withoutDrinkTarget(phrase));
    const choices = removal ? choicesFor(removal[1]) : [];
    if (choices.length > 1) {
      for (const ingredient of choices) applyRequest(state, { ingredient, action: 'remove' }, knownRecipe);
      return true;
    }
    return false;
  }

  instructions.forEach((instruction, index) => {
    const observing = index >= observeFrom;
    const note = compoundPatterns.reduce((text, pattern) =>
      text.replace(pattern, match => match.replace(/ and /gi, ' & ')), instruction);
    const recordUnresolved = phrase => { if (observing) unresolved.add(phrase); };
    const origin = productsByIdentity.get(instructionOrigins?.[index]?.identity);
    const requestProduct = origin ? { productName: origin.name, form: origin.formCode } : { productName, form, legacy: !productName };
    for (const phrase of drinkRequestPhrases([note], recordUnresolved, requestProduct)) {
      let accepted = applyIngredientPhrase(phrase);
      if (!accepted) {
        const candidate = { ...composition };
        const kind = projectDrinkCompositionRequest(candidate, phrase, includedShots);
        accepted = Boolean(kind && supportsComposition(kind, candidate, baseline, form));
        if (accepted) composition = candidate;
      }
      if (observing) {
        if (accepted) recognized = true;
        else recordUnresolved(phrase);
      }
    }
  });
  return { ingredients: [...state.values()], composition, unresolved: [...unresolved], recognized };
}

export function resolveDrinkIngredients(instructions = [], defaults, context) {
  return resolveDrinkRecipe(instructions, defaults, context).ingredients;
}

function compositionDefaults(productName, form, recipe) {
  const included = group => recipe.ingredients.find(entry => entry.group === group && entry.includedQuantity > 0);
  const milk = included('milk') ?? included('source:creamer');
  const ice = included('ice');
  const foam = included('milkFoam');
  return {
    milkLabel: milk?.label ?? 'Milk',
    milk: milk ? 'regular' : 'none',
    foam: foam?.amount ?? (foam ? 'regular' : 'none'),
    ice: form?.toLowerCase() === 'iced' && !/nitro|frappuccino|blended/i.test(productName) ? ice?.amount ?? 'regular' : 'none',
    shots: included('shots')?.includedQuantity ?? 0,
  };
}

function supportsComposition(kind, candidate, baseline, form) {
  if (!baseline) return true;
  if (kind === 'ice') return baseline.ice !== 'none' || (candidate.ice ?? 'none') === 'none';
  if (kind === 'foam') return form?.toLowerCase() === 'hot' && (candidate.milk ?? baseline.milk) !== 'none'
    || (candidate.foam ?? 'none') === 'none';
  return true;
}

function compositionIngredients(modifiers, defaults) {
  const milk = modifiers.milk ?? defaults.milk;
  const foam = milk === 'none' ? 'none' : modifiers.foam ?? defaults.foam;
  const ice = modifiers.ice ?? defaults.ice;
  const shots = modifiers.shots?.total ?? defaults.shots;
  return [
    { group: 'milk', id: 'milk', label: milk === 'none' ? 'Milk' : modifiers.milkLabel ?? defaults.milkLabel,
      amount: milk, quantity: portions[milk], includedQuantity: portions[defaults.milk], estimatedExtra: 0 },
    { group: 'milkFoam', id: 'milkFoam', label: 'Milk foam', amount: foam, quantity: portions[foam],
      includedQuantity: portions[defaults.foam], estimatedExtra: 0 },
    { group: 'ice', id: 'ice', label: 'Ice', amount: ice, quantity: portions[ice],
      includedQuantity: portions[defaults.ice], estimatedExtra: 0 },
    { group: 'shots', id: 'shots', label: 'Espresso', unit: 'shot', quantity: shots,
      includedQuantity: defaults.shots, estimatedExtra: Math.max(0, shots - defaults.shots) },
  ];
}

export function resolveDrinkModifierChange(previous, current) {
  const before = previous?.instructions ?? [];
  const after = current.instructions ?? [];
  let introduced = 0;
  while (introduced < before.length && after[introduced] === before[introduced]) introduced++;
  if (introduced === after.length) return { status: 'none', changes: [], unresolved: [] };
  const recipe = getMenuRecipe(current.identity, current.size);
  const form = current.identity.split(':').at(-1);
  const productName = current.name ?? '';
  if (recipe?.status !== 'available' || current.identity.endsWith(':Packaged')) {
    const unresolved = [];
    for (const instruction of after.slice(introduced)) {
      const phrases = [...drinkRequestPhrases([instruction], phrase => unresolved.push(phrase), { productName, form })];
      if (phrases.length) unresolved.push(instruction);
    }
    return { status: unresolved.length ? 'unresolved' : 'none', changes: [], unresolved };
  }

  const defaults = compositionDefaults(productName, form, recipe);
  const original = resolveDrinkRecipe(before, recipe, {
    productName, form, observeFrom: before.length,
    instructionOrigins: before.map((_, index) => previous.instructionOrigins?.[index] ?? previous),
  });
  const updated = resolveDrinkRecipe(after, recipe, {
    productName, form, observeFrom: introduced, instructionOrigins: current.instructionOrigins,
  });
  const adjustable = entry => !['milk', 'milkFoam', 'ice', 'shots'].includes(entry.group);
  const oldEntries = [...original.ingredients.filter(adjustable), ...compositionIngredients(original.composition, defaults)];
  const newEntries = [...updated.ingredients.filter(adjustable), ...compositionIngredients(updated.composition, defaults)];
  const oldByKey = new Map(oldEntries.map(entry => [keyFor(entry), entry]));
  const newByKey = new Map(newEntries.map(entry => [keyFor(entry), entry]));
  const changes = [];
  for (const key of new Set([...oldByKey.keys(), ...newByKey.keys()])) {
    const old = oldByKey.get(key);
    const entry = newByKey.get(key) ?? { ...old, quantity: 0, amount: 'none', estimatedExtra: 0 };
    const previousQuantity = old ? old.quantity : 0;
    if (entry.quantity === previousQuantity && entry.estimatedExtra === (old?.estimatedExtra ?? 0)
      && (entry.quantity === 0 || (entry.amount === old?.amount && entry.label === old?.label))) continue;
    const { group, id, label, quantity, unit, amount, includedQuantity, estimatedExtra } = entry;
    changes.push({ group, id, label, quantity, unit, amount, includedQuantity, estimatedExtra, previousQuantity });
  }
  const { unresolved, recognized } = updated;
  if (unresolved.length) return { status: 'unresolved', changes, unresolved };
  return { status: changes.length ? 'applied' : recognized ? 'already-satisfied' : 'none', changes, unresolved };
}
