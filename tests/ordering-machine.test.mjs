import test from 'node:test';
import assert from 'node:assert/strict';
import {createActor,SimulatedClock} from 'xstate';
import {orderingMachine} from '../src/application/ordering-machine.ts';
import {createOrder} from '../src/domain/order.mjs';
const flush=()=>new Promise(resolve=>setImmediate(resolve));
const deferred=()=>{let resolve,reject;const promise=new Promise((a,b)=>{resolve=a;reject=b;});return {promise,resolve,reject};};
function harness(request,{speechSupported=true,clock,silenceMs,storeId='store-a'}={}){let callbacks,serial=0;const calls=[],timers=new Map(),resources={events:[],starts:0,replies:[],disposed:0,stopped:0,spoken:[]};const actor=createActor(orderingMachine,{...(clock?{clock}:{}),input:{order:createOrder(),silenceMs,makeId:()=>`turn-${++serial}`,request:(input,options)=>{calls.push({input,options});return request(input,options);},createVoiceInput:cb=>{callbacks=cb;return {supported:true,start(){resources.events.push("mic.start");resources.starts++;cb.onState(true);},finish(){},stop(){resources.events.push("mic.stop");resources.stopped++;cb.onState(false);},dispose(){resources.disposed++;}};},createVoiceOutput:()=>({supported:speechSupported,speak:(text,done)=>{resources.events.push("tts.start");resources.spoken.push(text);resources.replies.push(done);},stop(){resources.events.push("tts.stop");}}),preparationOptions:{setTimer:(fn)=>{const id=++serial;timers.set(id,fn);return id;},clearTimer:id=>timers.delete(id)}}}).start();if(storeId)actor.send({type:'STORE.CHANGED',storeId});actor.send({type:'CONNECTION.CHANGED',ready:true,available:true,error:''});return {actor,calls,resources,timers,get voice(){return callbacks;},fire(){const [id,fn]=timers.entries().next().value;timers.delete(id);fn();},context:()=>actor.getSnapshot().context};}
const response=(input,extra={})=>({turnId:input.turnId,baseRevision:input.baseRevision,commands:[{type:'add',productId:'latte'}],clarification:null,pending:null,source:'test',...extra});
test('a manual commit clones the current cart history only once',t=>{
 const h=harness(()=>new Promise(()=>{}));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});
 const before=h.context().order;
 const clone=t.mock.method(globalThis,'structuredClone');
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'remove',itemId:before.items[0].id}]});
 assert.equal(h.context().order.revision,2);
 assert.equal(h.context().order.items.length,0);
 assert.equal(clone.mock.calls.filter(call=>call.arguments[0]===before).length,1);
});
test('forged, replayed and cross-actor commit results cannot change the cart or cancel a request',t=>{
 const source=harness(()=>new Promise(()=>{}));
 const other=harness(()=>new Promise(()=>{}));
 t.after(()=>{source.actor.stop();other.actor.stop();});
 source.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});
 const replay={type:'ORDER.COMMIT.APPLIED',next:source.context().order};
 for(const [h,event,label] of [
  [source,replay,'replay'],
  [other,replay,'cross-actor result'],
  [other,{...replay,next:{...replay.next,revision:2}},'forged result'],
  [other,{type:'ORDER.COMMIT.APPLIED'},'missing result'],
 ]){
  const before=h.context().order;
  h.actor.send({type:'ORDER.SUBMIT',text:'latte'});
  h.actor.send(event);
  assert.equal(h.context().order,before,label);
  assert.ok(h.actor.getSnapshot().hasTag('busy'),label);
  assert.equal(h.calls.at(-1).options.signal.aborted,false,label);
 }
 other.actor.send({type:'STORE.CHANGED',storeId:null});
 other.actor.send(replay);
 assert.equal(other.context().order.revision,0);
});
test('typed success commits once and root actor disposes resources',async()=>{const h=harness(async input=>response(input));h.actor.send({type:'ORDER.SUBMIT',text:'latte'});assert.ok(h.actor.getSnapshot().hasTag('busy'));await flush();assert.equal(h.context().order.revision,1);assert.equal(h.context().messages.length,3);assert.ok(h.actor.getSnapshot().matches('idle'));h.actor.stop();assert.equal(h.resources.disposed,1);});
test('clarification preserves revision, cancellation preserves cart',async()=>{const h=harness(async input=>response(input,{commands:[],clarification:'What size?',pending:{revision:0,question:'What size?',originalText:'latte',answers:[],targetIds:[]}}));h.actor.send({type:'ORDER.SUBMIT',text:'latte'});await flush();assert.ok(h.actor.getSnapshot().matches('clarifying'));assert.equal(h.context().order.revision,0);h.actor.send({type:'CLARIFICATION.CANCEL'});assert.equal(h.context().pending,null);h.actor.stop();});
test('invalid response and invalid commands fail without crashing',async()=>{for(const extra of [{turnId:'wrong'},{baseRevision:1},{commands:[{type:'unknown'}]},{commands:null}]){const h=harness(async input=>response(input,extra));h.actor.send({type:'ORDER.SUBMIT',text:'latte'});await flush();assert.ok(h.actor.getSnapshot().matches('failed'));assert.equal(h.context().order.revision,0);assert.ok(h.context().error);h.actor.stop();}});
test('superseded request aborts and late result cannot overwrite cart',async()=>{const work=[deferred(),deferred()];let n=0;const h=harness(()=>work[n++].promise);h.actor.send({type:'ORDER.SUBMIT',text:'one'});h.actor.send({type:'ORDER.SUBMIT',text:'two'});assert.equal(h.calls[0].options.signal.aborted,true);work[1].resolve(response(h.calls[1].input));await flush();work[0].resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,1);assert.equal(h.context().messages.length,4);h.actor.stop();});
test('invalid manual edit preserves request; valid manual edit cancels it',async()=>{const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'ORDER.SUBMIT',text:'latte'});h.actor.send({type:'ORDER.COMMIT',commands:[{type:'nonsense'}]});assert.ok(h.actor.getSnapshot().hasTag('busy'));assert.equal(h.calls[0].options.signal.aborted,false);h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});assert.equal(h.calls[0].options.signal.aborted,true);work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,1);h.actor.stop();});
test('configuration gates dispatch and cancellation aborts work',async()=>{const h=harness(()=>new Promise(()=>{}));h.actor.send({type:'CONNECTION.CHANGED',ready:false,available:false,error:''});h.actor.send({type:'ORDER.SUBMIT',text:'latte'});assert.equal(h.calls.length,0);assert.match(h.context().error,/Connecting/);h.actor.send({type:'CONNECTION.CHANGED',ready:true,available:true,error:''});h.actor.send({type:'ORDER.SUBMIT',text:'latte'});h.actor.send({type:'REQUEST.CANCEL'});assert.equal(h.calls[0].options.signal.aborted,true);assert.equal(h.context().order.revision,0);h.actor.stop();});
for(const kind of ['exact','corrected','failed-before','failed-after','cancel'])test(`voice preparation ${kind} ownership and request budget`,async()=>{const work=deferred();const h=harness(input=>h.calls.length===1?work.promise:Promise.resolve(response(input)));h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();assert.equal(h.calls.length,1);assert.ok(h.actor.getSnapshot().hasTag('preparing'));if(kind==='failed-before'){work.reject(new Error('early'));await flush();}if(kind==='cancel'){h.actor.send({type:'REQUEST.CANCEL'});assert.equal(h.calls[0].options.signal.aborted,true);h.voice.onTranscript('latte');await flush();assert.equal(h.calls.length,1);}else{h.voice.onTranscript(kind==='corrected'?'iced latte':'latte');assert.equal(h.calls.length,kind==='corrected'||kind==='failed-before'?2:1);if(kind==='failed-after')work.reject(new Error('late'));else if(kind!=='failed-before')work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,kind==='failed-after'?0:1);if(kind==='failed-after')assert.ok(h.actor.getSnapshot().matches('failed'));}h.actor.stop();});
test('voice final before debounce sends once and clears timer',async()=>{const h=harness(async input=>response(input));h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');assert.equal(h.timers.size,1);h.voice.onTranscript('latte');assert.equal(h.timers.size,0);await flush();assert.equal(h.calls.length,1);assert.equal(h.context().order.revision,1);h.actor.stop();});
test('ready preparation previews without committing; adoption retains original request',async()=>{const h=harness(async input=>response(input));h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();await flush();assert.ok(h.context().preview);assert.equal(h.context().order.revision,0);assert.equal(h.actor.getSnapshot().hasTag('preparing'),false);h.voice.onTranscript('latte');await flush();assert.equal(h.calls.length,1);assert.equal(h.context().order.revision,1);assert.equal(h.context().preview,null);assert.equal(h.resources.spoken.length,1);h.actor.stop();});
test('corrected interim can reprepare once and late preparation cannot preview',async()=>{const work=deferred(),h=harness(input=>h.calls.length===1?work.promise:Promise.resolve(response(input)));h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();h.voice.onInterimTranscript('iced latte');assert.equal(h.calls[0].options.signal.aborted,true);h.voice.onInterimTranscript('latte');assert.equal(h.timers.size,1);work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().preview,null);assert.equal(h.context().order.revision,0);h.voice.onTranscript('iced latte');await flush();assert.equal(h.calls.length,2);assert.equal(h.context().order.revision,1);h.actor.stop();});
test('resource stop aborts active request and preparation; debounce timer stops too',()=>{for(const mode of ['request','preparation','debounce']){const h=harness(()=>new Promise(()=>{}));if(mode==='request')h.actor.send({type:'ORDER.SUBMIT',text:'latte'});else{h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');if(mode==='preparation')h.fire();}h.actor.stop();assert.equal(h.resources.disposed,1);assert.equal(h.timers.size,0);if(h.calls.length)assert.equal(h.calls[0].options.signal.aborted,true);}});
test('voice error, reset and manual edits clear listening work and reject late callbacks',async()=>{for(const event of [{type:'VOICE.ERROR',message:'No speech'},{type:'ORDER.RESET',catalogVersion:createOrder().catalogVersion},{type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]}]){const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();h.actor.send(event);assert.equal(h.calls[0].options.signal.aborted,true);assert.equal(h.actor.getSnapshot().hasTag('listening'),false);const revision=h.context().order.revision;h.voice.onTranscript('latte');work.resolve(response(h.calls[0].input));await flush();assert.equal(h.calls.length,1);assert.equal(h.context().order.revision,revision);h.actor.stop();}});
test('frame correlation ignores stale and duplicate events; voice timings include prepared request',async()=>{const h=harness(async(input,options)=>{options.onTiming?.('fetchStart');return response(input);});h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();await flush();h.voice.onTranscript('latte');await flush();const frame=h.context().pendingFrame;assert.ok(frame);h.actor.send({type:'UI.FRAME_PAINTED',turnId:'stale',revision:frame.revision});assert.equal(h.context().localTiming,null);h.actor.send({type:'UI.LAYOUT_COMMITTED',turnId:frame.id,revision:frame.revision});h.actor.send({type:'UI.FRAME_PAINTED',turnId:frame.id,revision:frame.revision});const sample=h.context().localTiming;assert.equal(sample.turnId,frame.id);for(const name of ['preparationStarted','preparationReady','preparationReused','fetchStart','submit','commandsApplied','layoutCommit','nextFrame'])assert.equal(typeof sample.milestones[name],'number',name);h.actor.send({type:'UI.FRAME_PAINTED',turnId:frame.id,revision:frame.revision});assert.equal(h.context().localTiming,sample);assert.equal(h.context().pendingFrame,null);h.actor.stop();});
test('reply setting is read when response arrives',async()=>{const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'VOICE.START'});h.voice.onTranscript('latte');h.actor.send({type:'REPLIES.CHANGED',enabled:false});work.resolve(response(h.calls[0].input));await flush();assert.equal(h.resources.spoken.length,0);h.actor.stop();});

test('manual additions and demo confirmation work before a store is known',t=>{
 const h=harness(()=>new Promise(()=>{}),{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'confirm'}]});
 assert.match(h.context().error,/empty order/);
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'},{type:'confirm'}]});
 assert.equal(h.context().order.items.length,1);
 assert.equal(h.context().order.confirmed,true);
 assert.equal(h.context().storeId,null);
});
test('typed ordering works before a store is known',async t=>{
 const h=harness(async input=>response(input),{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'ORDER.SUBMIT',text:'latte'});
 await flush();
 assert.equal(h.context().order.items.length,1);
 assert.equal(h.context().storeId,null);
});
test('voice ordering works before a store is known',async t=>{
 const h=harness(async input=>response(input),{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'CONVERSATION.START'});
 assert.ok(h.actor.getSnapshot().hasTag('listening'));
 h.voice.onTranscript('latte');
 await flush();
 assert.equal(h.context().order.items.length,1);
 assert.equal(h.context().storeId,null);
});
test('background store resolution preserves the cart and in-flight clarification reply',async t=>{
 const work=deferred();
 const pending={revision:1,question:'What size?',originalText:'latte',answers:[],targetIds:[]};
 const h=harness(input=>h.calls.length===1?Promise.resolve(response(input,{commands:[],clarification:pending.question,pending})):work.promise,{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});
 h.actor.send({type:'ORDER.SUBMIT',text:'another latte'});
 await flush();
 const before=h.context();
 assert.ok(before.pending);
 h.actor.send({type:'ORDER.SUBMIT',text:'grande'});
 h.actor.send({type:'STORE.RESOLVED',storeId:'store-a'});
 assert.equal(h.context().storeId,'store-a');
 assert.equal(h.context().order,before.order);
 assert.equal(h.context().pending,before.pending);
 assert.equal(h.calls[1].options.signal.aborted,false);
 work.resolve(response(h.calls[1].input));
 await flush();
 assert.equal(h.context().order.items.length,2);
});
test('background store resolution preserves in-flight voice preparation',async t=>{
 const work=deferred(),h=harness(()=>work.promise,{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onInterimTranscript('latte');
 h.fire();
 h.actor.send({type:'STORE.RESOLVED',storeId:'store-a'});
 assert.equal(h.context().storeId,'store-a');
 assert.ok(h.actor.getSnapshot().hasTag('listening'));
 assert.equal(h.calls[0].options.signal.aborted,false);
 h.voice.onTranscript('latte');
 work.resolve(response(h.calls[0].input));
 await flush();
 assert.equal(h.calls.length,1);
 assert.equal(h.context().order.items.length,1);
});
test('background store resolution requires a nonempty store ID',t=>{
 const h=harness(()=>new Promise(()=>{}),{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'STORE.RESOLVED',storeId:' '});
 assert.equal(h.context().storeId,null);
});
test('late default resolution preserves the explicitly selected store and its quote',t=>{
 const h=harness(()=>new Promise(()=>{}),{storeId:null});
 t.after(()=>h.actor.stop());
 h.actor.send({type:'STORE.CHANGED',storeId:'selected-store'});
 const quote={revision:0,storeId:'selected-store',expiresAt:Date.now()+60000,totalCents:777};
 h.actor.send({type:'PRICE.CHANGED',quote});
 assert.equal(h.context().closeoutQuote,quote);
 h.actor.send({type:'STORE.RESOLVED',storeId:'default-store'});
 assert.equal(h.context().storeId,'selected-store');
 assert.equal(h.context().closeoutQuote,quote);
});
test('store change preserves cart, cancels request and ignores late response',async()=>{const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});const order=h.context().order;h.actor.send({type:'ORDER.SUBMIT',text:'another'});h.actor.send({type:'STORE.CHANGED',storeId:'store-b'});assert.equal(h.calls[0].options.signal.aborted,true);assert.equal(h.context().order,order);assert.equal(h.context().pending,null);work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order,order);h.actor.stop();});
test('changing store clears clarification and cancels prepared voice without losing cart',async()=>{const h=harness(async input=>response(input,{commands:[],clarification:'What size?',pending:{revision:0,question:'What size?',originalText:'latte',answers:[],targetIds:[]}}));h.actor.send({type:'ORDER.SUBMIT',text:'latte'});await flush();assert.ok(h.context().pending);h.actor.send({type:'STORE.CHANGED',storeId:'store-b'});assert.equal(h.context().pending,null);h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');assert.equal(h.timers.size,1);h.actor.send({type:'STORE.CHANGED',storeId:null});assert.equal(h.timers.size,0);assert.equal(h.context().interim,'');assert.equal(h.context().preview,null);assert.equal(h.actor.getSnapshot().hasTag('listening'),false);h.voice.onTranscript('latte');assert.equal(h.calls.length,1);h.actor.stop();});
for(const exact of [true,false])test(`two preparation attempts preserve final adoption and HTTP budget (${exact})`,async()=>{
 const work=[deferred(),deferred()],h=harness(input=>h.calls.length<=2?work[h.calls.length-1].promise:Promise.resolve(response(input)));
 h.actor.send({type:'VOICE.START'});h.voice.onInterimTranscript('latte');h.fire();h.voice.onInterimTranscript('iced latte');assert.equal(h.calls[0].options.signal.aborted,true);h.fire();assert.equal(h.calls.length,2);assert.equal(h.calls[1].options.signal.aborted,false);
 if(!exact){h.voice.onInterimTranscript('iced latte with oat milk');assert.equal(h.calls[1].options.signal.aborted,true);h.voice.onInterimTranscript('cold brew');assert.equal(h.timers.size,0);}
 work[0].resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,0);assert.equal(h.context().preview,null);
 h.voice.onTranscript(exact?'iced latte':'cold brew');assert.equal(h.calls.length,exact?2:3);work[1].resolve(response(h.calls[1].input));await flush();assert.equal(h.context().order.revision,1);assert.equal(h.context().preview,null);h.actor.stop();
});

test('conversation pauses across inference and speech, then starts a fresh turn',async()=>{
 const h=harness(async input=>response(input));assert.equal(h.resources.starts,0);
 h.actor.send({type:'CONVERSATION.START'});assert.equal(h.resources.starts,1);
 h.voice.onTranscript('latte');assert.equal(h.actor.getSnapshot().hasTag('listening'),false);
 await flush();assert.ok(h.actor.getSnapshot().hasTag('speaking'));assert.equal(h.resources.starts,1);
 h.resources.replies[0]();assert.equal(h.resources.starts,1);
 const paint=()=>{const {id,revision}=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});};paint();assert.ok(h.context().localTiming);assert.equal(h.resources.starts,2);assert.ok(h.actor.getSnapshot().hasTag('listening'));
 h.actor.send({type:'REPLIES.CHANGED',enabled:false});h.voice.onTranscript('one more');
 await flush();paint();assert.equal(h.resources.starts,3);assert.equal(h.context().order.revision,2);
 h.voice.onError('No speech');assert.equal(h.context().conversation,false);assert.equal(h.resources.starts,3);h.actor.stop();
});
test('cancelled reply cannot restart or interrupt a later conversation',async()=>{
 const h=harness(async input=>response(input));h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');await flush();
 const late=h.resources.replies[0];h.actor.send({type:'CONVERSATION.END'});h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('second');await flush();
 late();assert.ok(h.actor.getSnapshot().hasTag('speaking'));assert.equal(h.resources.starts,2);
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});h.resources.replies[1]();assert.equal(h.context().conversation,false);assert.equal(h.resources.starts,2);h.actor.stop();
});

