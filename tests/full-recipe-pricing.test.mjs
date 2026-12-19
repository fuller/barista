import test from 'node:test';
import assert from 'node:assert/strict';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {menuRecipeSnapshot,getMenuRecipe} from '../src/catalog/menu-recipes.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {getDemoMenuPrice,quoteDemoOrder} from '../src/domain/demo-pricing.mjs';
import {drinkComposition} from '../src/ui/drink-composition.mjs';
import {activeModifierLabels} from '../src/application/modifier-feedback.mjs';

const rates={syrups:20,sauces:25,inclusions:50,toppings:60,coldFoams:125};
const orderFor=(identity,size,instructions=[])=>applyCommands(createOrder(),[{type:'add-menu',identity,size,instructions}]);

test('either pump word order makes the same cup and per-drink estimate through reversal and resize',()=>{
 const identity='413:Hot';
 const product=directory.products.find(product=>product.identity===identity);
 const expected=(size,instructions,quantity,unitCents)=>{
  const order=orderFor(identity,size,instructions);
  const cup=drinkComposition(order.menuItems[0],product);
  const quote=quoteDemoOrder(order);
  assert.equal(cup.accents.find(entry=>entry.id==='vanilla')?.quantity??0,quantity,JSON.stringify(instructions));
  assert.equal(quote.items[0].unitCents,unitCents,JSON.stringify(instructions));
  assert.equal(quote.subtotalCents,unitCents);
 };
 expected('Grande',[],3,575);
 for(const add of ['add two extra vanilla pumps','add two extra pumps of vanilla syrup']){
  expected('Grande',[add],5,615);
  expected('Grande',[add,'take out one vanilla pump'],4,595);
  expected('Grande',[add,'remove the extra vanilla'],3,575);
  expected('Grande',[add,'no vanilla'],0,575);
  expected('Grande',[add,'no vanilla','restore vanilla to default'],3,575);
  expected('Tall',[add],4,565);
 }
});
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
test('every prepared drink size has a nonempty, bounded cup preview from saved defaults',()=>{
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
test('coffee traveler previews use the published full container size rather than one nutrition serving',()=>{
 for(const identity of ['873068655:Hot','873068657:Hot']){
  const product=directory.products.find(p=>p.identity===identity);
  const visual=drinkComposition(orderFor(identity,null).menuItems[0],product);
  assert.equal(visual.capacityOz,96);assert.equal(visual.sizeLabel,'Traveler');
 }
});

test('changing milk type after halving milk preserves amount, extra shot, foam removal and price',()=>{
 const product=directory.products.find(p=>p.identity==='407:Hot');
 const notes=['one latte','add an extra shot','halve the milk','remove the foam'];
 function inspect(instructions){
  const order=orderFor(product.identity,'Grande',instructions);
  const cup=drinkComposition(order.menuItems[0],product);
  assert.equal(quoteDemoOrder(order).subtotalCents,650);
  assert.ok(!cup.layers.some(layer=>layer.kind==='foam'));
  return cup.layers.find(layer=>layer.kind==='milk');
 }
 const before=inspect(notes);
 const changed=inspect([...notes,'make it oat milk']);
 assert.equal(changed.label,'Oatmilk');
 assert.equal(changed.volumeMl,before.volumeMl);
 assert.equal(inspect([...notes,'make it regular oat milk']).volumeMl,before.volumeMl*2);
});

test('retained named-order modifiers use the replacement drink recipe across product and form changes',()=>{
 const initial=applyCommands(createOrder(),[
  {type:'add-menu',identity:'407:Iced',size:'Venti',quantity:2,instructions:['An iced oat milk latte with an extra shot and two extra vanilla pumps']},
  {type:'add-menu',identity:'407:Hot',size:'Grande'},
 ]);
 const product=directory.products.find(p=>p.identity==='408:Hot');
 const id=initial.menuItems[0].id;
 const replaced=applyCommands(initial,[{type:'update-menu',itemId:id,changes:{identity:product.identity,size:'Tall'}}]);
 const check=(order,shots,surcharge)=>{
  const [item]=order.menuItems;
  const cup=drinkComposition(item,product);
  const quote=quoteDemoOrder(order);
  assert.equal(cup.shots,shots);
  assert.equal(cup.accents.find(entry=>entry.id==='vanilla')?.quantity,2);
  assert.equal(cup.layers.find(layer=>layer.kind==='milk')?.label,'Oatmilk');
  const shotLabel=activeModifierLabels(item).find(label=>label.endsWith('of Espresso'));
  assert.equal(shotLabel,shots===1?undefined:shots+' shots of Espresso');
  assert.equal(quote.items[0].unitCents,getDemoMenuPrice(product,'Tall')+surcharge);
  assert.equal(quote.items[0].totalCents,(getDemoMenuPrice(product,'Tall')+surcharge)*2);
  assert.equal(quote.items[1].totalCents,getDemoMenuPrice('407:Hot','Grande'));
 };
 check(replaced,2,165);
 const corrected=applyCommands(replaced,[{type:'update-menu',itemId:id,changes:{instructions:[...replaced.menuItems[0].instructions,'remove the extra shot']}}]);
 check(corrected,1,40);
 const cleared=applyCommands(replaced,[{type:'update-menu',itemId:id,changes:{instructions:[]}}]);
 assert.equal(quoteDemoOrder(cleared).items[0].unitCents,getDemoMenuPrice(product,'Tall'));
 assert.deepEqual(quoteDemoOrder(applyCommands(replaced,[{type:'undo'}])),quoteDemoOrder(initial));
});
