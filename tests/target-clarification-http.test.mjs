import {test} from 'node:test';
import assert from 'node:assert/strict';
import {handleApi} from '../src/server/api.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';

const env={OPENROUTER_API_KEY:'offline-test-key'};
const edit='make it oat milk';
const hot='407:Hot',iced='407:Iced';
const cart=()=>applyCommands(createOrder(),[
 {type:'add-menu',identity:'407:Hot',size:'Tall',instructions:['extra hot']},
 {type:'add-menu',identity:'407:Iced',size:'Venti',quantity:2,instructions:['light ice']},
]);

function mockProvider(t,overrides=()=>({})){
 return t.mock.method(globalThis,'fetch',async (url,init)=>{
  assert.equal(url,'https://openrouter.ai/api/alpha/decisions');
  const packet=JSON.parse(init.body),state=JSON.parse(packet.state);
  const plan={coverage:'complete',action:'update',replacementRequested:'absent',productGroup:'unchanged',target:'none',sizeRequested:'absent',quantityRequested:'absent',targetScope:'item',...overrides(state,packet.questions)};
  const answers=Object.fromEntries(Object.entries(packet.questions).map(([key,question])=>{
   const choice=plan[key];
   assert.ok(Object.hasOwn(question.criteria,choice),`Missing fixture for ${key} in ${state.transcript}`);
   const confidence=key===plan.low?.key?plan.low.confidence:1;
   const probabilities=Object.fromEntries(Object.keys(question.criteria).map(id=>[id,id===choice?confidence:(1-confidence)/(Object.keys(question.criteria).length-1)]));
   return [key,{type:'choice',choice,probabilities}];
  }));
  return Response.json({answers});
 });
}

async function turn(order,text,pending=null){
 const request=new Request('https://barista.example/api/turn',{
  method:'POST',headers:{'content-type':'application/json'},
  body:JSON.stringify({turnId:'http-regression',baseRevision:order.revision,order,text,pending}),
 });
 const response=await handleApi(request,env);
 return {status:response.status,...await response.json()};
}

test('a target-only reply changes exactly the selected line and retains the proposed edit',async t=>{
 mockProvider(t);
 const order=cart();
 const first=await turn(order,edit);
 assert.equal(first.status,200);
 assert.deepEqual(first.commands,[]);
 assert.match(first.clarification,/which item/i);
 assert.deepEqual(first.pending?.targetIds,['menu-1','menu-2']);
 assert.equal(first.pending.revision,order.revision);
 assert.equal(first.diagnostics.mode,'slot');

 for(const answer of ['the second one','Iced Caffè Latte','The second drink, please.']){
  const next=await turn(order,answer,first.pending);
  assert.equal(next.status,200);
  assert.equal(next.clarification,null);
  assert.equal(next.pending,null);
  assert.deepEqual(next.commands,[{type:'update-menu',itemId:'menu-2',changes:{instructions:['light ice',edit]}}]);
  const updated=applyCommands(order,next.commands);
  assert.deepEqual(updated.menuItems,[order.menuItems[0],{...order.menuItems[1],instructions:['light ice',edit]}]);
  assert.equal(updated.revision,order.revision+1);
 }
});

test('generic decision retry retains a recognizable pronoun edit for target confirmation',async t=>{
 const provider=mockProvider(t,state=>{
  assert.ok(/^(?:make it oat milk|change that to no foam)$/.test(state.transcript),`Unexpected new order: ${state.transcript}`);
  return state.confirmedTargetId?{target:state.confirmedTargetId}:{coverage:'unclear'};
 });
 const order=cart();
 for(const text of [edit,'change that to no foam']){
  const first=await turn(order,text);
  assert.equal(first.status,200);
  assert.deepEqual(first.commands,[]);
  assert.match(first.clarification,/which item/i);
  assert.equal(first.pending?.kind,'menu-target');
  assert.equal(first.pending.originalText,text);
  assert.equal(first.pending.revision,order.revision);
  assert.deepEqual(first.pending.targetIds,['menu-1','menu-2']);
  assert.equal(first.diagnostics.mode,'slot');
  const next=await turn(order,'iced latte',first.pending);
  assert.equal(next.status,200);
  assert.equal(next.pending,null);
  assert.deepEqual(next.commands,[{type:'update-menu',itemId:'menu-2',changes:{instructions:['light ice',text]}}]);
  assert.deepEqual(applyCommands(order,next.commands).menuItems,[order.menuItems[0],{...order.menuItems[1],instructions:['light ice',text]}]);
 }
 assert.equal(provider.mock.callCount(),4);
});

