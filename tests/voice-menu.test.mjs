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
function worklet(rate,handoff=false){
 const packets=[];
 let Processor;
 runInNewContext(readFileSync('src/adapters/voice-processor.js','utf8'),{
  sampleRate:rate,AudioWorkletProcessor:class {port={postMessage:b=>packets.push(b)}},
  registerProcessor:(name,ctor)=>{assert.equal(name,'barista-pcm');Processor=ctor;}
 });
 const processor=new Processor(handoff ? {processorOptions:{handoff:true}} : undefined);
 return {processor,packets};
}

for(const rate of [16000,44100,48000])test('worklet emits 50 ms mono PCM16 frames at '+rate+' Hz',()=>{
 const {processor,packets}=worklet(rate);
 for(let i=0;i<rate;i+=128)processor.process([[new Float32Array(Math.min(128,rate-i)).fill(.5)]]);
 assert.equal(packets.length,20);
 for(const packet of packets){
  assert.equal(packet.byteLength,1600);
  assert.ok(new Int16Array(packet).every(value=>value===16384));
 }
});

function render(processor,input,length=input.length){
 const output=new Float32Array(length).fill(NaN);
 assert.equal(processor.process([input ? [input] : []],[[output]]),true);
 return output;
}

for(const rate of [16000,44100,48000]){
 for(const delay of [400,600,800,1200,3600]){
  test(`native handoff preserves every sample at ${rate} Hz after ${delay} ms`,()=>{
   const {processor,packets}=worklet(rate,true);
   const start=rate*delay/1000;
   const speech=Float32Array.from({length:start+6*rate},(_,i)=>(i+1)/2**20);
   const replayed=new Float32Array(speech.length-start);
   for(let offset=0;offset<speech.length;){
    if(offset===start){
     assert.equal(packets.length,delay/50);
     processor.port.onmessage({data:'replay'});
    }
    const end=Math.min(offset+128,offset<start ? start : speech.length);
    const output=render(processor,speech.subarray(offset,end));
    if(offset<start)assert.ok(output.every(value=>value===0));
    else replayed.set(output,offset-start);
    offset=end;
   }
   assert.equal(packets.length,delay/50);
   assert.deepEqual(replayed,speech.subarray(0,replayed.length));
  });
 }
}

test('expired handoff stays silent and keeps streaming PCM, new turn starts clean',()=>{
 const {processor,packets}=worklet(16000,true);
 const block=new Float32Array(128).fill(.5);
 for(let i=0;i<625;i++)render(processor,block);
 assert.equal(packets.filter(packet=>packet==='expired').length,1);
 processor.port.onmessage({data:'replay'});
 for(let i=0;i<25;i++)assert.deepEqual(render(processor,block),new Float32Array(128));
 assert.equal(packets.filter(packet=>packet.byteLength===1600).length,104);
 const fresh=worklet(16000,true);
 fresh.processor.port.onmessage({data:'replay'});
 const next=block.fill(-.25);
 assert.deepEqual(render(fresh.processor,next),next);
 assert.deepEqual(fresh.packets,[]);
});

test('missing input inserts one silent quantum at its place in the replay',()=>{
 const {processor}=worklet(48000,true);
 const first=new Float32Array(128).fill(.125);
 const second=new Float32Array(128).fill(.75);
 render(processor,first);
 render(processor,null,128);
 processor.port.onmessage({data:'replay'});
 assert.deepEqual(render(processor,second),first);
 assert.deepEqual(render(processor,null,128),new Float32Array(128));
 assert.deepEqual(render(processor,null,128),second);
});
