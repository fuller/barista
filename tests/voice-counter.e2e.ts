import {enableDebugMode} from './debug-fixture';
import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';
for(const width of [1440,390])test(`voice counter starts quiet with inline order and optional menu at ${width}px`,async({app,screen,browser})=>{
 await browser.setViewport({width,height:900});await installStoreFixture(browser);
 if(width===1440)await browser.route('**/api/config',route=>route.fulfill({json:{provider:'decider',model:'example-model',liveAvailable:true}}));
 await browser.addInitScript(()=>{
  const scope=window as unknown as {counterStarts:number;SpeechRecognition:unknown};scope.counterStarts=0;
  scope.SpeechRecognition=class {onend:(()=>void)|null=null;start(){scope.counterStarts++;}stop(){}abort(){this.onend?.();}};
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 await expect(screen.getByRole('heading',{name:'Hello.',exact:true})).toBeVisible();
 await expect(screen.getByText(width===1440?/browser transcribes.*OpenRouter.*partial/i:/browser transcribes.*test-fixture.*partial/i)).toBeVisible();
 await expect(screen.getByRole('button',{name:'Talk to barista',exact:true})).toBeVisible();
 await expect(screen.getByRole('region',{name:'Full menu',exact:true})).toHaveCount(0);
 await expect(screen.getByLabel('Tell us your order',{exact:true})).toHaveCount(0);
 const cart=screen.getByRole('complementary',{name:'Your order',exact:true});await expect(cart).toBeVisible();
 expect(await browser.evaluate(()=>(window as unknown as {counterStarts:number}).counterStarts)).toBe(0);
 expect(await browser.evaluate(()=>{
  const mic=document.querySelector('.talk-button')!.getBoundingClientRect();
  const order=document.querySelector('.counter-order')!.getBoundingClientRect();
  const tools=document.querySelector('.counter-tools')!.getBoundingClientRect();
  return mic.width===mic.height && Math.abs(mic.left+mic.width/2-document.documentElement.clientWidth/2)<1 &&
   document.querySelector('button,a,input,summary')===document.querySelector('.talk-button') &&
   mic.top<48 && order.top>=mic.bottom && tools.top>=order.bottom;
 })).toBe(true);
 await app.screenshot(`voice-counter-default-${width}`);
 const micAnimations=()=>browser.evaluate(()=>{
  const mic=document.querySelector('.talk-button')!;
  return [getComputedStyle(mic.querySelector('svg')!).animationName,getComputedStyle(mic,'::before').animationName,getComputedStyle(mic,'::after').animationName];
 });
 const still=['none','none','none'];
 const micState=()=>browser.evaluate(()=>{
  const button=document.querySelector('.talk-button')!;
  return [button.getAttribute('aria-pressed'),button.querySelector('svg path')?'mic':'stop'];
 });
 expect(await micState()).toEqual(['false','mic']);
 await browser.emulateMedia({reducedMotion:'no-preference'});
 expect(await micAnimations()).toEqual(still);
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 await expect(screen.getByRole('button',{name:'End conversation',exact:true})).toBeVisible();
 expect(await browser.evaluate(()=>(window as unknown as {counterStarts:number}).counterStarts)).toBe(1);
 expect(await micState()).toEqual(['true','stop']);
 await expect.poll(micAnimations).toEqual(['mic-pulse','listening-ring','listening-ring']);
 await browser.emulateMedia({reducedMotion:'reduce'});
 await expect.poll(micAnimations).toEqual(still);
 await browser.emulateMedia({reducedMotion:'no-preference'});
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await expect.poll(micAnimations).toEqual(still);
 expect(await micState()).toEqual(['false','mic']);
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 await expect.poll(micState).toEqual(['true','stop']);
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await expect.poll(micState).toEqual(['false','mic']);
 expect(await browser.evaluate(()=>(window as unknown as {counterStarts:number}).counterStarts)).toBe(2);
 await screen.getByRole('button',{name:'Browse menu',exact:true}).click();
 await expect(screen.getByRole('region',{name:'Full menu',exact:true})).toBeVisible();
 expect(await browser.evaluate(()=>document.querySelectorAll('[data-menu-identity]').length)).toBe(313);
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await screen.getByRole('button',{name:'Close menu',exact:true}).click();
 await expect(screen.getByRole('button',{name:'Browse menu',exact:true})).toBeFocused();
 await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 await expect(screen.getByRole('heading',{name:'Anything else?',exact:true})).toBeVisible();
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
 expect(await browser.evaluate(()=>document.querySelector('aside[aria-label="Your order"]')?.closest('dialog')===null)).toBe(true);
 expect(await browser.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 await app.screenshot(`voice-counter-order-${width}`);
 await screen.getByRole('button',{name:'Browse menu',exact:true}).click();await browser.keyboard.press('Escape');
 await expect(screen.getByRole('region',{name:'Full menu',exact:true})).toHaveCount(0);await expect(screen.getByRole('button',{name:'Browse menu',exact:true})).toBeFocused();
 await cart.getByRole('button',{name:'Clear order',exact:true}).click();
 await expect(cart.getByRole('heading',{name:'Your next favorite, coming up.',exact:true})).toBeVisible();
 await cart.getByRole('button',{name:'Undo',exact:true}).click();await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 await cart.getByRole('button',{name:'Review order',exact:true}).click();await screen.getByRole('dialog',{name:'Review demo checkout',exact:true}).getByRole('button',{name:'Simulate payment',exact:true}).click();await expect(screen.getByRole('heading',{name:'All set.',exact:true})).toBeVisible();
});
test('secondary controls preserve a typed request in flight and the next draft',async({app,screen,browser})=>{
 await installStoreFixture(browser);let release=()=>{};const gate=new Promise<void>(resolve=>{release=resolve;});let aborted=false;
 await browser.route('**/api/turn',async route=>{const body=JSON.parse(route.request.postData??'{}');await gate;try{await route.fulfill({json:{turnId:body.turnId,baseRevision:body.baseRevision,commands:[{type:'add-menu',identity:'407:Hot'}],clarification:null,pending:null}});}catch{aborted=true;}});
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 const input=screen.getByLabel('Tell us your order',{exact:true});await expect(input).toBeFocused();await input.fill('one latte');await screen.getByRole('button',{name:'Send order',exact:true}).click();
 await input.fill('next order draft');await screen.getByRole('button',{name:'Browse menu',exact:true}).click();await screen.getByRole('button',{name:'Close menu',exact:true}).click();
 await screen.getByRole('button',{name:'Hide typing',exact:true}).click();await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 await expect(input).toHaveValue('next order draft');release();
 await expect(screen.getByRole('complementary',{name:'Your order',exact:true}).getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();await expect(input).toHaveValue('next order draft');expect(aborted).toBe(false);
});

test('a pending or failed new request never reuses the prior confirmation acknowledgement',async({app,screen,browser})=>{
 await installStoreFixture(browser);let turns=0,release=()=>{};const gate=new Promise<void>(resolve=>{release=resolve;});
 await browser.route('**/api/turn',async route=>{
  const body=JSON.parse(route.request.postData??'{}');turns++;
  if(turns===1)return route.fulfill({json:{turnId:body.turnId,baseRevision:body.baseRevision,commands:[{type:'add-menu',identity:'407:Hot'},{type:'confirm'}],clarification:null,pending:null}});
  await gate;return route.fulfill({status:503,json:{error:'Ordering is temporarily unavailable.'}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 await enableDebugMode(screen);
 const input=screen.getByLabel('Tell us your order',{exact:true}),log=screen.getByRole('log',{name:'Order messages',exact:true}),cart=screen.getByRole('complementary',{name:'Your order',exact:true});
 await input.fill('one latte and confirm');await screen.getByRole('button',{name:'Send order',exact:true}).click();
 await expect(log.getByText('Order confirmed. Review your demo checkout.',{exact:true})).toBeVisible();
 await cart.getByRole('button',{name:'Review order',exact:true}).click();
 await screen.getByRole('dialog',{name:'Review demo checkout',exact:true}).getByRole('button',{name:'Simulate payment',exact:true}).click();
 await input.fill('make it oat milk');await screen.getByRole('button',{name:'Send order',exact:true}).click();
 await expect(log.getByText('Order confirmed. Review your demo checkout.',{exact:true})).toHaveCount(0);
 await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true})).toBeVisible();
 await input.fill('my next draft');release();await expect(screen.getByRole('alert')).toHaveText('Ordering is temporarily unavailable.');
 await expect(log.getByText('Order confirmed. Review your demo checkout.',{exact:true})).toHaveCount(0);
 await expect(input).toHaveValue('my next draft');await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
});

test('focusing an already-open typed draft ends active conversation',async({app,screen,browser})=>{
 await installStoreFixture(browser);await browser.addInitScript(()=>{
  const scope=window as unknown as {SpeechRecognition:unknown};
  scope.SpeechRecognition=class {onend:(()=>void)|null=null;start(){}stop(){}abort(){this.onend?.();}};
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 const input=screen.getByLabel('Tell us your order',{exact:true});await input.fill('my unsent latte');
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();await expect(screen.getByRole('button',{name:'End conversation',exact:true})).toBeVisible();
 await input.click();await expect(screen.getByRole('button',{name:'Talk to barista',exact:true})).toBeVisible();await expect(input).toHaveValue('my unsent latte');await expect(input).toBeFocused();
});