test('paint before spoken reply completion preserves timing and waits for speech',async()=>{
 const h=harness(async input=>response(input));h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');await flush();
 const {id,revision}=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});assert.equal(h.resources.starts,1);
 h.resources.replies[0]();assert.equal(h.resources.starts,2);assert.equal(h.context().localTiming.turnId,id);h.actor.send({type:'CONVERSATION.END'});assert.equal(h.context().localTiming.turnId,id);h.actor.stop();
});

test('unsupported speech output resumes conversation after commit frame',async()=>{
 const h=harness(async input=>response(input),{speechSupported:false});h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');await flush();
 assert.equal(h.resources.spoken.length,0);assert.equal(h.resources.starts,1);
 const {id,revision}=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});assert.equal(h.resources.starts,2);h.actor.stop();
});
test('End during processing aborts the turn and discards a late result',async()=>{
 const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');h.actor.send({type:'CONVERSATION.END'});
 assert.equal(h.calls[0].options.signal.aborted,true);work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,0);assert.equal(h.resources.starts,1);assert.equal(h.context().conversation,false);h.actor.stop();
});

test('End outside conversation leaves a pending typed order intact',async()=>{
 const work=deferred(),h=harness(()=>work.promise);h.actor.send({type:'ORDER.SUBMIT',text:'latte'});h.actor.send({type:'CONVERSATION.END'});assert.equal(h.calls[0].options.signal.aborted,false);
 work.resolve(response(h.calls[0].input));await flush();assert.equal(h.context().order.revision,1);h.actor.stop();
});

