export interface VoiceReplay { track:MediaStreamTrack; begin():void; release():void }
export interface VoiceInput { takeHandoff?():VoiceReplay|undefined; supported: boolean; start():void; pauseTurn?():void; finish():void; stop():void; dispose():void }
export type VoiceTimingEvent = 'recognitionStart'|'audioStart'|'speechStart'|'speechEnd'|'interimTranscript'|'finalTranscript';
export type VoiceErrorReason='silence'|'transport'|'rate-limit'|'startup-timeout';
export interface VoiceCallbacks { onTiming?(event:VoiceTimingEvent):void; onInterimTranscript?(text:string):void; onTranscript(text:string):void; onState(listening:boolean):void; onError(message:string,reason?:VoiceErrorReason):void }
interface RecognitionEvent { results: ArrayLike<{isFinal:boolean; [index:number]:{transcript:string}}> }
interface Recognition { lang:string; continuous:boolean; interimResults:boolean; onaudiostart:(()=>void)|null; onspeechstart:(()=>void)|null; onspeechend:(()=>void)|null; onresult:((e:RecognitionEvent)=>void)|null; onend:(()=>void)|null; onerror:((e:{error:string})=>void)|null; start(track?:MediaStreamTrack):void; stop():void; abort():void }
const noSpeechMessage='I didn’t catch any speech. Try the microphone again, or type your order.';
export function createVoiceInput(callbacks:VoiceCallbacks,replay?:VoiceReplay):VoiceInput {
  const scope=window as unknown as {SpeechRecognition?:new()=>Recognition; webkitSpeechRecognition?:new()=>Recognition};
  const Constructor=scope.SpeechRecognition||scope.webkitSpeechRecognition;
  let recognition:Recognition|null=null, session=0, disposed=false, finishing=false;
  const release=()=>{replay?.release();replay=undefined;};
  const abortRecognition=()=>{const active=recognition;recognition=null;try{active?.abort();}catch{}release();};
  return {supported:!!Constructor,start(){
    if(!Constructor||disposed){release();callbacks.onError('Speech recognition is unavailable. You can type your order.');return;}
    const currentSession=++session; if(recognition)abortRecognition();finishing=false; let delivered=false,failed=false;
    try{recognition=new Constructor();}catch{release();callbacks.onError('Could not start the microphone. Try typing your order.');return;} recognition.lang='en-US'; recognition.continuous=false; recognition.interimResults=true;
    const timing=(event:VoiceTimingEvent)=>{if(!disposed&&session===currentSession)callbacks.onTiming?.(event);};
    recognition.onaudiostart=()=>{if(!disposed&&session===currentSession){replay?.begin();timing('audioStart');}};recognition.onspeechstart=()=>timing('speechStart');recognition.onspeechend=()=>timing('speechEnd');
    recognition.onresult=e=>{
      if(delivered||failed||disposed||session!==currentSession)return;
      let transcript='',interim=false;
      for(let i=0;i<e.results.length;i++){transcript+=e.results[i][0].transcript+' ';if(!e.results[i].isFinal)interim=true;}
      transcript=transcript.trim();if(!transcript){callbacks.onInterimTranscript?.('');return;}
      if(interim){timing('interimTranscript');callbacks.onInterimTranscript?.(transcript);return;}
      delivered=true;timing('finalTranscript');callbacks.onTranscript(transcript);
    };
    recognition.onend=()=>{if(!disposed&&session===currentSession){session++;release();callbacks.onState(false);if(!delivered&&!failed){failed=true;callbacks.onError(noSpeechMessage,'silence');}}};
    recognition.onerror=e=>{if(!disposed&&session===currentSession){failed=true;session++;abortRecognition();callbacks.onState(false);callbacks.onError(e.error==='not-allowed'?'Microphone permission was denied. Type your order below.':e.error==='network'?'The browser speech service could not connect. Try again, or type your order.':e.error==='no-speech'?noSpeechMessage:`Voice stopped (${e.error}). You can type instead.`,e.error==='no-speech'?'silence':undefined);}};
    try {timing('recognitionStart');if(replay)recognition.start(replay.track);else recognition.start();callbacks.onState(true);}catch{failed=true;session++;abortRecognition();callbacks.onState(false);callbacks.onError('Could not start the microphone. Try typing your order.');}
  },finish(){if(!disposed&&recognition&&!finishing)try{finishing=true;recognition.stop();}catch{callbacks.onError('Could not finish speech. Try typing your order.');}},stop(){session++;abortRecognition();callbacks.onState(false);},dispose(){disposed=true;session++;abortRecognition();}};
}
export function createVoiceOutput(){
 const synthesis=window.speechSynthesis;
 let current:SpeechSynthesisUtterance|null=null;
 const stop=()=>{if(!current)return;current.onend=null;current.onerror=null;current=null;synthesis.cancel();};
 return {supported:Boolean(synthesis&&typeof SpeechSynthesisUtterance==='function'),stop,speak(text:string,onEnd:()=>void=()=>{},onError:()=>void=()=>{}){
  stop();
  if(!synthesis||typeof SpeechSynthesisUtterance!=='function'){onEnd();return;}
  try{
   const utterance=new SpeechSynthesisUtterance(text);current=utterance;utterance.lang='en-US';
   const finish=(callback:()=>void)=>{if(current!==utterance)return;current=null;utterance.onend=null;utterance.onerror=null;callback();};
   utterance.onend=()=>finish(onEnd);utterance.onerror=()=>finish(onError);synthesis.speak(utterance);
  }catch{current=null;onError();}
 }};
}
