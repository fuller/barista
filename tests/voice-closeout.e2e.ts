import {latteTurn} from './support/latte-turn.mjs';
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

async function installVoice(browser:import('@e2e-dev/web').Browser){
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
}

test('voice reads the corrected live total after five quiet seconds and leaves the cart open',async({app,screen,browser})=>{
 await installVoice(browser);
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
 await expect(cart.getByRole('button',{name:'Review order',exact:true})).toBeVisible();
});

test('voice edits only the macchiato, restores included vanilla, reads the estimate and finishes checkout',async({app,screen,browser})=>{
 await installVoice(browser);
 const requests:string[]=[];
 await browser.route('**/api/turn',route=>{
  const {turnId,baseRevision,order,text}=JSON.parse(route.request.postData!);
  requests.push(text);
  const target=order.menuItems?.[0];
  const commands=target
   ?[{type:'update-menu',itemId:target.id,changes:{instructions:[...target.instructions,text]}}]
   :[{type:'add-menu',identity:'413:Hot',size:'Grande'},{type:'add-menu',identity:'407:Hot',size:'Grande'}];
  return route.fulfill({json:{turnId,baseRevision,commands,pending:null,clarification:null}});
 });
 await app.open('/');
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const state=()=>browser.evaluate(()=>{
  const {mic,spoken,expectSilenceTimer}=(window as Window&{closeout:CloseoutControls}).closeout;
  return {mic,spoken,timer:expectSilenceTimer()};
 });
 const complete=()=>browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 const steps=[
  ['one grande caramel macchiato and a latte',3,'$5.75','$11.00'],
  ['add two extra vanilla pumps to the macchiato',5,'$6.15','$11.40'],
  ['remove the extra vanilla from the macchiato',3,'$5.75','$11.00'],
 ] as const;
 for(const [index,[text,pumps,price,total]] of steps.entries()){
  await browser.evaluate(value=>{(window as Window&{closeout:CloseoutControls}).closeout.final(value);return null;},text);
  await expect.poll(async()=>(await state()).spoken.length).toBe(index+1);
  const reply=(await state()).spoken[index];
  expect(reply.mic).toBe(false);
  if(index)expect(reply.text).toContain(pumps+' pumps');
  const lines=await browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-id]'),row=>({
   id:row.getAttribute('data-item-id'),key:row.querySelector('.drink-visual')?.getAttribute('data-visual-key'),
   price:row.querySelector('[data-item-price]')?.textContent
  })));
  expect(lines.map(line=>[line.id,line.price])).toEqual([['menu-1',price],['menu-2','$5.25']]);
  expect(lines[0].key).toContain('syrups:vanilla:'+pumps);
  expect(lines[1].key).not.toContain('syrups:vanilla');
  await expect(cart.getByText(total,{exact:true})).toBeVisible();
  await complete();
  await expect.poll(async()=>(await state()).timer).toBe(true);
  expect((await state()).mic).toBe(true);
 }
 await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.elapseSilence();return null;});
 await expect.poll(async()=>(await state()).spoken.at(-1)).toEqual({text:'Your estimated subtotal is $11.00 before tax. Your demo checkout is ready.',mic:false});
 await complete();
 await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();
 await cart.getByRole('button',{name:'Review order'}).click();
 await expect(screen.getByRole('dialog').getByText('$11.00',{exact:true})).toBeVisible();
 await screen.getByRole('button',{name:'Simulate payment'}).click();
 await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.')).toBeVisible();
 expect((await state()).mic).toBe(false);
 expect(requests).toEqual(steps.map(([text])=>text));
});

