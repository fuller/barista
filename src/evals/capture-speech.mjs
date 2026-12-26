import {createHash} from 'node:crypto';
import {once} from 'node:events';
import {setTimeout as sleep} from 'node:timers/promises';

export async function captureSpeech(clips,audio,connect,wait=sleep){
 const rows=[],connections=[];
 let failed=false;
 for(let attempt=0;attempt<2 && rows.length<audio.length && !failed;attempt++){
  const start=performance.now();
  const ws=connect();
  const timeout=setTimeout(()=>ws.terminate(),105000);
  let readyMs,started,row;
  ws.on('error',()=>{failed=true;});
  ws.on('message',data=>{
   const event=JSON.parse(data);
   if(event.type==='error'){failed=true;ws.terminate();return;}
   if(event.type==='ready'){readyMs=Math.round(performance.now()-start);return;}
   if(!row)return;
   const elapsed=performance.now()-started;
   if(event.type==='partial'&&!row.finals.length){
    row.partialMs??=Math.round(elapsed);
    row.partials.push(event.text);
   }
   if(event.type==='final'){
    row.finals.push(event.text);
    row.finalMs=Math.round(elapsed-row.endMs);
   }
  });
  try{
   await once(ws,'message',{signal:AbortSignal.timeout(12000)});
   if(readyMs===undefined)throw Error('Relay did not become ready');
   connections.push({first:clips[rows.length].id,readyMs});
   while(rows.length<audio.length && ws.readyState===1){
    const {pcm,endMs}=audio[rows.length];
    row={id:clips[rows.length].id,finals:[],partials:[],endMs,hash:createHash('sha256').update(pcm).digest('hex')};
    rows.push(row);
    const samples=Buffer.concat([pcm,Buffer.alloc(64000)]);
    started=performance.now();
    for(let offset=0;offset<samples.length;offset+=1600){
     const frame=samples.subarray(offset,offset+1600);
     await wait(Math.max(0,started+(offset+frame.length)/32-performance.now()));
     if(ws.readyState!==1)break;
     ws.send(frame);
    }
    if(row.finals.length!==1)break;
   }
  }catch{
   failed=true;
  }finally{
   clearTimeout(timeout);
   row=undefined;
   if(ws.readyState!==1)failed=true;
   ws.close();
  }
 }
 return {rows,connections,failed,readyMs:connections[0]?.readyMs};
}