test('target confirmation after a generic retry still requires a confident update decision',async t=>{
 mockProvider(t,state=>state.confirmedTargetId?{low:{key:'coverage',confidence:.8}}:{coverage:'unclear'});
 const order=cart(),first=await turn(order,edit);
 assert.equal(first.pending?.kind,'menu-target');
 const next=await turn(order,'iced latte',first.pending);
 assert.equal(next.status,200);
 assert.deepEqual(next.commands,[]);
 assert.equal(next.pending,null);
 assert.match(next.clarification,/repeat.*change.*item/i);
});

test('generic retries for unresolved customization, structured edits, and explicit targets remain full retries',async t=>{
 mockProvider(t,()=>({coverage:'unclear'}));
 const order=cart();
 for(const text of ['make it oat milk or soy milk','make it tall','make it a mocha','make the first latte oat milk','make it oat milk for the first latte']){
  const reply=await turn(order,text);
  assert.equal(reply.status,200,text);
  assert.deepEqual(reply.commands,[],text);
  assert.equal(reply.pending,null,text);
  assert.equal(reply.diagnostics.mode,'retry',text);
 }
});

test('an ambiguous name or out-of-range position never changes either line',async t=>{
 const provider=mockProvider(t);
 const order=applyCommands(createOrder(),[
  {type:'add-menu',identity:'407:Hot'},
  {type:'add-menu',identity:'406:Hot'},
  {type:'add-menu',identity:'407:Iced'},
 ]),first=await turn(order,edit);
 assert.ok(first.pending);
 for(const answer of ['the latte','the second latte','the fourth one','first or second','maybe either one']){
  const next=await turn(order,answer,first.pending);
  assert.equal(next.status,200);
  assert.deepEqual(next.commands,[]);
  assert.ok(next.clarification);
 }
 assert.equal(provider.mock.callCount(),1);
});

test('cancel, stale revisions and changed eligible IDs reject the pending edit',async t=>{
 const provider=mockProvider(t);
 const order=cart(),first=await turn(order,edit);
 assert.ok(first.pending);
 const cancelled=await turn(order,'cancel',first.pending);
 assert.deepEqual(cancelled.commands,[]);
 assert.equal(cancelled.pending,null);

 const changed=applyCommands(order,[{type:'update-menu',itemId:'menu-1',changes:{quantity:3}}]);
 for(const [nextOrder,pending] of [[changed,first.pending],[order,{...first.pending,targetIds:['menu-1','menu-3']}]]){
  const stale=await turn(nextOrder,'the second one',pending);
  assert.equal(stale.status,409);
  assert.match(stale.error,/order changed.*repeat/i);
 }
 assert.equal(provider.mock.callCount(),1);
});

test('a new cart action clears the pending edit and uses its own text',async t=>{
 mockProvider(t,state=>state.transcript==='clear the cart'?{action:'clear'}:{});
 const order=cart(),first=await turn(order,edit);
 assert.ok(first.pending);
 const next=await turn(order,'clear the cart',first.pending);
 assert.equal(next.status,200);
 assert.equal(next.pending,null);
 assert.deepEqual(next.commands,[{type:'clear'}]);
});

test('a fresh order with a count or explicit add command clears the pending edit',async t=>{
 mockProvider(t,(state,questions)=>{
  const explicitAdd=state.transcript==='add a tall latte';
  if(questions.identity)return {identity:explicitAdd?hot:'406:Hot'};
  if(questions.quantity||questions.size)return {quantity:explicitAdd?'1':'2',size:'Tall'};
  if(state.transcript!==edit)return {action:'add',singleAddQuantity:explicitAdd?'single':'detail',sizeRequested:explicitAdd?'requested':'absent',productGroup:state.productGroups.find(group=>group.type==='Beverage').id};
  return {};
 });
 const order=cart(),first=await turn(order,edit);
 assert.ok(first.pending);
 for(const answer of ['2 Americanos','two Americanos','add a tall latte']){
  const next=await turn(order,answer,first.pending);
  assert.equal(next.status,200,next.error);
  assert.equal(next.pending,null);
  const shape=answer.startsWith('add')?{identity:hot,size:'Tall',quantity:1}:{identity:'406:Hot',quantity:2};
  assert.deepEqual(next.commands,[{type:'add-menu',...shape,instructions:[answer]}]);
 }
});

