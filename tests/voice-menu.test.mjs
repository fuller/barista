import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import {voicePrompts,buildVoicePrompts} from '../src/catalog/voice-prompts.mjs';

test('menu vocabulary fits a single Inworld request and never contains cart data',()=>{
 const terms=voicePrompts.map(t=>t.toLowerCase());
 assert.equal(new Set(terms).size,terms.length);
 assert.ok(terms.length<=100 && JSON.stringify(terms).length<=2000);
 for(const name of ['trenta','caramel macchiato','mocha','decaf','shaken espresso','oat milk','halve the milk'])assert.ok(terms.includes(name),name);
 const custom=buildVoicePrompts([{productType:'Beverage',name:'New Test Latte®',sizes:[]}]);
 assert.ok(custom.includes('New Test Latte'));
});
for(const rate of [16000,44100,48000])test('worklet emits 50 ms mono PCM16 frames at '+rate+' Hz',()=>{
 const packets=[];
 let Processor;
 runInNewContext(readFileSync('src/adapters/voice-processor.js','utf8'),{
  sampleRate:rate,AudioWorkletProcessor:class {port={postMessage:b=>packets.push(b)}},
  registerProcessor:(name,ctor)=>{assert.equal(name,'barista-pcm');Processor=ctor;}
 });
 const processor=new Processor();
 for(let i=0;i<rate;i+=128)processor.process([[new Float32Array(Math.min(128,rate-i)).fill(.5)]]);
 assert.equal(packets.length,20);
 for(const packet of packets){
  assert.equal(packet.byteLength,1600);
  assert.ok(new Int16Array(packet).every(value=>value===16384));
 }
});
