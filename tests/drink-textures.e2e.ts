import {expect,test} from 'e2e';

type TextureTestWindow=Window&{textureErrors:string[];adapterRequests:number};
type GPUProbe={gpu?:{requestAdapter:()=>Promise<unknown>}};

for(const mode of ['unavailable','rejected'] as const)test(`guided examples keep animated SVG when WebGPU is ${mode}`,async({app,browser,screen})=>{
 await browser.addInitScript(()=>{
  const state=window as TextureTestWindow;
  state.textureErrors=[];
  state.adapterRequests=0;
  window.addEventListener('error',event=>state.textureErrors.push(event.message));
  window.addEventListener('unhandledrejection',event=>state.textureErrors.push(String(event.reason)));
 });
 if(mode==='unavailable')await browser.addInitScript(()=>{
  Object.defineProperty(navigator,'gpu',{configurable:true,value:undefined});
 });
 else await browser.addInitScript(()=>{
  Object.defineProperty(navigator,'gpu',{configurable:true,value:{requestAdapter:async()=>{
   (window as TextureTestWindow).adapterRequests++;
   throw new Error('WebGPU adapter unavailable');
  }}});
 });
 await app.open('/');
 const button=(name:string)=>screen.getByRole('button',{name,exact:true});
 await button('Guided examples').click();
 const dialog=screen.getByRole('dialog');
 await expect(dialog.getByText('$5.25',{exact:true}).first()).toBeVisible();
 if(mode==='rejected')await expect.poll(()=>browser.evaluate(()=>(window as TextureTestWindow).adapterRequests)).toBeGreaterThan(0);
 const visual=()=>browser.evaluate(()=>{
  const cup=document.querySelector('[role=dialog] .drink-visual')!;
  const fluid=cup.querySelector('[data-layer-active="true"] .drink-visual-fluid')!;
  return {
   svg:cup.querySelector('svg') instanceof SVGSVGElement,
   animation:getComputedStyle(fluid).animationName,
   textures:cup.getAttribute('data-textures'),
  };
 });
 expect(await visual()).toEqual({svg:true,animation:'drink-fill',textures:'svg'});
 await button('Next step').click();
 await expect(dialog.getByText('$6.50',{exact:true}).first()).toBeVisible();
 await button('Next step').click();
 await button('Next step').click();
 await expect(dialog.getByText('$6.50',{exact:true}).first()).toBeVisible();
 expect(await browser.evaluate(()=>Number(document.querySelector('[role=dialog] [data-layer="foam"]')?.getAttribute('data-volume-ml')))).toBe(0);
 expect(await visual()).toEqual({svg:true,animation:'drink-fill',textures:'svg'});
 expect(await browser.evaluate(()=>(window as TextureTestWindow).textureErrors)).toEqual([]);
});

test('guided examples apply WebGPU materials to visible layers when an adapter is available',async({app,browser,screen})=>{
 await app.open('/');
 const available=await browser.evaluate(async()=>{
  const {gpu}=navigator as GPUProbe;
  try{return Boolean(await gpu?.requestAdapter());}catch{return false;}
 });
 const button=(name:string)=>screen.getByRole('button',{name,exact:true});
 await button('Guided examples').click();
 const dialog=screen.getByRole('dialog');
 await expect(dialog.getByText('$5.25',{exact:true}).first()).toBeVisible();
 const cups=()=>browser.evaluate(()=>Array.from(document.querySelectorAll('[role=dialog] .drink-visual'),cup=>({
  svg:cup.querySelector('svg') instanceof SVGSVGElement,
  iced:cup.getAttribute('data-iced')==='true',
  textures:cup.getAttribute('data-textures'),
  foam:!!cup.querySelector('svg image[data-material="foam"]'),
  latte:!!cup.querySelector('svg image[data-material="latte"]'),
  condensation:!!cup.querySelector('svg image[data-material="condensation"]'),
 })));
 const renderer=()=>cups().then(items=>items.map(({svg,iced,textures})=>({svg,iced,textures})));
 const hot={svg:true,iced:false,textures:available?'webgpu':'svg'};
 await expect.poll(renderer).toEqual([hot]);
 await expect.poll(cups).toEqual([{...hot,foam:true,latte:true,condensation:false}]);
 for(let step=0;step<3;step++)await button('Next step').click();
 await expect(dialog.getByText('$6.50',{exact:true}).first()).toBeVisible();
 await expect.poll(cups).toEqual([{...hot,foam:false,latte:true,condensation:false}]);
 await button('Two drinks').click();
 const iced={...hot,iced:true};
 await expect.poll(renderer).toEqual([hot,iced]);
 await expect.poll(()=>cups().then(items=>items.map(cup=>cup.condensation))).toEqual([false,true]);
});

test('conversation warms textures once before a drink arrives and survives adapter failure',async({app,browser,screen})=>{
 await browser.addInitScript(()=>{
  const state=window as TextureTestWindow;
  state.adapterRequests=0;
  Object.defineProperty(navigator,'gpu',{configurable:true,value:{requestAdapter:async()=>{
   state.adapterRequests++;
   throw new Error('Adapter unavailable');
  }}});
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{
   start(){} stop(){} abort(){}
  }});
 });
 await app.open('/');
 const button=(name:string)=>screen.getByRole('button',{name,exact:true});
 const requests=()=>browser.evaluate(()=>(window as TextureTestWindow).adapterRequests);
 await expect(button('Talk to barista')).toBeEnabled();
 expect(await requests()).toBe(0);
 await button('Talk to barista').click();
 await expect.poll(requests).toBe(1);
 await button('End conversation').click();
 await button('Guided examples').click();
 await expect(screen.getByRole('dialog').getByText('$5.25',{exact:true})).toBeVisible();
 expect(await requests()).toBe(1);
});
