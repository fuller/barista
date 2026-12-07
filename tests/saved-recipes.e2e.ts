import {test,expect} from 'e2e';
import {installStoreFixture} from './store-fixture';

type AccentSample = {sameElement:boolean;before:number;middle:number;end:number};
type AccentWindow = Window & {accentSample?:AccentSample};

test('saved seasonal defaults render offline and charge only extras on the correct drink',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const scope=window as unknown as {saySaved?:(text:string)=>void;SpeechRecognition:unknown;recipeFetches:string[]};
  scope.recipeFetches=[];const fetchOriginal=window.fetch.bind(window);
  window.fetch=(...args)=>{const url=String(args[0]);if(/apiproxy|menu-recipes|\/api\/recipe/.test(url))scope.recipeFetches.push(url);return fetchOriginal(...args);};
  scope.SpeechRecognition=class {onresult?:(event:unknown)=>void;start(){scope.saySaved=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}abort(){}};
  Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',route=>{
  const input=JSON.parse(route.request.postData??'{}');
  const target=input.order.menuItems?.find((item:{identity:string})=>item.identity===(input.text.includes('peppermint mocha')?'496:Hot':'28313:Iced'));
  const commands=input.order.menuItems?.length
   ?[{type:'update-menu',itemId:target.id,changes:{instructions:[...target.instructions,input.text]}}]
   :[{type:'add-menu',identity:'496:Hot',size:'Grande'},{type:'add-menu',identity:'28313:Iced',size:'Grande'}];
  return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands,pending:null,clarification:null}});
 });
 await app.open('/');await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 const steps=[
  {text:'one peppermint mocha and one sugar cookie cream matcha',prices:['$6.95','$6.95'],pumps:4,foam:true},
  {text:'add one pump of peppermint syrup to the peppermint mocha',prices:['$7.15','$6.95'],pumps:5,foam:true},
  {text:'remove the extra peppermint syrup from the peppermint mocha',prices:['$6.95','$6.95'],pumps:4,foam:true},
  {text:'add one pump of mocha sauce to the peppermint mocha',prices:['$7.20','$6.95'],pumps:4,foam:true},
  {text:'remove the extra mocha sauce from the peppermint mocha',prices:['$6.95','$6.95'],pumps:4,foam:true},
  {text:'add extra sugar cookie cold foam to the matcha',prices:['$6.95','$8.20'],pumps:4,foam:true},
  {text:'remove the extra sugar cookie cold foam from the matcha',prices:['$6.95','$6.95'],pumps:4,foam:true},
  {text:'remove the sugar cookie cold foam from the matcha',prices:['$6.95','$6.95'],pumps:4,foam:false},
  {text:'restore sugar cookie cold foam to default on the matcha',prices:['$6.95','$6.95'],pumps:4,foam:true},
 ];
 for(const step of steps){
  if(step.pumps===5)await browser.evaluate(()=>{
   const selector='aside [data-ingredient="syrups:peppermint"]';
   const accent=document.querySelector(selector)!;
   const width=()=>Number.parseFloat(getComputedStyle(accent).strokeWidth);
   const before=width();
   const observer=new MutationObserver(()=>{
    observer.disconnect();
    width();
    const transition=accent.getAnimations().find(animation=>(animation as CSSTransition).transitionProperty==='stroke-width');
    const duration=Number(transition?.effect?.getComputedTiming().activeDuration);
    if(transition){
     transition.pause();
     transition.currentTime=duration/2;
    }
    const middle=width();
    transition?.finish();
    (window as AccentWindow).accentSample={sameElement:document.querySelector(selector)===accent,before,middle,end:width()};
   });
   observer.observe(accent,{attributes:true,attributeFilter:['stroke-width']});
   return null;
  });
  await browser.evaluate(text=>{(window as unknown as {saySaved:(text:string)=>void}).saySaved(text);return null;},step.text);
  await expect.poll(()=>browser.evaluate(()=>Boolean(document.querySelector('.talk-button[data-listening]')))).toBe(true);
  const rows=await browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-id]'),node=>({text:node.textContent??'',key:node.querySelector('.drink-visual')?.getAttribute('data-visual-key')??'',legend:node.querySelector('.drink-visual-key')?.textContent??'',foam:!!node.querySelector('[data-layer="coldFoam"][data-layer-active="true"]')})));
  expect(rows).toHaveLength(2);rows.forEach((row,index)=>expect(row.text).toContain(step.prices[index]));
  expect(rows[0].key).toContain('syrups:peppermint:'+step.pumps);expect(rows[0].legend).toMatch(/chocolate curls/i);
  expect(rows[1].legend).toMatch(/red & green sprinkle/i);expect(rows[1].foam).toBe(step.foam);
  if(step.pumps===5){
   const accent=await browser.evaluate(()=>(window as AccentWindow).accentSample??null);
   expect(accent?.sameElement).toBe(true);
   expect(accent!.middle).toBeGreaterThan(accent!.before);
   expect(accent!.middle).toBeLessThan(accent!.end);
  }
 }
 expect(await browser.evaluate(()=>(window as unknown as {recipeFetches:string[]}).recipeFetches)).toEqual([]);
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await app.screenshot('saved-seasonal-defaults');
});
