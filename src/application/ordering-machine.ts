import {assign,emit,enqueueActions,fromCallback,fromPromise,setup} from 'xstate';
import type {ActorRefFrom,SnapshotFrom} from 'xstate';
import type {Command,DecisionMetrics,Order,PendingClarification,TurnResponse} from '../contracts.ts';
import {applyCommands,createOrder} from '../domain/order.mjs';
import {quoteDemoOrder} from '../domain/demo-pricing.mjs';
import {formatMoney} from '../domain/pricing.mjs';
import {diffOrder} from '../ui/order-diff.mjs';
import {modifierFeedback} from './modifier-feedback.mjs';
import {requestTurn} from './turn-client.mjs';
import {buildTurnRequest} from './turn-request.mjs';
import {correctTranscript,speechLead} from './transcript.mjs';
import {buildVoicePreview} from './voice-preview.mjs';
import {createVoicePreparation} from './voice-preparation.machine.ts';
import type {PreparedVoiceCandidate} from './voice-preparation.machine.ts';
import {voiceCoolingDown} from '../adapters/voice-cooldown.ts';
import {createStreamingInput,nativeSpeechAvailable,streamingSupported} from '../adapters/streaming-input.ts';
import {createVoiceInput,createVoiceOutput,type VoiceReplay,type VoiceCallbacks,type VoiceErrorReason} from '../adapters/voice.ts';
import {createLocalTurnTiming} from '../ui/local-turn-timing.ts';
import type {LocalTurnTiming} from '../ui/local-turn-timing.ts';

type Timing=ReturnType<typeof createLocalTurnTiming>;
type VoiceSnapshot={revision:number;order:Order;pending:PendingClarification|null};
type Preparation=ReturnType<typeof createVoicePreparation<VoiceSnapshot,TurnResponse>>;
type Candidate=PreparedVoiceCandidate<TurnResponse>;
type Submission={id:string;revision:number;order:Order;pending:PendingClarification|null;text:string;spoken:boolean;controller:AbortController;prepared:Candidate|null};
type Result={data:TurnResponse;next:Order;submission:Submission};
type Preview=ReturnType<typeof buildVoicePreview>;
export type CloseoutQuote={revision:number;storeId:string;expiresAt:number;totalCents:number};
export type OrderingInput={order:Order;silenceMs?:number;request?:typeof requestTurn;createVoiceInput?:typeof createVoiceInput;createVoiceOutput?:typeof createVoiceOutput;timing?:Timing;makeId?:()=>string;preparationOptions?:Pick<Parameters<typeof createVoicePreparation>[0],'setTimer'|'clearTimer'|'delayMs'>};
type Runtime={callbacks?:VoiceCallbacks;voice:ReturnType<typeof createVoiceInput>|null;output:ReturnType<typeof createVoiceOutput>|null;preparation:Preparation|null;traces:Map<string,ReturnType<Timing['fork']>>};
const preparedCommits=new WeakMap<Runtime,Order>();
type BaristaNotice={kind:'question'|'price'|'change';text:string};
export type OrderingContext={notice:BaristaNotice|null;conversation:boolean;closeoutArmed:boolean;finishAfterFrame:boolean;closeoutQuote:CloseoutQuote|null;reply:string|null;storeId:string|null;order:Order;change:{before:Order;after:Order;diff:ReturnType<typeof diffOrder>}|null;pending:PendingClarification|null;messages:{role:'assistant'|'user';text:string}[];error:string;metrics:DecisionMetrics|null;interim:string;voiceLead:string;preview:Preview;voiceSupported:boolean;preferStreaming:boolean;streaming:boolean;replies:boolean;localTiming:LocalTurnTiming|null;pendingFrame:{id:string;revision:number}|null;connection:{ready:boolean;available:boolean;error:string};voiceRevision:number|null;submission:Submission|null;input:OrderingInput;timing:Timing;runtime:Runtime};
export type SampleEvent={type:'sample';kind:'final';text:string}|{type:'sample';kind:'mixed'|'reset'};
export type OrderingEvent=
 |{type:'STORE.CHANGED';storeId:string|null}
 |{type:'STORE.RESOLVED';storeId:string}
 |{type:'CONNECTION.CHANGED';ready:boolean;available:boolean;error:string}
 |{type:'ORDER.SUBMIT';text:string}|{type:'VOICE.FINAL';text:string;microphone?:true}
 |{type:'CONVERSATION.START'}|{type:'CONVERSATION.END'}|{type:'REPLY.ENDED'}|{type:'REPLY.ERROR'}|{type:'VOICE.START'}|{type:'VOICE.FINISH'}|{type:'VOICE.INTERIM';text:string}
 |{type:'VOICE.CONFIGURE';streaming:boolean}
 |{type:'VOICE.ERROR';message:string;reason?:VoiceErrorReason}|{type:'VOICE.AUDIO_STARTED'}|{type:'VOICE.SPEECH_STARTED'}|{type:'VOICE.SPEECH_ENDED'}|{type:'VOICE.READY';supported:boolean}
 |{type:'PRICE.CHANGED';quote:CloseoutQuote|null}
 |{type:'PREPARATION.STARTED'}|{type:'PREPARATION.PREVIEW';response:TurnResponse|null;candidate?:Candidate}
 |{type:'ORDER.COMMIT';commands:Command[]}|{type:'ORDER.RESET';catalogVersion:string}
 |{type:'REQUEST.CANCEL';message?:string}|{type:'CLARIFICATION.CANCEL'}
 |{type:'REPLIES.CHANGED';enabled:boolean}|{type:'ERROR.CHANGED';message:string}
 |{type:'UI.LAYOUT_COMMITTED';turnId:string;revision:number}|{type:'UI.FRAME_PAINTED';turnId:string;revision:number};
