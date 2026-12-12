import test from 'node:test';
import assert from 'node:assert/strict';
import * as drinkIngredients from '../src/domain/drink-ingredients.mjs';
import { drinkComposition } from '../src/ui/drink-composition.mjs';

const { resolveDrinkIngredients } = drinkIngredients;
const macchiato = { id: 'item-1', identity: '413:Hot', name: 'Caramel Macchiato', size: 'Grande', instructions: [] };
const matcha = { id: 'item-2', identity: '468:Hot', name: 'Matcha Latte', size: 'Grande', instructions: [] };
const withInstruction = (item, instruction) => ({ ...item, instructions: [...item.instructions, instruction] });

test('bounded quantity grammar respects flavor, unit, operation, and recipe independently per line', () => {
  const defaults = { status: 'available', ingredients: [
    { group: 'inclusions', id: 'matcha', label: 'Matcha Powder', unit: 'scoop', quantity: 3, includedQuantity: 3 },
  ] };
  for (const instruction of ['add two matcha powder scoops', 'add two scoops of matcha powder']) {
    const state = resolveDrinkIngredients([instruction, 'remove one matcha powder scoop'], defaults);
    assert.equal(state[0].quantity, 4, instruction);
    assert.equal(state[0].estimatedExtra, 1, instruction);
  }
  for (const instruction of ['two stevia packets', 'two packets of stevia']) {
    const state = resolveDrinkIngredients([instruction]);
    assert.equal(state.find(entry => entry.id === 'stevia')?.quantity, 2, instruction);
  }
  for (const instruction of ['two matcha powder pumps', "don't add two matcha powder scoops", 'extra matcha or vanilla']) {
    assert.deepEqual(resolveDrinkIngredients([instruction], defaults).map(entry => entry.quantity), [3], instruction);
  }
  const swapped = resolveDrinkIngredients(['swap matcha powder for two vanilla bean powder scoops'], defaults);
  assert.deepEqual(swapped.map(entry => [entry.id, entry.quantity]), [['matcha', 0], ['vanilla-bean', 2]]);
});

test('modifier outcomes distinguish applied, already satisfied, and unresolved on two prepared drinks', () => {
  for (const [item, ingredient, unit, change] of [
    [macchiato, 'vanilla', 'pump', 'add two extra vanilla pumps'],
    [matcha, 'matcha powder', 'scoop', 'add two matcha powder scoops'],
  ]) {
    const changed = withInstruction(item, change);
    const applied = drinkIngredients.resolveDrinkModifierChange(item, changed);
    assert.equal(applied.status, 'applied');
    assert.deepEqual(applied.changes.map(entry => [entry.unit, entry.previousQuantity, entry.quantity, entry.includedQuantity, entry.estimatedExtra]), [[unit, 3, 5, 3, 2]]);
    const removed = withInstruction(changed, `no ${ingredient}`);
    const removal = drinkIngredients.resolveDrinkModifierChange(changed, removed);
    assert.equal(removal.status, 'applied');
    assert.deepEqual(removal.changes.map(entry => [entry.previousQuantity, entry.quantity, entry.estimatedExtra]), [[5, 0, 0]]);
    assert.equal(drinkIngredients.resolveDrinkModifierChange(removed, withInstruction(removed, `no ${ingredient}`)).status, 'already-satisfied');
    assert.equal(drinkIngredients.resolveDrinkModifierChange(removed, withInstruction(removed, `remove the extra ${ingredient}`)).status, 'already-satisfied');
    assert.deepEqual(drinkIngredients.resolveDrinkModifierChange(item, withInstruction(item, `don't ${change}`)).changes, []);
    const mixed = drinkIngredients.resolveDrinkModifierChange(item, withInstruction(item, `${change} and add magic sprinkles`));
    assert.equal(mixed.status, 'unresolved');
    assert.match(mixed.unresolved.join(' '), /magic sprinkles/);
    assert.equal(mixed.changes[0]?.quantity, 5);
  }
  const alreadyThree = withInstruction(macchiato, 'make that three pumps of vanilla syrup');
  assert.equal(drinkIngredients.resolveDrinkModifierChange(macchiato, alreadyThree).status, 'already-satisfied');
});

