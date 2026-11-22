import {expect,test} from 'e2e';
import {chooseStore} from './store-fixture';

type VoiceHarness={starts:number;stops:number;replies:number;final?:(text:string)=>void;finishReply?:()=>void};
declare global {interface Window {counterVoice:VoiceHarness}}

test('one gesture orders twice, pauses for spoken replies, and End blocks late speech',async({app,browser,screen})=>{
 await browser.addInitScript(()=>{
  const state:VoiceHarness=window.counterVoice={starts:0,stops:0,replies:0};
  class Recognition {
   onresult:((event:unknown)=>void)|null=null;
   start(){state.starts++;state.final=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}
   abort(){state.stops++;}
  }
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:Recognition});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{configurable:true,value:class{}});
  Object.defineProperty(window,'speechSynthesis',{configurable:true,value:{speak(utterance:{onend:()=>void}){state.replies++;state.finishReply=utterance.onend;},cancel(){}}});
 });
 let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',async route=>{
  const input=JSON.parse(route.request.postData??'{}');calls++;
  await route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands:[{type:'add',productId:'latte'}],clarification:null,pending:null}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(0);
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 for(let turn=1;turn<=2;turn++){
  await expect.poll(()=>browser.evaluate(()=>window.counterVoice.starts)).toBe(turn);
  await browser.evaluate(()=>window.counterVoice.final?.('one latte'));
  await expect.poll(()=>browser.evaluate(()=>window.counterVoice.replies)).toBe(turn);
  expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(turn);
  await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(turn);
  if(turn===2)await screen.getByRole('button',{name:'End conversation'}).click();
  await browser.evaluate(()=>window.counterVoice.finishReply?.());
 }
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(2);
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 await expect.poll(()=>browser.evaluate(()=>window.counterVoice.starts)).toBe(3);
 await browser.evaluate(()=>{
  Object.defineProperty(document,'hidden',{configurable:true,value:true});
  document.dispatchEvent(new Event('visibilitychange'));
  window.counterVoice.final?.('late hidden transcript');
  delete (document as unknown as {hidden?:boolean}).hidden;
 });
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
 expect(await browser.evaluate(()=>window.counterVoice.starts)).toBe(3);
 await expect(screen.getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(2);
 expect(calls).toBe(2);
});