test('muting a spoken reply after cart paint stops speech before reopening the mic',async()=>{
 const h=harness(async input=>response(input));h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');await flush();
 const {id,revision}=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});
 h.resources.events.length=0;h.actor.send({type:'REPLIES.CHANGED',enabled:false});
 assert.ok(h.actor.getSnapshot().hasTag('listening'));assert.deepEqual(h.resources.events.slice(0,2),['tts.stop','mic.start']);h.actor.stop();
});

test('missing synthesis completion ends the conversation and stale completion cannot reopen the mic',async()=>{
 const clock=new SimulatedClock(),h=harness(async input=>response(input),{clock});
 h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('latte');await flush();
 const {id,revision}=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});
 h.resources.events.length=0;clock.increment(19999);assert.ok(h.actor.getSnapshot().hasTag('speaking'));
 clock.increment(1);assert.ok(h.actor.getSnapshot().matches('failed'));assert.equal(h.context().conversation,false);assert.match(h.context().error,/start.*conversation.*type/i);
 assert.ok(h.resources.events.includes('tts.stop'));h.resources.replies[0]();assert.equal(h.resources.starts,1);assert.equal(h.context().order.revision,1);h.actor.stop();
});

function paintOrder(h){
 const {id,revision}=h.context().pendingFrame;
 h.actor.send({type:'UI.FRAME_PAINTED',turnId:id,revision});
}

