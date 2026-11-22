import assert from 'node:assert/strict';
import test from 'node:test';
import { drinkGeometry } from '../src/ui/drink-geometry.mjs';
import { drinkVisual } from '../src/ui/drink-visual.mjs';

const visual = (name, form = 'Hot', instructions = [], productType = 'Beverage') =>
  drinkVisual({ identity: `1:${form}`, name, instructions }, { formCode: form, productType });

test('uses each family and temperature capacity to position the stable ingredient bands', () => {
  const cases = [
    ['Espresso', 'Hot', 'espresso', 40, 35], ['Brewed Coffee', 'Hot', 'coffee', 72, 72],
    ['Cappuccino', 'Hot', 'cappuccino', 82, 72], ['Flat White', 'Hot', 'flat-white', 82, 72],
    ['Caffè Latte', 'Hot', 'latte', 82, 72], ['Caffè Latte', 'Iced', 'latte', 72, 85],
    ['Cold Brew', 'Iced', 'cold-brew', 72, 85], ['Americano', 'Hot', 'americano', 84, 72],
    ['Matcha Latte', 'Iced', 'matcha', 84, 85], ['Chai Latte', 'Hot', 'chai', 84, 72],
    ['Hot Chocolate', 'Hot', 'chocolate', 108, 72], ['Earl Grey Tea', 'Hot', 'tea', 72, 72],
    ['London Fog Tea Latte', 'Hot', 'tea', 84, 72], ['Frappuccino', 'Blended', 'blended', 72, 85],
    ['Mystery Beverage', 'Hot', 'beverage', 84, 72],
    ['Coffee Cake', 'Single', 'food', 84, 72, 'Food'],
    ['Pike Place Roast', 'Whole-Bean', 'packaged-coffee', 84, 72, 'Coffee'],
  ];
  for (const [name, form, family, capacity, span, productType] of cases) {
    const drink = visual(name, form, [], productType);
    const geometry = drinkGeometry(drink);
    assert.equal(drink.family, family, name);
    assert.equal(drink.capacity, capacity, name);
    assert.equal(geometry.liquidScale, span / capacity, name);
    assert.deepEqual(geometry.parts.filter(part => part.height > 0).map(part => part.kind),
      drink.layers.map(layer => layer.kind), name);
    assert.equal(geometry.parts[0].bottom, 114, name);
  }
});

test('maps ice levels to cube counts only where the renderer displays ice', () => {
  for (const [amount, count] of [['no', 0], ['light', 1], ['regular', 3], ['extra', 5]]) {
    const instructions = [`${amount} ice`];
    assert.equal(drinkGeometry(visual('Caffè Latte', 'Iced', instructions)).iceCount, count);
    assert.equal(drinkGeometry(visual('Caffè Latte', 'Hot', instructions)).iceCount, 0);
    assert.equal(drinkGeometry(visual('Frappuccino', 'Iced', instructions)).iceCount, 0);
  }
  assert.equal(drinkGeometry(visual('Nitro Cold Brew', 'Iced')).iceCount, 0);
});
