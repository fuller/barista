import test from 'node:test';
import assert from 'node:assert/strict';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {menuRecipeSnapshot,getMenuRecipe} from '../src/catalog/menu-recipes.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {getDemoMenuPrice,quoteDemoOrder} from '../src/domain/demo-pricing.mjs';

const rates={syrups:20,sauces:25,inclusions:50,toppings:60,coldFoams:125};
const orderFor=(identity,size,instructions=[])=>applyCommands(createOrder(),[{type:'add-menu',identity,size,instructions}]);
test('every saved prepared size has source defaults and starts at its stored base estimate',()=>{
 assert.equal(menuRecipeSnapshot.directoryVersion,directory.version);
 let sizes=0;
 for(const product of directory.products.filter(p=>p.productType==='Beverage'&&p.formCode!=='Packaged')){
  const saved=menuRecipeSnapshot.products[product.identity];assert.ok(saved,product.identity);
  for(const size of product.sizes){
   const recipe=getMenuRecipe(product.identity,size.sizeCode);assert.equal(recipe?.status,'available',product.identity+' '+size.sizeCode);
   const quote=quoteDemoOrder(orderFor(product.identity,size.sizeCode));
   assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product,size.sizeCode));
   const named=quoteDemoOrder(orderFor(product.identity,size.sizeCode,[`one ${size.sizeCode} ${product.name}`]));
   assert.equal(named.items[0].unitCents,quote.items[0].unitCents,product.name+' is an included recipe');
   assert.equal(quote.taxCents,null);assert.equal(quote.totalCents,null);sizes++;
  }
 }
 assert.equal(sizes,664);
});
test('included paid ingredients across the full menu charge only above their source amount',()=>{
 let checks=0;
 for(const product of directory.products.filter(p=>p.productType==='Beverage'&&p.formCode!=='Packaged')){
  for(const size of product.sizes){
   const recipe=getMenuRecipe(product.identity,size.sizeCode);const base=getDemoMenuPrice(product,size.sizeCode);
   for(const entry of recipe.ingredients.filter(e=>rates[e.group]&&e.quantity>0)){
    const label=entry.label.toLowerCase();
    const baseline=entry.unit?`${entry.quantity} ${entry.unit}s of ${label}`:`regular ${label}`;
    const instructions=[baseline];
    const unchanged=quoteDemoOrder(orderFor(product.identity,size.sizeCode,instructions));
    assert.equal(unchanged.items[0].unitCents,base,product.identity+' '+size.sizeCode+' '+baseline);
    const add=`add one ${entry.unit?entry.unit+' of ':''}${label}`;
    const changed=quoteDemoOrder(orderFor(product.identity,size.sizeCode,[add]));
    assert.equal(changed.items[0].unitCents,base+rates[entry.group],product.identity+' '+size.sizeCode+' '+add);
    const removed=quoteDemoOrder(orderFor(product.identity,size.sizeCode,[add,`remove ${label}`]));
    assert.equal(removed.items[0].unitCents,base,product.identity+' '+size.sizeCode+' remove '+label);
    checks++;
   }
  }
 }
 assert.ok(checks>300);
});
test('every prepared drink size has a nonempty, bounded cup preview from saved defaults',async()=>{
 const {drinkComposition}=await import('../src/ui/drink-composition.mjs');
 for(const product of directory.products.filter(p=>p.productType==='Beverage'&&p.formCode!=='Packaged')){
  for(const size of product.sizes){
   const item=orderFor(product.identity,size.sizeCode).menuItems[0],visual=drinkComposition(item,product);
   assert.equal(visual.supported,true,product.identity+' '+size.sizeCode);
   assert.ok(visual.layers.length>0,product.identity+' '+size.sizeCode+' empty cup');
   assert.ok(visual.layers.every(layer=>Number.isFinite(layer.volumeMl)&&layer.volumeMl>0));
   assert.ok(visual.fillFraction>0&&visual.fillFraction<=1,product.identity+' '+size.sizeCode+' fill');
   assert.ok(visual.layers.every(layer=>typeof layer.label==='string'&&layer.label.length>0));
  }
 }
});
test('coffee traveler previews use the published full container size rather than one nutrition serving',async()=>{
 const {drinkComposition}=await import('../src/ui/drink-composition.mjs');
 for(const identity of ['873068655:Hot','873068657:Hot']){
  const product=directory.products.find(p=>p.identity===identity);
  const visual=drinkComposition(orderFor(identity,null).menuItems[0],product);
  assert.equal(visual.capacityOz,96);assert.equal(visual.sizeLabel,'Traveler');
 }
});
