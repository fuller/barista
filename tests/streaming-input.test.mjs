import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';

const {code}=await transform(await readFile(new URL('../src/adapters/streaming-input.ts',import.meta.url),'utf8'),{loader:'ts',format:'esm'});
const {createStreamingInput}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));

function fixture(t,getMedia){
  const sockets=[],nodes=[],events=[],errors=[],track={enabled:true,stop(){this.stopped=true;}};
  class Socket {
    constructor(url){this.url=url;this.sent=[];this.readyState=1;this.bufferedAmount=0;sockets.push(this);}
    send(x){this.sent.push(x);}
    close(){this.closed=true;}
    message(type,text){this.onmessage?.({data:JSON.stringify({type,text})});}
  }
  class Context {
    audioWorklet={addModule:async()=>{}};
    destination={};
    createMediaStreamSource(){return {connect(){},disconnect(){}};}
    resume(){return Promise.resolve();}
    close(){return Promise.resolve();}
  }
  class Worklet {
    constructor(){this.port={close(){}};nodes.push(this);}
    connect(){}
    disconnect(){}
  }
  globalThis.window={AudioContext:Context,AudioWorkletNode:Worklet,WebSocket:Socket,location:new URL('https://cafe.example/order'),navigator:{mediaDevices:{getUserMedia:getMedia??(async()=>({getTracks:()=>[track]}))}}};
  const input=createStreamingInput({onState(){},onTiming:x=>events.push(x),onTranscript:x=>events.push(x),onError:(...x)=>errors.push(x)});
  t.after(()=>input.dispose());
  return {input,sockets,nodes,events,errors,track};
}