test('silence starts after the reply and restarts on speech activity before local price readback',async()=>{
 const clock=new SimulatedClock();
 const h=harness(async input=>response(input),{clock});
 h.actor.send({type:'CONVERSATION.START'});
 clock.increment(6000);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),true);
 h.voice.onTranscript('latte');
 clock.increment(6000);
 await flush();
 paintOrder(h);
 assert.equal(h.resources.spoken[0],'Got it. Anything else?');
 clock.increment(6000);
 assert.equal(h.resources.spoken.length,1);
 h.resources.replies[0]();
 clock.increment(4000);
 h.voice.onTiming('speechStart');
 h.voice.onTiming('speechEnd');
 clock.increment(4000);
 h.voice.onInterimTranscript('extra foam');
 clock.increment(4999);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),true);
 h.resources.events.length=0;
 clock.increment(1);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),false);
 assert.ok(h.actor.getSnapshot().hasTag('speaking'));
 assert.match(h.resources.spoken[1],/^Your estimated subtotal is \$\d+\.\d{2} before tax/);
 assert.ok(h.resources.events.indexOf('mic.stop')<h.resources.events.indexOf('tts.start'));
 assert.equal(h.calls.length,1);
 assert.equal(h.timers.size,0);
 h.voice.onTranscript('late final');
 h.resources.replies[0]();
 assert.ok(h.actor.getSnapshot().hasTag('speaking'));
 h.resources.replies[1]();
 assert.ok(h.actor.getSnapshot().matches('idle'));
 assert.equal(h.context().order.revision,1);
 assert.equal(h.context().order.confirmed,false);
 assert.equal(h.resources.starts,2);
 h.actor.stop();
});

