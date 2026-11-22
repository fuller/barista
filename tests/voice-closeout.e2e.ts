import {expect,test} from 'e2e';
import type {MenuLine} from '../src/contracts';
import {chooseStore,fixtureStores,installStoreFixture} from './store-fixture';

type Utterance={text:string;onend:(()=>void)|null;onerror:(()=>void)|null};
type CloseoutControls={
 final(text:string):void;
 completeReply():void;
 failReply():void;
 expectSilenceTimer():boolean;
 elapseSilence():void;
 mic:boolean;
 starts:number;
 spoken:Array<{text:string;mic:boolean}>;
};

test('voice reads the corrected live total after five quiet seconds and leaves the cart open',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const w=window as Window&{closeout:CloseoutControls};
  let final=(text:string)=>{};
  let utterance:Utterance|null=null;
  let timerId=0;
  const timers=new Map<number,()=>void>();
  const set=window.setTimeout.bind(window),clear=window.clearTimeout.bind(window);
  w.closeout={
   final:text=>final(text),
   completeReply:()=>utterance?.onend?.(),
   failReply:()=>utterance?.onerror?.(),
   expectSilenceTimer:()=>timers.size===1,
   elapseSilence:()=>{
    const [id,callback]=Array.from(timers.entries())[0];
    timers.delete(id);
    callback();
   },
   mic:false,starts:0,spoken:[],
  };
  window.setTimeout=(callback:TimerHandler,delay?:number,...args:unknown[])=>{
   if(delay!==5000||typeof callback!=='function')return set(callback,delay,...args);
   timers.set(--timerId,()=>callback(...args));
   return timerId;
  };
  window.clearTimeout=(id?:number)=>{
   if(typeof id==='number'&&id<0)timers.delete(id);
   else clear(id);
  };
  Object.defineProperty(window,'SpeechRecognition',{value:class{
   onresult?:(event:unknown)=>void;
   start(){
    w.closeout.mic=true;
    w.closeout.starts++;
    final=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});
   }
   abort(){w.closeout.mic=false;}
  },configurable:true});
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{constructor(public text:string){}},configurable:true});
  Object.defineProperty(window,'speechSynthesis',{value:{
   speak(next:Utterance){utterance=next;w.closeout.spoken.push({text:next.text,mic:w.closeout.mic});},
   cancel(){utterance=null;},
  },configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'voice-closeout'}}}));
 let turns=0;
 await browser.route('**/api/turn',route=>{
  const {turnId,baseRevision,order}=JSON.parse(route.request.postData??'{}');
  const item:MenuLine|undefined=order.menuItems?.[0];
  turns++;
  const commands=item?[{type:'update-menu',itemId:item.id,changes:{size:'Venti'}}]:[{type:'add-menu',identity:'407:Hot'}];
  return route.fulfill({json:{turnId,baseRevision,commands,pending:null,clarification:null}});
 });
 await browser.route('**/api/quote',route=>{
  const {storeId,order}=JSON.parse(route.request.postData??'{}');
  const subtotalCents=order.revision===1?500:700,taxCents=44;
  return route.fulfill({json:{
   source:'starbucks',cacheScope:'voice-closeout',currency:'USD',estimated:false,storeId,
   storeNumber:fixtureStores[0].sourceStoreNumber,revision:order.revision,expiresAt:Date.now()+60000,
   subtotalCents,taxCents,totalCents:subtotalCents+taxCents,
   items:order.menuItems.map((line:MenuLine)=>({itemId:line.id,quantity:line.quantity,unitCents:subtotalCents,totalCents:subtotalCents,lines:[{label:'Verified drink',amountCents:subtotalCents}]})),
  }});
 });
 await app.open('/');
 await chooseStore(screen,{browse:false,typing:false});
 const say=(text:string)=>browser.evaluate(text=>{(window as Window&{closeout:CloseoutControls}).closeout.final(text);return null;},text);
 const complete=()=>browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 const state=()=>browser.evaluate(()=>{
  const {mic,starts,spoken,expectSilenceTimer}=(window as Window&{closeout:CloseoutControls}).closeout;
  return {mic,starts,spoken,timer:expectSilenceTimer()};
 });
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const ready=screen.getByRole('button',{name:'Talk to barista',exact:true});
 await ready.click();
 await say('one latte');
 await expect.poll(async()=>(await state()).spoken.length).toBe(1);
 expect(await state()).toEqual({mic:false,starts:1,spoken:[{text:'Got it. Anything else?',mic:false}],timer:false});
 await expect(cart.getByText('$5.44',{exact:true})).toBeVisible();
 await complete();
 await expect.poll(async()=>(await state()).timer).toBe(true);
 await say('make it venti');
 await expect.poll(async()=>(await state()).spoken.length).toBe(2);
 expect((await state()).timer).toBe(false);
 await expect(cart.getByText('$7.44',{exact:true})).toBeVisible();
 await complete();
 await expect.poll(async()=>(await state()).timer).toBe(true);
 await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.elapseSilence();return null;});
 await expect.poll(async()=>(await state()).spoken.at(-1)).toEqual({text:'Your total is $7.44. Your demo checkout is ready.',mic:false});
 await expect(screen.getByRole('region',{name:'Order conversation'}).getByText('Your total is $7.44. Your demo checkout is ready.',{exact:true})).toBeVisible();
 expect((await state()).timer).toBe(false);
 expect(turns).toBe(2);
 await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.failReply();return null;});
 await expect(ready).toBeVisible();
 expect(await state()).toMatchObject({mic:false,starts:3,timer:false});
 await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 await expect(cart.getByRole('button',{name:'Confirm order',exact:true})).toBeVisible();
});
