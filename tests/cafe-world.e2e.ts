import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';

for(const width of [1440,390])test(`the order counter keeps distinct drinks and accessible controls at ${width}px`,async({app,screen,browser})=>{
 await browser.setViewport({width,height:900});await installStoreFixture(browser);
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 expect(await browser.evaluate(()=>document.querySelector('[data-barista-state], .cafe-scene')===null)).toBe(true);
 await expect(screen.getByRole('button',{name:'Talk to barista',exact:true})).toBeVisible();
 await app.screenshot(`cafe-welcome-${width}`);
 await screen.getByRole('button',{name:'Browse menu',exact:true}).click();
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 const arrival=await browser.evaluate(()=>{
  const card=document.querySelector('aside[aria-label="Your order"] article.drink');
  if(!card)return null;
  const {animationName,animationDuration}=getComputedStyle(card);
  const seconds=Number.parseFloat(animationDuration);
  return {name:animationName,milliseconds:animationDuration.endsWith('ms')?seconds:seconds*1000};
 });
 expect(arrival?.name).toBe('drink-arrive');
 expect(arrival?.milliseconds).toBeGreaterThanOrEqual(180);
 expect(arrival?.milliseconds).toBeLessThanOrEqual(350);
 for(const name of ['Cappuccino','Iced Caffè Latte'])await screen.getByRole('button',{name:'Add '+name,exact:true}).click();
 await screen.getByRole('button',{name:'Close menu',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 await expect(cart.getByRole('heading',{name:'Cappuccino',exact:true})).toBeVisible();
 const visuals=await browser.evaluate(()=>[...document.querySelectorAll('aside[aria-label="Your order"] [data-drink-family]')].map(node=>({family:node.getAttribute('data-drink-family'),iced:node.getAttribute('data-iced')})));
 expect(visuals).toEqual([{family:'latte',iced:'false'},{family:'cappuccino',iced:'false'},{family:'latte',iced:'true'}]);
 expect(await browser.evaluate(()=>document.documentElement.scrollWidth<=innerWidth)).toBe(true);
 await browser.evaluate(()=>{
  document.querySelector('aside[aria-label="Your order"]')?.scrollIntoView({block:'start'});
  return null;
 });
 await app.screenshot(`cafe-drinks-${width}`);
 await cart.getByLabel('Edit Caffè Latte',{exact:true}).click();
 await cart.getByLabel('Caffè Latte size',{exact:true}).selectOption('Venti');
 expect(await browser.evaluate(()=>document.querySelector('aside [data-drink-family="latte"]')?.getAttribute('data-size')?.toLowerCase())).toBe('venti');
 await cart.getByRole('button',{name:'Clear order',exact:true}).click();
 expect(await browser.evaluate(()=>document.querySelectorAll('aside [data-drink-family]').length)).toBe(0);
 await cart.getByRole('button',{name:'Undo',exact:true}).click();
 expect(await browser.evaluate(()=>document.querySelectorAll('aside [data-drink-family]').length)).toBe(3);
});

test('the voice counter shows conversation states and respects reduced motion for new drinks',async({app,screen,browser})=>{
 await browser.emulateMedia({reducedMotion:'reduce'});
 await installStoreFixture(browser);let finish=()=>{};const gate=new Promise<void>(resolve=>{finish=resolve;});
 await browser.addInitScript(()=>{
  const w=window as unknown as {cafeSpeak?:()=>void;cafeFinish?:()=>void;SpeechRecognition:unknown};
  w.SpeechRecognition=class {onresult?: (event:unknown)=>void;start(){w.cafeSpeak=()=>this.onresult?.({results:[{isFinal:true,0:{transcript:'one latte'}}]});}abort(){}};
  Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class{},configurable:true});
  Object.defineProperty(window,'speechSynthesis',{value:{speak(reply:{onend:()=>void}){w.cafeFinish=reply.onend;},cancel(){}},configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',async route=>{const input=JSON.parse(route.request.postData??'{}');await gate;return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands:[{type:'add-menu',identity:'407:Hot'}],pending:null,clarification:null}});});
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 const listening=screen.getByRole('heading',{name:'I’m listening.',exact:true});
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 await expect(listening).toBeVisible();
 await browser.evaluate(()=>{(window as unknown as {cafeSpeak:()=>void}).cafeSpeak();return null;});
 await expect(screen.getByRole('heading',{name:'Coming right up.',exact:true})).toBeVisible();
 finish();
 await expect(screen.getByText('Your barista is speaking…',{exact:true})).toBeVisible();
 await expect(screen.getByRole('complementary',{name:'Your order'}).getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 expect(await browser.evaluate(()=>{
  const card=document.querySelector('aside[aria-label="Your order"] article.drink');
  return Boolean(card&&[card,...card.querySelectorAll('.drink-visual *')].every(node=>getComputedStyle(node).animationName==='none'));
 })).toBe(true);
 expect(await browser.evaluate(()=>document.querySelector('[data-barista-state], .cafe-scene')===null)).toBe(true);
 await app.screenshot('cafe-speaking-reduced-motion');
 await browser.evaluate(()=>{(window as unknown as {cafeFinish:()=>void}).cafeFinish();return null;});
 await expect(listening).toBeVisible();
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'Anything else?',exact:true})).toBeVisible();
});
