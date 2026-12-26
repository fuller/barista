import {voicePrompts} from '../catalog/voice-prompts.mjs';

export const voiceUrl='https://openrouter.ai/api/alpha/realtime?model=inworld/inworld-stt-1.5-realtime:free';
const send=(socket,message)=>socket.send(JSON.stringify(message));
function close(socket){try{socket?.close(1000);}catch{/* Already disconnected. */}}
function isRateLimit(error){
 const codes=[error?.status,error?.statusCode,error?.code,error?.type];
 return codes.some(code=>code===429||code==='429'||code==='rate_limit_exceeded'||code==='rate_limited');
}

// Shared by this process or Worker isolate. Retain only the provider deadline.
let limitedUntil=0;
export const voiceCooldownMs=()=>Math.max(0,limitedUntil-Date.now());
function limitVoice(headers){
 const now=Date.now();
 function header(name){
  const value=typeof headers?.get==='function'?headers.get(name):headers?.[name]??headers?.[name.toLowerCase()];
  return typeof value==='string'?value.trim():typeof value==='number'?String(value):'';
 }
 const retry=header('Retry-After'),reset=header('X-RateLimit-Reset');
 let delay=/^\d+$/.test(retry)?Number(retry)*1000:Date.parse(retry)-now;
 if(!(delay>0)&&/^\d{10}(?:\d{3})?$/.test(reset))delay=Number(reset)*(reset.length===10?1000:1)-now;
 const ms=Number.isFinite(delay)&&delay>0?Math.min(delay,86400000):900000;
 limitedUntil=Math.max(limitedUntil,now+ms);
 return limitedUntil-now;
}

export async function bridgeVoice(client,connect){
 const abort=new AbortController();
 let upstream,ended=false,last=Date.now(),flushUntil=0,bytes=160000,frames=200,idle,hasAudio=false;
 const blankWindowMs=2000,restartGraceMs=200;
 let lastSpokenFinal=-Infinity,silentTail=false;
 const lifetime=setTimeout(()=>stop(true),5*60000);
 function stop(failed,retryAfterMs=0){
  if(ended)return;
  ended=true;
  clearTimeout(lifetime);clearTimeout(idle);
  if(failed){try{send(client,retryAfterMs?{type:'error',reason:'rate-limit',retryAfterMs}:{type:'error'});}catch{/* Client disconnected. */}}
  abort.abort();close(upstream);close(client);
 }
 function resetIdle(ms){clearTimeout(idle);idle=setTimeout(()=>stop(true),ms);}
 const remaining=voiceCooldownMs();
 if(remaining)return stop(true,remaining);
 resetIdle(10000);
 client.binaryType='arraybuffer';
 client.addEventListener('close',()=>stop(false));
 client.addEventListener('error',()=>stop(true));
 client.addEventListener('message',({data})=>{
  if(ended)return;
  try{
   if(!upstream)return stop(true);
   const now=Date.now(),elapsed=Math.max(0,now-last);last=now;
   const flushing=now<=flushUntil;
   if(upstream.bufferedAmount>(flushing?256000:65536))return stop(true);
   frames=Math.min(flushing?200:80,frames+elapsed*0.08)-1;
   bytes=Math.min(flushing?160000:32000,bytes+elapsed*32);
   if(frames<0)return stop(true);
   if(data==='finish'&&hasAudio){
    lastSpokenFinal=-Infinity;
    send(upstream,{endTurn:{}});hasAudio=false;
   }
   else{
    if(!(data instanceof ArrayBuffer)||!data.byteLength||data.byteLength%2||data.byteLength>8192||data.byteLength>bytes)return stop(true);
    bytes-=data.byteLength;hasAudio=true;
    const pcm=new Uint8Array(data);
    if(Number.isFinite(lastSpokenFinal)){
     silentTail=now-lastSpokenFinal<blankWindowMs && !pcm.some(byte=>byte!==0);
     if(!silentTail)lastSpokenFinal=-Infinity;
    }
    send(upstream,{audioChunk:{content:btoa(String.fromCharCode(...pcm))}});
   }
   resetIdle(30000);
  }catch{stop(true);}
 });
 try{
  upstream=await connect(abort.signal);
  if(ended){close(upstream);return;}
  upstream.addEventListener('error',()=>stop(true));
  upstream.addEventListener('close',()=>stop(true));
  upstream.addEventListener('message',({data})=>{
   if(ended)return;
   try{
    if(typeof data!=='string'||data.length>65536||client.bufferedAmount>65536)return stop(true);
    const message=JSON.parse(data);
    if(message.error||message.result?.error){
     const limited=[message.error,message.result?.error].find(isRateLimit);
     return stop(true,limited?limitVoice(limited.metadata?.headers??limited.headers):0);
    }
    if(message.result?.speechStarted){
     if(!silentTail || Date.now()-lastSpokenFinal>=restartGraceMs)lastSpokenFinal=-Infinity;
     send(client,{type:'start'});
    }
    const t=message.result?.transcription;
    if(t){
     if(typeof t.transcript!=='string'||t.transcript.length>2000||typeof t.isFinal!=='boolean')return stop(true);
     const now=Date.now();
     const empty=!t.transcript.trim();
     const trailingBlank=t.isFinal&&empty&&now-lastSpokenFinal<blankWindowMs;
     lastSpokenFinal=t.isFinal&&!empty?now:-Infinity;
     silentTail=false;
     if(!trailingBlank)send(client,{type:t.isFinal?'final':'partial',text:t.transcript});
    }
   }catch{stop(true);}
  });
  send(upstream,{audioProtocol:'JSON',transcribeConfig:{language:'en',audioEncoding:'LINEAR16',sampleRateHertz:16000,numberOfChannels:1,prompts:voicePrompts}});
  last=Date.now();flushUntil=last+1000;
  send(client,{type:'ready'});resetIdle(30000);
 }catch(error){stop(true,isRateLimit(error)?limitVoice(error.headers):0);}
}

export function workerVoiceUpgrade(key){
 const [client,server]=Object.values(new WebSocketPair());
 server.binaryType='arraybuffer';
 server.accept();
 void bridgeVoice(server,async signal=>{
  const response=await fetch(voiceUrl,{headers:{Upgrade:'websocket',Authorization:'Bearer '+key},redirect:'manual',signal});
  const socket=response.webSocket;
  if(!socket){
   await response.body?.cancel();
   throw Object.assign(Error('Voice unavailable'),{status:response.status,headers:response.headers});
  }
  socket.accept();
  return socket;
 });
 return new Response(null,{status:101,webSocket:client});
}
