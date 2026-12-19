import type {Browser} from '@e2e-dev/web';
import {expect,test,type Screen} from 'e2e';
import type {Command,MenuLine} from '../src/contracts';
import {drinkComposition} from '../src/ui/drink-composition.mjs';
import {chooseStore,installStoreFixture} from './store-fixture';

type Turn = {text:string;turnId:string;baseRevision:number;order:{menuItems?:MenuLine[]}};
type VoiceWindow = Window & {matrixSay?:(text:string)=>void;matrixDrink?:Element;matrixAnimations?:Animation[]};
const cartVisual = 'aside[aria-label="Your order"] .drink-visual';

async function installVoice(browser:Browser, commands:(turn:Turn)=>Command[]) {
  await installStoreFixture(browser);
  await browser.addInitScript(()=>{
    const w=window as VoiceWindow;
    Object.defineProperty(w,'SpeechRecognition',{value:class {
      onresult?:(event:unknown)=>void;
      start(){w.matrixSay=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}
      abort(){}
    },configurable:true});
    Object.defineProperty(w,'speechSynthesis',{value:undefined,configurable:true});
  });
  await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
  await browser.route('**/api/turn',route=>{
    const turn:Turn=JSON.parse(route.request.postData??'{}');
    return route.fulfill({json:{turnId:turn.turnId,baseRevision:turn.baseRevision,commands:commands(turn),pending:null,clarification:null}});
  });
}

async function startVoice(screen:Screen) {
  await chooseStore(screen,{browse:false,typing:false});
  await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
}

async function say(browser:Browser,text:string) {
  await browser.evaluate(text=>{(window as VoiceWindow).matrixSay!(text);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>document.querySelector('.talk-button')?.hasAttribute('data-listening'))).toBe(true);
}

