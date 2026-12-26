import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
const {code}=await transform(await readFile(new URL('../src/adapters/voice.ts',import.meta.url),'utf8'),{loader:'ts',format:'esm'});
const {createVoiceInput,createVoiceOutput}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function setup(){
 const instances=[],transcripts=[],states=[],errors=[];
 class Recognition {constructor(){instances.push(this);}start(){}abort(){this.onend?.();}}
 globalThis.window={SpeechRecognition:Recognition};
 const input=createVoiceInput({onTranscript:t=>transcripts.push(t),onState:s=>states.push(s),onError:e=>errors.push(e)});
 const result=text=>({results:[{isFinal:true,0:{transcript:text}}]});
 return {input,instances,transcripts,states,errors,result};
}
test('speech ending without a final result gives actionable feedback',()=>{
 const f=setup();f.input.start();f.instances[0].onend();
 assert.match(f.errors[0],/didn.t catch|did not catch|no speech/i);
 assert.equal(f.states.at(-1),false);assert.deepEqual(f.transcripts,[]);
});
test('network error explains browser speech service and does not duplicate no-speech feedback',()=>{
 const f=setup();f.input.start();f.instances[0].onerror({error:'network'});f.instances[0].onend();
 assert.match(f.errors[0],/browser.*speech.*service/i);assert.equal(f.errors.length,1);
});
test('final result submitted once; stopped or replaced session ignores late transcripts',()=>{
 const f=setup();f.input.start();const first=f.instances[0];
 first.onresult(f.result('one American and one cold brew'));first.onresult(f.result('duplicate'));
 assert.deepEqual(f.transcripts,['one American and one cold brew']);
 f.input.start();const second=f.instances[1];f.input.stop();second.onresult(f.result('too late'));
 first.onresult(f.result('old'));assert.equal(f.transcripts.length,1);
 assert.deepEqual(f.errors,[]);
});
test('disposing ignores all future callbacks',()=>{
 const f=setup();f.input.start();const r=f.instances[0];f.input.dispose();r.onresult(f.result('late'));r.onerror({error:'network'});r.onend();
 assert.deepEqual(f.errors,[]);assert.deepEqual(f.transcripts,[]);
});
test('finish requests final speech without cancelling the session',()=>{
 const f=setup();f.input.start();const recognition=f.instances[0];let stops=0;recognition.stop=()=>{stops++;};
 f.input.finish();f.input.finish();assert.equal(stops,1);recognition.onresult(f.result('a latte'));assert.deepEqual(f.transcripts,['a latte']);
 f.input.stop();recognition.onresult(f.result('late'));assert.equal(f.transcripts.length,1);
});
test('optional native timing events are ordered and stale sessions are ignored',()=>{
 const events=[],instances=[];class Recognition{constructor(){instances.push(this);}start(){}abort(){}}globalThis.window={SpeechRecognition:Recognition};
 const input=createVoiceInput({onTranscript(){},onState(){},onError(){},onTiming:event=>events.push(event)});
 input.start();const r=instances[0];r.onaudiostart();r.onspeechend();r.onresult({results:[{isFinal:true,0:{transcript:'a latte'}}]});input.stop();r.onaudiostart();r.onspeechend();
 assert.deepEqual(events,['recognitionStart','audioStart','speechEnd','finalTranscript']);
});
test('interim emits full ordered current results without final submission',()=>{
 const instances=[],partials=[],finals=[],events=[];class Recognition{constructor(){instances.push(this);}start(){}abort(){}}
 globalThis.window={SpeechRecognition:Recognition};
 const input=createVoiceInput({onTranscript:t=>finals.push(t),onInterimTranscript:t=>partials.push(t),onTiming:e=>events.push(e),onState(){},onError(){}});
 input.start();const r=instances[0];assert.equal(r.interimResults,true);r.onspeechstart();
 r.onresult({resultIndex:1,results:[{isFinal:true,0:{transcript:'one latte'}},{isFinal:false,0:{transcript:'with oat'}}]});
 assert.deepEqual(partials,['one latte with oat']);assert.deepEqual(finals,[]);
 r.onresult({results:[{isFinal:true,0:{transcript:'one latte'}},{isFinal:true,0:{transcript:'with oat milk'}}]});
 assert.deepEqual(finals,['one latte with oat milk']);assert.deepEqual(events,['recognitionStart','speechStart','interimTranscript','finalTranscript']);
});
test('recognition failure invalidates callbacks even when abort emits end synchronously',()=>{
 const instances=[],partials=[],finals=[],events=[],errors=[],states=[];class Recognition{constructor(){instances.push(this);}start(){}abort(){this.onend?.();}}
 globalThis.window={SpeechRecognition:Recognition};
 const input=createVoiceInput({onTranscript:t=>finals.push(t),onInterimTranscript:t=>partials.push(t),onTiming:e=>events.push(e),onState:s=>states.push(s),onError:e=>errors.push(e)});
 input.start();const r=instances[0];r.onerror({error:'network'});r.onresult({results:[{isFinal:false,0:{transcript:'late partial'}}]});r.onresult({results:[{isFinal:true,0:{transcript:'late final'}}]});r.onspeechstart?.();r.onspeechend?.();r.onerror({error:'network'});r.onend();
 assert.deepEqual(partials,[]);assert.deepEqual(finals,[]);assert.equal(errors.length,1);assert.equal(states.at(-1),false);assert.deepEqual(events,['recognitionStart']);
});
test('cancel, replacement and dispose ignore late interim results',()=>{
 const instances=[],partials=[];class Recognition{constructor(){instances.push(this);}start(){}abort(){}}
 globalThis.window={SpeechRecognition:Recognition};const input=createVoiceInput({onTranscript(){},onInterimTranscript:t=>partials.push(t),onState(){},onError(){}});
 const result={results:[{isFinal:false,0:{transcript:'late'}}]};input.start();const first=instances[0];input.start();first.onresult(result);const second=instances[1];input.stop();second.onresult(result);input.start();const third=instances[2];input.dispose();third.onresult(result);assert.deepEqual(partials,[]);
});
test('failure feedback survives a throwing abort and ended sessions ignore late finals',()=>{
 const f=setup();f.input.start();const r=f.instances[0];r.abort=()=>{throw new Error('already stopped');};
 r.onerror({error:'network'});r.onresult(f.result('late'));assert.equal(f.errors.length,1);assert.equal(f.states.at(-1),false);assert.deepEqual(f.transcripts,[]);
 const g=setup();g.input.start();const ended=g.instances[0];ended.onend();ended.onresult(g.result('late after no speech'));assert.equal(g.errors.length,1);assert.deepEqual(g.transcripts,[]);
});
for(const emptyResults of [[],[{isFinal:false,0:{transcript:'   '}}]])test('withdrawn recognition hypothesis emits empty interim without blocking later final '+emptyResults.length,()=>{
 const instances=[],partials=[],finals=[],events=[];class Recognition{constructor(){instances.push(this);}start(){}abort(){}}
 globalThis.window={SpeechRecognition:Recognition};const input=createVoiceInput({onTranscript:t=>finals.push(t),onInterimTranscript:t=>partials.push(t),onTiming:e=>events.push(e),onState(){},onError(){}});
 input.start();const r=instances[0];r.onresult({results:[{isFinal:false,0:{transcript:'a latte'}}]});r.onresult({results:emptyResults});
 assert.deepEqual(partials,['a latte','']);assert.deepEqual(finals,[]);assert.equal(events.includes('finalTranscript'),false);
 r.onresult({results:[{isFinal:true,0:{transcript:'a tea'}}]});assert.deepEqual(finals,['a tea']);
});

