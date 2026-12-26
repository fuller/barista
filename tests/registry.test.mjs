import test from 'node:test';import assert from 'node:assert/strict';
import {createRegistry} from '../src/adapters/registry.mjs';
test('production registry provides decider and structured adapters and cannot resolve demo',()=>{
 const registry=createRegistry();assert.equal(registry.has('decider'),true);assert.equal(registry.has('structured'),true);assert.equal(registry.has('demo'),false);assert.throws(()=>registry.resolve('demo',{apiKey:'fake'}),/Unknown decision provider/);
});
test('explicit provider factories remain replaceable without a local fallback',async()=>{
 const registry=createRegistry({fixture:()=>({interpretTurn:async()=>({commands:[],source:'fixture'})})});assert.equal((await registry.resolve('fixture',{}).interpretTurn()).source,'fixture');assert.equal(registry.has('demo'),false);
 assert.deepEqual(registry.configure('fixture',{}),{});
});

test('the registry delegates server configuration to the selected provider',()=>{
 const registry=createRegistry({alternate:{configure:env=>env.ALTERNATE_KEY?{token:env.ALTERNATE_KEY}:null,create:config=>({interpretTurn:async()=>config})}});
 assert.equal(registry.configure('demo',{OPENROUTER_API_KEY:'fixture'}),null);
 assert.equal(registry.configure('decider',{}),null);
 assert.deepEqual(registry.configure('decider',{OPENROUTER_API_KEY:'fixture'}),{apiKey:'fixture'});
 assert.equal(registry.configure('alternate',{OPENROUTER_API_KEY:'fixture'}),null);
 assert.deepEqual(registry.configure('alternate',{ALTERNATE_KEY:'alternative'}),{token:'alternative'});
});

test('invalid factory results are rejected at the registry boundary',()=>{
 const registry=createRegistry({invalid:()=>({})});
 assert.throws(()=>registry.resolve('invalid',{}),/Invalid decision adapter/);
});

test('default registry uses the current full menu and rejects retired question profiles',()=>{
 const registry=createRegistry();assert.ok(registry.resolve('decider',{apiKey:'fixture-key'}).interpretTurn);
 for(const questionProfile of ['baseline','lean-v1','lean-v2','lean-v3','lean-v4','lean-v5','lean-v6','lean-v7'])assert.throws(()=>registry.resolve('decider',{apiKey:'fixture-key',questionProfile}),/Invalid menu question profile/);
 for(const questionProfile of ['lean-v8','lean-v9'])assert.ok(registry.resolve('decider',{apiKey:'fixture-key',questionProfile}).interpretTurn);
});
