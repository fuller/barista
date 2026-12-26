import {useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {useActorRef,useSelector} from '@xstate/react';
import type {Command,Order} from '../contracts';
import {requestTurn} from '../application/turn-client.mjs';
import {createOrder} from '../domain/order.mjs';
import {defaultCatalogService} from '../catalog/service.mjs';
import {orderingMachine,type CloseoutQuote,type SampleEvent} from '../application/ordering-machine.ts';

export function useOrdering(connection:{ready:boolean;available:boolean;error:string},streaming=false,localDecisions=false){
 const [initialOrder]=useState(()=>createOrder(defaultCatalogService.version));
 const routing=useRef({local:localDecisions,remote:connection.available});
 useLayoutEffect(()=>{routing.current={local:localDecisions,remote:connection.available};},[localDecisions,connection.available]);
 const actor=useActorRef(orderingMachine,{input:{order:initialOrder,request:(input,options)=>requestTurn(input,{...options,...routing.current})}});
 const snapshot=useSelector(actor,state=>state);
 useLayoutEffect(()=>{
  actor.send({type:'VOICE.CONFIGURE',streaming});
 },[actor,streaming]);
 useLayoutEffect(()=>{
  actor.send({type:'CONNECTION.CHANGED',...connection,available:connection.available||localDecisions});
 },[actor,connection.ready,connection.available,connection.error,localDecisions]);
 useEffect(()=>{
  const end=()=>{if(actor.getSnapshot().context.conversation)actor.send({type:'CONVERSATION.END'});};
  const hidden=()=>{if(document.hidden)end();};
  document.addEventListener('visibilitychange',hidden);
  window.addEventListener('pagehide',end);
  return ()=>{document.removeEventListener('visibilitychange',hidden);window.removeEventListener('pagehide',end);};
 },[actor]);
 const actions=useMemo(()=>({
  subscribeSamples(listener:(event:SampleEvent)=>void){
   const subscription=actor.on('sample',listener);
   return ()=>subscription.unsubscribe();
  },
  setCloseoutQuote(quote:CloseoutQuote|null){actor.send({type:'PRICE.CHANGED',quote});},
  changeStore(storeId:string|null){actor.send({type:'STORE.CHANGED',storeId});},
  resolveStore(storeId:string){actor.send({type:'STORE.RESOLVED',storeId});},
  confirmDemoOrder(order:Order,storeId:string|null){
   const snapshot=actor.getSnapshot(),current=snapshot.context;
   if(current.order!==order||current.storeId!==storeId||current.pending||snapshot.hasTag('busy'))return null;
   if(current.order.confirmed)return current.order;
   actor.send({type:'ORDER.COMMIT',commands:[{type:'confirm'}]});
   const confirmed=actor.getSnapshot().context.order;
   return confirmed.confirmed?confirmed:null;
  },
  commit(commands:Command[]){const before=actor.getSnapshot().context.order;actor.send({type:'ORDER.COMMIT',commands});return actor.getSnapshot().context.order!==before;},
  submit(text:string){actor.send({type:'ORDER.SUBMIT',text});return actor.getSnapshot().hasTag('busy');},
  chooseTarget(id:string,revision:number){
   const state=actor.getSnapshot();
   const {order,pending}=state.context;
   if(state.hasTag('busy')||state.hasTag('speaking')||revision!==order.revision||pending?.kind!=='menu-target'||!pending.targetIds.includes(id))return;
   const position=order.menuItems?.findIndex(item=>item.id===id)??-1;
   if(position<0)return;
   const text='item '+(position+1);
   if(state.hasTag('listening'))actor.send({type:'VOICE.FINAL',text});
   else actor.send({type:'ORDER.SUBMIT',text});
  },
  selectStreaming(enabled:boolean){actor.send({type:'VOICE.CONFIGURE',streaming:enabled});},
  startConversation(){actor.send({type:'CONVERSATION.START'});},
  endConversation(){actor.send({type:'CONVERSATION.END'});},
  startVoice(){actor.send({type:'VOICE.START'});},
  finishVoice(){actor.send({type:'VOICE.FINISH'});},
  cancel(message?:string){actor.send({type:'REQUEST.CANCEL',message});},
  cancelQuestion(){actor.send({type:'CLARIFICATION.CANCEL'});},
  newOrder(catalogVersion:string){actor.send({type:'ORDER.RESET',catalogVersion});},
  setReplies(enabled:boolean){actor.send({type:'REPLIES.CHANGED',enabled});},
  setError(message:string|((current:string)=>string)){const current=actor.getSnapshot().context.error;const next=typeof message==='function'?message(current):message;if(next!==current)actor.send({type:'ERROR.CHANGED',message:next});},
 }),[actor]);
 const frame=snapshot.context.pendingFrame;
 useLayoutEffect(()=>{
  if(!frame||frame.revision!==snapshot.context.order.revision)return;
  actor.send({type:'UI.LAYOUT_COMMITTED',turnId:frame.id,revision:frame.revision});
  const handle=requestAnimationFrame(()=>actor.send({type:'UI.FRAME_PAINTED',turnId:frame.id,revision:frame.revision}));
  return()=>cancelAnimationFrame(handle);
 },[actor,frame,snapshot.context.order.revision]);
 return {...snapshot.context,...actions,speaking:snapshot.hasTag('speaking'),busy:snapshot.hasTag('busy'),listening:snapshot.hasTag('listening'),preparing:snapshot.hasTag('preparing')};
}
