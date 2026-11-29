import test from 'node:test';
import assert from 'node:assert/strict';
import {tryMenuAddBatch} from '../src/adapters/menu-add-batch.mjs';
import {createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {createOrder} from '../src/domain/order.mjs';

function answer(question, choice) {
 const keys=Object.keys(question.criteria);
 assert.ok(keys.length<=254 && keys.includes(choice));
 return {type:'choice',choice,probabilities:Object.fromEntries(keys.map(key=>[key,key===choice?.99:.01/(keys.length-1)]))};
}

test('four drinks compile in source order with one boundary and one 24-question packet',async()=>{
 const packets=[];
 const selections={coverage:'complete',action:'add',group:'group_0',identity:'406:Hot',quantity:'1',size:'unchanged'};
 const adapter=createMenuDeciderAdapter({apiKey:'test',fetchImpl:async(url,init)=>{
  const {questions}=JSON.parse(init.body);
  packets.push(Object.keys(questions).length);
  const answers=Object.fromEntries(Object.entries(questions).map(([key,question])=>[key,answer(question,key.startsWith('b')?'split':selections[key.split('_')[1]])]));
  return Response.json({answers});
 }});
 const text='one Americano and one Americano and one Americano and one Americano';
 const result=await adapter.interpretTurn({text,order:createOrder()});
 assert.deepEqual(packets,[3,24]);
 assert.equal(result.metrics.totalRequests,2);
 assert.equal(result.commands.length,4);
 assert.equal(result.commands.flatMap(command=>command.instructions).join(''),text);
});

test('other clause counts retain two-clause packets and stop on first rejection',async()=>{
 const groups=[{id:'bev',products:[{productType:'Beverage',identity:'406:Hot',formCode:'Hot',name:'Americano',sizes:[]}]}];
 for(const count of [3,5]){
  const clauses=Array.from({length:count},()=>({text:'one Americano'}));
  const packets=[];
  const options={clauses,groups,addBatchSize:4,post:async(route,{questions})=>{packets.push(Object.keys(questions).length);return {truncated:true};}};
  const spare=20-Math.ceil(count/2)-3*count;
  assert.equal(await tryMenuAddBatch({...options,requests:spare+1}),null);
  assert.deepEqual(packets,[]);
  assert.equal(await tryMenuAddBatch({...options,requests:spare}),null);
  assert.deepEqual(packets,[12]);
 }
});

test('adapter rejects unsupported packet sizes',()=>{
 for(const addBatchSize of [0,1,3,5,'4',null])assert.throws(()=>createMenuDeciderAdapter({apiKey:'test',addBatchSize}),/Invalid add batch size/);
});

test('four-clause packet admits 253 offered products plus unchanged',async()=>{
 const products=Array.from({length:253},(_,i)=>({productType:'Beverage',identity:String(i),name:'Drink '+i,formCode:'Hot',sizes:[]}));
 const clauses=Array.from({length:4},()=>({text:'one drink'}));
 let calls=0;
 const options={clauses,addBatchSize:4,post:async(route,{questions})=>{
  calls++;
  assert.equal(Object.keys(questions.c3_identity.criteria).length,254);
  return {truncated:true};
 }};
 await tryMenuAddBatch({...options,groups:[{id:'bev',products}]});
 await tryMenuAddBatch({...options,groups:[{id:'bev',products:[...products,products[0]]}]});
 assert.equal(calls,1);
});

test('fifth-clause rejection discards earlier packets and preserves two-clause scheduling',async()=>{
 const products=[{productType:'Beverage',identity:'americano',name:'Americano',formCode:'Hot',sizes:[]}];
 const groups=[{id:'bev',products}];
 const clauses=Array.from({length:5},()=>({text:'one Americano'}));
 const selections={action:'add',coverage:'complete',group:'bev',identity:'americano',quantity:'1',size:'unchanged'};
 const packets=[];
 const commands=await tryMenuAddBatch({clauses,groups,addBatchSize:4,post:async(route,{questions})=>{
  packets.push(Object.keys(questions).length);
  return {answers:Object.fromEntries(Object.entries(questions).map(([key,question])=>{
   const selected=key==='c4_coverage'?'unproven':selections[key.split('_')[1]];
   return [key,answer(question,selected)];
  }))};
 }});
 assert.equal(commands,null);
 assert.deepEqual(packets,[12,12,6]);
});

test('explicit shared scope skips four-clause speculative dispatch',async()=>{
 const groups=[{id:'bev',products:[{productType:'Beverage',identity:'americano',name:'Americano',formCode:'Hot',sizes:[]}]}];
 const clauses=['one Americano','and another Americano','and one latte','and all with oat milk'].map(text=>({text}));
 const commands=await tryMenuAddBatch({clauses,groups,addBatchSize:4,post:()=>assert.fail('unexpected speculative dispatch')});
 assert.equal(commands,null);
});
