import test from 'node:test';
import assert from 'node:assert/strict';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';
import {drinkComposition} from '../src/ui/drink-composition.mjs';

const product=identity=>directory.products.find(p=>p.identity===identity);
const cart=(identity,size,instructions=[])=>applyCommands(createOrder(),[{type:'add-menu',identity,size,instructions}]);
const composition=(identity,size,instructions=[])=>drinkComposition(cart(identity,size,instructions).menuItems[0],product(identity));

test('macchiato cups show sourced vanilla and drizzle for every source size',()=>{
 for(const [identity,size,shots,pumps] of [
  ['413:Hot','Short',1,1],['413:Hot','Tall',1,2],['413:Hot','Grande',2,3],['413:Hot','Venti',2,4],
  ['413:Iced','Tall',1,2],['413:Iced','Grande',2,3],['413:Iced','Venti',3,5],
 ]){
  const visual=composition(identity,size);
  assert.equal(visual.shots,shots,identity+' '+size);
  assert.ok(visual.layers.some(layer=>layer.kind==='milk'&&layer.volumeMl>0));
  assert.equal(visual.accents.find(entry=>entry.group==='syrups'&&entry.id==='vanilla')?.quantity,pumps);
  assert.equal(visual.accents.find(entry=>entry.group==='toppings'&&entry.id==='caramel-drizzle')?.amount,'regular');
  assert.ok(!visual.accents.some(entry=>entry.group==='flavor'&&entry.id==='caramel'));
 }
});
test('included vanilla is free, additions charge only excess, and resets restore the source amounts',()=>{
 for(const identity of ['413:Hot','413:Iced']){
  const baseline=quoteDemoOrder(cart(identity,'Grande')).items[0].unitCents;
  for(const [instructions,extra,pumps,drizzle] of [
   [[],0,3,true],
   [['three pumps of vanilla syrup'],0,3,true],
   [['add two pumps of vanilla syrup'],40,5,true],
   [['add two pumps of vanilla syrup','remove one pump of vanilla syrup'],20,4,true],
   [['add two pumps of vanilla syrup','remove vanilla syrup'],0,0,true],
   [['remove vanilla syrup','reset vanilla syrup to default'],0,3,true],
   [['remove caramel drizzle'],0,3,false],
   [['remove caramel drizzle','restore caramel drizzle to default'],0,3,true],
  ]){
   const order=cart(identity,'Grande',instructions),quote=quoteDemoOrder(order),visual=composition(identity,'Grande',instructions);
   assert.equal(quote.items[0].unitCents,baseline+extra,JSON.stringify(instructions));
   assert.equal(visual.accents.find(entry=>entry.id==='vanilla')?.quantity??0,pumps);
   assert.equal(visual.accents.some(entry=>entry.id==='caramel-drizzle'),drizzle);
   assert.equal(quote.estimated,true);assert.equal(quote.totalCents,null);
  }
 }
});