test('spoken replies finish only on native end, cancelled callbacks stay stale',()=>{
 const utterances=[],events=[];
 globalThis.SpeechSynthesisUtterance=class{constructor(text){this.text=text;}};
 globalThis.window={speechSynthesis:{speak:value=>utterances.push(value),cancel(){}}};
 try{
  const voice=createVoiceOutput();voice.speak('one',()=>events.push('one'));const late=utterances[0].onend;
  voice.stop();voice.speak('two',()=>events.push('two'),()=>events.push('error'));
  late();assert.deepEqual(events,[]);utterances[1].onend();assert.deepEqual(events,['two']);
  voice.speak('three',()=>events.push('three'),()=>events.push('error'));utterances[2].onerror();assert.deepEqual(events,['two','error']);
 }finally{delete globalThis.SpeechSynthesisUtterance;}
});
test('unsupported speech synthesis completes without waiting for a native event',()=>{
 globalThis.window={};const output=createVoiceOutput();let completed=0;assert.equal(output.supported,false);output.speak('done',()=>completed++);assert.equal(completed,1);
});
test('ending or replacing a microphone session tolerates an already stopped recognizer',()=>{
 const h=setup();h.input.start();h.instances[0].abort=()=>{throw Error('already stopped');};h.input.stop();h.input.start();h.instances[1].abort=()=>{throw Error('already stopped');};h.input.dispose();
});

test('native speech waits for audio start, releases the replay once and uses normal capture next turn',()=>{
 const calls=[],instances=[],track={kind:'audio'};
 globalThis.window={SpeechRecognition:class{
  constructor(){instances.push(this);}
  start(input){calls.push(input);}
  abort(){}
 }};
 const input=createVoiceInput({onState(){},onTranscript(){},onError:assert.fail},
   {track,begin:()=>calls.push('begin'),release:()=>calls.push('release')});
 input.start();
 assert.deepEqual(calls,[track]);
 instances[0].onaudiostart();
 input.stop();
 instances[0].onaudiostart();
 input.start();
 input.dispose();
 assert.deepEqual(calls,[track,'begin','release',undefined]);
});

test('rejected native track releases the original microphone without recording a suffix',()=>{
 let released=0,failed=0;
 globalThis.window={SpeechRecognition:class{start(){throw new Error('unsupported');}abort(){}}};
 const input=createVoiceInput({onState(){},onTranscript:assert.fail,onError(){failed++;}},
   {track:{},begin:assert.fail,release(){released++;}});
 input.start();input.dispose();
 assert.deepEqual([released,failed],[1,1]);
});
