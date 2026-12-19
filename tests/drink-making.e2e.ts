import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';

test('voice edits update the SVG cup in place and cold brew shows coffee and ice',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const w=window as unknown as {makeDrinkSay?:(text:string)=>void;SpeechRecognition:unknown;latteVisual?:Element};
  w.SpeechRecognition=class {onresult?:(event:unknown)=>void;start(){w.makeDrinkSay=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}abort(){}};
  Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',route=>{
  const input=JSON.parse(route.request.postData??'{}');
  const existing=input.order.menuItems?.[0];
  const commands=input.text==='add a cold brew'?[{type:'add-menu',identity:'2121255:Iced'}]
   :existing?[{type:'update-menu',itemId:existing.id,changes:input.text==='make it venti'
    ?{size:'Venti'}:{instructions:[...existing.instructions,input.text]}}]
   :[{type:'add-menu',identity:'407:Hot'}];
  return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands,pending:null,clarification:null}});
 });
 await app.open('/');
 await chooseStore(screen,{browse:false,typing:false});
 const say=async(text:string)=>{
  await browser.evaluate(text=>{(window as unknown as {makeDrinkSay:(text:string)=>void}).makeDrinkSay(text);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>document.querySelector('.talk-button')?.hasAttribute('data-listening'))).toBe(true);
 };
 const latte=()=>browser.evaluate(()=>{
  const node=document.querySelector('aside .drink-visual[data-drink-family="latte"]')!;
  const {latteVisual}=window as unknown as {latteVisual?:Element};
  node.getAnimations({subtree:true}).forEach(animation=>animation.finish());
  const espresso=node.querySelector('[data-layer=espresso] .drink-visual-fluid')!;
  return {
   attached:node===latteVisual,
   price:node.closest('[data-item-id]')?.textContent??'',
   svg:node.querySelector('svg') instanceof SVGSVGElement,
   size:node.querySelector('.drink-size-label')?.textContent,
   capacity:Number(node.getAttribute('data-capacity-ml')),
   key:node.getAttribute('data-visual-key'),
   espressoHeight:new DOMMatrixReadOnly(getComputedStyle(espresso).transform).d,
   layers:Object.fromEntries(Array.from(node.querySelectorAll('[data-layer-height]'),layer=>[
    layer.getAttribute('data-layer'),Number(layer.getAttribute('data-layer-height')),
   ])),
  };
 });
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 await say('one latte');
 await browser.evaluate(()=>{
  (window as unknown as {latteVisual?:Element}).latteVisual=document.querySelector('aside .drink-visual')!;
  return null;
 });
 const baseline=await latte();
 expect(baseline.svg).toBe(true);
 expect(await browser.evaluate(()=>document.querySelector('aside .drink-visual .glass-wall')!.getBoundingClientRect().width)).toBeGreaterThan(110);
 expect(baseline.price).toContain('$5.25');
 expect(baseline.size).toBe('Grande · 16 fl oz');
 expect(baseline.capacity).toBeCloseTo(473.176,2);
 expect(baseline.layers.espresso).toBeGreaterThan(0);
 expect(baseline.layers.milk).toBeGreaterThan(0);
 expect(baseline.layers.foam).toBeGreaterThan(0);

 await say('add an extra shot');
 const extraShot=await latte();
 expect(extraShot.key).not.toBe(baseline.key);
 expect(extraShot.price).toContain('$6.50');
 expect(extraShot.layers.espresso).toBeGreaterThan(baseline.layers.espresso);
 await say('halve the milk');
 const halfMilk=await latte();
 expect(halfMilk.price).toContain('$6.50');
 expect(halfMilk.layers.milk).toBeCloseTo(extraShot.layers.milk/2,3);
 expect(halfMilk.layers.espresso).toBeCloseTo(extraShot.layers.espresso,3);
 await say('remove the foam');
 const noFoam=await latte();
 expect(noFoam.price).toContain('$6.50');
 expect(noFoam.layers.foam).toBe(0);
 expect(noFoam.layers.milk).toBeCloseTo(halfMilk.layers.milk,3);
 for(const width of [390,1280]){
  await browser.setViewport({width,height:844});
  await app.screenshot('latte-hierarchy-'+width);
  const layout=await browser.evaluate(()=>{
   const bounds=(selector:string)=>document.querySelector(selector)!.getBoundingClientRect();
   const glass=bounds('aside .glass-wall');
   const ticket=bounds('.order-ticket');
   if(innerWidth>720 && ticket.left<glass.right)throw Error('Ticket must sit beside the serving counter');
   return {titleFirst:bounds('aside .drink-heading').bottom<glass.top,
    visible:glass.bottom<(innerWidth<=720?bounds('.mobile-order-shortcut').top:innerHeight),
    edits:document.querySelector('aside .drink-edits')?.textContent};
  });
  expect(layout.titleFirst).toBe(true);
  expect(layout.visible).toBe(true);
  expect(layout.edits).toMatch(/3 shots/);
  expect(layout.edits).toMatch(/no foam/);
 }
 await say('make it oat milk');
 const oat=await latte();
 expect(oat.attached).toBe(true);
 expect(oat.price).toContain('$6.50');
 expect(oat.price).toMatch(/oat/i);
 expect(oat.layers.milk).toBeCloseTo(halfMilk.layers.milk,3);
 expect(oat.layers.espresso).toBeCloseTo(extraShot.layers.espresso,3);
 expect(oat.layers.foam).toBe(0);
 await say('make it venti');
 const venti=await latte();
 expect(venti.attached).toBe(true);
 expect(venti.size).toBe('Venti · 20 fl oz');
 expect(venti.capacity).toBeCloseTo(591.471,2);
 expect(venti.layers.espresso).toBeCloseTo(noFoam.layers.espresso,3);
 expect(venti.espressoHeight).toBeCloseTo(noFoam.espressoHeight*16/20,3);
 expect(venti.layers.foam).toBe(0);

 await say('add a cold brew');
 const coldBrew=await browser.evaluate(()=>{
  const node=document.querySelector('aside .drink-visual[data-drink-family="cold-brew"]')!;
  return {
   svg:node.querySelector('svg') instanceof SVGSVGElement,
   layers:Array.from(node.querySelectorAll('[data-layer-active="true"]'),layer=>layer.getAttribute('data-layer')),
   ice:node.querySelectorAll('g[transform^="rotate"] rect').length,
  };
 });
 expect(coldBrew).toEqual({svg:true,layers:['coffee'],ice:3});
 await app.screenshot('voice-modified-drink');
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
});