test('native silence ends capture while the remaining silence timer runs',async()=>{
 const clock=new SimulatedClock(),h=harness(async input=>response(input),{clock,silenceMs:100});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('latte');
 await flush();
 paintOrder(h);
 h.resources.replies[0]();
 clock.increment(40);
 h.voice.onError('No speech','silence');
 assert.equal(h.context().conversation,true);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),false);
 clock.increment(59);
 assert.equal(h.resources.spoken.length,1);
 clock.increment(1);
 assert.equal(h.resources.spoken.length,2);
 assert.equal(h.resources.starts,2);
 clock.increment(20000);
 assert.ok(h.actor.getSnapshot().matches('idle'));
 assert.equal(h.context().conversation,false);
 h.resources.replies[1]();
 assert.equal(h.resources.starts,2);
 h.actor.stop();
});

test('initial native silence stays actionable and a clarification leaves no closeout timer',async()=>{
 const clock=new SimulatedClock();
 const h=harness(async input=>response(input,{clarification:'Which size?',pending:{revision:1,question:'Which size?',originalText:'latte',answers:[],targetIds:[]}}),{clock});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onError('No speech','silence');
 assert.equal(h.context().error,'No speech');
 assert.equal(h.context().conversation,false);
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('latte');
 await flush();
 paintOrder(h);
 h.resources.replies[0]();
 clock.increment(10000);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),true);
 assert.deepEqual(h.resources.spoken,['Which size?']);
 h.actor.stop();
});

