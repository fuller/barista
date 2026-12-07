import assert from 'node:assert/strict';
import test from 'node:test';
import { drinkComposition } from '../src/ui/drink-composition.mjs';

function menu(name, form = 'Hot', overrides = {}, product = {}) {
  return drinkComposition({ identity: `123:${form}`, name, size: 'grande', instructions: [], ...overrides }, product);
}

const amount = (visual, kind) => visual.layers.find(layer => layer.kind === kind)?.volumeMl ?? 0;
const kinds = visual => visual.layers.map(layer => layer.kind);

test('menu size determines cup volume and sourced default shot count', () => {
  const hot = menu('Caffè Latte', 'Hot', { size: 'Venti' });
  const iced = menu('Iced Caffè Latte', 'Iced', { size: 'Venti' });
  assert.equal(hot.capacityOz, 20);
  assert.equal(iced.capacityOz, 24);
  assert.equal(iced.capacityMl, 24 * 29.5735295625);
  assert.equal(hot.shots, 2);
  assert.equal(iced.shots, 3);
  assert.equal(menu('Iced Flat White', 'Iced', { size: 'Venti' }).shots, 4);
  assert.equal(menu('Caffè Latte', 'Hot', { size: 'Tall' }).shots, 1);
  assert.equal(menu('Cold Brew', 'Iced', { size: 'Trenta' }).capacityOz, 30);
});

test('cappuccino has a thicker foam cap and less milk than a latte', () => {
  const latte = menu('Caffè Latte');
  const cappuccino = menu('Cappuccino');
  assert.deepEqual(kinds(latte), ['espresso', 'milk', 'foam']);
  assert.deepEqual(kinds(cappuccino), ['espresso', 'milk', 'foam']);
  assert.ok(amount(cappuccino, 'foam') > 2 * amount(latte, 'foam'));
  assert.ok(amount(cappuccino, 'milk') < amount(latte, 'milk'));
});

test('half milk and no foam reduce fill independently', () => {
  const baseline = menu('Caffè Latte');
  const half = menu('Caffè Latte', 'Hot', { instructions: ['half milk'] });
  const noFoam = menu('Caffè Latte', 'Hot', { instructions: ['no foam'] });
  assert.equal(amount(half, 'milk'), amount(baseline, 'milk') * .5);
  assert.equal(amount(half, 'espresso'), amount(baseline, 'espresso'));
  assert.ok(half.fillFraction < baseline.fillFraction);
  assert.equal(amount(noFoam, 'foam'), 0);
  assert.equal(amount(noFoam, 'milk'), amount(baseline, 'milk'));
});

test('plain Cold Brew contains coffee and ice, Nitro skips ice, and cold foam is explicit', () => {
  const plain = menu('Cold Brew', 'Iced');
  assert.deepEqual(kinds(plain), ['coffee']);
  assert.ok(plain.iceVolumeMl > 0);
  assert.equal(menu('Nitro Cold Brew', 'Iced', { instructions: ['extra ice'] }).iceVolumeMl, 0);
  assert.deepEqual(kinds(menu('Cold Brew with Vanilla Cold Foam', 'Iced')), ['coffee', 'coldFoam']);
  assert.deepEqual(kinds(menu('Cold Brew', 'Iced', { instructions: ['add extra cold foam'] })), ['coffee', 'coldFoam']);
  assert.deepEqual(kinds(menu('Cold Brew with Vanilla Cold Foam', 'Iced', { instructions: ['no cold foam'] })), ['coffee']);
});

test('preserves food and packaged fallbacks and omits synthetic espresso', () => {
  assert.equal(menu('Coffee Cake', 'Single', {}, { productType: 'Food' }).supported, false);
  assert.equal(menu('Espresso Roast', 'Whole-Bean', {}, { productType: 'Coffee' }).supported, false);
  assert.equal(menu('Bottled Milk', 'Packaged', {}, { productType: 'Beverage' }).supported, false);
  assert.deepEqual(kinds(menu('Dark Roast')), ['coffee']);
  assert.deepEqual(kinds(menu('Iced Black Tea', 'Iced')), ['tea']);
  assert.deepEqual(kinds(menu('Iced London Fog Latte', 'Iced')), ['tea', 'milk']);
});

