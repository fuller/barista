import {test,type Browser} from '@e2e-dev/web';
import {expect,type Screen} from 'e2e';
import type {Command,MenuLine} from '../src/contracts';
import {chooseStore,installStoreFixture} from './store-fixture';

type Turn = {text:string;turnId:string;baseRevision:number;order:{menuItems?:MenuLine[]}};
type Frame = {state:string|null;layer:{target:number;current:number}};
type ThreeWindow = Window & {
  threeSay?:(text:string)=>void;
  threeAvailable:boolean;
  threeContexts:Set<HTMLCanvasElement>;
  threeCanvas?:HTMLCanvasElement;
  threeFrames:Frame[];
  threeObserver?:MutationObserver;
};
const cartVisual = 'aside[aria-label="Your order"] .drink-visual';

async function installVoice(browser:Browser, commands:(turn:Turn)=>Command[]) {
  await installStoreFixture(browser);
  await browser.addInitScript(()=>{
    const w=window as unknown as ThreeWindow;
    const getContext=HTMLCanvasElement.prototype.getContext;
    const probe=document.createElement('canvas').getContext('webgl2');
    w.threeAvailable=Boolean(probe);
    probe?.getExtension('WEBGL_lose_context')?.loseContext();
    w.threeContexts=new Set();
    w.threeFrames=[];
    Object.defineProperty(HTMLCanvasElement.prototype,'getContext',{value:function(this:HTMLCanvasElement,...args:unknown[]){
      const context=Reflect.apply(getContext,this,args);
      if(args[0]==='webgl2'&&context)w.threeContexts.add(this);
      return context;
    },configurable:true,writable:true});
    Object.defineProperty(w,'SpeechRecognition',{value:class {
      onresult?:(event:unknown)=>void;
      start(){w.threeSay=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}
      abort(){}
    },configurable:true});
    Object.defineProperty(w,'speechSynthesis',{value:undefined,configurable:true});
  });
  await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
  await browser.route('**/api/turn',route=>{
    const turn:Turn=JSON.parse(route.request.postData??'{}');
    const body=JSON.stringify({turnId:turn.turnId,baseRevision:turn.baseRevision,commands:commands(turn),pending:null,clarification:null});
    return route.fulfill({contentType:'application/json',body});
  });
}

async function startVoice(browser:Browser,screen:Screen) {
  test.skip(!await browser.evaluate(()=>(window as unknown as ThreeWindow).threeAvailable),'WebGL2 unavailable in the test browser');
  await chooseStore(screen,{browse:false,typing:false});
  await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
}

async function say(browser:Browser,text:string) {
  await browser.evaluate(text=>{(window as unknown as ThreeWindow).threeSay!(text);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>Boolean(document.querySelector('.talk-button')?.hasAttribute('data-listening')))).toBe(true);
}

function readCart(browser:Browser) {
  return browser.evaluate(selector=>Array.from(document.querySelectorAll(selector),visual=>{
    const canvas=visual.querySelector<HTMLCanvasElement>('.drink-three-canvas');
    const context=canvas?.getContext('2d');
    let opaquePixels=0;
    let pixelHash=0;
    if(context&&canvas!.width&&canvas!.height){
      const pixels=context.getImageData(0,0,canvas!.width,canvas!.height).data;
      for(let index=0;index<pixels.length;index+=4){
        if(pixels[index+3]>0)opaquePixels++;
        pixelHash=Math.imul(pixelHash,31)+pixels[index]+3*pixels[index+1]+7*pixels[index+2]+11*pixels[index+3]|0;
      }
    }
    const layers=Object.fromEntries(Array.from(visual.querySelectorAll<HTMLElement>('.drink-composition .composition-layer[data-layer]'),layer=>[
      layer.dataset.layer!,
      {target:Number(layer.dataset.volumeMl),current:Number(layer.dataset.currentMl)},
    ]));
    return {
      renderer:visual.getAttribute('data-renderer'),
      size:visual.getAttribute('data-size'),
      legend:visual.querySelector('.drink-size-label')?.textContent?.trim()??null,
      ice:Number(visual.getAttribute('data-ice-count')),
      state:canvas?.dataset.renderState??null,
      sameCanvas:canvas===(window as unknown as ThreeWindow).threeCanvas,
      layers,
      painted:opaquePixels>100&&Boolean(canvas?.getBoundingClientRect().width),
      pixelHash,
    };
  }),cartVisual);
}

type Visual = Awaited<ReturnType<typeof readCart>>[number];
const active = (visual:Visual)=>Object.keys(visual.layers).filter(kind=>visual.layers[kind].target>0).sort();
function expectSettled(visual:Visual) {
  expect(visual.renderer).toBe('three');
  expect(visual.state).toBe('settled');
  expect(visual.painted).toBe(true);
  for(const {target,current} of Object.values(visual.layers)){
    expect(Number.isFinite(target)).toBe(true);
    expect(target).toBeGreaterThanOrEqual(0);
    expect(current).toBeCloseTo(target,3);
  }
}

