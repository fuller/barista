import test from 'node:test';
import assert from 'node:assert/strict';
import {bridgeVoice} from '../src/server/voice-relay.mjs';
import {handleApi} from '../src/server/api.mjs';
class Socket extends EventTarget {
 sent=[]; closed=false;
 send(raw){this.sent.push(JSON.parse(raw));}
 close(){this.closed=true;}
 message(data){this.dispatchEvent(new MessageEvent('message',{data}));}
}
test('relay configures native PCM and maps multiple turns on one socket',async()=>{
 const client=new Socket(),provider=new Socket();
 await bridgeVoice(client,async()=>provider);
 assert.equal(provider.sent[0].transcribeConfig.sampleRateHertz,16000);
 const language=provider.sent[0].transcribeConfig.language;
 assert.deepEqual(client.sent,[{type:'ready'}]);
 for(const text of ['grande latte','add a shot']){
  client.message(Uint8Array.of(1,2).buffer);
  client.message('finish');
  assert.deepEqual(provider.sent.slice(-2),[{audioChunk:{content:'AQI='}},{endTurn:{}}]);
  provider.message(JSON.stringify({result:{speechStarted:{}}}));
  for(const isFinal of [false,true])provider.message(JSON.stringify({result:{transcription:{transcript:text,isFinal}}}));
  assert.deepEqual(client.sent.slice(-3),[{type:'start'},{type:'partial',text},{type:'final',text}]);
 }
 client.message(new ArrayBuffer(8194));
 assert.deepEqual(client.sent.at(-1),{type:'error'});
 assert.ok(provider.closed&&client.closed);
 assert.equal(language,'en');
});
async function relayFixture(t){
 const client=new Socket(),provider=new Socket();
 await bridgeVoice(client,async()=>provider);
 t.after(()=>client.dispatchEvent(new Event('close')));
 const result=value=>provider.message(JSON.stringify({result:value}));
 const transcript=(text,isFinal=true)=>result({transcription:{transcript:text,isFinal}});
 return {client,result,transcript};
}
test('relay drops one trailing blank after a spoken final during silent PCM',async t=>{
 const {client,transcript}=await relayFixture(t);
 client.message(Uint8Array.of(1,2).buffer);
 transcript('One iced chai with oat milk.');
 client.message(new ArrayBuffer(1600));
 transcript('');
 assert.deepEqual(client.sent,[{type:'ready'},{type:'final',text:'One iced chai with oat milk.'}]);
 transcript('');
 assert.deepEqual(client.sent.at(-1),{type:'final',text:''});
});
test('relay preserves silence, repeated orders and blanks after a turn boundary',async t=>{
 const {client,result,transcript}=await relayFixture(t);
 transcript('');
 transcript('latte');
 transcript('latte');
 assert.deepEqual(client.sent.slice(1),[{type:'final',text:''},{type:'final',text:'latte'},{type:'final',text:'latte'}]);
 for(const boundary of [
  ()=>result({speechStarted:{}}),
  ()=>transcript('chai',false),
  ()=>client.message(Uint8Array.of(1,2).buffer),
  ()=>client.message('finish')
 ]){
  transcript('chai');
  boundary();
  const count=client.sent.length;
  transcript('');
  assert.deepEqual(client.sent.slice(count),[{type:'final',text:''}]);
 }
});
test('relay forwards a blank when the previous final is stale',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000});
 const {client,transcript}=await relayFixture(t);
 transcript('latte');
 t.mock.timers.tick(2100);
 transcript('');
 assert.deepEqual(client.sent.at(-1),{type:'final',text:''});
});
test('unavailable upstream yields generic failure and cleans client',async()=>{
 const client=new Socket();
 await bridgeVoice(client,async()=>{throw Error('private provider error');});
 assert.deepEqual(client.sent,[{type:'error'}]);
 assert.ok(client.closed);
});
test('upgrade requires same-origin and admission before connecting provider',async()=>{
 const env={VOICE_STREAMING:'true',OPENROUTER_API_KEY:'test',REQUIRE_TURN_RATE_LIMIT:'true',TURN_RATE_LIMITER:{limit:async({key})=>{assert.equal(key,'voice:1');return {success:false};}},voiceRuntime:{upgrade:()=>assert.fail()}};
 const call=(path,headers)=>handleApi(new Request('https://barista.test'+path,{headers}),env);
 assert.equal((await (await call('/api/config')).json()).voiceStreaming,true);
 const headers={Upgrade:'websocket','CF-Connecting-IP':'1'};
 assert.equal((await call('/api/voice',headers)).status,403);
 assert.equal((await call('/api/voice',{...headers,Origin:'https://barista.test'})).status,429);
 delete env.TURN_RATE_LIMITER;
 assert.equal((await (await call('/api/config')).json()).voiceStreaming,false);
});

