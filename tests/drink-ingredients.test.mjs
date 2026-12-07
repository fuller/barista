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