async function settled(browser:Browser,count=1) {
  await expect.poll(async()=>(await readCart(browser)).filter(visual=>visual.renderer==='three'&&visual.state==='settled'&&visual.painted).length).toBe(count);
  const drinks=await readCart(browser);
  expect(drinks).toHaveLength(count);
  drinks.forEach(expectSettled);
  return drinks;
}

async function observeFrames(browser:Browser,ingredient:string) {
  await browser.evaluate(({selector,ingredient})=>{
    const visual=document.querySelector(selector)!;
    const canvas=visual.querySelector<HTMLCanvasElement>('.drink-three-canvas')!;
    const layer=visual.querySelector<HTMLElement>('.drink-composition .composition-layer[data-layer="'+ingredient+'"]')!;
    const w=window as unknown as ThreeWindow;
    w.threeObserver?.disconnect();
    w.threeFrames=[];
    const capture=()=>{
      w.threeFrames.push({
        state:canvas.getAttribute('data-render-state'),
        layer:{target:Number(layer.dataset.volumeMl),current:Number(layer.dataset.currentMl)},
      });
    };
    const observer=new MutationObserver(capture);
    observer.observe(canvas,{attributes:true,attributeFilter:['data-render-state']});
    observer.observe(layer,{attributes:true,attributeFilter:['data-volume-ml','data-current-ml']});
    observer.observe(visual,{attributes:true,attributeFilter:['data-ice-count']});
    w.threeObserver=observer;
    return null;
  },{selector:cartVisual,ingredient});
}

test('Three.js pours and drains committed quantities on one persistent voice-order canvas',async({app,screen,browser})=>{
  const inputs:Turn[]=[];
  await installVoice(browser,turn=>{
    inputs.push(turn);
    const item=turn.order.menuItems?.[0];
    if(!item)return [{type:'add-menu',identity:'407:Hot',size:'Grande'}];
    return [{type:'update-menu',itemId:item.id,changes:turn.text==='make it venti'
      ?{size:'Venti'}
      :{instructions:[...item.instructions,turn.text]}}];
  });
  await app.open('/');
  await startVoice(browser,screen);
  await say(browser,'one latte');

  const [baseline]=await settled(browser);
  expect(baseline.size).toBe('grande');
  expect(baseline.legend).toBe('Grande · 16 fl oz');
  expect(active(baseline)).toEqual(['espresso','foam','milk']);
  await app.screenshot('three-grande-latte');
  await browser.evaluate(selector=>{
    (window as unknown as ThreeWindow).threeCanvas=document.querySelector<HTMLCanvasElement>(selector+' .drink-three-canvas')!;
    return null;
  },cartVisual);
  await observeFrames(browser,'espresso');
  await say(browser,'add an extra shot');
  const [extraShot]=await settled(browser);
  expect(extraShot.sameCanvas).toBe(true);
  expect(extraShot.layers.espresso.target-baseline.layers.espresso.target).toBeCloseTo(22.18,0);
  expect(extraShot.layers.milk.target).toBe(baseline.layers.milk.target);
  expect(extraShot.pixelHash).not.toBe(baseline.pixelHash);
  expect(await browser.evaluate(({start,end})=>(window as unknown as ThreeWindow).threeFrames.some(({state,layer})=>
    state==='animating'&&layer.target===end&&layer.current>start&&layer.current<end),
  {start:baseline.layers.espresso.target,end:extraShot.layers.espresso.target})).toBe(true);

  await say(browser,'half the milk');
  const [halfMilk]=await settled(browser);
  expect(halfMilk.sameCanvas).toBe(true);
  expect(halfMilk.layers.milk.target).toBeCloseTo(extraShot.layers.milk.target/2,0);
  expect(halfMilk.layers.espresso.target).toBe(extraShot.layers.espresso.target);
  expect(halfMilk.pixelHash).not.toBe(extraShot.pixelHash);

  await say(browser,'remove the foam');
  const [noFoam]=await settled(browser);
  expect(noFoam.sameCanvas).toBe(true);
  expect(noFoam.layers.foam).toEqual({target:0,current:0});
  expect(noFoam.layers.milk.target).toBe(halfMilk.layers.milk.target);
  expect(noFoam.pixelHash).not.toBe(halfMilk.pixelHash);

  await say(browser,'make it venti');
  const [venti]=await settled(browser);
  expect(venti.sameCanvas).toBe(true);
  expect(venti.size).toBe('venti');
  expect(venti.legend).toBe('Venti · 20 fl oz');
  expect(venti.layers.foam).toEqual({target:0,current:0});
  expect(venti.layers.milk.target).toBeGreaterThan(noFoam.layers.milk.target);
  expect(venti.pixelHash).not.toBe(noFoam.pixelHash);
  expect(inputs.slice(1).map(turn=>turn.order.menuItems?.[0]?.id)).toEqual(Array(4).fill('menu-1'));
  await app.screenshot('three-venti-latte-corrections');
});