test('Node upgrade accepts browser PCM and forwards provider finals',{timeout:5000},async t=>{
 const {createServer}=await import('node:http');
 const {once}=await import('node:events');
 const {default:WebSocket}=await import('ws');
 const {attachNodeVoice}=await import('../src/server/voice-node.mjs');
 const server=createServer();
 const provider=new Socket();
 const env={VOICE_STREAMING:'true',OPENROUTER_API_KEY:'fixture'};
 const closeVoice=attachNodeVoice(server,{fetch:handleApi},env,async key=>{
  assert.equal(key,'fixture');return provider;
 });
 t.after(()=>{closeVoice();server.close();});
 server.listen(0,'127.0.0.1');
 await once(server,'listening');
 const address='127.0.0.1:'+server.address().port;
 const socket=new WebSocket('ws://'+address+'/api/voice',{origin:'http://'+address});
 t.after(()=>socket.terminate());
 const [ready]=await once(socket,'message');
 assert.deepEqual(JSON.parse(ready),{type:'ready'});
 const forwarded=new Promise(resolve=>{
  provider.send=raw=>{
   provider.sent.push(JSON.parse(raw));
   if(provider.sent.at(-1).endTurn)resolve();
  };
 });
 socket.send(Buffer.from([1,2]));socket.send('finish');await forwarded;
 assert.deepEqual(provider.sent.slice(-2),[{audioChunk:{content:'AQI='}},{endTurn:{}}]);
 const received=once(socket,'message');
 provider.message(JSON.stringify({result:{transcription:{transcript:'latte',isFinal:true}}}));
 assert.deepEqual(JSON.parse((await received)[0]),{type:'final',text:'latte'});
});

test('initial five-second capture flush is bounded',async()=>{
 const client=new Socket(),provider=new Socket();
 await bridgeVoice(client,async()=>provider);
 for(let frame=0;frame<100;frame++)client.message(new ArrayBuffer(1600));
 assert.equal(provider.sent.length,101);
 assert.equal(client.closed,false);
 client.message(new ArrayBuffer(8192));
 assert.deepEqual(client.sent.at(-1),{type:'error'});
 assert.ok(provider.closed);
});

test('a phantom restart over zero PCM cannot split the previous final',async t=>{
 t.mock.timers.enable({apis:['Date'],now:1000});
 const {client,result,transcript}=await relayFixture(t);
 transcript('One iced chai with oat milk.');
 t.mock.timers.tick(50);
 client.message(new ArrayBuffer(1600));
 t.mock.timers.tick(25);
 result({speechStarted:{}});
 t.mock.timers.tick(15);
 transcript('');
 assert.deepEqual(client.sent.filter(e=>e.type==='final').map(e=>e.text),['One iced chai with oat milk.']);
 client.message(Uint8Array.of(12,1).buffer);
 result({speechStarted:{}});
 transcript('Another latte');
 assert.equal(client.sent.at(-1).text,'Another latte');
});
