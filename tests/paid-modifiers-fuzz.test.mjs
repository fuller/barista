import test from 'node:test';
import assert from 'node:assert/strict';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';

const operations=[
 ['add two pumps of vanilla syrup','remove vanilla syrup',40],
 ['add one pump of caramel sauce','remove caramel sauce',25],
 ['add two scoops of strawberry inclusions','remove strawberry inclusions',100],
 ['add caramel drizzle','remove caramel drizzle',60],
 ['add vanilla sweet cream cold foam','remove cold foam',125],
 ['add two extra shots','remove extra shots',250],
 ['add two packets of sugar','remove sugar',0],
];
test('seeded multi-drink modifier edits preserve isolation, money arithmetic and reversibility',()=>{
 let seed=1937;
 const random=max=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed%max;};
 for(let scenario=0;scenario<100;scenario++){
  let order=applyCommands(createOrder(),[
   {type:'add-menu',identity:'407:Hot',size:['Tall','Grande','Venti'][random(3)],quantity:random(3)+1},
   {type:'add-menu',identity:'2121255:Iced',size:['Tall','Grande','Venti'][random(3)],quantity:random(3)+1},
  ]);
  const baseline=quoteDemoOrder(order);
  for(let step=0;step<7;step++){
   const target=random(2),[add,remove,cost]=operations[random(operations.length)];
   const edit=text=>{const item=order.menuItems[target];order=applyCommands(order,[{type:'update-menu',itemId:item.id,changes:{instructions:[...item.instructions,text]}}]);return quoteDemoOrder(order);};
   const changed=edit(add),quantity=order.menuItems[target].quantity;
   assert.equal(changed.items[target].unitCents,baseline.items[target].unitCents+cost,add);
   assert.equal(changed.items[1-target].totalCents,baseline.items[1-target].totalCents);
   assert.equal(changed.subtotalCents,baseline.subtotalCents+cost*quantity);
   for(const item of changed.items){assert.equal(item.lines.reduce((sum,line)=>sum+line.amountCents,0),item.unitCents);assert.equal(item.totalCents,item.unitCents*item.quantity);}
   const restored=edit(remove);
   assert.equal(restored.subtotalCents,baseline.subtotalCents,remove);
   assert.deepEqual(restored.items.map(item=>item.unitCents),baseline.items.map(item=>item.unitCents));
   assert.equal(restored.estimated,true);assert.equal(restored.taxCents,null);assert.equal(restored.totalCents,null);
  }
 }
});
