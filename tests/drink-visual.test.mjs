import assert from 'node:assert/strict';
import test from 'node:test';
import { drinkVisual } from '../src/ui/drink-visual.mjs';

const menu = (name, formCode, knownProductId, productType = 'Beverage') => ({
  item: { identity: `123:${formCode}`, name, size: 'grande', instructions: [] },
  product: { name, formCode, knownProductId, productType },
});

test('cappuccino has a visibly thicker foam cap than latte', () => {
  const latte = menu('Caffè Latte', 'Hot', 'latte');
  const cappuccino = menu('Cappuccino', 'Hot', 'cappuccino');
  const a = drinkVisual(latte.item, latte.product);
  const b = drinkVisual(cappuccino.item, cappuccino.product);
  assert.equal(a.family, 'latte');
  assert.equal(b.family, 'cappuccino');
  assert.deepEqual(a.layers.map(layer => layer.label), ['Espresso', 'Milk', 'Foam']);
  assert.ok(b.layers.at(-1).height > a.layers.at(-1).height);
});

test('iced menu visuals use identity temperature and project requests', () => {
  const { item } = menu('Iced Caffè Latte', 'Iced');
  const visual = drinkVisual({ ...item, instructions: ['no milk', 'extra ice'] });
  assert.equal(visual.iced, true);
  assert.equal(visual.family, 'latte');
  assert.deepEqual(visual.layers.map(layer => layer.label), ['Espresso']);
  assert.equal(visual.ice, 'extra');
});

test('structured modifiers remove absent ingredients and show actual cold foam and whip', () => {
  const visual = drinkVisual({
    productId: 'latte', temperature: 'iced', shots: 0, milk: 'none', milkAmount: 'none',
    milkFoam: 'extra', ice: 'none', instructions: ['extra shot, extra milk, extra ice'], coldFoam: { id: 'vanilla', amount: 'extra' },
    toppings: [{ id: 'whipped-cream', amount: 'regular' }],
  });
  assert.deepEqual(visual.layers.map(layer => layer.label), ['Cold foam']);
  assert.equal(visual.ice, 'none');
  assert.equal(visual.whip, true);
});

test('unrecognized items avoid coffee layers, and known beverages get distinct treatments', () => {
  for (const [name, family] of [
    ['Vanilla Sweet Cream Cold Brew', 'cold-brew'], ['Caffè Americano', 'americano'],
    ['Matcha Latte', 'matcha'], ['Earl Grey Tea', 'tea'], ['Hot Chocolate', 'chocolate'],
    ['Mocha Frappuccino®', 'blended'], ['Mystery Beverage', 'beverage'],
  ]) {
    const { item, product } = menu(name, 'Hot');
    assert.equal(drinkVisual(item, product).family, family);
  }
  const food = menu('Coffee Cake', 'Single', undefined, 'Food');
  assert.deepEqual(drinkVisual(food.item, food.product).layers, []);
  assert.equal(drinkVisual(food.item, food.product).family, 'food');
});

test('more shots or milk increase the corresponding illustrated layer within bounds', () => {
  const base = {
    productId: 'latte', temperature: 'hot', shots: 1, milk: '2%',
    milkAmount: 'regular', milkFoam: 'regular', ice: 'none', size: 'grande',
  };
  const height = (changes, kind) => drinkVisual({ ...base, ...changes }).layers.find(layer => layer.kind === kind).height;
  assert.ok(height({ shots: 2 }, 'espresso') > height({}, 'espresso'));
  assert.equal(height({ shots: 100 }, 'espresso'), height({ shots: 5 }, 'espresso'));
  assert.ok(height({ milkAmount: 'extra' }, 'milk') > height({}, 'milk'));
});

test('menu tea lattes and mocha blended drinks avoid an espresso band', () => {
  for (const name of ['London Fog Latte', 'Iced Royal English Breakfast Tea Latte']) {
    const { item, product } = menu(name, name.startsWith('Iced') ? 'Iced' : 'Hot');
    const visual = drinkVisual(item, product);
    assert.equal(visual.family, 'tea');
    assert.deepEqual(visual.layers.map(layer => layer.kind), ['tea', 'milk']);
  }
  const { item, product } = menu('Mocha Frappuccino® Blended Beverage', 'Iced', 'mocha-frappuccino');
  assert.deepEqual(drinkVisual(item, product).layers.map(layer => layer.kind), ['blended']);
});

test('Nitro stays ice-free, brewed coffee shows coffee, and packaged beans show no liquid', () => {
  const nitro = menu('Nitro Cold Brew', 'Iced');
  const nitroVisual = drinkVisual(nitro.item, nitro.product);
  assert.equal(nitroVisual.family, 'cold-brew');
  assert.equal(nitroVisual.iced, true);
  assert.equal(nitroVisual.ice, 'none');

  const brew = menu('Medium Roast - Pike Place® Roast', 'Hot');
  const brewedVisual = drinkVisual(brew.item, brew.product);
  assert.equal(brewedVisual.family, 'coffee');
  assert.deepEqual(brewedVisual.layers.map(layer => layer.kind), ['coffee']);

  const beans = menu('Pike Place® Roast', 'Whole-Bean', undefined, 'Coffee');
  const beanVisual = drinkVisual(beans.item, beans.product);
  assert.equal(beanVisual.family, 'packaged-coffee');
  assert.deepEqual(beanVisual.layers, []);
});
