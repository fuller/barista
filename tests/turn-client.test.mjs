import test from 'node:test';import assert from 'node:assert/strict';
import {requestTurn} from '../src/application/turn-client.mjs';
import {createOrder} from '../src/domain/order.mjs';
const input=()=>({turnId:'voice-turn',baseRevision:0,text:'one latte',order:createOrder()});
const data=()=>({turnId:'voice-turn',baseRevision:0,commands:[{type:'add-menu',identity:'407:Hot'}],clarification:null,pending:null});
test('shared client sends normal compacted request and records physical timing',async()=>{
 const events=[];let body;
 const result=await requestTurn(input(),{fetchImpl:async(url,options)=>{assert.equal(url,'/api/turn');body=JSON.parse(options.body);return Response.json(data());},onTiming:event=>events.push(event)});
 assert.deepEqual(result,data());assert.equal(body.turnId,'voice-turn');assert.deepEqual(events,['fetchStart','fetchHeaders','responseParsed']);
});
test('wrong turn, wrong revision and invalid command envelope cannot be reused or previewed',async()=>{
 for(const patch of [{turnId:'old'},{baseRevision:1},{commands:null}])await assert.rejects(()=>requestTurn(input(),{fetchImpl:async()=>Response.json({...data(),...patch})}),/Response did not match|Invalid order response/);
});
test('HTTP error and abort during decode never become a successful prepared result',async()=>{
 await assert.rejects(()=>requestTurn(input(),{fetchImpl:async()=>Response.json({error:'Unavailable'},{status:503})}),/Unavailable/);
 const controller=new AbortController();await assert.rejects(()=>requestTurn(input(),{signal:controller.signal,fetchImpl:async()=>({ok:true,json:async()=>{controller.abort();return data();}})}),{name:'AbortError'});
});
test('oversized UTF-8 carts fail before dispatch and retain the full local order',async()=>{
 const {applyCommands}=await import('../src/domain/order.mjs');
 const line={type:'add-menu',identity:'407:Hot',instructions:['茶'.repeat(550)]};
 const order=applyCommands(createOrder(),Array(40).fill(line));
 const before=structuredClone(order);
 let calls=0;
 await assert.rejects(requestTurn({order,text:'add one latte',turnId:'large'},{fetchImpl:async()=>{calls++;return Response.json({});}}),/too large.*edit.*cart/i);
 assert.equal(calls,0);
 assert.deepEqual(order,before);
});

test('local decisions validate the original cart without allocating a second transport snapshot',async()=>{
 const clone=globalThis.structuredClone;
 let snapshots=0;
 const original=input();
 try{
  globalThis.structuredClone=(value,...args)=>{
   if(value?.turnId===original.turnId)snapshots++;
   return clone(value,...args);
  };
  const answer=await requestTurn(original,{local:true,remote:false});
  assert.equal(answer.source,'local');
  assert.equal(snapshots,0);
  assert.deepEqual(original,input());
  await assert.rejects(requestTurn({...original,baseRevision:4},{local:true}),/Invalid order revision/);
  const order={...original.order,history:[{items:[],confirmed:'no'},{items:[],confirmed:false}]};
  await assert.rejects(requestTurn({...original,order},{local:true}),/Invalid history/);
 }finally{globalThis.structuredClone=clone;}
});