test('reduced-motion cold brew and latte paint immediately and share one WebGL context',async({app,screen,browser})=>{
  await browser.emulateMedia({reducedMotion:'reduce'});
  await installVoice(browser,turn=>{
    const item=turn.order.menuItems?.[0];
    return item
      ?[{type:'update-menu',itemId:item.id,changes:{instructions:['no ice']}}]
      :[{type:'add-menu',identity:'2121255:Iced',size:'Grande'},{type:'add-menu',identity:'407:Hot',size:'Tall'}];
  });
  await app.open('/');
  await startVoice(browser,screen);
  await say(browser,'one cold brew and one latte');

  const visuals=await settled(browser,2);
  const coldBrew=visuals.find(visual=>visual.ice===3)!;
  expect(active(coldBrew)).toEqual(['coffee']);
  expect(coldBrew.legend).toBe('Grande · 16 fl oz');
  expect(active(visuals.find(visual=>visual.size==='tall')!)).toEqual(['espresso','foam','milk']);
  expect(await browser.evaluate(()=>(window as unknown as ThreeWindow).threeContexts.size)).toBe(1);
  await app.screenshot('three-cold-brew-and-latte');

  await observeFrames(browser,'coffee');
  await say(browser,'no ice');
  await expect.poll(async()=>(await readCart(browser))[0]?.pixelHash??null).not.toBe(coldBrew.pixelHash);
  const [updatedColdBrew]=await readCart(browser);
  expectSettled(updatedColdBrew);
  expect(updatedColdBrew.ice).toBe(0);
  expect(active(updatedColdBrew)).toEqual(['coffee']);
  const states=await browser.evaluate(()=>(window as unknown as ThreeWindow).threeFrames.map(frame=>frame.state));
  expect(states).toContain('settled');
  expect(states).not.toContain('animating');
});

test('a late iced model leaves the current hot cup in place',async({app,screen,browser})=>{
  await browser.emulateMedia({reducedMotion:'reduce'});
  await installVoice(browser,turn=>{
    const item=turn.order.menuItems?.[0];
    return item
      ?[{type:'update-menu',itemId:item.id,changes:{identity:turn.text==='make it iced'?'407:Iced':'407:Hot'}}]
      :[{type:'add-menu',identity:'407:Hot',size:'Grande'}];
  });

  const model='**/assets/cup-iced-*.glb';
  let markRequested=()=>{};
  let releaseModel=()=>{};
  const requested=new Promise<void>(resolve=>{markRequested=resolve;});
  const gate=new Promise<void>(resolve=>{releaseModel=resolve;});
  await browser.route(model,async route=>{
    markRequested();
    await gate;
    await route.continue();
  });

  await app.open('/');
  await startVoice(browser,screen);
  await say(browser,'one hot latte');
  const [hot]=await settled(browser);
  const cup=()=>browser.evaluate(selector=>{
    const visual=document.querySelector(selector);
    const canvas=visual?.querySelector<HTMLCanvasElement>('.drink-three-canvas');
    return {form:canvas?.dataset.cupForm??null,iced:visual?.getAttribute('data-iced')??null};
  },cartVisual);
  expect(await cup()).toEqual({form:'hot',iced:'false'});
  await browser.evaluate(selector=>{
    (window as unknown as ThreeWindow).threeCanvas=document.querySelector<HTMLCanvasElement>(selector+' .drink-three-canvas')!;
    return null;
  },cartVisual);

  try{
    await say(browser,'make it iced');
    await requested;
    expect(await cup()).toEqual({form:'hot',iced:'true'});
    await say(browser,'make it hot again');
    await expect.poll(cup).toEqual({form:'hot',iced:'false'});
    const response=browser.waitForResponse(model);
    releaseModel();
    expect((await response).status).toBe(200);
    const paintedForms=await browser.evaluate(async selector=>{
      const forms:(string|null)[]=[];
      const until=performance.now()+350;
      do{
        await new Promise(requestAnimationFrame);
        forms.push(document.querySelector(selector+' .drink-three-canvas')?.getAttribute('data-cup-form')??null);
      }while(performance.now()<until);
      return forms;
    },cartVisual);
    expect([...new Set(paintedForms)]).toEqual(['hot']);

    const [after]=await settled(browser);
    expect(after.sameCanvas).toBe(true);
    expect(after.pixelHash).toBe(hot.pixelHash);
    expect(await cup()).toEqual({form:'hot',iced:'false'});
  }finally{
    releaseModel();
  }
});
