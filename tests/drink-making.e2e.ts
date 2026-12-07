import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';

test('voice corrections animate only the committed drink ingredients',async({app,screen,browser})=>{
 await browser.route('**/assets/drink-scene-*.js',route=>route.fulfill({status:503,body:'Three.js unavailable'}));
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const w=window as unknown as {makeDrinkSay?:(text:string,final?:boolean)=>void;SpeechRecognition:unknown};
  w.SpeechRecognition=class {onresult?:(event:unknown)=>void;start(){w.makeDrinkSay=(text,final=true)=>this.onresult?.({results:[{isFinal:final,0:{transcript:text}}]});}abort(){}};
  Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 const inputs:any[]=[];
 await browser.route('**/api/turn',async route=>{
  const input=JSON.parse(route.request.postData??'{}');inputs.push(input);
  const existing=input.order.menuItems?.[0];
  await route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands:existing?[{type:'update-menu',itemId:existing.id,changes:{instructions:[...existing.instructions,input.text],...(input.text==='make it venti'?{size:'Venti'}:{})}}]:[{type:'add-menu',identity:'407:Hot',instructions:[input.text]}],pending:null,clarification:null}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 const say=async(text:string)=>{await browser.evaluate(text=>{(window as unknown as {makeDrinkSay:(text:string)=>void}).makeDrinkSay(text);return null;},text);await expect.poll(()=>browser.evaluate(()=>document.querySelector('.talk-button')?.hasAttribute('data-listening'))).toBe(true);};
 const layers=()=>browser.evaluate(()=>Object.fromEntries([...document.querySelectorAll('aside [data-layer-height]')].map(n=>[n.getAttribute('data-layer'),Number(n.getAttribute('data-layer-height'))])));
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();await say('one latte');
 expect(await browser.evaluate(()=>document.querySelector('aside .drink-visual')?.getAttribute('data-renderer'))).toBe('svg');
 const baseline=await layers();expect(baseline.espresso).toBeGreaterThan(0);expect(baseline.milk).toBeGreaterThan(0);
 expect(await browser.evaluate(()=>document.querySelectorAll('.drink-visual-fluid').length)).toBeGreaterThan(0);
 expect(await browser.evaluate(()=>document.querySelector('.drink-visual-fluid')&&getComputedStyle(document.querySelector('.drink-visual-fluid')!).animationName)).toBe('drink-fill');
 const espressoPixels=await browser.evaluate(()=>{document.querySelector('.drink-visual')!.getAnimations({subtree:true}).forEach(a=>a.finish());return new DOMMatrixReadOnly(getComputedStyle(document.querySelector('aside [data-layer=espresso] .drink-visual-fluid')!).transform).d;});
 await say('extra foam');expect((await layers()).foam).toBeGreaterThan(baseline.foam);
 expect(await browser.evaluate(()=>document.querySelector('[data-pour-ingredient=foam]')!.getAnimations().some(a=>a.playState==='running'))).toBe(true);
 await browser.evaluate(()=>{(window as unknown as {savedPour:Animation}).savedPour=document.querySelector('[data-pour-ingredient=foam]')!.getAnimations().find(a=>a.playState==='running')!;return null;});
 await say('make it venti');
 expect(await browser.evaluate(()=>document.querySelector('[data-pour-ingredient=foam]')!.getAnimations().includes((window as unknown as {savedPour:Animation}).savedPour))).toBe(true);
 await say('half the milk');expect((await layers()).milk).toBeLessThan(baseline.milk);
 expect(await browser.evaluate(()=>document.querySelector('[data-pour-ingredient=milk]')!.getAnimations().some(a=>a.playState==='running'))).toBe(false);
 expect(await browser.evaluate(()=>{document.querySelector('.drink-visual')!.getAnimations({subtree:true}).forEach(a=>a.finish());return new DOMMatrixReadOnly(getComputedStyle(document.querySelector('aside [data-layer=espresso] .drink-visual-fluid')!).transform).d;})).toBeCloseTo(espressoPixels,3);
 await say('add an extra shot');expect((await layers()).espresso).toBeGreaterThan(baseline.espresso);
 await say('remove the foam');expect((await layers()).foam).toBe(0);
 expect(await browser.evaluate(()=>{const node=document.querySelector('aside [data-layer=foam] .drink-visual-fluid')!;document.querySelector('.drink-visual')!.getAnimations({subtree:true}).forEach(a=>a.finish());return new DOMMatrixReadOnly(getComputedStyle(node).transform).d;})).toBe(0);
 expect(await browser.evaluate(()=>document.querySelectorAll('aside article.drink').length)).toBe(1);
 expect(inputs).toHaveLength(6);expect(inputs[5].order.menuItems[0].id).toBe('menu-1');
 await browser.emulateMedia({reducedMotion:'reduce'});
 expect(await browser.evaluate(()=>[...document.querySelectorAll('.drink-visual *')].every(n=>getComputedStyle(n).animationName==='none'&&getComputedStyle(n).transitionDuration==='0s'))).toBe(true);
 await app.screenshot('voice-modified-drink');
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
});
