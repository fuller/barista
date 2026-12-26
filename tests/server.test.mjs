import {test} from 'node:test';import assert from 'node:assert/strict';
import {buildMenuIdentityGroups} from '../src/adapters/menu-decider.mjs';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {createApiHandler,handleApi} from '../src/server/api.mjs';
import {createRegistry} from '../src/adapters/registry.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
const req=(body,headers={})=>new Request('https://barista.example/api/turn',{method:'POST',headers:{'content-type':'application/json',...headers},body:JSON.stringify(body)});
const body=text=>({turnId:'turn-1',baseRevision:0,text,order:createOrder()});
const env={OPENROUTER_API_KEY:'fake-server-key'};
async function withProvider(plan,run){const previous=globalThis.fetch,calls=[];globalThis.fetch=async(url,init)=>{assert.ok(['https://openrouter.ai/api/alpha/decisions','https://openrouter.ai/api/alpha/extractions'].includes(url));assert.equal(init.headers.Authorization,'Bearer fake-server-key');const packet=JSON.parse(init.body);calls.push(packet);if(url.endsWith('/extractions'))return Response.json({answers:{clauses:{type:'list',value:[packet.state],spans:[[0,Array.from(packet.state).length]],confidence:1}}});const choices={coverage:'complete',replacementRequested:'absent',action:'add',identity:'407:Hot',target:'none',sizeRequested:'absent',quantityRequested:'absent',...plan};choices.productGroup=choices.identity==='unchanged'?'unchanged':buildMenuIdentityGroups(directory.products).find(g=>g.products.some(p=>p.identity===choices.identity)).id;Object.assign(choices,{c0_coverage:choices.coverage,c0_action:choices.action,c0_group:choices.productGroup,c0_identity:choices.identity,c0_quantity:choices.quantity??'1',c0_size:choices.size??'unchanged'});const answers=Object.fromEntries(Object.entries(packet.questions).map(([key,q])=>{const choice=choices[key]??(Object.hasOwn(q.criteria,'unchanged')?'unchanged':Object.keys(q.criteria)[0]);return [key,{type:'choice',choice,probabilities:Object.fromEntries(Object.keys(q.criteria).map(k=>[k,k===choice?.98:.02/(Object.keys(q.criteria).length-1)]))}];}));return Response.json({answers});};try{return await run(calls);}finally{globalThis.fetch=previous;}}
test('config exposes availability without credentials',async()=>{const r=await handleApi(new Request('https://barista.example/api/config'),env);const text=await r.text();assert.ok(!text.includes(env.OPENROUTER_API_KEY));assert.equal(JSON.parse(text).liveAvailable,true);});
test('server-selected model reaches OpenRouter and client overrides are ignored',async()=>withProvider({identity:'407:Hot'},async calls=>{
 const configured={...env,DECISION_MODEL:'fixture/other-decider'};
 const config=await(await handleApi(new Request('https://barista.example/api/config'),configured)).json();
 assert.equal(config.model,configured.DECISION_MODEL);
 const response=await handleApi(req({...body('a latte'),provider:'alternate',model:'client/model',apiKey:'client-secret',url:'https://evil.example'}),configured);
 assert.equal(response.status,200);assert.equal(calls.length,1);assert.equal(calls[0].model,configured.DECISION_MODEL);
}));
test('a server-injected adapter uses its own configuration and the same validated turn boundary',async()=>{
 const token='alternate-private-token',calls=[];
 const registry=createRegistry({alternate:{
  configure:env=>env.ALTERNATE_KEY?{token:env.ALTERNATE_KEY}:null,
  create:config=>({async interpretTurn(input,context){
   calls.push({config,input,context});
   return {commands:[{type:'add-menu',identity:input.text==='invalid'?'unknown':'407:Hot',instructions:[input.text]}],clarification:null,source:'alternate'};
  }})
 }});
 const handler=createApiHandler({registry}),configured={DECISION_PROVIDER:'alternate',DECISION_MODEL:'alternate/fixture',ALTERNATE_KEY:token};
 const configRequest=()=>new Request('https://barista.example/api/config');
 const unavailable={DECISION_PROVIDER:'alternate',OPENROUTER_API_KEY:'unused'};
 assert.equal((await(await handler(configRequest(),unavailable)).json()).liveAvailable,false);
 assert.equal((await handler(req(body('a latte')),unavailable)).status,503);
 const configuration=await(await handler(configRequest(),configured)).json();
 assert.equal(configuration.liveAvailable,true);assert.equal(configuration.provider,'alternate');assert.equal(configuration.model,'alternate/fixture');assert.ok(!JSON.stringify(configuration).includes(token));
 assert.equal(calls.length,0);
 const request=req({...body('a latte'),provider:'decider',apiKey:'client-secret',model:'client/model'});
 const response=await handler(request,configured);assert.equal(response.status,200);
 const result=await response.json();assert.equal(result.source,'alternate');assert.equal(result.turnId,'turn-1');assert.equal(result.baseRevision,0);assert.equal(applyCommands(createOrder(),result.commands).menuItems[0].identity,'407:Hot');
 assert.equal(calls.length,1);assert.equal(calls[0].config.token,token);assert.equal(calls[0].config.model,'alternate/fixture');assert.equal(calls[0].input.apiKey,undefined);assert.equal(calls[0].input.provider,undefined);assert.equal(calls[0].context.signal,request.signal);
 assert.equal((await handler(req(body('invalid')),configured)).status,400);
 assert.equal((await handleApi(configRequest(),configured)).status,200);assert.equal((await(await handleApi(configRequest(),configured)).json()).liveAvailable,false);
});
test('configured pricing config is read-only and creates no session before the first quote',async()=>{
 const pricing={STARBUCKS_PRICING_URL:'http://127.0.0.1:4174',PRICING_SERVICE_TOKEN:'test-token-'.repeat(4)};
 for(const cookie of ['', 'barista_quote=bad', 'barista_quote=12345678-1234-4234-8234-123456789abc; barista_quote=12345678-1234-4234-8234-123456789abc']){
  const response=await handleApi(new Request('https://barista.example/api/config',{headers:cookie?{Cookie:cookie}:{}}),pricing);const data=await response.json();
  assert.equal(data.pricing.available,true);assert.equal(data.pricing.estimated,false);assert.equal(data.pricing.cacheScope,null);assert.equal(response.headers.get('Set-Cookie'),null);
 }
});
test('no-mode requests dispatch strict configured provider and validate correlated commands',async()=>withProvider({supported:'supported',action:'add',target:'none',identity:'407:Iced'},async calls=>{const r=await handleApi(req(body('Add an iced latte with oat milk')),env);assert.equal(r.status,200);const d=await r.json();assert.equal(d.turnId,'turn-1');assert.equal(d.baseRevision,0);assert.equal(d.commands[0].identity,'407:Iced');assert.deepEqual(d.commands[0].instructions,['Add an iced latte with oat milk']);assert.equal(calls.length,1);assert.equal(d.source,'decider');applyCommands(createOrder(),d.commands);}));
test('obsolete live mode is accepted but demo is rejected before inference',async()=>withProvider({supported:'supported',action:'add',target:'none',productId:'latte'},async calls=>{assert.equal((await handleApi(req({...body('Add a latte'),mode:'live'}),env)).status,200);assert.equal((await handleApi(req({...body('Add a latte'),mode:'demo'}),env)).status,400);assert.equal(calls.length,1);}));
test('missing server key is actionable unavailable with no demo suggestion',async()=>{const r=await handleApi(req(body('Add a latte')),{});assert.equal(r.status,503);const d=await r.json();assert.match(d.error,/server-only OPENROUTER_API_KEY/);assert.doesNotMatch(d.error,/demo/i);});
test('demo provider environment is unavailable even when key exists',async()=>{const invalid={...env,DECISION_PROVIDER:'demo'};assert.equal((await (await handleApi(new Request('https://barista.example/api/config'),invalid)).json()).liveAvailable,false);assert.equal((await handleApi(req(body('Add a latte')),invalid)).status,503);});
test('provider failure never falls back to local interpretation or leaks upstream body',async()=>{const previous=globalThis.fetch;globalThis.fetch=async()=>new Response('secret-upstream-body',{status:429});try{const r=await createApiHandler()(req(body('Add a latte')),env);assert.notEqual(r.status,200);const text=await r.text();assert.doesNotMatch(text,/secret-upstream-body|fake-server-key/);}finally{globalThis.fetch=previous;}});
test('foreign origin rejected',async()=>{assert.equal((await handleApi(req(body('latte'),{origin:'https://evil.example'}),{})).status,403);});
test('invalid JSON rejected',async()=>{assert.equal((await handleApi(new Request('https://barista.example/api/turn',{method:'POST',headers:{'content-type':'application/json'},body:'{'}),{})).status,400);});
for(const alteration of [{text:'x'.repeat(601)},{baseRevision:2},{mode:'unknown'},{turnId:''},{order:{items:[]}}])test('invalid request '+Object.keys(alteration)[0],async()=>{assert.equal((await handleApi(req({...body('latte'),...alteration}),{})).status,400);});
test('oversized body rejected',async()=>{assert.equal((await handleApi(req({...body('latte'),extra:'x'.repeat(70000)}),{})).status,413);});
test('stale pending context rejects before inference',async()=>{const order=applyCommands(createOrder(),[{type:'add',productId:'latte'}]);const r=await handleApi(req({...body('hot'),order,baseRevision:1,pending:{originalText:'latte',question:'hot or iced?',revision:0,answers:[],targetIds:[]}}),env);assert.equal(r.status,409);});
test('cancel clears pending without provider dispatch',async()=>{const input={...body('cancel'),pending:{originalText:'half sweet',question:'How many pumps?',revision:0,answers:[],targetIds:[]}};const r=await handleApi(req(input),env);const d=await r.json();assert.equal(d.pending,null);assert.deepEqual(d.commands,[]);});
test('full directory endpoint serves 313 source items and ETag cache without a key',async()=>{
 const response=await handleApi(new Request('https://barista.example/api/menu-directory'));assert.equal(response.status,200);const data=await response.json();assert.equal(data.products.length,313);assert.match(response.headers.get('Cache-Control'),/max-age=300/);const cached=await handleApi(new Request('https://barista.example/api/menu-directory',{headers:{'If-None-Match':response.headers.get('ETag')}}));assert.equal(cached.status,304);assert.equal(await cached.text(),'');
});
test('old pending slot cannot append unrelated original text to a fresh menu utterance',async()=>withProvider({identity:'407:Hot'},async calls=>{
 const input={...body('a latte'),pending:{originalText:'make a croissant purple',question:'Which preparation?',revision:0,answers:[],targetIds:[]}};const r=await handleApi(req(input),env);assert.equal(r.status,200);assert.equal(JSON.parse(calls[0].state).transcript,'a latte');assert.equal((await r.json()).pending,null);
}));
test('default single-item routing and identity are decided live on both identical turns',async()=>withProvider({identity:'407:Hot'},async calls=>{
 const input=body('please add one latte');
 for(let index=0;index<2;index++){
  const result=await(await handleApi(req(input),env)).json();
  assert.equal(result.metrics.totalRequests,1);assert.equal(result.metrics.cacheHits,0);assert.equal(result.commands[0].identity,'407:Hot');
  assert.deepEqual(Object.keys(calls[index].questions).sort(),['c0_action','c0_coverage','c0_group','c0_identity','c0_quantity','c0_size']);
 }
 assert.equal(calls.length,2);
}));
test('lean-v9 production API shares exact pure-packet cache while routing remains live each turn',async()=>withProvider({identity:'407:Hot'},async calls=>{
 const input=body('please add one latte');const legacy={...env,MENU_QUESTION_PROFILE:'lean-v9'};const cold=await(await handleApi(req(input),legacy)).json(),warm=await(await handleApi(req(input),legacy)).json();assert.equal(cold.metrics.cacheHits,0);assert.equal(cold.metrics.totalRequests,2);assert.equal(warm.metrics.cacheHits,1);assert.equal(warm.metrics.totalRequests,1);assert.equal(calls.length,3);assert.equal(calls.filter(packet=>Object.hasOwn(packet.questions,'coverage')).length,2);assert.equal(calls.filter(packet=>Object.hasOwn(packet.questions,'identity')).length,1);assert.deepEqual(warm.commands,cold.commands);
}));
test('invalid server scheduling disables live availability and rejects turn before inference',async()=>{
 const invalid={...env,DECISION_SCHEDULING:'unbounded'};assert.equal((await(await handleApi(new Request('https://barista.example/api/config'),invalid)).json()).liveAvailable,false);assert.equal((await handleApi(req(body('latte')),invalid)).status,503);
});