const canListen=(context:OrderingContext)=>context.connection.ready&&context.connection.available&&context.voiceSupported;
const errorText=(error:unknown,fallback='Could not reach the order service.')=>error instanceof Error?error.message:fallback;
function preflight(context:OrderingContext,text:string){if(!text.trim())return '';if(!context.connection.ready)return 'Connecting to live ordering…';if(!context.connection.available)return context.connection.error||'Live ordering is unavailable. Configure the server API key, then retry connection.';if(text.trim().length>600)return 'Keep your order to 600 characters or fewer.';return '';}
function clearResources(context:OrderingContext,submittingSpeech=false){
 const r=context.runtime;
 r.preparation?.cancel();
 r.traces.clear();
 if(submittingSpeech&&context.conversation&&r.voice?.pauseTurn)r.voice.pauseTurn();
 else r.voice?.stop();
 r.output?.stop();
 context.submission?.controller.abort();
 if(!submittingSpeech)context.timing.cancel();
}
function selectVoice(context:OrderingContext,enabled:boolean,replay?:VoiceReplay){
 const runtime=context.runtime;
 if(!runtime.callbacks)return {};
 const streaming=enabled&&streamingSupported()&&!(voiceCoolingDown()&&nativeSpeechAvailable());
 if(streaming===context.streaming)return {};
 if(!replay)runtime.voice?.dispose();
 runtime.voice=streaming?createStreamingInput(runtime.callbacks):(context.input.createVoiceInput??createVoiceInput)(runtime.callbacks,replay);
 return {streaming,voiceSupported:runtime.voice.supported};
}
function acceptOrder(context:OrderingContext,next:Order){return {order:next,change:{before:context.order,after:next,diff:diffOrder(context.order,next)}};}
const cleared={conversation:false,closeoutArmed:false,finishAfterFrame:false,reply:null,interim:'',voiceLead:'',preview:null,voiceRevision:null,pendingFrame:null,localTiming:null,submission:null};

const hasItems=(order:Order)=>order.items.length+(order.menuItems?.length??0)>0;
const canCloseout=(context:OrderingContext)=>context.conversation&&context.closeoutArmed&&!context.pending&&!context.order.confirmed&&hasItems(context.order);
const greeting={role:'assistant' as const,text:'Pick a favorite, or tell me what sounds good.'};
function closeoutMessage(context:OrderingContext,quote=context.closeoutQuote){
 if(quote&&quote.revision===context.order.revision&&quote.storeId===context.storeId&&quote.expiresAt>Date.now()){
  return `Your total is ${formatMoney(quote.totalCents)}. Your demo checkout is ready.`;
 }
 const {subtotalCents}=quoteDemoOrder(context.order);
 return subtotalCents===null?'I don’t have a price for this order yet. Please review your cart.':`Your estimated subtotal is ${formatMoney(subtotalCents)} before tax. Your demo checkout is ready.`;
}