test('spoken clarification carries the original oat milk edit to only the second cup',async({app,screen,browser})=>{
 await installVoice(browser);
 const turns:string[]=[];
 const question='Which item should I change? You can say its name or position.';
 await browser.route('**/api/turn',route=>{
  const {turnId,baseRevision,order,text,pending}=JSON.parse(route.request.postData!);
  turns.push(text);
  const reply={turnId,baseRevision,commands:[],pending:null,clarification:null};
  if(turns.length===1)return route.fulfill({json:{...reply,commands:[
   {type:'add-menu',identity:'413:Hot'},{type:'add-menu',identity:'407:Hot'}
  ]}});
  if(turns.length===2)return route.fulfill({json:{...reply,clarification:question,pending:{
   kind:'menu-target',originalText:text,question,answers:[],revision:baseRevision,targetIds:order.menuItems.map((item:MenuLine)=>item.id)
  }}});
  expect(pending).toEqual({kind:'menu-target',originalText:'make it oat milk',question,answers:[],revision:1,targetIds:['menu-1','menu-2']});
  return route.fulfill({json:{...reply,commands:[{type:'update-menu',itemId:pending.targetIds[1],changes:{instructions:[pending.originalText]}}]}});
 });
 await app.open('/');
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 const lines=()=>browser.evaluate(()=>Array.from(document.querySelectorAll('aside .drink-visual-key'),node=>node.textContent));
 const phrases=['one macchiato and a latte','make it oat milk','the second one'];
 for(const [index,text] of phrases.entries()){
  await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.mic)).toBe(true);
  await browser.evaluate(value=>{(window as Window&{closeout:CloseoutControls}).closeout.final(value);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.length)).toBe(index+1);
  const spoken=await browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.at(-1)!);
  expect(spoken.mic).toBe(false);
  if(index===1)expect(spoken.text).toBe(question);
  if(index===2)expect(spoken.text).toMatch(/latte.*oatmilk/i);
  const cups=await lines();
  expect(cups[0]).toContain('2% Milk');
  expect(cups[1]).toContain(index===2?'Oatmilk':'2% Milk');
  await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 }
 expect(turns).toEqual(phrases);
 await screen.getByRole('button',{name:'End conversation'}).click();
});

async function installInterpretedVoice(browser:import('@e2e-dev/web').Browser){
 await installVoice(browser);
 const eligibility:string[][]=[];
 await browser.route('**/api/turn',async route=>{
  const {result,skus}=await latteTurn(route.request.postData!);
  eligibility.push(skus);
  return route.fulfill({json:result});
 });
 return eligibility;
}

test('a single spoken iced oat milk latte retains both milk and paid espresso',async({app,screen,browser})=>{
 const eligibility=await installInterpretedVoice(browser);
 await app.open('/');
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 await browser.evaluate(()=>{
  (window as Window&{closeout:CloseoutControls}).closeout.final('an iced oat milk latte with an extra shot');
  return null;
 });
 await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.length)).toBe(1);
 const cup=await browser.evaluate(()=>{
  const row=document.querySelector('aside [data-item-id]')!;
  return {
   reply:(window as Window&{closeout:CloseoutControls}).closeout.spoken[0],
   labels:row.querySelector('.drink-visual-key')!.textContent,
   amount:row.querySelector('[data-item-price]')!.textContent,
   espresso:Number(row.querySelector('[data-layer=espresso]')!.getAttribute('data-volume-ml')),
  };
 });
 expect(cup.labels).toContain('Oatmilk');
 expect(cup.labels).not.toContain('2% Milk');
 expect(cup.espresso).toBeCloseTo(66.54,2);
 expect(cup.amount).toBe('$6.50');
 expect(cup.reply.mic).toBe(false);
 expect(cup.reply.text).toMatch(/Oatmilk.*3 shots/i);
 expect(eligibility).toEqual([[]]);
 await screen.getByRole('button',{name:'End conversation'}).click();
});

