import {test} from 'node:test';
import {readFileSync} from 'node:fs';
import assert from 'node:assert/strict';
import {handleApi} from '../src/server/api.mjs';

const origin='https://coffee.example';
const sample={version:1,consent:true,turns:['one latte','add an extra shot']};
function setup(){
  const writes=[],keys=[];
  const env={SPEECH_SAMPLES:{put:async(...args)=>writes.push(args)},TURN_RATE_LIMITER:{limit:async({key})=>{keys.push(key);return {success:true};}}};
  return {env,writes,keys};
}
function send(env,data=sample,headers={}){
  return handleApi(new Request(origin+'/api/speech-samples',{method:'POST',body:JSON.stringify(data),headers:{
    origin,'content-type':'application/json','cf-connecting-ip':'192.0.2.3',cookie:'name=private',...headers}}),env);
}
async function config(env){return (await handleApi(new Request(origin+'/api/config'),env)).json();}

test('the production Worker has no speech collection binding',()=>{
  const deployment=JSON.parse(readFileSync(new URL('../wrangler.jsonc',import.meta.url),'utf8'));
  assert.ok(!deployment.kv_namespaces?.some(namespace=>namespace.binding==='SPEECH_SAMPLES'));
});

test('sharing requires a private write binding, and provides no client read path',async()=>{
  assert.equal(Boolean((await config({})).speechSharing),false);
  assert.equal((await send({})).status,404);
  const {env}=setup();
  assert.equal((await config(env)).speechSharing,true);
  assert.equal((await handleApi(new Request(origin+'/api/speech-samples'),env)).status,405);
  assert.equal((await handleApi(new Request(origin+'/api/speech-samples/any'),env)).status,404);
  const missing={...env,REQUIRE_TURN_RATE_LIMIT:'true',TURN_RATE_LIMITER:undefined};
  assert.equal(Boolean((await config(missing)).speechSharing),false);
  assert.notEqual((await send(missing)).status,200);
});

test('only the reviewed canonical text is stored with fixed expiry and random unrelated keys',async()=>{
  const {env,writes,keys}=setup();
  for(let i=0;i<2;i++){
    const response=await send(env);
    assert.equal(response.status,201);
    const receipt=writes[i][0].slice('speech:v1:'.length);
    assert.deepEqual(await response.json(),{accepted:true,receipt});
    assert.equal(response.headers.get('cache-control'),'no-store');
  }
  assert.equal(writes.length,2);
  assert.deepEqual(keys,['speech:192.0.2.3','speech:192.0.2.3']);
  for(const [key,value,options] of writes){
    assert.match(key,/^speech:v1:[a-f0-9-]{36}$/);
    assert.deepEqual(JSON.parse(value),sample);
    assert.deepEqual(options,{expirationTtl:2592000});
  }
  assert.notEqual(writes[0][0],writes[1][0]);
});

test('cross-site, oversized, identifying, malformed and nonconsensual examples never reach storage',async()=>{
  const {env,writes}=setup();
  for(const headers of [{origin:'https://other.example'},{origin:''},{'sec-fetch-site':'cross-site'}])assert.equal((await send(env,sample,headers)).status,403);
  assert.equal((await send(env,sample,{'content-type':'text/plain'})).status,415);
  assert.equal((await send(env,{...sample,turns:['a'.repeat(9000)]})).status,413);
  for(const data of [{...sample,consent:false},{...sample,order:{}},{...sample,turns:['my email is private@example.com']},{...sample,turns:['a latte for alice']},{turns:sample.turns}]){
    const bad=await send(env,data);
    assert.equal(bad.status,400);
    assert.doesNotMatch(await bad.text(),/private|alice|latte/);
  }
  env.TURN_RATE_LIMITER.limit=async()=>({success:false});
  assert.equal((await send(env)).status,429);
  assert.equal(writes.length,0);
});

test('storage errors do not leak the submitted sample or disable ordering',async()=>{
  const {env}=setup();
  env.SPEECH_SAMPLES.put=async()=>{throw Error('private one latte');};
  const response=await send(env);
  assert.equal(response.status,503);
  assert.doesNotMatch(await response.text(),/private|latte/);
  assert.equal((await handleApi(new Request(origin+'/api/config'),env)).status,200);
});