test('modifier feedback handles milk and avoids claiming unsupported or packaged changes', () => {
  const milk = withInstruction(macchiato, 'make it oat milk');
  assert.equal(drinkComposition(milk).layers.find(layer => layer.kind === 'milk')?.label, 'Oatmilk');
  assert.equal(drinkIngredients.resolveDrinkModifierChange(macchiato, milk).status, 'applied');
  assert.equal(drinkIngredients.resolveDrinkModifierChange(milk, withInstruction(milk, 'use oat milk')).status, 'already-satisfied');
  assert.equal(drinkIngredients.resolveDrinkModifierChange(macchiato, withInstruction(macchiato, 'extra ice')).status, 'unresolved');
  const juice = { id: 'item-3', identity: '34920:Packaged', size: null, instructions: [] };
  const outcome = drinkIngredients.resolveDrinkModifierChange(juice, withInstruction(juice, 'add vanilla syrup'));
  assert.equal(outcome.status, 'unresolved');
  assert.deepEqual(outcome.changes, []);
  const unavailable = { ...macchiato, size: 'Unknown' };
  assert.equal(drinkIngredients.resolveDrinkModifierChange(unavailable, withInstruction(unavailable, 'no vanilla syrup')).status, 'unresolved');
});

test('short vanilla cold foam is accepted only when the selected recipe disambiguates it', () => {
  const instruction = 'add extra vanilla cold foam';
  const ambiguous = drinkIngredients.resolveDrinkModifierChange(macchiato, withInstruction(macchiato, instruction));
  assert.equal(ambiguous.status, 'unresolved');
  assert.deepEqual(ambiguous.changes, []);
  const pecan = { id: 'item-4', identity: '40869:Iced', name: 'Iced Pecan Crunch Latte', size: 'Grande', instructions: [] };
  const selected = drinkIngredients.resolveDrinkModifierChange(pecan, withInstruction(pecan, instruction));
  assert.equal(selected.status, 'applied');
  assert.deepEqual(selected.changes.map(entry => [entry.id, entry.previousQuantity, entry.quantity]), [['vanilla-sweet-cream', 1, 2]]);
});

test('a scoped negated list suppresses every ingredient it names', () => {
  for (const instruction of [
    'please no caramel syrup and cinnamon powder',
    'a latte with no caramel syrup or cinnamon powder',
    'a latte without caramel syrup or cinnamon powder',
  ]) {
    const state = resolveDrinkIngredients(['add cinnamon powder', instruction]);
    assert.equal(state.find(entry => entry.id === 'cinnamon').quantity, 0, instruction);
  }
});

test('an absolute correction changes the requested quantity without adding to it', () => {
  for (const instruction of ['set caramel syrup to two pumps', 'reduce caramel syrup to two pumps', 'make it two pumps of caramel syrup']) {
    const state = resolveDrinkIngredients(['four pumps of caramel syrup', instruction]);
    assert.equal(state.find(entry => entry.id === 'caramel').quantity, 2, instruction);
  }
});

test('a product with named included foam restores that foam after a replacement', () => {
  const productName = 'Chocolate Cream Cold Brew with Chocolate Cream Cold Foam';
  const state = resolveDrinkIngredients(['add vanilla sweet cream cold foam', 'reset cold foam to default'], undefined, { productName });
  assert.deepEqual(state.map(({id, quantity, includedQuantity}) => ({id, quantity, includedQuantity})), [
    {id:'chocolate',quantity:1,includedQuantity:1},
    {id:'vanilla-sweet-cream',quantity:0,includedQuantity:0},
  ]);
});

test('unsupported quantities and ambiguous bare flavor names do not create ingredients', () => {
  const state = resolveDrinkIngredients(['mocha', 'caramel', '99999999999999999998 pumps of vanilla syrup', 'three packets of mocha sauce']);
  assert.deepEqual(state, []);
});

test('removing part of an additive request reduces its estimate when the base recipe is unavailable', () => {
  const state = resolveDrinkIngredients([
    'four pumps of caramel syrup',
    'add two pumps of caramel syrup',
    'remove one extra pump of caramel syrup',
  ]);
  assert.equal(state.find(entry => entry.id === 'caramel').estimatedExtra, 1);
});

