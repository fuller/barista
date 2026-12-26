import {expect,test,type Screen} from 'e2e';
import type {Browser} from '@e2e-dev/web';
import {installStoreFixture} from './store-fixture';

type SampleMic={starts:number;emit(text:string,final:boolean):void};
declare global {interface Window {sampleMic:SampleMic}}

async function install(browser:Browser,speechSharing=true){
 await installStoreFixture(browser);
 await browser.route('**/api/config',route=>route.fulfill({json:{
  speechSharing,localDecisions:true,voiceStreaming:false,liveAvailable:true,pricing:{available:false},
 }}));
 await browser.route('**/api/turn',route=>{
  const {turnId,baseRevision}=JSON.parse(route.request.postData!);
  return route.fulfill({json:{turnId,baseRevision,commands:[{type:'add-menu',identity:'407:Hot'}],pending:null,clarification:null}});
 });
 const samples:unknown[]=[];
 await browser.route('**/api/speech-samples',route=>{
  samples.push({method:route.request.method,body:JSON.parse(route.request.postData??'null')});
  return route.fulfill({json:{accepted:true}});
 });
 await browser.addInitScript(()=>{
  const mic:SampleMic=window.sampleMic={starts:0,emit(){}};
  class Recognition {
   onresult?:(event:unknown)=>void;
   start(){
    mic.starts++;
    mic.emit=(transcript,isFinal)=>this.onresult?.({results:[{isFinal,0:{transcript}}]});
   }
   abort(){}
  }
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:Recognition});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{}});
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{
   speak(reply:{onend:()=>void}){queueMicrotask(()=>reply.onend());},cancel(){},
  }});
 });
 return samples;
}

async function orderByVoice(browser:Browser,screen:Screen,text:string){
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 await expect.poll(()=>browser.evaluate(()=>window.sampleMic.starts)).toBe(1);
 await browser.evaluate(text=>{
  window.sampleMic.emit('one mocha',false);
  window.sampleMic.emit(text,true);
  return null;
 },text);
 await expect.poll(()=>browser.evaluate(()=>window.sampleMic.starts)).toBe(2);
 await screen.getByRole('button',{name:'End conversation'}).click();
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
}

const settings=(screen:Screen)=>screen.getByText('Conversation settings & details',{exact:true});
const consent=(screen:Screen)=>screen.getByRole('checkbox',{name:'Help improve voice ordering'});
const review=(screen:Screen)=>screen.getByRole('button',{name:'Review voice example'});

test('only explicit sharing posts the reviewed final voice turn',async({app,browser,screen})=>{
 const samples=await install(browser);
 await app.open('/');
 await settings(screen).click();
 await expect(consent(screen)).toHaveAttribute('aria-checked','false');
 await consent(screen).click();
 await settings(screen).click();
 await orderByVoice(browser,screen,'One latte.');
 await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 await settings(screen).click();
 expect(samples).toEqual([]);
 await review(screen).click();
 const share=screen.getByRole('button',{name:'Share example'});
 await expect(share).toBeVisible();
 expect(samples).toEqual([]);
 await share.click();
 await expect(screen.getByText('Thanks for sharing your example.')).toBeVisible();
 await expect.poll(()=>samples).toEqual([{method:'POST',body:{version:1,consent:true,turns:[expect.stringMatching(/^one latte\.?$/)]}}]);
});

for(const scenario of ['default','name','typed','disabled'] as const){
 test('no voice example for '+scenario,async({app,browser,screen})=>{
  const samples=await install(browser,scenario!=='disabled');
  await app.open('/');
  await settings(screen).click();
  if(scenario==='disabled')await expect(consent(screen)).toHaveCount(0);
  else if(scenario!=='default')await consent(screen).click();
  await settings(screen).click();
  if(scenario==='typed'){
   await screen.getByRole('button',{name:'Type instead'}).click();
   await screen.getByRole('textbox',{name:'Tell us your order'}).fill('one latte');
   await screen.getByRole('button',{name:'Send order'}).click();
   await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
  }else await orderByVoice(browser,screen,scenario==='name'?'a latte for alice':'One latte.');
  await settings(screen).click();
  await expect(review(screen)).toHaveCount(0);
  await expect(screen.getByRole('button',{name:'Share example'})).toHaveCount(0);
  expect(samples).toEqual([]);
 });
}

test('review preserves the final words before correction and discard clears the entire draft',async({app,browser,screen})=>{
 const samples=await install(browser);
 await app.open('/');
 await settings(screen).click();
 await consent(screen).focus();
 await browser.keyboard.press('Space');
 await expect(consent(screen)).toHaveAttribute('aria-checked','true');
 await settings(screen).click();
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 const turns=['One latte.','Add an extra shot.','Have the milk.','Remove the foam.'];
 for(const [i,turn] of turns.entries()){
  await expect.poll(()=>browser.evaluate(()=>window.sampleMic.starts)).toBe(i+1);
  await browser.evaluate(turn=>{window.sampleMic.emit(turn,true);return null;},turn);
 }
 await expect.poll(()=>browser.evaluate(()=>window.sampleMic.starts)).toBe(5);
 await screen.getByRole('button',{name:'End conversation'}).click();
 await settings(screen).click();
 await review(screen).click();
 const list=screen.getByRole('list',{name:'Words to share'});
 await expect(list.getByRole('listitem')).toHaveCount(4);
 await expect(list.getByText('have the milk',{exact:true})).toBeVisible();
 await screen.getByRole('button',{name:'Discard',exact:true}).click();
 await expect(list).toHaveCount(0);
 await expect(review(screen)).toHaveCount(0);
 expect(samples).toEqual([]);
});
