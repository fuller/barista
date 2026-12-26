import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiHandler} from '../src/server/api.mjs';
import {createOrder} from '../src/domain/order.mjs';

for(const [kind,status,expected] of [
 ['quota',429,429],['credentials',401,503],['outage',503,503],['invalid JSON',200,502],['oversize',200,502],['network',0,503]
])test('turn endpoint reports '+kind+' without exposing upstream content',async t=>{
 let calls=0;
 t.mock.method(globalThis,'fetch',async()=>{
  calls++;
  if(!status)throw new TypeError('private transport detail');
  const text=kind==='oversize'?JSON.stringify({detail:'private'.repeat(160000)}):'private provider detail';
  return new Response(text,{status,headers:{'Retry-After':'12','content-type':'application/json'}});
 });
 const body={turnId:'outage',baseRevision:0,text:'one latte',order:createOrder()};
 const result=await createApiHandler()(new Request('https://local.invalid/api/turn',{
  method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)
 }),{OPENROUTER_API_KEY:'fixture',DECISION_SCHEDULING:'sequential'});
 assert.equal(result.status,expected);
 assert.equal(calls,1);
 if(status===429)assert.equal(result.headers.get('retry-after'),'12');
 const data=await result.json();
 assert.doesNotMatch(JSON.stringify(data),/private|(?<![\d.])401(?!\d)|simpler request/);
 assert.match(data.error,/unchanged|not changed/i);
 assert.equal(data.commands,undefined);
});
