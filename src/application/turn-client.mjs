import {interpretLocal} from '../domain/local-interpreter.mjs';
import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {MAX_CART_BYTES} from '../limited-json.mjs';
import {turnRequestView} from './turn-request.mjs';

export async function requestTurn(input,{signal,fetchImpl=fetch,onTiming=()=>{},local=false,remote=true,preview=false}={}){
 signal?.throwIfAborted();
 const request=turnRequestView(input);
 if(local){
  const start=performance.now();
  const commands=interpretLocal(request,directory);
  if(commands){
   const totalMs=performance.now()-start;
   return {turnId:request.turnId,baseRevision:request.baseRevision,source:'local',commands,clarification:null,pending:null,
    metrics:{route:'local',totalRequests:0,decisionRequests:0,extractionRequests:0,decisionMs:0,extractionMs:0,clauseCount:commands.length,strategy:commands.length>1?'batch':'single',totalMs,costUsd:0}};
  }
 }
 if(!remote)throw new Error('Try a simpler order or edit the item in your cart. The decision model is unavailable.');
 if(preview)request.preview=true;
 const body=JSON.stringify(request);
 if(new TextEncoder().encode(body).byteLength>MAX_CART_BYTES)throw new Error('This order is too large to send. Edit or remove items in your cart, then try again.');
 onTiming('fetchStart');
 const response=await fetchImpl('/api/turn',{method:'POST',headers:{'Content-Type':'application/json'},signal,body});
 signal?.throwIfAborted();onTiming('fetchHeaders');
 const data=await response.json();
 signal?.throwIfAborted();onTiming('responseParsed');
 if(!response.ok||data?.error){
  const error=new Error(data?.error||'Request failed. Please try again.');
  if(preview&&response.status===429&&data?.retryFinal===true)error.retryFinal=true;
  throw error;
 }
 if(data?.turnId!==request.turnId||data?.baseRevision!==request.baseRevision)throw new Error('Response did not match this order. Please try again.');
 if(!Array.isArray(data.commands))throw new Error('Invalid order response. Please try again.');
 return data;
}