for(const quoteKind of ['current','old revision','old store','expired'])test(`closeout reads the current cart price with a ${quoteKind} quote`,async()=>{
 const clock=new SimulatedClock(),h=harness(async input=>response(input),{clock});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('latte');
 await flush();
 paintOrder(h);
 h.resources.replies[0]();
 h.actor.send({type:'PRICE.CHANGED',quote:{revision:quoteKind==='old revision'?0:1,storeId:quoteKind==='old store'?'store-b':'store-a',expiresAt:Date.now()+(quoteKind==='expired'?-1000:10000),totalCents:777}});
 clock.increment(5000);
 assert.match(h.resources.spoken[1],quoteKind==='current'?/^Your total is \$7\.77/:/^Your estimated subtotal is/);
 h.actor.send({type:'CONVERSATION.END'});
 h.resources.replies[1]();
 assert.equal(h.context().conversation,false);
 assert.equal(h.resources.starts,2);
 h.actor.stop();
});

test('muting closes silently and canceling the wait for a manual edit preserves the cart',async()=>{
 for(const action of ['mute','edit']){
  const clock=new SimulatedClock(),h=harness(async input=>response(input),{clock});
  h.actor.send({type:'CONVERSATION.START'});
  h.voice.onTranscript('latte');
  await flush();
  paintOrder(h);
  h.resources.replies[0]();
  if(action==='mute')h.actor.send({type:'REPLIES.CHANGED',enabled:false});
  else h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});
  clock.increment(5000);
  assert.ok(h.actor.getSnapshot().matches('idle'));
  assert.equal(h.resources.spoken.length,1);
  assert.equal(h.context().order.revision,action==='mute'?1:2);
  assert.equal(h.context().messages.at(-1).text.startsWith('Your estimated subtotal'),action==='mute');
  h.actor.stop();
 }
});

for(const end of ['speech end','native silence'])test(`follow-up speech longer than five seconds pauses the closeout timer until ${end}`,async()=>{
 const clock=new SimulatedClock(),h=harness(async input=>response(input),{clock});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('latte');
 await flush();
 paintOrder(h);
 h.resources.replies[0]();
 clock.increment(4000);
 h.voice.onTiming('speechStart');
 clock.increment(6000);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),true);
 assert.equal(h.resources.spoken.length,1);
 if(end==='speech end')h.voice.onTiming('speechEnd');
 else h.voice.onError('No speech','silence');
 clock.increment(4999);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),end==='speech end');
 assert.equal(h.resources.spoken.length,1);
 clock.increment(1);
 assert.ok(h.actor.getSnapshot().hasTag('speaking'));
 assert.match(h.resources.spoken[1],/^Your estimated subtotal/);
 assert.equal(h.resources.starts,2);
 h.actor.stop();
});

test('an explicit voiced finish reads the current confirmed order price and ends listening',async()=>{
 const clock=new SimulatedClock(),h=harness(async input=>response(input,{commands:input.text==='that is all'?[{type:'confirm'}]:[{type:'add',productId:'latte'}]}),{clock});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('one latte');
 await flush();
 paintOrder(h);
 h.resources.replies[0]();
 h.voice.onTranscript('that is all');
 await flush();
 assert.equal(h.context().order.confirmed,true);
 assert.equal(h.resources.spoken.length,1);
 assert.equal(h.actor.getSnapshot().hasTag('listening'),false);
 h.actor.send({type:'PRICE.CHANGED',quote:{revision:h.context().order.revision,storeId:'store-a',expiresAt:Date.now()+10000,totalCents:645}});
 paintOrder(h);
 assert.match(h.resources.spoken[1],/^Your total is \$6\.45/);
 h.resources.replies[1]();
 assert.ok(h.actor.getSnapshot().matches('idle'));
 assert.equal(h.resources.starts,2);
 assert.equal(h.calls.length,2);
 clock.increment(6000);
 assert.equal(h.resources.spoken.length,2);
 h.actor.stop();
});

