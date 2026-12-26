import test from 'node:test';
import assert from 'node:assert/strict';
import {createApiHandler} from '../src/server/api.mjs';
import {createRegistry} from '../src/adapters/registry.mjs';
import {createOrder} from '../src/domain/order.mjs';
import {requestTurn} from '../src/application/turn-client.mjs';

const input=(text='one latte')=>({text,turnId:'test',baseRevision:0,order:createOrder()});
const metrics={totalRequests:1,decisionRequests:1,extractionRequests:0,decisionMs:10,extractionMs:0,totalMs:10,strategy:'single',clauseCount:1};
const limited=()=>{throw Object.assign(new Error('private'),{cause:{source:'decision',status:429,retryAfter:4},metrics});};
const success=()=>({commands:[{type:'add-menu',identity:'407:Hot'}],source:'structured',clarification:null,metrics:{...metrics,costUsd:0.0002}});
function fixture(primary=limited,backup=success){
 let now=0;
 const calls=[];
 const adapter=(name,fn)=>config=>({interpretTurn:async (body,context)=>{calls.push([name,config.model]);return fn(body,context);}});
 const registry=createRegistry({decider:adapter('main',primary),structured:adapter('backup',backup)});
 const handler=createApiHandler({registry,now:()=>now});
 const env={DECISION_MODEL:'test/free',DECISION_FALLBACK_MODEL:'test/cheap',OPENROUTER_API_KEY:'fake'};
 return {calls,advance:ms=>now+=ms,env,run:(extra={},signal)=>handler(new Request('https://example.com/api/turn',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({...input('one hot latte with an extra shot'),...extra}),signal}),env)};
}
test('rate limit skips primary for its Retry-After and permits exactly one fallback per final',async()=>{
 const h=fixture();
 const first=await (await h.run()).json();
 assert.equal(first.metrics.route,'fallback');
 assert.equal(first.metrics.totalRequests,2);
 assert.equal(first.metrics.costUsd,0.0002);
 assert.equal((await (await h.run()).json()).metrics.totalRequests,1);
 h.advance(4000);
 await h.run();
 assert.deepEqual(h.calls.map(c=>c[0]),['main','backup','backup','main','backup']);
 assert.equal(h.calls[1][1],'test/cheap');
});
test('previews never spend backup calls, including inside cooldown',async()=>{
 const h=fixture();
 for(let i=0;i<2;i++)assert.equal((await h.run({preview:true})).status,429);
 assert.equal((await h.run()).status,200);
 assert.deepEqual(h.calls.map(c=>c[0]),['main','backup']);
});
test('no operator opt-in, no paid backup; cooldown still applies',async()=>{
 const h=fixture();delete h.env.DECISION_FALLBACK_MODEL;
 for(let i=0;i<2;i++)assert.equal((await h.run({fallbackModel:'other'})).status,429);
 assert.equal(h.calls.length,1);
});
test('timeouts fail over but caller cancellation, validation and clarification never do',async()=>{
 const timed=fixture(()=>{throw new DOMException('timed out','TimeoutError');});
 assert.equal((await timed.run()).status,200);
 const stop=new AbortController();
 const cancelled=fixture(()=>{stop.abort();limited();});
 await cancelled.run({},stop.signal);
 assert.equal(cancelled.calls.length,1);
 for(const primary of [()=>({...success(),commands:[],clarification:'Which item?'}),()=>({...success(),commands:[{type:'add-menu',identity:'imaginary'}]}),()=>{throw new Error('Invalid decision probabilities');}]){
  const h=fixture(primary);await h.run();assert.equal(h.calls.length,1);
 }
 const invalid=fixture(limited,()=>({...success(),commands:[...success().commands,{type:'add-menu',identity:'imaginary'}]}));
 assert.equal((await invalid.run()).status,400);
});
test('local final and preview never fetch; an unknown preview is tagged before transport',async()=>{
 const sent=[];
 const fetchImpl=async(url,options)=>{sent.push(JSON.parse(options.body));return Response.json({...input(),...success()});};
 for(const preview of [true,false]){
  const result=await requestTurn(input(),{local:true,preview,fetchImpl});
  assert.equal(result.metrics.route,'local');assert.equal(result.metrics.totalRequests,0);
 }
 assert.equal(sent.length,0);
 await requestTurn(input('a cappuccino or a tea'),{local:true,preview:true,fetchImpl});
 assert.equal(sent[0].preview,true);
});

test('an adopted preview gets a final-only retry signal on a provider 429',async()=>{
 const h=fixture();
 await assert.rejects(requestTurn(input('iced oat milk latte'),{preview:true,fetchImpl:(_,init)=>h.run(JSON.parse(init.body))}),error=>error.retryFinal===true);
 assert.equal(h.calls.length,1);
 const denied=fixture();delete denied.env.DECISION_FALLBACK_MODEL;
 assert.equal((await (await denied.run({preview:true})).json()).retryFinal,undefined);
});
test('a credential failure is never an opportunity to charge another provider',async()=>{
 const h=fixture(()=>{throw Object.assign(new Error('private'),{cause:{source:'decision',status:503,upstreamStatus:401}});});
 const response=await h.run();
 assert.equal(response.status,503);assert.equal(h.calls.length,1);
 assert.doesNotMatch(await response.text(),/private/);
});

test('local-only client degrades safely without sending unknown orders or pricing data',async()=>{
 let calls=0;
 const options={local:true,remote:false,fetchImpl:async()=>{calls++;throw Error('network');}};
 assert.equal((await requestTurn(input(),options)).source,'local');
 await assert.rejects(requestTurn(input('something unusual'),options),/Try a simpler order/);
 assert.equal(calls,0);
});

test('real adapters recover one grounded order on 429 and keep unsupported requests unchanged',async t=>{
 const handler=createApiHandler();
 const urls=[];
 t.mock.method(globalThis,'fetch',async(url,init)=>{
  urls.push(url);
  if(url.endsWith('/decisions'))return new Response('',{status:429,headers:{'Retry-After':'60'}});
  assert.equal(url,'https://openrouter.ai/api/v1/chat/completions');
  assert.equal(JSON.parse(init.body).model,'test/cheap');
  const choice={action:'add',coverage:'complete',identity:'2121255:Iced',size:'Venti',quantity:1,milk:'none',detail:'light ice',confidence:0.97};
  return Response.json({choices:[{finish_reason:'stop',message:{content:JSON.stringify(choice)}}],usage:{cost:0.0001}});
 });
 const run=text=>handler(new Request('https://example.com/api/turn',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(input(text))}),
  {OPENROUTER_API_KEY:'test',DECISION_FALLBACK_MODEL:'test/cheap'});
 const result=await (await run('a venti cold brew with light ice')).json();
 assert.equal(result.metrics.route,'fallback');
 assert.equal(result.metrics.totalRequests,2);
 assert.equal(result.commands[0].identity,'2121255:Iced');
 assert.equal(result.commands[0].size,'Venti');
 const unresolved=await run('a latte or a mocha');
 assert.equal(unresolved.status,429);
 assert.equal((await unresolved.json()).commands,undefined);
 assert.equal(urls.length,2);
});
