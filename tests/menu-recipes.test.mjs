import assert from 'node:assert/strict';
import test from 'node:test';
import {readFile} from 'node:fs/promises';
import {buildMenuRecipeSnapshot} from '../scripts/sync-menu-recipes.mjs';
import {getMenuRecipe, menuRecipeSnapshot} from '../src/catalog/menu-recipes.mjs';

const directory = JSON.parse(await readFile(new URL('../src/catalog/data/starbucks-menu-directory.json', import.meta.url)));
const latte = JSON.parse(await readFile(new URL('./fixtures/starbucks/latte.json', import.meta.url)));
const product = latte.products[0];
const identity = `${product.productNumber}:${product.formCode}`;
const capture = {data: latte, status: 200, fetchedAt: '2026-12-07T00:00:00Z',
  url: `https://www.starbucks.com/apiproxy/v1/ordering/${product.productNumber}/${product.formCode.toLowerCase()}`};

test('keeps actual sized recipe rows distinct from options and missing data', () => {
  const snapshot = buildMenuRecipeSnapshot(directory, [capture]);
  const entry = snapshot.products[identity];
  const short = entry.sizes.find(size => size.name === 'Short');
  assert.equal(short.status, 'available');
  assert.equal(short.ingredients.find(i => i.group === 'shots').quantity, 1);
  const foam = short.ingredients.find(i => i.group === 'milkFoam');
  assert.equal(foam.quantity, 1);
  assert.equal(foam.sourceQuantity, 0);
  assert.equal(foam.sizeCode, 'regular');
  assert.equal(short.ingredients.some(i => i.id === 'caramel'), false);
  assert.equal(snapshot.ingredients.some(i => i.id === 'caramel'), true);
  assert.match(entry.source.sha256, /^[a-f0-9]{64}$/);
  assert.equal(Object.values(snapshot.products).find(item => item !== entry).sizes[0].status, 'unavailable');
});

test('covers the current beverage directory and resolves the source default size', () => {
  assert.equal(menuRecipeSnapshot.directoryVersion, directory.version);
  const beverages = directory.products.filter(entry => entry.productType === 'Beverage');
  assert.deepEqual(Object.keys(menuRecipeSnapshot.products).sort(), beverages.map(p => p.identity).sort());
  const entry = menuRecipeSnapshot.products[identity];
  if (entry.defaultSizeCode) assert.equal(getMenuRecipe(identity)?.sizeCode, entry.defaultSizeCode);
  assert.equal(getMenuRecipe(identity, 'invalid size'), undefined);
});

test('records the published Snowy Apple recipe edits with their source evidence', () => {
  const recipe = getMenuRecipe('41392:Iced', 'Grande');
  assert.equal(recipe.status, 'available');
  assert.equal(recipe.derivedFrom.identity, '41060:Iced');
  assert.equal(recipe.derivedFrom.sizeCode, 'Grande');
  assert.match(recipe.derivedFrom.description, /\(-\) No Pomegranate Pearls/);
  assert.equal(recipe.ingredients.some(ingredient => ingredient.productNumber === '40983'), false);
  for (const id of ['salted-caramel', 'caramel-drizzle']) {
    const ingredient = recipe.ingredients.find(item => item.id === id);
    assert.equal(ingredient.includedQuantity, 1);
    assert.equal(ingredient.amount, 'regular');
    assert.equal(ingredient.sourceQuantity, null);
  }
});

test('distinguishes a prepared drink with no default modifiers from a missing recipe', () => {
  const brewed = getMenuRecipe('480:Hot');
  assert.equal(brewed.status, 'available');
  assert.deepEqual(brewed.ingredients, []);
  assert.deepEqual(brewed.baseIngredients, ['BREWED COFFEE.']);
  assert.equal(menuRecipeSnapshot.products['480:Hot'].source.status, 200);

  const missing = structuredClone(capture);
  delete missing.data.products[0].sizes[0].recipe;
  const missingRecipe = buildMenuRecipeSnapshot(directory, [missing]).products[identity].sizes[0];
  assert.equal(missingRecipe.status, 'unavailable');
  assert.equal(missingRecipe.reason, 'missing-default-recipe');
});

test('separately marks packaged drinks and retains public ingredient labels when present', () => {
  const juice = getMenuRecipe('2122701:Packaged');
  assert.equal(juice.status, 'noncustomizable');
  assert.deepEqual(juice.ingredients, []);
  assert.deepEqual(juice.baseIngredients, ['Orange Juice.']);
  assert.deepEqual(getMenuRecipe('34920:Packaged').baseIngredients, []);
});

test('preserves explicit fluid ounces and distinguishes container volume from serving size', () => {
  const traveler = getMenuRecipe('873068655:Hot', 'Traveler');
  assert.equal(traveler.containerOz, 96);
  assert.equal(traveler.containerOzEvidence, 'carrier filled with 96 fl oz');
  assert.equal(traveler.servingOz, 8);
  assert.equal(getMenuRecipe('413:Hot', 'Grande').servingOz, 16);
  assert.equal(getMenuRecipe('413:Hot', 'Grande').containerOz, undefined);

  const countOnly = structuredClone(capture);
  countOnly.data.products[0].sizes[0].nutrition = {servingSize: {displayValue: '24 ct'}};
  const size = buildMenuRecipeSnapshot(directory, [countOnly]).products[identity].sizes[0];
  assert.equal(size.servingOz, undefined);
});
