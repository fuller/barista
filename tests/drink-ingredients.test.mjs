import test from 'node:test';
import assert from 'node:assert/strict';
import { resolveDrinkIngredients } from '../src/domain/drink-ingredients.mjs';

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