test('structured values win, and the cup override leaves the ordered portion intact', () => {
  const drink = {
    productId: 'latte', temperature: 'iced', size: 'grande', cupSize: 'venti',
    shots: 0, milk: 'none', milkFoam: 'extra', ice: 'none',
    coldFoam: { id: 'vanilla', amount: 'light' },
    instructions: ['extra shots, extra milk, extra ice'],
  };
  const visual = drinkComposition(drink);
  assert.deepEqual(kinds(visual), ['coldFoam']);
  assert.equal(visual.capacityOz, 24);
  assert.equal(visual.iceVolumeMl, 0);
  assert.equal(amount(visual, 'coldFoam'), amount(drinkComposition({ ...drink, cupSize: 'standard' }), 'coldFoam'));
});

test('corrections replace requests and extra shots stay bounded', () => {
  const base = menu('Caffè Latte');
  const corrected = menu('Caffè Latte', 'Hot', { instructions: ['extra shot', 'no foam', 'half milk', 'no extra shot', 'regular foam', 'normal milk'] });
  assert.deepEqual(corrected, base);
  assert.ok(amount(menu('Caffè Latte', 'Hot', { instructions: ['extra shot'] }), 'espresso') > amount(base, 'espresso'));
  const excessive = menu('Caffè Latte', 'Hot', { size: 'Short', instructions: ['999999 extra shots', 'extra foam', 'extra milk'] });
  assert.ok(excessive.fillFraction <= 1);
  assert.ok(excessive.shots < 999999);
});

test('modifier and size combinations fit their cup with finite, unique layers', () => {
  for (const name of ['Caffè Latte', 'Cappuccino', 'Cold Brew', 'Iced Chai Latte', 'Caffè Americano', 'Nitro Cold Brew']) {
    for (const size of ['short', 'tall', 'grande', 'venti', 'trenta']) {
      for (const modifier of ['no', 'light', 'regular', 'extra']) {
        const visual = menu(name, name === 'Cappuccino' || size === 'short' ? 'Hot' : 'Iced', {
          size, instructions: [`${modifier} ice, ${modifier} milk, ${modifier} foam, ${modifier} cold foam, 100 shots`],
        });
        assert.equal(new Set(kinds(visual)).size, visual.layers.length);
        for (const layer of visual.layers) {
          assert.ok(Number.isFinite(layer.volumeMl) && layer.volumeMl > 0);
        }
        const total = visual.iceVolumeMl + visual.layers.reduce((sum, layer) => sum + layer.volumeMl, 0);
        assert.ok(total <= visual.capacityMl + 1e-10);
        assert.ok(Math.abs(total / visual.capacityMl - visual.fillFraction) < 1e-10);
      }
    }
  }
});

test('explicit milk requests add milk to cold brew and respect corrections', () => {
  const coldBrew = instructions => menu('Cold Brew', 'Iced', { instructions });
  for (const request of ['with oat milk', 'Cold Brew with almondmilk', 'add soy milk', 'with milk', 'regular coconut milk']) {
    assert.deepEqual(kinds(coldBrew([request])), ['coffee', 'milk'], request);
  }
  for (const request of ['don’t add oat milk', 'no oat milk', 'notes: oat milk', '"with oat milk"', 'if I say with oat milk', 'oat milk is nice']) {
    assert.deepEqual(kinds(coldBrew([request])), ['coffee'], request);
  }
  assert.deepEqual(kinds(coldBrew(['with oat milk', 'no milk'])), ['coffee']);
  assert.equal(amount(coldBrew(['with oat milk', 'light oat milk']), 'milk'), amount(coldBrew(['with oat milk']), 'milk') * .5);
  const latte = instructions => menu('Caffè Latte', 'Hot', { instructions });
  assert.equal(amount(latte(['with oat milk']), 'milk'), amount(latte([]), 'milk'));
  assert.equal(amount(latte(['half as much milk']), 'milk'), amount(latte([]), 'milk') * .5);
  assert.deepEqual(latte(['milk foam']), latte([]));
});