function readCart(browser:Browser,selector=cartVisual) {
  return browser.evaluate(selector=>Array.from(document.querySelectorAll(selector),node=>{
    const layers=Array.from(node.querySelectorAll<SVGGElement>('[data-layer-height]'),layer=>{
      const fluid=layer.querySelector('.drink-visual-fluid')!;
      const matrix=new DOMMatrixReadOnly(getComputedStyle(fluid).transform);
      return {kind:layer.getAttribute('data-layer')!,target:Number(layer.getAttribute('data-layer-height')),scale:matrix.d,bottom:new DOMMatrixReadOnly(getComputedStyle(layer).transform).f,opacity:Number(getComputedStyle(layer).opacity),animationNames:fluid.getAnimations().map(a=>(a as CSSAnimation).animationName??(a as CSSTransition).transitionProperty)};
    });
    return {
      family:node.getAttribute('data-drink-family'),iced:node.getAttribute('data-iced')==='true',size:node.getAttribute('data-size'),capacity:Number(node.getAttribute('data-capacity-ml')),
      cupScale:new DOMMatrixReadOnly(getComputedStyle(node.querySelector('svg')!).transform).d,
      cubes:Array.from(node.querySelectorAll('g[transform^="rotate"]'),cube=>Number(getComputedStyle(cube).opacity)),
      highlights:Array.from(node.querySelectorAll('[data-layer-active="true"] .drink-layer-surface'),surface=>new DOMMatrixReadOnly(getComputedStyle(surface).transform).f),
      steam:Array.from(node.querySelectorAll('.drink-steam'),steam=>Number(getComputedStyle(steam).opacity)),
      layers,ice:node.querySelectorAll('g[transform^="rotate"] rect').length,whip:node.querySelector('[data-layer="whip"]')!==null,
      pours:Array.from(node.querySelectorAll('[data-pour-ingredient]')).filter(pour=>pour.getAnimations().some(a=>a.playState==='running'||a.playState==='paused')).map(pour=>pour.getAttribute('data-pour-ingredient')),
      visiblePours:Array.from(node.querySelectorAll('[data-pour-ingredient]')).filter(pour=>Number(getComputedStyle(pour).opacity)>0).map(pour=>pour.getAttribute('data-pour-ingredient')),
      clipped:Array.from(node.querySelectorAll('.drink-visual-fluid')).every(fluid=>{
        const clip=fluid.closest('[clip-path]')?.getAttribute('clip-path');
        const id=clip?.match(/^url\(#(.+)\)$/)?.[1];
        const path=id&&document.getElementById(id)?.querySelector('path');
        return Boolean(path&&node.contains(path)&&getComputedStyle(fluid.closest('[clip-path]')!).clipPath!=='none');
      }),
      attached:(window as VoiceWindow).matrixDrink===node,
    };
  }),selector);
}

async function seek(browser:Browser,phase:'start'|'first-stage'|'middle'|'finish', selector=cartVisual) {
  await browser.evaluate(({phase,selector})=>{
    for(const visual of document.querySelectorAll(selector)){
      visual.querySelectorAll('svg *').forEach(node=>getComputedStyle(node).transform);
      for(const animation of visual.getAnimations({subtree:true})){
        if(phase==='finish'){
          animation.finish();
        }else{
          const {delay,activeDuration}=animation.effect!.getComputedTiming();
          animation.pause();
          animation.currentTime=phase==='first-stage'?90:delay+(phase==='middle'?Number(activeDuration)/2:0);
        }
      }
    }
    return null;
  },{phase,selector});
}

type Visual = Awaited<ReturnType<typeof readCart>>[number];
const active = (visual:Visual)=>Object.fromEntries(visual.layers.filter(layer=>layer.target>0).map(layer=>[layer.kind,layer.target]));
function layer(visual:Visual,kind:string){return visual.layers.find(layer=>layer.kind===kind)!;}
function expectSafe(visual:Visual) {
  expect(visual.clipped).toBe(true);
  for(const {target,scale,bottom,opacity} of visual.layers){
    for(const number of [target,scale,bottom,opacity])expect(Number.isFinite(number)).toBe(true);
    expect(target).toBeGreaterThanOrEqual(0);
    expect(target).toBeLessThanOrEqual(visual.capacity);
    expect(scale).toBeGreaterThanOrEqual(0);
    expect(scale).toBeLessThanOrEqual(85);
    expect(bottom).toBeLessThanOrEqual(114);
    expect(opacity).toBeGreaterThanOrEqual(0);
    expect(opacity).toBeLessThanOrEqual(1);
  }
}

test('catalog drink families stage fills and keep static items free of liquid animations',async({app,screen,browser})=>{
  const matrix=[
    {identity:'407:Hot',family:'latte',iced:false,ice:0,layers:['espresso','milk','foam']},
    {identity:'407:Iced',family:'latte',iced:true,ice:3,layers:['espresso','milk']},
    {identity:'409:Hot',family:'cappuccino',iced:false,ice:0,layers:['espresso','milk','foam']},
    {identity:'406:Hot',family:'americano',iced:false,ice:0,layers:['espresso','water']},
    {identity:'406:Iced',family:'americano',iced:true,ice:3,layers:['espresso','water']},
    {identity:'2121255:Iced',family:'cold-brew',iced:true,ice:3,layers:['coffee']},
    {identity:'2121912:Iced',family:'cold-brew',iced:true,ice:0,layers:['coffee']},
    {identity:'459:Iced',family:'tea',iced:true,ice:3,layers:['tea']},
    {identity:'468:Hot',family:'matcha',iced:false,ice:0,layers:['matcha','milk','foam']},
    {identity:'426:Iced',family:'blended',iced:true,ice:0,layers:['blended'],whip:true},
    {identity:'1033:Single',family:'food',iced:false,ice:0,layers:[]},
    {identity:'24:Whole-Bean',family:'packaged-coffee',iced:false,ice:0,layers:[]},
    {identity:'873068639:Iced',family:'refreshment',iced:true,ice:3,layers:['refreshment']},
    {identity:'34810:Iced',family:'beverage',iced:true,ice:3,layers:['beverage']},
  ];
  await installVoice(browser,()=>matrix.map(({identity})=>({type:'add-menu',identity})));
  await app.open('/');
  await startVoice(screen);
  await say(browser,'Add the drink animation sampler');
  const delays=await browser.evaluate(selector=>Array.from(document.querySelectorAll(selector),node=>
    Array.from(node.querySelectorAll('[data-layer-active="true"] .drink-visual-fluid'),fluid=>Number.parseFloat(getComputedStyle(fluid).animationDelay))),cartVisual);
  expect(delays).toEqual(matrix.map(row=>row.layers.map((_,index)=>index*0.18)));
  await seek(browser,'start');
  const start=await readCart(browser);
  await seek(browser,'first-stage');
  const firstStage=await readCart(browser);
  expect(firstStage[1].cubes).toEqual([0,0,0]);
  expect(firstStage[0].steam).toEqual([0,0]);
  expect(firstStage[1].steam).toEqual([]);
  expect(firstStage[0].highlights[1]).toBe(0);
  expect(firstStage[0].visiblePours).toEqual(['espresso']);
  expect(layer(firstStage[0],'espresso').scale).toBeGreaterThan(0);
  expect(layer(firstStage[0],'milk').scale).toBe(0);
  expect(layer(firstStage[0],'foam').scale).toBe(0);
  await seek(browser,'middle');
  const middle=await readCart(browser);
  await seek(browser,'finish');
  const settled=await readCart(browser);
  expect(settled).toHaveLength(matrix.length);
  expect(settled[1].cubes).toEqual([1,1,1]);
  expect(settled[0].steam).toEqual([0,0]);
  expect(settled[0].highlights[1]).toBeCloseTo(-layer(settled[0],'milk').scale,3);
  matrix.forEach((row,index)=>{
    const actual=settled[index];
    expect({family:actual.family,iced:actual.iced,ice:actual.ice,whip:actual.whip,layers:Object.keys(active(actual))})
      .toEqual({family:row.family,iced:row.iced,ice:row.ice,whip:row.whip??false,layers:row.layers});
    expect(actual.pours).toEqual([]);
    expectSafe(actual);
    for(const kind of row.layers){
      expect(layer(start[index],kind).animationNames).toContain('drink-fill');
      expect(layer(start[index],kind).scale).toBeCloseTo(0,3);
      expect(layer(middle[index],kind).scale).toBeGreaterThan(0);
      expect(layer(middle[index],kind).scale).toBeLessThan(layer(actual,kind).scale);
    }
    if(!row.layers.length)expect(start[index].pours).toEqual([]);
  });
});

test('committed corrections pour, drain, restore and preserve the drink during shape and size changes',async({app,screen,browser})=>{
  const edits:Record<string,Extract<Command,{type:'update-menu'}>['changes']>={
    'extra foam':{instructions:['extra foam']},
    'add an extra shot':{instructions:['extra foam','add an extra shot']},
    'make it venti':{size:'Venti'},
    'half the milk':{instructions:['extra foam','half the milk']},
    'remove the foam':{instructions:['no foam','half the milk']},
    'restore the foam':{instructions:['regular foam','half the milk']},
    'make it iced with extra ice and cold foam':{identity:'407:Iced',instructions:['extra ice','cold foam']},
    'light ice':{instructions:['light ice','extra cold foam']},
    'no ice or cold foam':{instructions:['no ice','no cold foam']},
  };
  await installVoice(browser,turn=>{
    const item=turn.order.menuItems?.[0];
    return item?[{type:'update-menu',itemId:item.id,changes:edits[turn.text]}]:[{type:'add-menu',identity:'407:Hot'}];
  });
  await app.open('/');
  await startVoice(screen);
  await say(browser,'one latte');
  await seek(browser,'finish');
  await browser.evaluate(selector=>{(window as VoiceWindow).matrixDrink=document.querySelector(selector)!;return null;},cartVisual);
  const [baseline]=await readCart(browser);
  await say(browser,'extra foam');
  await seek(browser,'middle');
  const [pour]=await readCart(browser);
  expect(pour.pours).toEqual(['foam']);
  expect(pour.visiblePours).toEqual(['foam']);
  expect(pour.attached).toBe(true);
  expect(layer(pour,'foam').scale).toBeGreaterThan(layer(baseline,'foam').scale);
  expect(layer(pour,'espresso').scale).toBeCloseTo(layer(baseline,'espresso').scale,4);
  expect(layer(pour,'milk').scale).toBeCloseTo(layer(baseline,'milk').scale,4);
  await browser.evaluate(selector=>{const w=window as VoiceWindow;w.matrixAnimations=document.querySelector(selector)!.querySelector('[data-pour-ingredient="foam"]')!.getAnimations();return null;},cartVisual);
  await say(browser,'add an extra shot');
  expect(await browser.evaluate(selector=>document.querySelector(selector)!.querySelector('[data-pour-ingredient="foam"]')!.getAnimations().includes((window as VoiceWindow).matrixAnimations![0]),cartVisual)).toBe(true);
  await seek(browser,'finish');
  await say(browser,'make it venti');
  await seek(browser,'middle');
  const [resizing]=await readCart(browser);
  expect(resizing.attached).toBe(true);
  expect(resizing.size).toBe('venti');
  expect(resizing.cupScale).toBeGreaterThan(1);
  expect(resizing.cupScale).toBeLessThan(1.06);
  await seek(browser,'finish');
  const [full]=await readCart(browser);
  expect(full.cupScale).toBeCloseTo(1.06,4);
  expect(layer(pour,'foam').scale).toBeLessThan(layer(full,'foam').scale);
  await say(browser,'half the milk');
  await seek(browser,'middle');
  const [draining]=await readCart(browser);
  expect(draining.pours).toEqual([]);
  expect(draining.visiblePours).toEqual([]);
  expect(layer(draining,'milk').scale).toBeLessThan(layer(full,'milk').scale);
  await seek(browser,'finish');
  const [drained]=await readCart(browser);
  expect(layer(draining,'milk').scale).toBeGreaterThan(layer(drained,'milk').scale);
  await say(browser,'remove the foam');
  await seek(browser,'middle');
  const [removing]=await readCart(browser);
  expect(removing.pours).toEqual([]);
  expect(layer(removing,'foam').scale).toBeGreaterThan(0);
  expect(layer(removing,'foam').scale).toBeLessThan(layer(drained,'foam').scale);
  await seek(browser,'finish');
  const [removed]=await readCart(browser);
  expect(layer(removed,'foam').scale).toBe(0);
  expect(layer(removed,'foam').opacity).toBe(0);
  await say(browser,'restore the foam');
  await seek(browser,'middle');
  const [restoring]=await readCart(browser);
  expect(restoring.pours).toEqual(['foam']);
  expect(layer(restoring,'foam').scale).toBeGreaterThan(0);
  await seek(browser,'finish');
  await say(browser,'make it iced with extra ice and cold foam');
  const [iced]=await readCart(browser);
  expect(iced.attached).toBe(true);
  expect(iced.iced).toBe(true);
  expect(iced.ice).toBe(5);
  expect(layer(iced,'foam').target).toBe(0);
  expect(iced.capacity).toBeCloseTo(709.765,2);
  expect(layer(iced,'coldFoam').target).toBeCloseTo(iced.capacity*.12,3);
  await seek(browser,'finish');
  await say(browser,'light ice');
  const [light]=await readCart(browser);
  expect(light.ice).toBe(1);
  expect(layer(light,'coldFoam').target).toBeCloseTo(layer(iced,'coldFoam').target*1.45,3);
  expect(layer(light,'milk').target).toBeGreaterThan(layer(iced,'milk').target);
  expect(light.pours).toEqual(['milk','coldFoam']);
  await browser.emulateMedia({reducedMotion:'reduce'});
  const reduced=await browser.evaluate(selector=>{
    const visual=document.querySelector(selector)!;
    return {visiblePour:getComputedStyle(visual.querySelector('.drink-pours')!).display!=='none',cssMotion:Array.from(visual.querySelectorAll('*')).some(node=>getComputedStyle(node).animationName!=='none'||getComputedStyle(node).transitionDuration!=='0s')};
  },cartVisual);
  expect(reduced).toEqual({visiblePour:false,cssMotion:false});
  await seek(browser,'finish');
  await say(browser,'no ice or cold foam');
  const [plain]=await readCart(browser);
  expect(plain.ice).toBe(0);
  expect(layer(plain,'coldFoam').scale).toBe(0);
  expect(plain.pours).toEqual([]);
  expectSafe(plain);
});

test('seeded rapid corrections settle to the committed order and removal cleans up animations',async({app,screen,browser})=>{
  const options=[
    ['no espresso','one shot','two shots','three shots'],
    ['no milk','half milk','regular milk','extra milk'],
    ['no cold foam','light cold foam','cold foam','extra cold foam'],
    ['no ice','light ice','regular ice','extra ice'],
  ];
  let seed=0x5a163f8d;
  const next=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed>>>16;};
  const expected=[2,2,0,2];
  const iterations=28;
  const recipe=(instructions:string[])=>drinkComposition({identity:'407:Iced',name:'Iced Caffè Latte',size:'Grande',instructions});
  const expectRecipe=(visual:Visual,instructions:string[])=>{
    const composition=recipe(instructions);
    expect(active(visual)).toEqual(Object.fromEntries(composition.layers.map(layer=>[layer.kind,layer.volumeMl])));
    expect(visual.ice).toBe({none:0,light:1,regular:3,extra:5}[composition.ice as 'none'|'light'|'regular'|'extra']);
  };
  const expectedInstructions=()=>options.map((notes,index)=>notes[expected[index]]);
  await installVoice(browser,turn=>{
    const item=turn.order.menuItems?.[0];
    if(!item)return [{type:'add-menu',identity:'407:Iced'}];
    return [{type:'update-menu',itemId:item.id,changes:{instructions:[...item.instructions,turn.text].slice(-16)}}];
  });
  await app.open('/');
  await startVoice(screen);
  await say(browser,'one iced latte');
  await seek(browser,'finish');
  await browser.evaluate(selector=>{(window as VoiceWindow).matrixDrink=document.querySelector(selector)!;return null;},cartVisual);
  for(let index=0;index<iterations;index++){
    const ingredient=index%options.length;
    const option=(expected[ingredient]+1+next()%3)%4;
    expected[ingredient]=option;
    await say(browser,options[ingredient][option]);
    const [frame]=await readCart(browser);
    expect(frame.attached).toBe(true);
    expectRecipe(frame,expectedInstructions());
    expectSafe(frame);
  }
  await seek(browser,'finish');
  const settled=await readCart(browser);
  expect(settled).toHaveLength(1);
  const [final]=settled;
  expectRecipe(final,expectedInstructions());
  expect(final.pours).toEqual([]);

  await say(browser,'no cold foam');
  await seek(browser,'finish');
  await say(browser,'extra cold foam');
  await seek(browser,'middle');
  const tracked=await browser.evaluate(selector=>{
    const w=window as VoiceWindow;
    w.matrixAnimations=document.querySelector(selector)!.getAnimations({subtree:true});
    return w.matrixAnimations.length;
  },cartVisual);
  expect(tracked).toBeGreaterThan(0);
  const cart=screen.getByRole('complementary',{name:'Your order'});
  await cart.getByLabel('Edit Iced Caffè Latte',{exact:true}).click();
  await cart.getByRole('button',{name:'Remove',exact:true}).click();
  expect(await readCart(browser)).toEqual([]);
  expect(await browser.evaluate(()=>{const w=window as VoiceWindow;return !w.matrixDrink!.isConnected&&w.matrixAnimations!.every(a=>a.playState==='idle'||a.playState==='finished');})).toBe(true);
  await cart.getByRole('button',{name:'Undo',exact:true}).click();
  const [restored]=await readCart(browser);
  expect(restored.attached).toBe(false);
  expected[2]=3;
  expectRecipe(restored,expectedInstructions());
  await seek(browser,'finish');
  expect(await browser.evaluate(selector=>document.querySelector(selector)!.getAnimations({subtree:true}).filter(a=>a.playState==='running'||a.playState==='paused').length,cartVisual)).toBe(0);
});