test('restores recipe ingredients when the instruction names the drink', () => {
  const defaults = {
    syrups: [{ id: 'vanilla', quantity: 3 }],
    toppings: [{ id: 'caramel-drizzle', amount: 'regular' }],
  };
  const state = resolveDrinkIngredients([
    'no vanilla syrup',
    'no caramel drizzle',
    'restore vanilla syrup to default on the macchiato',
    'reset the caramel drizzle to regular on the macchiato',
  ], defaults);
  assert.deepEqual(state.map(({ id, quantity, estimatedExtra }) => ({ id, quantity, estimatedExtra })), [
    { id: 'vanilla', quantity: 3, estimatedExtra: 0 },
    { id: 'caramel-drizzle', quantity: 1, estimatedExtra: 0 },
  ]);
});

test('source ingredients resolve by request and only quantity above the included count is charged', () => {
  const defaults = { status: 'available', ingredients: [
    { group: 'syrups', id: 'pecan', label: 'Pecan Syrup', unit: 'pump', quantity: 4, includedQuantity: 4 },
    { group: 'toppings', id: 'pecan-crunch', label: 'Pecan Crunch Topping', quantity: 1, includedQuantity: 1 },
  ] };
  const state = resolveDrinkIngredients(['3 pumps of pecan syrup', 'add 2 pumps of pecan syrup', 'no pecan crunch topping'], defaults);
  assert.deepEqual(state.map(({ id, quantity, includedQuantity, estimatedExtra }) => ({ id, quantity, includedQuantity, estimatedExtra })), [
    { id: 'pecan', quantity: 5, includedQuantity: 4, estimatedExtra: 1 },
    { id: 'pecan-crunch', quantity: 0, includedQuantity: 1, estimatedExtra: 0 },
  ]);
});

test('a source recipe with unknown quantity avoids an absolute additional charge', () => {
  const defaults = { status: 'available', ingredients: [
    { group: 'sauces', id: 'chocolate-chai', label: 'Chocolate Chai Sauce', quantity: null, includedQuantity: null },
  ] };
  const state = resolveDrinkIngredients(['3 portions of chocolate chai sauce'], defaults);
  assert.equal(state[0].quantity, 3);
  assert.equal(state[0].includedQuantity, null);
  assert.equal(state[0].estimatedExtra, 0);
});

test('an unavailable source recipe avoids inferring named foam as an included ingredient', () => {
  const state = resolveDrinkIngredients([], { status: 'unavailable', ingredients: [] }, { productName: 'Chocolate Cream Cold Brew with Chocolate Cream Cold Foam' });
  assert.deepEqual(state, []);
});

test('spoken conjunctions inside a source ingredient name do not split the ingredient', () => {
  const defaults = { status: 'available', ingredients: [
    { group: 'toppings', id: 'red-green', label: 'Red & Green Sprinkle Topping', quantity: 1, includedQuantity: 1 },
    { group: 'toppings', id: 'whipped-cream', label: 'Whipped Cream', quantity: 1, includedQuantity: 1 },
  ] };
  const state = resolveDrinkIngredients(['no red and green sprinkle topping and no whip'], defaults);
  assert.ok(state.every(entry => entry.quantity === 0));
});

test('removing the extra named portion retains the included topping and foam', () => {
  const defaults = { status: 'available', ingredients: [
    { group: 'toppings', id: 'caramel-drizzle', label: 'Caramel Drizzle', amount: 'regular', quantity: 1, includedQuantity: 1 },
    { group: 'coldFoams', id: 'salted-caramel', label: 'Salted Caramel Cream Cold Foam', amount: 'regular', quantity: 1, includedQuantity: 1 },
  ] };
  const state = resolveDrinkIngredients([
    'extra caramel drizzle and extra salted caramel cream cold foam',
    'remove extra caramel drizzle and remove the extra salted caramel cream cold foam',
  ], defaults);
  assert.deepEqual(state.map(({ quantity, estimatedExtra }) => [quantity, estimatedExtra]), [[1, 0], [1, 0]]);
  assert.equal(resolveDrinkIngredients(['remove caramel drizzle'], defaults)[0].quantity, 0);
});

test('seasonal cream cold foam can be ordered and removed under its shorter name', () => {
  const foam = resolveDrinkIngredients(['add sugar cookie cold foam']).find(entry => entry.group === 'coldFoams');
  assert.match(foam?.label, /sugar cookie cream cold foam/i);
  assert.equal(foam.estimatedExtra, 1);
  const defaults = { status: 'available', ingredients: [{ ...foam, includedQuantity: 1 }] };
  const removed = resolveDrinkIngredients(['no sugar cookie cold foam'], defaults);
  assert.equal(removed[0].quantity, 0);
});