test('incidental cold foam language in descriptions cannot add an ingredient', () => {
  assert.deepEqual(kinds(menu('Cold Brew', 'Iced', {}, { description: 'Served without cold foam.' })), ['coffee']);
  assert.deepEqual(kinds(menu('Cold Brew', 'Iced', {}, { description: 'Try it with cold foam for an extra treat.' })), ['coffee']);
});

test('sweet cream cold brew has a cream layer and cold foam variants have only a foam cap', () => {
  const sweetCream = menu('Vanilla Sweet Cream Cold Brew', 'Iced', { instructions: ['Vanilla Sweet Cream Cold Brew'] });
  assert.deepEqual(kinds(sweetCream), ['coffee', 'milk']);
  assert.equal(sweetCream.layers.at(-1).label, 'Sweet cream');
  assert.ok(amount(sweetCream, 'milk') < amount(sweetCream, 'coffee') * .25);
  assert.deepEqual(kinds(menu('Vanilla Sweet Cream Cold Brew', 'Iced', { instructions: ['no milk'] })), ['coffee']);
  assert.deepEqual(kinds(menu('Cold Brew with Nondairy Vanilla Sweet Cream Cold Foam', 'Iced')), ['coffee', 'coldFoam']);
  assert.deepEqual(kinds(menu('Cold Brew', 'Iced')), ['coffee']);
});

test('halve milk wording preserves ownership, corrections and negation',()=>{
 const latte=instructions=>menu('Caffè Latte','Hot',{instructions});
 const baseline=amount(latte([]),'milk');
 for(const text of ['halve the milk','halve the oat milk','one latte, halve the milk'])assert.equal(amount(latte([text]),'milk'),baseline*.5);
 for(const text of ["don't halve the milk",'if I say halve the milk','"halve the milk"'])assert.equal(amount(latte([text]),'milk'),baseline);
});

test('Caramel Snowy Apple Drink shows apple base and a removable caramel accent', () => {
  const product = { identity: '41392:Iced', name: 'Caramel Snowy Apple Drink', productType: 'Beverage', formCode: 'Iced' };
  const baseline = menu(product.name, 'Iced', { identity: product.identity, size: null }, product);
  assert.ok(baseline.supported);
  assert.equal(baseline.capacityOz, 16);
  assert.match(baseline.layers[0].label, /apple.*base/i);
  assert.ok(baseline.iceVolumeMl > 0);
  assert.ok(baseline.accents.some(ingredient => ingredient.id === 'caramel-drizzle'));
  const removed = menu(product.name, 'Iced', { instructions: ['no caramel', 'no ice'] }, product);
  assert.equal(removed.iceVolumeMl, 0);
  assert.ok(!removed.accents.some(ingredient => ingredient.id === 'caramel-drizzle'));
  assert.match(removed.layers[0].label, /apple.*base/i);
});

test('captured mocha recipes expose their sauce and whip and respect removals', () => {
  for (const [identity, name, form, shots] of [
    ['408:Hot', 'Caffè Mocha', 'Hot', 2],
    ['426:Iced', 'Mocha Frappuccino® Blended Beverage', 'Iced', 0],
  ]) {
    const prepared = instructions => menu(name, form, { identity, instructions });
    const baseline = prepared([]);
    assert.equal(baseline.shots, shots);
    assert.equal(baseline.whip, true);
    assert.ok(baseline.accents.some(ingredient => ingredient.id === 'mocha'));
    const removed = prepared(['no mocha sauce', 'no whip']);
    assert.equal(removed.shots, shots);
    assert.equal(removed.whip, false);
    assert.ok(!removed.accents.some(ingredient => ingredient.id === 'mocha'));
    assert.notEqual(removed.layers.find(layer => layer.kind === 'chocolate' || layer.kind === 'blended').color,
      baseline.layers.find(layer => layer.kind === 'chocolate' || layer.kind === 'blended').color);
  }
});

test('strawberry refresher shows its colored base and removable captured fruit inclusion', () => {
  const refresher = instructions => menu('Strawberry Açaí Refresher', 'Iced', { identity: '2121342:Iced', instructions });
  assert.deepEqual(kinds(refresher([])), ['refreshment']);
  assert.ok(refresher([]).accents.some(ingredient => ingredient.group === 'inclusions' && ingredient.id === 'strawberry'));
  assert.deepEqual(refresher(['no strawberry inclusions']).accents, []);
});

