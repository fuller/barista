import assert from 'node:assert/strict';
import test from 'node:test';
import {createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';

const latte={type:'add-menu',identity:'407:Hot',size:'Grande',quantity:2,instructions:['one original note']};
const americano={type:'add-menu',identity:'406:Hot',instructions:['another original note']};

async function decide(text,seed){
 const order=applyCommands(createOrder(),seed);
 let calls=0;
 const adapter=createMenuDeciderAdapter({apiKey:'test',questionProfile:'lean-v10',fetchImpl:async(url,init)=>{
  calls++;
  const packet=JSON.parse(init.body),state=JSON.parse(packet.state),questions=packet.questions;
  assert.equal(state.transcript,text);
  const target=state.implicitModifierTargetId;
  const guided=target&&['coverage','action','target','targetScope'].every(field=>questions[field].instructions.includes('implicitModifierTargetId'));
  const selections={coverage:'complete',action:guided?'update':'unclear',replacementRequested:'absent',productGroup:'unchanged',target:guided?target:'none',sizeRequested:'absent',quantityRequested:'absent',targetScope:'item'};
  return Response.json({answers:Object.fromEntries(Object.entries(questions).map(([field,question])=>{
   const choice=selections[field];
   const keys=Object.keys(question.criteria);
   assert.ok(keys.includes(choice));
   return [field,{type:'choice',choice,probabilities:Object.fromEntries(keys.map(key=>[key,key===choice?1:0]))}];
  }))});
 }});
 const result=await adapter.interpretTurn({text,order});
 assert.equal(calls,1);
 return {result,order};
}

test('bare ingredient changes append the exact request to the only menu line',async()=>{
 for(const text of ['extra foam','half the milk','add an extra shot']){
  const {result,order}=await decide(text,[latte]);
  assert.equal(result.clarification,null);
  assert.deepEqual(result.commands,[{type:'update-menu',itemId:'menu-1',changes:{instructions:['one original note',text]}}]);
  const [updated]=applyCommands(order,result.commands).menuItems;
  assert.deepEqual(updated,{...order.menuItems[0],instructions:['one original note',text]});
  assert.deepEqual(order.menuItems[0].instructions,['one original note']);
 }
});

test('a bare ingredient change across multiple possible lines waits for a target',async()=>{
 const {result,order}=await decide('extra foam',[latte,americano]);
 assert.deepEqual(result.commands,[]);
 assert.ok(result.clarification);
 assert.deepEqual(order.menuItems.map(line=>line.instructions),[['one original note'],['another original note']]);
});