test('a pending target uses cart-relative names, formats and effective sizes',async t=>{
 const provider=mockProvider(t,(state,questions)=>{
  if(state.transcript===edit)return {};
  if(questions.identity)return {identity:state.transcript.includes('iced')?iced:hot};
  if(questions.quantity)return {quantity:'1'};
  return {action:'add',productGroup:state.productGroups.find(group=>group.type==='Beverage').id};
 });
 const order=applyCommands(createOrder(),[
  {type:'add-menu',identity:hot,size:'Tall'},
  {type:'add-menu',identity:hot},
  {type:'add-menu',identity:iced,size:'Tall'},
 ]);
 const first=await turn(order,edit);
 assert.deepEqual(first.pending?.targetIds,['menu-1','menu-2','menu-3']);
 for(const answer of ['Tall latte','The tall latte']){
  const before=provider.mock.callCount();
  const reply=await turn(order,answer,first.pending);
  assert.equal(reply.status,200);
  assert.deepEqual(reply.commands,[]);
  assert.match(reply.clarification,/Tall hot or Tall iced/i);
  assert.deepEqual(reply.pending.targetIds,first.pending.targetIds);
  assert.equal(provider.mock.callCount(),before);
 }
 for(const [answer,id] of [['iced latte','menu-3'],['grande latte','menu-2'],['hot tall latte','menu-1'],['Tall iced','menu-3'],['the hot Tall one','menu-1']]){
  const reply=await turn(order,answer,first.pending);
  assert.equal(reply.status,200);
  assert.equal(reply.pending,null);
  assert.deepEqual(reply.commands,[{type:'update-menu',itemId:id,changes:{instructions:[edit]}}]);
  assert.equal(applyCommands(order,reply.commands).menuItems.length,3);
 }
 for(const answer of ['Venti latte','iced Americano','iced or hot','tall iced and hot','two iced ones']){
  const before=provider.mock.callCount();
  const reply=await turn(order,answer,first.pending);
  assert.equal(reply.status,200);
  assert.deepEqual(reply.commands,[]);
  assert.ok(reply.pending);
  assert.equal(provider.mock.callCount(),before);
 }
});

test('a repeated question describes choices distinctly from other eligible lines',async t=>{
 mockProvider(t);
 const order=applyCommands(createOrder(),[
  {type:'add-menu',identity:hot,size:'Tall'},
  {type:'add-menu',identity:iced,size:'Tall'},
  {type:'add-menu',identity:'406:Hot',size:'Tall'},
 ]);
 const first=await turn(order,edit);
 const ambiguous=await turn(order,'Tall latte',first.pending);
 assert.match(ambiguous.clarification,/Tall Hot Caffè Latte or Tall iced/i);
 const answer=await turn(order,'Tall Hot Caffè Latte',ambiguous.pending);
 assert.deepEqual(answer.commands,[{type:'update-menu',itemId:'menu-1',changes:{instructions:[edit]}}]);
});

test('duplicate descriptive matches require position and a removed line rejects a late answer',async t=>{
 const provider=mockProvider(t);
 const order=applyCommands(cart(),[{type:'duplicate',itemId:'menu-2'}]);
 const first=await turn(order,edit);
 const duplicate=await turn(order,'venti iced latte',first.pending);
 assert.equal(duplicate.status,200);
 assert.deepEqual(duplicate.commands,[]);
 assert.match(duplicate.clarification,/second.*third|item 2.*item 3/i);
 assert.deepEqual(duplicate.pending.targetIds,first.pending.targetIds);
 const removed=applyCommands(order,[{type:'remove',itemId:'menu-2'}]);
 const late=await turn(removed,'the second one',duplicate.pending);
 assert.equal(late.status,409);
 assert.match(late.error,/order changed.*repeat/i);
 assert.equal(provider.mock.callCount(),1);
});

test('a targetless structured size change asks for the full change and target',async t=>{
 mockProvider(t,()=>({sizeRequested:'requested'}));
 const reply=await turn(cart(),'make it tall');
 assert.equal(reply.status,200);
 assert.deepEqual(reply.commands,[]);
 assert.equal(reply.pending,null);
 assert.match(reply.clarification,/repeat.*change.*item/i);
 assert.equal(reply.diagnostics.mode,'retry');
});

test('the retained edit cannot commit when the provider is uncertain on revalidation',async t=>{
 let certain=true;
 mockProvider(t,()=>certain?{}:{low:{key:'coverage',confidence:.8}});
 const order=cart(),first=await turn(order,edit);
 assert.ok(first.pending);
 certain=false;
 const reply=await turn(order,'second',first.pending);
 assert.equal(reply.status,200);
 assert.deepEqual(reply.commands,[]);
 assert.equal(reply.pending,null);
 assert.match(reply.clarification,/repeat.*change.*item/i);
});

test('a full request history asks the user to make room before appending a note',async t=>{
 mockProvider(t,()=>({target:'menu-1'}));
 const order=applyCommands(createOrder(),[{type:'add-menu',identity:'407:Hot',instructions:Array.from({length:20},(_,i)=>`note ${i+1}`)}]);
 const reply=await turn(order,edit);
 assert.equal(reply.status,200);
 assert.deepEqual(reply.commands,[]);
 assert.equal(reply.pending,null);
 assert.match(reply.clarification,/edit.*(?:remove|shorten).*request/i);
});