test('normal presentation exposes only actionable questions and price notices',async()=>{
 let turn=0;
 const h=harness(async input=>++turn===1?response(input,{commands:[],clarification:'Which tea would you like?',pending:null}):response(input),{speechSupported:false,clock:new SimulatedClock()});
 h.actor.send({type:'ORDER.SUBMIT',text:'a tea'});await flush();
 assert.deepEqual(h.context().notice,{kind:'question',text:'Which tea would you like?'});
 h.actor.send({type:'CONVERSATION.START'});
 h.actor.send({type:'PRICE.CHANGED',quote:null});
 assert.deepEqual(h.context().notice,{kind:'question',text:'Which tea would you like?'});
 h.actor.send({type:'ORDER.SUBMIT',text:'one latte'});
 assert.equal(h.context().notice,null);
 await flush();assert.equal(h.context().notice,null);
 assert.equal(h.context().messages.at(-1).text,'Got it. Your order is updated.');
 h.actor.send({type:'ORDER.RESET'});assert.equal(h.context().notice,null);
 h.actor.stop();
});

test('a muted price notice survives voice closeout and clears when the cart changes',async()=>{
 const clock=new SimulatedClock();
 const h=harness(async input=>response(input),{speechSupported:false,clock});
 h.actor.send({type:'CONVERSATION.START'});h.voice.onTranscript('one latte');await flush();
 const frame=h.context().pendingFrame;h.actor.send({type:'UI.FRAME_PAINTED',turnId:frame.id,revision:frame.revision});
 clock.increment(5000);
 assert.equal(h.context().conversation,false);
 assert.equal(h.context().notice?.kind,'price');
 assert.match(h.context().notice.text,/estimated subtotal/);
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'americano'}]});
 assert.equal(h.context().notice,null);
 h.actor.stop();
});

test('new order clears the previous voice transcript and starts with the greeting',async()=>{
 const h=harness(async input=>response(input));
 const greeting=h.context().messages;
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('my usual latte');
 await flush();
 assert.ok(h.context().messages.some(message=>message.text==='my usual latte'));
 h.actor.send({type:'ORDER.RESET',catalogVersion:h.context().order.catalogVersion});
 assert.deepEqual(h.context().messages,greeting);
 h.actor.stop();
});

test('confirmed typed orders direct the customer to demo checkout',async()=>{
 const commands=[{type:'add',productId:'latte'},{type:'confirm'}];
 const h=harness(async input=>response(input,{commands}));
 h.actor.send({type:'ORDER.SUBMIT',text:'one latte and confirm'});
 await flush();
 assert.equal(h.context().order.confirmed,true);
 assert.equal(h.context().messages.at(-1).text,'Order confirmed. Review your demo checkout.');
 h.actor.stop();
});

test('a visible price notice follows refreshed and expired quotes without reopening voice',async()=>{
 const clock=new SimulatedClock();
 const h=harness(async input=>response(input),{speechSupported:false,clock});
 h.actor.send({type:'CONVERSATION.START'});
 h.voice.onTranscript('one latte');
 await flush();
 paintOrder(h);
 const quote={revision:h.context().order.revision,storeId:'store-a',expiresAt:Date.now()+60000,totalCents:777};
 h.actor.send({type:'PRICE.CHANGED',quote});
 clock.increment(5000);
 assert.match(h.context().notice.text,/Your total is \$7\.77/);
 const events=h.resources.events.slice();
 h.actor.send({type:'PRICE.CHANGED',quote:{...quote,totalCents:825}});
 assert.match(h.context().notice.text,/Your total is \$8\.25/);
 h.actor.send({type:'PRICE.CHANGED',quote:null});
 assert.match(h.context().notice.text,/estimated subtotal/);
 assert.deepEqual(h.resources.events,events);
 assert.ok(h.actor.getSnapshot().matches('idle'));
 h.actor.stop();
});

for(const [note,expected] of [
 ['add two extra vanilla pumps',/5 pumps.*vanilla|vanilla.*5 pumps/i],
 ['make that three pumps of vanilla syrup',/already/i],
 ['add two pumps of moonbeam syrup',/couldn’t apply|could not apply|couldn’t verify/i]
])test('barista reports the actual modifier outcome for '+note,async()=>{
 const h=harness(async input=>response(input,{commands:[{type:'update-menu',itemId:'menu-1',changes:{instructions:[note]}}]}));
 try{
  h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add-menu',identity:'413:Hot',size:'Grande'}]});
  h.actor.send({type:'CONVERSATION.START'});
  h.voice.onTranscript(note);
  await flush();
  assert.match(h.resources.spoken.at(-1),expected);
  assert.match(h.context().notice.text,expected);
  assert.equal(h.context().notice.text.includes('moonbeam'),false);
 }finally{h.actor.stop();}
});

test('a new item with an unsupported custom request does not falsely confirm it',async()=>{
 const h=harness(async input=>response(input,{commands:[{type:'add-menu',identity:'407:Hot',instructions:[input.text]}]}));
 try{
  h.actor.send({type:'CONVERSATION.START'});
  h.voice.onTranscript('a latte with moonbeam sprinkles');
  await flush();
  assert.match(h.resources.spoken.at(-1),/couldn’t apply/i);
  assert.equal(h.context().order.menuItems.length,1);
 }finally{h.actor.stop();}
});