test('known caramel flavor, requested syrup and named cold foam remain separate', () => {
  const caramel = menu('Iced Caramel Macchiato', 'Iced', { instructions: ['2 pumps of vanilla syrup'] });
  assert.ok(caramel.accents.some(ingredient => ingredient.label === 'Caramel'));
  assert.ok(caramel.accents.some(ingredient => ingredient.id === 'vanilla' && ingredient.quantity === 2));
  const foam = menu('Vanilla Sweet Cream Cold Foam Cold Brew', 'Iced');
  assert.equal(foam.layers.at(-1).label, 'Vanilla sweet cream cold foam');
});

test('the exact source size supplies milk, flavors, and removable toppings in the cup', () => {
  const macchiato = (size, instructions = []) => menu('Caramel Macchiato', 'Hot', { identity: '413:Hot', size, instructions });
  const grande = macchiato('Grande');
  assert.equal(grande.layers.find(layer => layer.kind === 'milk')?.label, '2% Milk');
  assert.equal(grande.accents.find(ingredient => ingredient.id === 'vanilla')?.quantity, 3);
  assert.equal(macchiato('Tall').accents.find(ingredient => ingredient.id === 'vanilla')?.quantity, 2);
  assert.ok(grande.accents.some(ingredient => ingredient.id === 'caramel-drizzle'));
  assert.ok(!macchiato('Grande', ['no caramel drizzle']).accents.some(ingredient => ingredient.id === 'caramel-drizzle'));
});

test('captured specialty defaults show recipe-only foam, toppings and base ingredients', () => {
  const tiramisu = instructions => menu('Tiramisu Velvet Latte', 'Hot', { identity: '2121215:Hot', instructions });
  const original = tiramisu([]);
  assert.equal(original.layers.find(layer => layer.kind === 'coldFoam')?.label, 'Velvet Mascarpone Cold Foam');
  assert.ok(original.accents.some(ingredient => ingredient.label === 'Cocoa Cookie Dusting'));
  const edited = tiramisu(['no velvet mascarpone cold foam or cocoa cookie dusting']);
  assert.ok(!edited.layers.some(layer => layer.kind === 'coldFoam'));
  assert.ok(!edited.accents.some(ingredient => ingredient.label === 'Cocoa Cookie Dusting'));

  const mocha = menu('Mocha Frappuccino® Blended Beverage', 'Iced', { identity: '426:Iced' });
  assert.ok(mocha.baseIngredients.includes('Whole Milk'));
  assert.ok(mocha.baseIngredients.includes('Frappuccino Roast'));
  const strawberry = menu('Strawberry Açaí Refresher', 'Iced', { identity: '2121342:Iced' });
  assert.ok(strawberry.baseIngredients.includes('Green Coffee Extract Blend'));
});

test('ingredient statements show fixed bases without restoring removed customizations', () => {
  const frappuccino = menu('Mocha Frappuccino® Blended Beverage', 'Iced', { identity: '426:Iced', instructions: ['no whip', 'no mocha sauce'] });
  assert.ok(frappuccino.baseIngredients.some(label => /coffee frappuccino syrup/i.test(label)));
  assert.ok(!frappuccino.baseIngredients.some(label => /whip|mocha sauce/i.test(label)));

  const protein = instructions => menu('Iced Vanilla Protein Latte', 'Iced', { identity: '28498:Iced', instructions });
  assert.ok(protein([]).baseIngredients.some(label => /protein powder/i.test(label)));
  assert.ok(protein([]).baseIngredients.some(label => /^milk$/i.test(label)));
  assert.ok(!protein(['no milk']).baseIngredients.some(label => /^milk$/i.test(label)));
});

test('the captured cold brew creamer appears in the cup and can be removed by name', () => {
  const coldBrew = instructions => menu('Vanilla Sweet Cream Cold Brew', 'Iced', { identity: '2121859:Iced', instructions });
  assert.match(coldBrew([]).layers.find(layer => layer.kind === 'milk')?.label, /vanilla sweet cream/i);
  assert.deepEqual(kinds(coldBrew(['no vanilla sweet cream'])), ['coffee']);
});