test('buffers until ready, finishes once and pauses between orders on one connection',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [s]=f.sockets;assert.equal(String(s.url),'wss://cafe.example/api/voice');
  const frame=new ArrayBuffer(1600);
  const first=f.nodes[0].port.onmessage;first({data:frame});
  f.input.finish();f.input.finish();assert.deepEqual(s.sent,[]);
  s.message('ready');assert.deepEqual(s.sent,[frame,'finish']);
  s.message('partial','a');s.message('final','a latte');s.message('final','duplicate');
  assert.deepEqual(f.events.filter(x=>['speechStart','speechEnd','a latte','duplicate'].includes(x)),['speechStart','speechEnd','a latte']);
  first({data:frame});assert.equal(s.sent.length,2);
  f.input.start();await tick();assert.equal(f.sockets.length,1);
  first({data:frame});assert.equal(s.sent.length,2);
  f.nodes.at(-1).port.onmessage({data:frame});assert.equal(s.sent.length,3);
  f.input.pauseTurn();s.message('final','echo');assert.ok(!f.events.includes('echo'));
  f.input.stop();assert.equal(s.closed,true);assert.equal(f.track.stopped,true);
});
test('transport failure releases capture, ignores late callbacks',async t=>{
  const f=fixture(t);f.input.start();await tick();const [s]=f.sockets;
  s.message('ready');s.bufferedAmount=1024*1024;
  f.nodes[0].port.onmessage({data:new ArrayBuffer(1600)});
  s.message('final','late');assert.equal(f.errors[0][1],'transport');
  assert.equal(f.track.stopped,true);assert.ok(!f.events.includes('late'));
});
test('provider quota before ready drops queued audio and reports once even on late close',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [socket]=f.sockets;
  const late=socket.onmessage;
  f.nodes[0].port.onmessage({data:new ArrayBuffer(1600)});
  late({data:JSON.stringify({type:'error',reason:'rate-limit'})});
  late({data:JSON.stringify({type:'ready'})});
  assert.equal(f.track.stopped,true);
  assert.equal(socket.closed,true);
  assert.deepEqual(socket.sent,[]);
  assert.deepEqual(f.errors.map(([,reason])=>reason),['rate-limit']);
});
test('quota while paused waits for the next listen and does not redial the provider',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [s]=f.sockets;s.message('ready');
  f.nodes[0].port.onmessage({data:new ArrayBuffer(1600)});
  s.message('final','one latte');
  s.onmessage({data:JSON.stringify({type:'error',reason:'rate-limit'})});
  assert.deepEqual(f.errors,[]);
  f.input.start();await tick();
  assert.equal(f.sockets.length,1);
  assert.deepEqual(f.errors.map(([,reason])=>reason),['rate-limit']);
});
test('rate limit after explicitly finishing capture does not request a new microphone',async t=>{
  const f=fixture(t);f.input.start();await tick();f.input.finish();
  f.sockets[0].onmessage({data:JSON.stringify({type:'error',reason:'rate-limit'})});
  assert.equal(f.errors.length,1);
  assert.notEqual(f.errors[0][1],'rate-limit');
});
test('permission denial leaves fallback choice to caller',async t=>{
  const f=fixture(t,async()=>{throw new DOMException('denied','NotAllowedError');});
  f.input.start();await tick();assert.match(f.errors[0][0],/permission/i);assert.equal(f.errors[0][1],undefined);
});
test('stopped permission request releases its late stream without reopening capture',async t=>{
  let grant;const f=fixture(t,()=>new Promise(resolve=>{grant=resolve;}));
  f.input.start();f.input.stop();grant({getTracks:()=>[f.track]});await tick();
  assert.equal(f.track.stopped,true);assert.equal(f.nodes.length,0);assert.deepEqual(f.errors,[]);
});
test('readiness queue accepts five seconds, fails once on overflow',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const receive=f.nodes[0].port.onmessage,frame={data:new ArrayBuffer(1600)};
  for(let i=0;i<100;i++)receive(frame);
  assert.deepEqual(f.errors,[]);receive(frame);receive(frame);
  assert.equal(f.errors.length,1);assert.equal(f.errors[0][1],'transport');
  assert.deepEqual(f.sockets[0].sent,[]);
});
test('empty final reports silence once',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [s]=f.sockets;s.message('ready');f.input.finish();s.message('final',' ');s.message('final',' ');
  assert.equal(f.errors.length,1);assert.equal(f.errors[0][1],'silence');
});
test('cancelled in-flight turn cannot submit its transcript to next turn',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [s]=f.sockets;s.message('ready');f.nodes[0].port.onmessage({data:new ArrayBuffer(1600)});
  const late=s.onmessage;f.input.pauseTurn();f.input.start();await tick();
  late({data:JSON.stringify({type:'final',text:'stale'})});
  assert.equal(s.closed,true);assert.equal(f.sockets.length,2);assert.ok(!f.events.includes('stale'));
});
test('device loss releases the relay and cannot commit late speech',async t=>{
  const f=fixture(t);f.input.start();await tick();
  const [s]=f.sockets;s.message('ready');
  f.nodes[0].port.onmessage({data:new ArrayBuffer(1600)});
  f.track.onended();
  s.message('final','late');
  assert.equal(s.closed,true);assert.equal(f.errors.length,1);
  assert.equal(f.errors[0][1],undefined);
  assert.ok(!f.events.includes('late'));
});
test('1000 reproducible transport schedules never submit a stale, partial or duplicate transcript',async t=>{
 const f=fixture(t);
 let seed=20261226;
 const next=()=>(seed=(Math.imul(seed,1664525)+1013904223)>>>0)>>>8;
 const expected=[];
 let late;
 for(let i=0;i<1000;i++){
  f.input.start();await tick();
  const socket=f.sockets.at(-1);
  const frame=f.nodes.at(-1).port.onmessage;
  if(next()%2)socket.message('ready');
  frame({data:new ArrayBuffer(1600)});
  socket.message('ready');
  late?.({data:JSON.stringify({type:'final',text:'stale'})});
  late=socket.onmessage;
  socket.message('start');
  for(let j=next()%6;j>0;j--)socket.message('partial','partial');
  switch(next()%4){
   case 0:f.input.stop();break;
   case 1:socket.onerror();break;
   case 2:f.input.pauseTurn();break;
   default:socket.message('final','accepted '+i);expected.push('accepted '+i);
  }
  socket.message('final','duplicate');
  frame({data:new ArrayBuffer(1600)});
 }
 assert.ok(expected.length>100);
 assert.deepEqual(f.events.filter(x=>/^(accepted|partial|duplicate|stale)/.test(x)),expected);
});
