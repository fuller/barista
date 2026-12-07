import {test,expect} from 'e2e';
import {installStoreFixture} from './store-fixture';

test('paid ingredient edits update only their drink, estimate and animated ingredient legend',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const scope=window as unknown as {sayModifier?:(text:string)=>void;SpeechRecognition:unknown};
  scope.SpeechRecognition=class {onresult?:(event:unknown)=>void;start(){scope.sayModifier=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}abort(){}};
  Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',route=>{
  const input=JSON.parse(route.request.postData??'{}');
  const target=input.order.menuItems?.find((item:{identity:string})=>item.identity===(input.text.includes('latte')?'407:Hot':'2121255:Iced'));
  const commands=input.order.menuItems?.length
   ?[{type:'update-menu',itemId:target.id,changes:{instructions:[...target.instructions,input.text]}}]
   :[{type:'add-menu',identity:'407:Hot'},{type:'add-menu',identity:'2121255:Iced'}];
  return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands,pending:null,clarification:null}});
 });
 await app.open('/');
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 const say=async(text:string)=>{
  await browser.evaluate(text=>{(window as unknown as {sayModifier:(text:string)=>void}).sayModifier(text);return null;},text);
  await expect.poll(()=>browser.evaluate(()=>Boolean(document.querySelector('.talk-button[data-listening]')))).toBe(true);
 };
 const rows=()=>browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-id]'),node=>({id:node.getAttribute('data-item-id'),text:node.textContent??'',legend:node.querySelector('.drink-visual-key')?.textContent??'',ingredients:Array.from(node.querySelectorAll('[data-ingredient]'),accent=>accent.getAttribute('data-ingredient')),layers:Array.from(node.querySelectorAll('[data-layer-active="true"]'),layer=>layer.getAttribute('data-layer')),key:node.querySelector('.drink-visual')?.getAttribute('data-visual-key')})));
 await say('one latte and one cold brew');
 const baseline=await rows();expect(baseline).toHaveLength(2);
 const steps=[
  {text:'add two pumps of vanilla syrup to the latte',prices:['$5.65','$4.75'],ingredient:/vanilla/i,target:0,present:true},
  {text:'add one pump of caramel sauce to the cold brew',prices:['$5.65','$5.00'],ingredient:/caramel/i,target:1,present:true},
  {text:'add vanilla sweet cream cold foam to the cold brew',prices:['$5.65','$6.25'],ingredient:/cold foam/i,target:1,present:true},
  {text:'remove the vanilla syrup from the latte',prices:['$5.25','$6.25'],ingredient:/vanilla/i,target:0,present:false},
  {text:'remove the caramel sauce from the cold brew',prices:['$5.25','$6.00'],ingredient:/caramel/i,target:1,present:false},
  {text:'remove the cold foam from the cold brew',prices:['$5.25','$4.75'],ingredient:/cold foam/i,target:1,present:false},
 ];
 for(const step of steps){
  await say(step.text);const current=await rows();
  expect(current.map(row=>row.id)).toEqual(baseline.map(row=>row.id));
  current.forEach((row,index)=>expect(row.text).toContain(step.prices[index]));
  if(step.present)expect(current[step.target].legend).toMatch(step.ingredient);
  else expect(current[step.target].legend).not.toMatch(step.ingredient);
  const ingredient=step.target===0?'syrups:vanilla':step.ingredient.source==='caramel'?'sauces:caramel':null;
  if(ingredient)expect(current[step.target].ingredients.includes(ingredient)).toBe(step.present);
  else expect(current[step.target].layers.includes('coldFoam')).toBe(step.present);
 }
 await app.screenshot('multi-drink-modifier-corrections');
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
});

test('Caramel Snowy Apple Drink has a visible base and ingredient legend instead of an ice-only cup',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await app.open('/');
 await screen.getByRole('button',{name:'Browse menu',exact:true}).click();
 await screen.getByRole('searchbox',{name:'Search menu',exact:true}).fill('Caramel Snowy Apple Drink');
 await screen.getByRole('button',{name:'Add Caramel Snowy Apple Drink',exact:true}).click();
 const visual=await browser.evaluate(()=>{
  const node=document.querySelector('aside .drink-visual')!;
  return {legend:node.querySelector('.drink-visual-key')?.textContent??'',layers:Array.from(node.querySelectorAll('[data-layer-active="true"]'),layer=>({kind:layer.getAttribute('data-layer'),amount:Number(layer.getAttribute('data-layer-height'))})),accents:node.querySelectorAll('[data-ingredient]').length,svg:node.querySelector('svg') instanceof SVGSVGElement};
 });
 expect(visual.svg).toBe(true);expect(visual.layers.length).toBeGreaterThan(0);expect(visual.accents).toBeGreaterThan(0);
 expect(visual.legend).toMatch(/apple/i);expect(visual.legend).toMatch(/caramel/i);
 await screen.getByRole('button',{name:'Close menu',exact:true}).click();
 await browser.evaluate(()=>{window.scrollTo(0,0);return null;});
 await app.screenshot('specialty-apple-ingredients');
});
