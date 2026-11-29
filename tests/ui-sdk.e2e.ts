import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';
import {openConversationSettings} from './debug-fixture';

test('SDK controls keep order callbacks, keyboard settings and explicit checkout connected',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 const submitted:string[]=[];
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await browser.route('**/api/turn',route=>{
  const input=JSON.parse(route.request.postData??'{}');submitted.push(input.text);
  return route.fulfill({json:{turnId:input.turnId,baseRevision:input.baseRevision,commands:[{type:'add-menu',identity:'407:Hot'}],pending:null,clarification:null}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});

 expect(await browser.evaluate(()=>['Type instead','Browse menu','Change store'].every(name=>[...document.querySelectorAll('button')].find(button=>button.textContent?.trim()===name)!.getBoundingClientRect().height>=44))).toBe(true);
 await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 const snapshot=await browser.evaluate(async()=>{
  const {uiAgent}=await import(document.querySelector<HTMLScriptElement>('script[type="module"][src]')!.src);
  const controls=uiAgent.snapshot().filter((entry:{offPage?:boolean;component:string})=>!entry.offPage&&entry.component!=='more');
  const result=await uiAgent.act({steps:[{ref:'Tell us your order',action:'setValue',args:['one latte']}]});
  return {labels:controls.map((entry:{label:string})=>entry.label),ok:result.ok};
 });
 expect(snapshot.labels.every(Boolean)).toBe(true);
 for(const label of ['Tell us your order','Send order','Browse menu','Change store'])expect(snapshot.labels).toContain(label);
 expect(snapshot.ok).toBe(true);
 await browser.evaluate(async()=>{
  const {uiAgent}=await import(document.querySelector<HTMLScriptElement>('script[type="module"][src]')!.src);
  await uiAgent.act({steps:[{ref:'Tell us your order',action:'setValue',args:['x'.repeat(601)]}]});
 });
 await expect(screen.getByRole('textbox',{name:'Tell us your order'})).toHaveValue('one latte');
 await screen.getByRole('button',{name:'Send order',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 expect(submitted).toEqual(['one latte']);
 await openConversationSettings(screen);
 for(const label of ['Spoken replies','Debug mode']){
  const control=screen.getByRole('checkbox',{name:label,exact:true});
  await control.click();await browser.keyboard.press('Space');
  await expect(control).toHaveAttribute('aria-checked',label==='Spoken replies'?'true':'false');
 }
 await cart.getByRole('button',{name:'Confirm order',exact:true}).click();
 const dialog=screen.getByRole('dialog',{name:'Review demo checkout',exact:true});
 await expect(dialog.getByRole('button',{name:'Back to order',exact:true})).toBeFocused();
 const refused=await browser.evaluate(async()=>{
  const {uiAgent}=await import(document.querySelector<HTMLScriptElement>('script[type="module"][src]')!.src);
  return (await uiAgent.act({steps:[{ref:'Simulate payment',action:'press'}]})).ok;
 });
 expect(refused).toBe(false);
 await expect(cart.getByText('Simulated payment complete',{exact:true})).toHaveCount(0);
 await browser.keyboard.press('Escape');
 await expect(dialog).toHaveCount(0);
 await expect(cart.getByRole('button',{name:'Confirm order',exact:true})).toBeFocused();
 await cart.getByRole('button',{name:'Confirm order',exact:true}).click();
 await screen.getByRole('dialog',{name:'Review demo checkout',exact:true}).getByRole('button',{name:'Simulate payment',exact:true}).click();
 await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true})).toBeVisible();
 expect(submitted).toHaveLength(1);
});