test('API defaults to guarded overlap, exposes safe scheduling and supports explicit sequential rollback',async()=>{
 for(const [value,expected] of [[undefined,'guarded-overlap'],['guarded-overlap','guarded-overlap'],['sequential','sequential'],['invalid',null]]){
  const config=await(await handleApi(new Request('https://barista.example/api/config'),{...env,...(value===undefined?{}:{DECISION_SCHEDULING:value})})).json();assert.equal(config.scheduling,expected);assert.equal(config.liveAvailable,expected!==null);
 }
});

test('explicit lean-v8 rollback retains selected-product detail and three cold requests',async()=>withProvider({identity:'407:Hot'},async calls=>{
 const response=await handleApi(req(body('one latte with oat milk')),{...env,MENU_QUESTION_PROFILE:'lean-v8'});assert.equal(response.status,200);const result=await response.json();assert.equal(result.clarification,null);assert.equal(result.metrics.totalRequests,3);assert.equal(calls.length,3);assert.ok(calls.some(packet=>Object.hasOwn(packet.questions,'quantity')));assert.equal(calls.some(packet=>Object.hasOwn(packet.questions,'singleAddQuantity')),false);applyCommands(createOrder(),result.commands);
}));
test('pricing config has no preselected cafe and store route validates query',async()=>{const config=await(await handleApi(new Request('https://barista.example/api/config'),env)).json();assert.deepEqual(config.pricing,{estimated:false,taxCalculated:true,available:false,cacheScope:null});const pricing={PRICING_SERVICE_TOKEN:'test-secret-'.repeat(4)};for(const suffix of ['', '?q=', '?q=11201&url=https://evil.example'])assert.equal((await handleApi(new Request('https://barista.example/api/stores'+suffix),pricing)).status,400);assert.equal((await handleApi(new Request('https://barista.example/api/stores?q=11201',{method:'PUT'}),pricing)).status,405);});
test('config exposes existing caller cache scope without creating or renewing a session',async()=>{
 const pricing={STARBUCKS_PRICING_URL:'http://127.0.0.1:4174',PRICING_SERVICE_TOKEN:'test-token-'.repeat(4)};
 const first='12345678-1234-4234-8234-123456789abc',second='12345678-1234-4234-8234-123456789abd';
 const config=cookie=>handleApi(new Request('https://barista.example/api/config',{headers:cookie?{Cookie:'barista_quote='+cookie}:{}}),pricing);
 const response=await config(first),data=await response.json();assert.match(data.pricing.cacheScope,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(data),new RegExp(first));assert.equal(response.headers.get('Set-Cookie'),null);
 const repeat=await config(first);assert.equal((await repeat.json()).pricing.cacheScope,data.pricing.cacheScope);assert.equal(repeat.headers.get('Set-Cookie'),null);
 assert.notEqual((await(await config(second)).json()).pricing.cacheScope,data.pricing.cacheScope);
 assert.equal((await(await config()).json()).pricing.cacheScope,null);
});

test('removed prepare endpoint neither initializes pricing nor creates a session',async()=>{
 const response=await handleApi(new Request('https://barista.example/api/pricing/prepare',{method:'POST',headers:{'Content-Type':'application/json'},body:'{}'}),{});
 assert.equal(response.status,404);assert.equal(response.headers.get('set-cookie'),null);
});
