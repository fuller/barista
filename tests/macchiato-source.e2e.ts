import {test,expect} from 'e2e';
import {installStoreFixture} from './store-fixture';

test('source macchiato ingredients animate and price only additional portions across drinks',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const scope=window as unknown as {sayMacchiato?:(text:string)=>void;SpeechRecognition:unknown};
  scope.SpeechRecognition=class {onresult?:(event:unknown)=>void;start(){scope.sayMacchiato=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}abort(){}};
  Object.defineProperty(window,'speechSynthesis',{value:undefined,configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',route=>{
  const input=JSON.parse(route.request.postData??'{}');
  const target=input.order.menuItems?.find((item:{identity:string})=>item.identity===(input.text.includes('macchiato')?'413:Hot':'408:Hot'));
  const commands=input.order.menuItems?.length
   ?[{type:'update-menu',itemId:target.id,changes:{instructions:[...target.instructions,input.text]}}]
   :[{type:'add-menu',identity:'413:Hot',size:'Grande'},{type:'add-menu',identity:'408:Hot',size:'Grande'}];
  return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands,pending:null,clarification:null}});
 });
 await app.open('/');await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 const steps=[
  {text:'one caramel macchiato and one mocha',price:'$5.75',vanilla:3,drizzle:true},
  {text:'add two pumps of vanilla syrup to the macchiato',price:'$6.15',vanilla:5,drizzle:true},
  {text:'remove one pump of vanilla syrup from the macchiato',price:'$5.95',vanilla:4,drizzle:true},
  {text:'remove the vanilla syrup from the macchiato',price:'$5.75',vanilla:0,drizzle:true},
  {text:'restore vanilla syrup to default on the macchiato',price:'$5.75',vanilla:3,drizzle:true},
  {text:'remove caramel drizzle from the macchiato',price:'$5.75',vanilla:3,drizzle:false},
  {text:'restore caramel drizzle to default on the macchiato',price:'$5.75',vanilla:3,drizzle:true},
 ];
 let ids:string[]=[];
 for(const step of steps){
  await browser.evaluate(text=>{(window as unknown as {sayMacchiato:(text:string)=>void}).sayMacchiato(text);return null;},step.text);
  await expect.poll(()=>browser.evaluate(()=>Boolean(document.querySelector('.talk-button[data-listening]')))).toBe(true);
  const rows=await browser.evaluate(()=>Array.from(document.querySelectorAll('aside [data-item-id]'),node=>({id:node.getAttribute('data-item-id')!,text:node.textContent??'',key:node.querySelector('.drink-visual')?.getAttribute('data-visual-key')??'',ingredients:Array.from(node.querySelectorAll('[data-ingredient]'),x=>x.getAttribute('data-ingredient'))})));
  expect(rows).toHaveLength(2);if(ids.length)expect(rows.map(row=>row.id)).toEqual(ids);else ids=rows.map(row=>row.id);
  expect(rows[0].text).toContain(step.price);
  expect(rows[0].ingredients.includes('syrups:vanilla')).toBe(step.vanilla>0);
  if(step.vanilla)expect(rows[0].key).toContain('syrups:vanilla:'+step.vanilla);
  expect(rows[0].ingredients.includes('toppings:caramel-drizzle')).toBe(step.drizzle);
  expect(rows[1].text).toContain('$5.75');expect(rows[1].ingredients).toContain('sauces:mocha');
 }
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await app.screenshot('sourced-macchiato-defaults');
});
