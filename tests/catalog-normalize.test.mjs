import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {normalizeStarbucks} from '../src/catalog/normalize-starbucks.mjs';
test('real latte recipe uses included defaults and stable identity; never Stars as money',()=>{const menu=JSON.parse(fs.readFileSync(new URL('./fixtures/starbucks/menu.json',import.meta.url)));const detail=JSON.parse(fs.readFileSync(new URL('./fixtures/starbucks/latte.json',import.meta.url)));const s=normalizeStarbucks({menu,details:[detail],fetchedAt:'2026-11-13T00:00:00Z',sourceUrls:[]});const p=s.products.find(p=>p.identity==='407:Hot');assert.deepEqual(p.sizes.map(s=>s.recipe.defaults.shots),[1,1,2,2]);assert.equal(p.sizes[2].recipe.defaults.milk,'2%');assert.deepEqual(p.sizes[2].recipe.defaults.syrups,[]);assert.ok(p.imageURL.startsWith('https://cloudassets.starbucks.com/'));assert.equal(p.price,undefined);assert.ok(p.unsupported.length);assert.equal(s.supportedProducts[0].id,'latte');});
test('deduplicates categories but preserves hot and iced identities; unknown behavior unsupported',()=>{const latte=JSON.parse(fs.readFileSync(new URL('./fixtures/starbucks/latte.json',import.meta.url)));const p=latte.products[0];const iced=structuredClone(p);iced.formCode='Iced';iced.sizes=iced.sizes.filter(s=>s.name!=='Short');p.productOptions.push({name:'new',products:[{productNumber:999999,form:{name:'unknown',formCode:'new-code',sizes:[]}}]});const s=normalizeStarbucks({menu:{menus:[{id:'a',name:'Coffee',products:[p,iced]},{id:'b',name:'Featured',products:[p]}]},details:[{products:[p,iced]}],fetchedAt:'2026-11-13T00:00:00Z'});assert.equal(s.products.length,2);assert.equal(s.products[0].categories.length,2);assert.ok(s.products[0].unsupported.some(o=>o.productNumber==='999999'));});

test('captured hot and iced Caramel Macchiato project each size’s included recipe', () => {
  const fixture = name => JSON.parse(fs.readFileSync(new URL('./fixtures/starbucks/' + name, import.meta.url)));
  const details = fixture('details.json').filter(detail => detail.products.some(product => product.productNumber === 413));
  const snapshot = normalizeStarbucks({ menu: fixture('menu.json'), details, ...fixture('provenance.json') });

  const expectedByForm = {
    Hot: [['short', 1, 1], ['tall', 1, 2], ['grande', 2, 3], ['venti', 2, 4]],
    Iced: [['tall', 1, 2], ['grande', 2, 3], ['venti', 3, 5]],
  };
  assert.deepEqual(snapshot.supportedProducts.map(product => product.id), ['caramel-macchiato']);
  assert.deepEqual(snapshot.supportedProducts[0].identities, ['413:Hot', '413:Iced']);

  for (const product of snapshot.products) {
    assert.deepEqual(product.sizes.map(({ size, recipe }) => [
      size, recipe.defaults.shots, recipe.defaults.syrups[0]?.quantity,
    ]), expectedByForm[product.formCode]);
    assert.ok(product.options.some(option => option.productNumber === '111' && option.mapping.join(':') === 'syrups:vanilla'));
    assert.ok(product.options.some(option => option.productNumber === '126' && option.mapping.join(':') === 'toppings:caramel-drizzle'));
    for (const { recipe: { defaults } } of product.sizes) {
      assert.equal(defaults.milk, '2%');
      assert.deepEqual(defaults.syrups, [{ id: 'vanilla', quantity: defaults.pumps }]);
      assert.deepEqual(defaults.sauces, []);
      assert.deepEqual(defaults.toppings, [{ id: 'caramel-drizzle', amount: 'regular' }]);
      assert.equal(defaults.ice, product.formCode === 'Iced' ? 'regular' : 'none');
      assert.deepEqual(defaults.coldFoam, { id: 'none', amount: 'none' });
    }
  }
});
