import WebSocket,{WebSocketServer} from 'ws';
import {bridgeVoice,voiceUrl} from './voice-relay.mjs';

function connectProvider(key,signal){
 return new Promise((resolve,reject)=>{
  const socket=new WebSocket(voiceUrl.replace(/^https:/,'wss:'),{
   headers:{Authorization:'Bearer '+key},handshakeTimeout:10000,maxPayload:65536,perMessageDeflate:false,signal
  });
  socket.once('error',reject);
  socket.once('unexpected-response',(_request,response)=>{
   reject(Object.assign(Error('Voice unavailable'),{status:response.statusCode,headers:response.headers}));
   socket.terminate();
  });
  socket.once('open',()=>resolve(socket));
 });
}

export function attachNodeVoice(server,worker,env,connect=connectProvider){
 const sockets=new WebSocketServer({noServer:true,maxPayload:8192,perMessageDeflate:false});
 const admission=new Map();
 const localLimiter={limit({key}){
  const now=Date.now();
  for(const [ip,entry] of admission)if(now>=entry.until)admission.delete(ip);
  let entry=admission.get(key);
  if(!entry){
   if(admission.size>=1024)return {success:false};
   entry={count:0,until:now+60000};admission.set(key,entry);
  }
  return {success:++entry.count<=10};
 }};
 server.on('upgrade',async(req,socket,head)=>{
  socket.on('error',()=>socket.destroy());
  try{
   const headers=new Headers(req.headers);
   headers.set('CF-Connecting-IP',socket.remoteAddress||'local');
   const request=new Request('http://'+req.headers.host+req.url,{headers,method:req.method});
   if(new URL(request.url).pathname!=='/api/voice'){socket.end('HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n');return;}
   let upgraded=false;
   const upgrade=key=>{
    sockets.handleUpgrade(req,socket,head,client=>{void bridgeVoice(client,signal=>connect(key,signal));});
    upgraded=true;
    return new Response(null,{status:204});
   };
   const limiter=env.TURN_RATE_LIMITER??(env.REQUIRE_TURN_RATE_LIMIT==='true'?undefined:localLimiter);
   const response=await worker.fetch(request,{...env,TURN_RATE_LIMITER:limiter,voiceRuntime:{upgrade}},{});
   if(!upgraded)socket.end('HTTP/1.1 '+response.status+' Request rejected\r\nConnection: close\r\n\r\n');
  }catch{socket.destroy();}
 });
 return ()=>{for(const client of sockets.clients)client.terminate();sockets.close();};
}
