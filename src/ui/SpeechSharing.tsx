import {useEffect,useRef,useState} from 'react';
import {Button} from '@ui-sdk/react/button';
import {Checkbox,CheckboxIndicator} from '@ui-sdk/react/checkbox';
import type {SampleEvent} from '../application/ordering-machine';
import {cleanUtterance,validSample} from '../domain/speech-sample.mjs';

type Props={
  subscribe:(listener:(event:SampleEvent)=>void)=>()=>void;
  active:boolean;
  canStart:boolean;
};
type Draft={phase:'off'|'mixed'|'blocked'|'sent'}|{phase:'collecting'|'review'|'sending'|'failed';turns:string[]};

function capture(draft:Draft,event:SampleEvent):Draft{
  if(event.kind==='reset')return {phase:'off'};
  if(!('turns' in draft)||draft.phase==='sending')return draft;
  if(event.kind!=='final')return {phase:'mixed'};
  const text=cleanUtterance(event.text);
  if(!text || draft.turns.length>=12)return {phase:'blocked'};
  return {phase:'collecting',turns:[...draft.turns,text]};
}

export function SpeechSharing({subscribe,active,canStart}:Props){
  const [draft,setDraft]=useState<Draft>({phase:'off'});
  const upload=useRef<AbortController|null>(null);
  const subscribed=draft.phase!=='off';
  useEffect(()=>{
    if(!subscribed)return;
    const stop=subscribe(event=>{
      if(event.kind==='reset')upload.current?.abort();
      setDraft(current=>capture(current,event));
    });
    return ()=>{stop();upload.current?.abort();};
  },[subscribe,subscribed]);
  const enabled='turns' in draft;
  const sending=draft.phase==='sending';
  const review=draft.phase==='review'||draft.phase==='failed';
  function discard(){setDraft({phase:'off'});}
  async function share(){
    if(!review||active||upload.current)return;
    const sample={version:1,consent:true,turns:draft.turns};
    if(!validSample(sample)){setDraft({phase:'blocked'});return;}
    const controller=new AbortController();
    upload.current=controller;
    setDraft({phase:'sending',turns:draft.turns});
    try{
      const response=await fetch('/api/speech-samples',{method:'POST',headers:{'Content-Type':'application/json'},
        credentials:'omit',referrerPolicy:'no-referrer',redirect:'error',signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10000)]),body:JSON.stringify(sample)});
      if(!response.ok || (await response.json()).accepted!==true)throw Error();
      if(!controller.signal.aborted)setDraft({phase:'sent'});
    }catch{
      if(!controller.signal.aborted)setDraft({phase:'failed',turns:draft.turns});
    }finally{upload.current=null;}
  }
  return <div className="speech-sharing">
    <label className="spoken-replies">
      <Checkbox checked={enabled} disabled={sending||(!enabled&&(!canStart||active))}
        onCheckedChange={checked=>checked===true?setDraft({phase:'collecting',turns:[]}):discard()}><CheckboxIndicator/></Checkbox>
      Help improve voice ordering
    </label>
    {draft.phase==='off'&&<p>{canStart?'Optional for this order. Review the filtered text before sharing.':'Turn this on before starting a new order.'}</p>}
    {draft.phase==='blocked'&&<p role="status">This example was too long or contained unrecognized words. Nothing was shared.</p>}
    {draft.phase==='mixed'&&<p role="status">Only voice-only orders can be shared. Nothing was sent.</p>}
    {draft.phase==='sent'&&<p role="status">Thanks for sharing your example.</p>}
    {enabled&&<p>Only the words you approve go to the review team. No audio, cart, or store details. The collection inbox expires after 30 days. Reviewed examples may be kept for private testing.</p>}
    {enabled&&draft.turns.length>0&&!active&&!sending&&!review&&<Button type="button" onClick={()=>setDraft({phase:'review',turns:draft.turns})}>Review voice example</Button>}
    {enabled&&active&&<p>End the conversation to review your example.</p>}
    {sending&&<p role="status">Sharing…</p>}
    {review&&!active&&<>
      <ol aria-label="Words to share">{draft.turns.map((turn,index)=><li key={index+'-'+turn}>{turn}</li>)}</ol>
      <p>Discard this example if it includes a name or anything private.</p>
      {draft.phase==='failed'&&<p role="alert">Couldn’t confirm sharing. Try again or discard.</p>}
      <div className="share-actions"><Button type="button" onClick={share}>Share example</Button><Button type="button" onClick={discard}>Discard</Button></div>
    </>}
  </div>;
}