function beginListening(context:OrderingContext){
 context.timing.begin(context.order.revision);
 context.runtime.preparation?.begin({revision:context.order.revision,order:buildTurnRequest({order:context.order}).order,pending:context.pending?.revision===context.order.revision?context.pending:null});
 context.runtime.voice?.start();
 return {error:'',interim:'',voiceLead:'',preview:null,voiceRevision:context.order.revision};
}

export const orderingMachine=setup({
 types:{context:{} as OrderingContext,emitted:{} as SampleEvent,input:{} as OrderingInput,events:{} as OrderingEvent|{type:'ORDER.COMMIT.APPLIED';next:Order},tags:{} as 'busy'|'listening'|'preparing'|'speaking'},
 delays:{silence:({context})=>context.input.silenceMs??5000},
 actors:{
  resources:fromCallback<OrderingEvent,{context:OrderingContext}>(({input,sendBack})=>{
   const context=input.context,r=context.runtime;
   r.output=(context.input.createVoiceOutput??createVoiceOutput)();
   r.preparation=createVoicePreparation<VoiceSnapshot,TurnResponse>({
    ...context.input.preparationOptions,makeId:context.input.makeId,
    request:({turnId,text,revision,order,pending,signal})=>{
     const trace=r.traces.get(turnId);
     return (context.input.request??requestTurn)({turnId,baseRevision:revision,text,order,pending},{signal,preview:true,onTiming:(name:string)=>trace?.mark(name)});
    },
    onEvent:(name,candidate)=>{if(!candidate)return;if(name==='preparationStarted'){r.traces.set(candidate.turnId,context.timing.fork());sendBack({type:'PREPARATION.STARTED'});}r.traces.get(candidate.turnId)?.mark(name);},
    onPreview:(response,candidate)=>sendBack({type:'PREPARATION.PREVIEW',response,candidate}),
   });
   r.callbacks={onTranscript:text=>sendBack({type:'VOICE.FINAL',text,microphone:true}),onInterimTranscript:text=>sendBack({type:'VOICE.INTERIM',text}),onError:(message,reason)=>sendBack({type:'VOICE.ERROR',message,reason}),onState:()=>{},onTiming:name=>{context.timing.mark(name);if(name==='audioStart')sendBack({type:'VOICE.AUDIO_STARTED'});if(name==='speechStart')sendBack({type:'VOICE.SPEECH_STARTED'});if(name==='speechEnd')sendBack({type:'VOICE.SPEECH_ENDED'});}};
   r.voice=(context.input.createVoiceInput??createVoiceInput)(r.callbacks);
   sendBack({type:'VOICE.READY',supported:r.voice.supported});
   return ()=>{r.preparation?.dispose();r.traces.clear();r.voice?.dispose();r.output?.stop();context.timing.cancel();};
  }),
  speech:fromCallback<OrderingEvent,{output:ReturnType<typeof createVoiceOutput>;text:string}>(({input,sendBack})=>{
   input.output.speak(input.text,()=>sendBack({type:'REPLY.ENDED'}),()=>sendBack({type:'REPLY.ERROR'}));
   return ()=>input.output.stop();
  }),
  request:fromPromise<Result,{submission:Submission;request:typeof requestTurn;timing:Timing}>(async({input,signal})=>{
   const s=input.submission;
   const abort=()=>s.controller.abort();signal.addEventListener('abort',abort,{once:true});
   try{
    const finalRequest=()=>input.request({turnId:s.id,baseRevision:s.revision,text:s.text,order:s.order,pending:s.pending},{signal:s.controller.signal,onTiming:(name:string)=>input.timing.mark(name,s.id)});
    const data:TurnResponse=await(s.prepared?s.prepared.promise.catch(error=>{
     s.controller.signal.throwIfAborted();
     if(!error?.retryFinal)throw error;
     return finalRequest();
    }):finalRequest());
    s.controller.signal.throwIfAborted();
    if(data?.turnId!==s.id||data?.baseRevision!==s.revision)throw new Error('Response did not match this order. Please try again.');
    if(!Array.isArray(data.commands))throw new Error('Invalid order response. Please try again.');
    const next=data.commands.length?applyCommands(s.order,data.commands) as Order:s.order;
    return {data,next,submission:s};
   }finally{signal.removeEventListener('abort',abort);}
  }),
 },
 guards:{
  validSubmit:({context,event})=>(event.type==='ORDER.SUBMIT'||event.type==='VOICE.FINAL')&&Boolean(event.text.trim())&&!preflight(context,event.text)&&(event.type!=='VOICE.FINAL'||context.voiceRevision===context.order.revision),
  ownsPreparedCommit:({context,event})=>{
   const next=preparedCommits.get(context.runtime);
   return next!==undefined&&event.type==='ORDER.COMMIT.APPLIED'&&event.next===next;
  },
  validReset:({event})=>{if(event.type!=='ORDER.RESET')return false;try{createOrder(event.catalogVersion);return true;}catch{return false;}},
  canCloseout:({context})=>canCloseout(context),
  voiceAllowed:({context})=>canListen(context),
  frameMatches:({context,event})=>(event.type==='UI.LAYOUT_COMMITTED'||event.type==='UI.FRAME_PAINTED')&&context.pendingFrame?.id===event.turnId&&context.pendingFrame.revision===event.revision&&context.order.revision===event.revision,
 },
 actions:{
  clear:assign(({context})=>{clearResources(context);return {...cleared,localTiming:context.localTiming};}),
  sample:emit(({event}):SampleEvent=>{
   if(event.type==='VOICE.FINAL' && event.microphone)return {type:'sample',kind:'final',text:event.text};
   return {type:'sample',kind:event.type==='ORDER.RESET'?'reset':'mixed'};
  }),
  submit:assign(({context,event})=>{
   if(event.type!=='ORDER.SUBMIT'&&event.type!=='VOICE.FINAL')return {};
   const spoken=event.type==='VOICE.FINAL';
   const raw=event.text.trim();
   const text=spoken?correctTranscript(raw,context.order,!!context.pending,context.voiceLead):raw;

   const prepared=spoken?context.runtime.preparation?.take(text,context.order.revision)??null:null;
   const trace=prepared?context.runtime.traces.get(prepared.turnId):undefined;
   clearResources(context,spoken);
   const id=prepared?.turnId??(context.input.makeId??(()=>crypto.randomUUID()))();
   if(spoken){context.timing.bind(id,context.order.revision);trace?.adopt(id);context.timing.mark('submit',id);}
   return {...cleared,notice:null,localTiming:spoken?context.localTiming:null,conversation:spoken&&context.conversation,closeoutArmed:spoken&&context.closeoutArmed,error:'',messages:[...context.messages,{role:'user' as const,text:raw}],submission:{id,revision:context.order.revision,order:context.order,pending:context.pending?.revision===context.order.revision?context.pending:null,text,spoken,prepared,controller:prepared?.controller??new AbortController()}};
  }),
  rejectSubmit:assign(({context,event})=>event.type==='ORDER.SUBMIT'||event.type==='VOICE.FINAL'?{error:preflight(context,event.text)}:{}),
  prepareCommit:enqueueActions(({context,event,enqueue})=>{
   if(event.type!=='ORDER.COMMIT')return;
   try{
    const next=applyCommands(context.order,event.commands) as Order;
    preparedCommits.set(context.runtime,next);
    if(event.commands.length!==1||event.commands[0].type!=='confirm')enqueue.emit({type:'sample',kind:'mixed'});
    enqueue.raise({type:'ORDER.COMMIT.APPLIED',next});
   }catch(error){
    enqueue.assign({error:errorText(error,'Could not update the order.')});
   }
  }),
  commit:assign(({context,event})=>{
   if(event.type!=='ORDER.COMMIT.APPLIED')return {};
   preparedCommits.delete(context.runtime);
   clearResources(context);
   return {...cleared,...acceptOrder(context,event.next),notice:null,pending:null,error:''};
  }),
  invalidReset:assign(({event})=>{try{if(event.type==='ORDER.RESET')createOrder(event.catalogVersion);}catch(error){return {error:errorText(error,'Could not update the order.')};}return {};}),
  reset:assign(({context,event})=>{if(event.type!=='ORDER.RESET')return {};const next=createOrder(event.catalogVersion) as Order;clearResources(context);return {...cleared,...acceptOrder(context,next),messages:[greeting],notice:null,closeoutQuote:null,pending:null,error:'',metrics:null};}),
  startVoice:assign(({context,event})=>{clearResources(context);return {...cleared,...selectVoice(context,context.preferStreaming),notice:context.notice?.kind==='question'?context.notice:null,...beginListening(context),conversation:event.type==='CONVERSATION.START'};}),
  resumeVoice:assign(({context})=>{
   return {...beginListening(context),reply:null};
  }),
  stopCapture:assign(({context})=>{
   clearResources(context);
   return {interim:'',voiceLead:'',preview:null,voiceRevision:null};
  }),
  closeout:assign(({context})=>{
   context.runtime.voice?.stop();
   const answer=closeoutMessage(context);
   return {...cleared,notice:{kind:'price' as const,text:answer},conversation:true,localTiming:context.localTiming,reply:context.replies&&context.runtime.output?.supported?answer:null,messages:[...context.messages,{role:'assistant' as const,text:answer}]};
  }),
  interim:assign(({context,event})=>{
   if(event.type!=='VOICE.INTERIM'||context.voiceRevision!==context.order.revision)return {};
   const interim=correctTranscript(event.text.trim(),context.order,!!context.pending,context.voiceLead);
   context.runtime.preparation?.update(interim);
   return {interim,voiceLead:speechLead(interim,context.voiceLead)};
  }),
  preview:assign(({context,event})=>event.type==='PREPARATION.PREVIEW'?{preview:event.response&&event.candidate&&context.voiceRevision===event.candidate.revision&&context.order.revision===event.candidate.revision?buildVoicePreview(context.order,event.response):null}:{}),
 },
}).createMachine({
 id:'ordering',initial:'idle',
 context:({input})=>({notice:null,conversation:false,closeoutArmed:false,finishAfterFrame:false,closeoutQuote:null,reply:null,storeId:null,order:input.order,change:null,pending:null,messages:[greeting],error:'',metrics:null,interim:'',voiceLead:'',preview:null,voiceSupported:false,preferStreaming:false,streaming:false,replies:true,localTiming:null,pendingFrame:null,connection:{ready:false,available:false,error:''},voiceRevision:null,submission:null,input,timing:input.timing??createLocalTurnTiming(),runtime:{voice:null,output:null,preparation:null,traces:new Map()}}),
 invoke:{id:'resources',src:'resources',input:({context})=>({context})},
 on:{
  'STORE.CHANGED':{target:'.idle',actions:['clear',assign(({event})=>({storeId:event.storeId,notice:null,closeoutQuote:null,pending:null,error:'',metrics:null}))]},
  'STORE.RESOLVED':{
   guard:({context,event})=>context.storeId===null&&typeof event.storeId==='string'&&Boolean(event.storeId.trim()),
   actions:assign(({event})=>({storeId:event.storeId,closeoutQuote:null})),
  },
  'PRICE.CHANGED':{actions:assign(({context,event})=>{
   const closeoutQuote=event.quote?.revision===context.order.revision&&event.quote.storeId===context.storeId?event.quote:null;
   const notice=context.notice?.kind==='price'?{kind:'price' as const,text:closeoutMessage(context,closeoutQuote)}:context.notice;
   return {closeoutQuote,notice};
  })},
  'VOICE.CONFIGURE':{guard:({context})=>!context.conversation&&context.voiceRevision===null,actions:assign(({context,event})=>({preferStreaming:event.streaming,...selectVoice(context,event.streaming)}))},
  'VOICE.READY':{actions:assign(({event})=>({voiceSupported:event.supported}))},
  'CONNECTION.CHANGED':[{guard:({context,event})=>context.conversation&&(!event.ready||!event.available),target:'.idle',actions:['clear',assign(({event})=>({connection:{ready:event.ready,available:event.available,error:event.error},error:event.error}))]},{actions:assign(({context,event})=>({connection:{ready:event.ready,available:event.available,error:event.error},error:context.error==='Connecting to live ordering…'&&event.ready?'':context.error}))}],
  'ERROR.CHANGED':{actions:assign(({event})=>({error:event.message}))},
  'REPLIES.CHANGED':{actions:assign(({context,event})=>{if(!event.enabled)context.runtime.output?.stop();return {replies:event.enabled};})},
  'ORDER.SUBMIT':[{guard:'validSubmit',target:'.submitting',actions:['submit','sample']},{actions:'rejectSubmit'}],
  'ORDER.COMMIT':{actions:'prepareCommit'},
  'ORDER.COMMIT.APPLIED':{guard:'ownsPreparedCommit',target:'.idle',actions:'commit'},
  'ORDER.RESET':[{guard:'validReset',target:'.idle',actions:['reset','sample']},{actions:'invalidReset'}],
  'CONVERSATION.START':{guard:({context})=>!context.conversation&&canListen(context),target:'.listening',actions:'startVoice'},
  'CONVERSATION.END':{guard:({context})=>context.conversation,target:'.idle',actions:'clear'},
  'VOICE.START':{guard:'voiceAllowed',target:'.listening',actions:'startVoice'},
  'REQUEST.CANCEL':{target:'.idle',actions:['clear',assign(({event})=>({error:event.message??'Request cancelled. Your cart is unchanged.'}))]},
  'CLARIFICATION.CANCEL':{target:'.idle',actions:['clear',assign(({context})=>({pending:null,notice:null,error:'',messages:[...context.messages,{role:'assistant' as const,text:'Cancelled. What would you like next?'}]}))]},
  'UI.LAYOUT_COMMITTED':{guard:'frameMatches',actions:({context,event})=>context.timing.mark('layoutCommit',event.turnId)},
  'UI.FRAME_PAINTED':{guard:'frameMatches',actions:assign(({context,event})=>{context.timing.mark('nextFrame',event.turnId);return {localTiming:context.timing.complete(event.turnId,event.revision),pendingFrame:null};})},
 },
 states:{
  idle:{},clarifying:{},failed:{entry:({context})=>context.runtime.voice?.stop()},
  switchingToBrowser:{
   entry:assign(({context})=>{
    const runtime=context.runtime;
    runtime.preparation?.cancel();
    runtime.traces.clear();
    return {...selectVoice(context,false,runtime.voice?.takeHandoff?.()),voiceRevision:null,preview:null,interim:'',voiceLead:''};
   }),
   always:[
    {guard:'voiceAllowed',target:'listening',actions:'resumeVoice'},
    {target:'failed',actions:['clear',assign({error:'Voice limit reached. You can type your order.'})]},
   ],
  },
  listening:{type:'parallel',states:{
   capture:{initial:'active',states:{
    active:{initial:'opening',on:{
     'VOICE.FINISH':{actions:({context})=>context.runtime.voice?.finish()},
     'VOICE.INTERIM':{actions:'interim'},
     'VOICE.FINAL':[{guard:'validSubmit',target:'#ordering.submitting',actions:['submit','sample']},{target:'#ordering.idle',actions:['rejectSubmit','clear']}],
     'VOICE.ERROR':[
     {guard:({context,event})=>context.streaming&&nativeSpeechAvailable()&&(event.reason==='rate-limit'||event.reason==='startup-timeout'),target:'#ordering.switchingToBrowser'},
     {guard:({context,event})=>context.streaming&&event.reason==='transport',target:'#ordering.failed',actions:['clear',assign(({context})=>{
      const fallback=selectVoice(context,false);
      return {...fallback,preferStreaming:false,error:fallback.voiceSupported?'Inworld disconnected. Tap the mic to repeat using browser speech.':'Voice disconnected. Type your order instead.'};
     })]},{guard:({context,event})=>event.reason==='silence'&&canCloseout(context),target:'ended',actions:'stopCapture'},{target:'#ordering.failed',actions:['clear',assign(({event})=>({error:event.message}))]}],
     'PREPARATION.STARTED':{target:'.preparing'},
     'PREPARATION.PREVIEW':[{guard:({event})=>Boolean(event.response),target:'.preview',actions:'preview'},{target:'.capturing',actions:'preview'}],
    },states:{
     opening:{always:{guard:({context})=>!context.streaming,target:'capturing'},on:{'VOICE.AUDIO_STARTED':'capturing','PREPARATION.PREVIEW':{},'PREPARATION.STARTED':{}}},
     capturing:{tags:['listening']},preparing:{tags:['listening','preparing']},preview:{tags:['listening']},
    }},
    ended:{},
   }},
   closeoutTimer:{initial:'waiting',states:{
    waiting:{always:{guard:'canCloseout',target:'quiet'}},
    quiet:{
     after:{silence:{target:'#ordering.closeout',actions:['stopCapture','closeout']}},
     on:{
      'VOICE.SPEECH_STARTED':{target:'speaking'},
      'VOICE.SPEECH_ENDED':{target:'quiet',reenter:true},
      'VOICE.INTERIM':{guard:({event})=>Boolean(event.text.trim()),target:'quiet',reenter:true},
     },
    },
    speaking:{on:{
     'VOICE.SPEECH_ENDED':{target:'quiet'},
     'VOICE.ERROR':{guard:({event})=>event.reason==='silence',target:'quiet'},
    }},
   }},
  }},
  submitting:{tags:['busy'],invoke:{id:'request',src:'request',input:({context})=>({submission:context.submission!,request:context.input.request??requestTurn,timing:context.timing}),onDone:{target:'settled',actions:assign(({context,event})=>{
   const {data,next,submission}=event.output;
   if(context.submission?.id!==submission.id||context.order.revision!==submission.revision)return {};
   context.timing.mark('commandsApplied',submission.id);
   if(!data.commands.length)context.timing.cancel();
   const pending=data.pending?.revision===next.revision?data.pending:null;
   const acceptedVoiceChange=submission.spoken&&context.conversation&&data.commands.length>0&&hasItems(next)&&!next.confirmed&&!pending&&!data.clarification;
   const closeoutArmed=Boolean(acceptedVoiceChange||context.closeoutArmed&&hasItems(next)&&!next.confirmed&&!pending&&!data.clarification);
   const feedback=data.commands.length&&!next.confirmed&&!data.clarification
    ?modifierFeedback(context.order,next,data.commands):'';
   const answer=data.clarification||(feedback?feedback+(acceptedVoiceChange?' Anything else?':''):acceptedVoiceChange?'Got it. Anything else?':next.confirmed?'Order confirmed. Review your demo checkout.':data.commands.length?'Got it. Your order is updated.':'Tell me what you’d like to order.');
   const finishAfterFrame=submission.spoken&&context.conversation&&next.confirmed&&data.commands.some(command=>command.type==='confirm')&&!pending&&!data.clarification;
   const reply=submission.spoken&&!finishAfterFrame&&context.replies&&context.runtime.output?.supported?answer:null;
   return {reply,notice:data.clarification?{kind:'question' as const,text:data.clarification}:feedback?{kind:'change' as const,text:feedback}:null,closeoutArmed,finishAfterFrame,...(data.commands.length?acceptOrder(context,next):{}),pending,metrics:data.metrics??null,submission:null,pendingFrame:data.commands.length?{id:submission.id,revision:next.revision}:null,messages:finishAfterFrame?context.messages:[...context.messages,{role:'assistant' as const,text:answer}]};
  })},onError:{target:'failed',actions:assign(({context,event})=>{context.timing.cancel();return {conversation:false,reply:null,submission:null,pendingFrame:null,error:errorText(event.error)};})}}},
  settled:{always:[{guard:({context})=>context.finishAfterFrame,target:'awaitingCloseout'},{guard:({context})=>Boolean(context.reply),target:'speaking'},{target:'afterReply'}]},
  awaitingCloseout:{always:{guard:({context})=>!context.pendingFrame,target:'closeout',actions:'closeout'}},
  speaking:{tags:['speaking'],after:{20000:{target:'failed',actions:assign(({context})=>{
   context.runtime.output?.stop();
   return {conversation:false,reply:null,error:'Spoken reply timed out. Start another conversation or type your order.'};
  })}},invoke:{src:'speech',input:({context})=>({output:context.runtime.output!,text:context.reply!})},on:{
   'REPLY.ENDED':{target:'afterReply'},
   'REPLY.ERROR':{target:'failed',actions:assign({conversation:false,reply:null,error:'Spoken reply stopped. You can start another conversation or type.'})},
   'REPLIES.CHANGED':{guard:({event})=>!event.enabled,target:'afterReply',actions:assign(({context})=>{context.runtime.output?.stop();return {replies:false};})}
  }},
  closeout:{
   always:{guard:({context})=>!context.reply,target:'idle',actions:'clear'},
   tags:['speaking'],
   after:{20000:{target:'idle',actions:'clear'}},
   invoke:{src:'speech',input:({context})=>({output:context.runtime.output!,text:context.reply!})},
   on:{
    'REPLY.ENDED':{target:'idle',actions:'clear'},
    'REPLY.ERROR':{target:'idle',actions:'clear'},
    'REPLIES.CHANGED':{guard:({event})=>!event.enabled,target:'idle',actions:['clear',assign({replies:false})]},
   },
  },
  afterReply:{entry:assign({reply:null}),always:[{guard:({context})=>!context.pendingFrame&&context.conversation&&canListen(context),target:'listening',actions:'resumeVoice'},{guard:({context})=>!context.conversation&&Boolean(context.pending),target:'clarifying'},{guard:({context})=>!context.conversation,target:'idle'}]},
 },
});
export type OrderingActor=ActorRefFrom<typeof orderingMachine>;
export type OrderingSnapshot=SnapshotFrom<typeof orderingMachine>;