test('corrects speech before preparation and reuses the request when the final already matches',async t=>{
 const h=harness(async input=>response(input));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('one Trent a cold brew');
 h.fire();
 await flush();
 assert.equal(h.calls[0].input.text,'one trenta cold brew');
 h.voice.onTranscript('one trenta cold brew');
 await flush();
 assert.equal(h.calls.length,1);
 assert.equal(h.context().order.revision,1);
});

test('voice corrections use the current menu line and typed submissions remain literal',async t=>{
 for(const spoken of [true,false]){
  const h=harness(()=>new Promise(()=>{}));
  t.after(()=>h.actor.stop());
  h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add-menu',identity:'407:Hot',size:'Grande'}]});
  if(spoken){
   h.actor.send({type:'VOICE.START'});
   h.voice.onTranscript('Have the milk.');
  }else h.actor.send({type:'ORDER.SUBMIT',text:'Have the milk.'});
  assert.equal(h.calls[0].input.text,spoken?'Halve the milk.':'Have the milk.');
 }
});

test('same-turn evidence repairs a misheard lead without losing the final modifiers or a prepared request',async t=>{
 const h=harness(()=>new Promise(()=>{}));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('Make it a grand caramel marshmallow with vanilla');
 h.voice.onInterimTranscript('Make a grand caramel marshmallow with no drizzle.');
 h.fire();
 assert.equal(h.calls[0].input.text,'Make it a grande caramel macchiato with no drizzle.');
 h.voice.onTranscript('Make a grand caramel marshyato with no drizzle.');
 assert.equal(h.calls.length,1);
 assert.equal(h.context().submission.text,h.calls[0].input.text);
 assert.equal(h.context().messages.at(-1).text,'Make a grand caramel marshyato with no drizzle.');
});

test('withdrawn speech cannot supply a new voice lead',t=>{
 const h=harness(()=>new Promise(()=>{}));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('One trenta cold brew');
 h.voice.onInterimTranscript('');
 h.voice.onTranscript('Want Trent a cold brew?');
 assert.equal(h.calls[0].input.text,'Want trenta cold brew?');
});

test('brief recognition drift retains only a corroborated opening, never a previous drink or modifier',t=>{
 const h=harness(()=>new Promise(()=>{}));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('Make it a grand caramel latte');
 h.voice.onInterimTranscript('Make a vibrant caramel marshmallow with no sugar');
 h.voice.onInterimTranscript('Make a grand caramel marshmallow with no drizzle.');
 h.voice.onTranscript('Make a grand caramel marshmallow with no drizzle.');
 assert.equal(h.calls.length,1);
 assert.equal(h.calls[0].input.text,'Make it a grande caramel macchiato with no drizzle.');
});

test('a rate-limited preview adopted in flight can use the final route exactly once',async t=>{
 const work=deferred();
 const h=harness(input=>h.calls.length===1?work.promise:Promise.resolve(response(input)));
 t.after(()=>h.actor.stop());
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('iced oat milk latte');h.fire();
 assert.equal(h.calls[0].options.preview,true);
 h.voice.onTranscript('iced oat milk latte');
 work.reject(Object.assign(new Error('busy'),{retryFinal:true}));
 await flush();
 assert.equal(h.calls.length,2);
 assert.equal(h.calls[1].options.preview,undefined);
 assert.equal(h.context().order.revision,1);
});

test('speech example events distinguish actual finals from navigation, manual, typed and synthetic events',async t=>{
 const h=harness(async input=>response(input));
 t.after(()=>h.actor.stop());
 const events=[];
 h.actor.on('sample',e=>events.push(e));
 h.actor.send({type:'VOICE.START'});
 h.voice.onInterimTranscript('private interim');
 assert.deepEqual(events,[]);
 h.voice.onTranscript('One American and one cold brew');
 h.voice.onTranscript('stale result');
 await flush();
 assert.deepEqual(events,[{type:'sample',kind:'final',text:'One American and one cold brew'}]);
 h.actor.send({type:'ORDER.SUBMIT',text:'typed data'});
 await flush();
 h.actor.send({type:'VOICE.START'});
 h.actor.send({type:'VOICE.FINAL',text:'item 1'});
 await flush();
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'add',productId:'latte'}]});
 h.actor.send({type:'ORDER.RESET',catalogVersion:createOrder().catalogVersion});
 assert.deepEqual(events.slice(1).map(e=>e.kind),['mixed','mixed','mixed','reset']);
 assert.ok(events.slice(1).every(e=>!('text' in e)));
});

test('demo confirmation keeps an otherwise voice-only example reviewable',async t=>{
 const h=harness(async input=>response(input));
 t.after(()=>h.actor.stop());
 const events=[];
 h.actor.on('sample',e=>events.push(e.kind));
 h.actor.send({type:'VOICE.START'});
 h.voice.onTranscript('one latte');
 await flush();
 h.actor.send({type:'ORDER.COMMIT',commands:[{type:'confirm'}]});
 assert.ok(h.context().order.confirmed);
 assert.deepEqual(events,['final']);
});