test('spoken target, shared edits, animated layers and checkout match the interpreted order',async({app,screen,browser})=>{
 const eligibility=await installInterpretedVoice(browser);
 await app.open('/');
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const complete=()=>browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 const steps=[
  ['one latte and one iced latte','2% Milk',2,'$5.25','$10.50'],
  ['make it oat milk','2% Milk',2,'$5.25','$10.50'],
  ['iced latte','Oatmilk',2,'$5.25','$10.50'],
  ['both with an extra shot','Oatmilk',3,'$6.50','$13.00'],
  ['both with half the milk','Oatmilk',3,'$6.50','$13.00'],
  ['both with no foam','Oatmilk',3,'$6.50','$13.00'],
 ] as const;
 let milk:number[]=[];
 for(const [index,[text,icedMilk,shots,unit,total]] of steps.entries()){
  await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.mic)).toBe(true);
  await browser.evaluate(value=>{(window as Window&{closeout:CloseoutControls}).closeout.final(value);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.length)).toBe(index+1);
  const reply=await browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.at(-1)!);
  expect(reply.mic).toBe(false);
  if(index===1)expect(reply.text).toMatch(/which item/i);
  if(index===2)expect(reply.text).toMatch(/iced.*oatmilk/i);
  if(index===3)expect(reply.text).toMatch(/3 shots.*3 shots/i);
  const lines=await browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-id]'),row=>{
   const cup=row.querySelector('.drink-visual')!;
   const pours=cup.querySelector('[data-pour-ingredient="espresso"]')!.getAnimations().length;
   cup.getAnimations({subtree:true}).forEach(animation=>animation.finish());
   const volume=(name:string)=>Number(cup.querySelector('[data-layer="'+name+'"]')?.getAttribute('data-volume-ml'));
   return {id:row.getAttribute('data-item-id'),price:row.querySelector('[data-item-price]')?.textContent,
    labels:cup.querySelector('.drink-visual-key')?.textContent,pours,espresso:volume('espresso'),milk:volume('milk'),foam:volume('foam')};
  }));
  expect(lines.map(line=>line.id)).toEqual(['menu-1','menu-2']);
  if(index===3)milk=lines.map(line=>line.milk);
  for(const [i,line] of lines.entries()){
   expect(line.labels).toContain(i===0?'2% Milk':icedMilk);
   expect(line.price).toBe(unit);
   expect(line.espresso).toBeCloseTo(shots*22.180147,3);
   if(index===3)expect(line.pours).toBeGreaterThan(0);
   if(index>=4)expect(line.milk).toBeCloseTo(milk[i]/2,3);
   expect(line.foam>0).toBe(i===0&&index<5);
  }
  await expect(cart.getByText(total,{exact:true})).toBeVisible();
  await complete();
 }
 expect(eligibility).toEqual([['42','110570'],['42','110570'],['42'],[],[],[]]);
 await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.expectSilenceTimer())).toBe(true);
 await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.elapseSilence();return null;});
 await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.at(-1)?.text)).toContain('$13.00');
 await complete();
 await cart.getByRole('button',{name:'Review order'}).click();
 const review=screen.getByRole('dialog');
 await expect(review.getByText('$13.00',{exact:true})).toBeVisible();
 await expect(review.getByText(/3 shots of Espresso/)).toHaveCount(2);
 await review.getByRole('button',{name:'Simulate payment'}).click();
 await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.')).toBeVisible();
 expect(await browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.mic)).toBe(false);
});

test('a tapped clarification changes one cup and resumes the voice conversation',async({app,screen,browser})=>{
 await installInterpretedVoice(browser);
 await app.open('/');
 await screen.getByRole('button',{name:'Talk to barista'}).click();
 const listening=()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.mic);
 for(const text of ['one latte and one iced latte','make it oat milk']){
  await expect.poll(listening).toBe(true);
  await browser.evaluate(value=>{(window as Window&{closeout:CloseoutControls}).closeout.final(value);return null;},text);
  await expect.poll(listening).toBe(false);
  await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.length)).toBe(text==='make it oat milk'?2:1);
  await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 }
 await expect.poll(listening).toBe(true);
 await screen.getByRole('button',{name:/2.*Grande Iced Caffè Latte/}).click();
 await expect.poll(()=>browser.evaluate(()=>(window as Window&{closeout:CloseoutControls}).closeout.spoken.length)).toBe(3);
 const labels=await browser.evaluate(()=>Array.from(document.querySelectorAll('aside .drink-visual-key'),n=>n.textContent));
 expect(labels).toHaveLength(2);
 expect(labels[0]).toContain('2% Milk');
 expect(labels[1]).toContain('Oatmilk');
 await browser.evaluate(()=>{(window as Window&{closeout:CloseoutControls}).closeout.completeReply();return null;});
 await expect.poll(listening).toBe(true);
 await screen.getByRole('button',{name:'End conversation'}).click();
});
