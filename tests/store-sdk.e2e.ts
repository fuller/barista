import {expect,test} from 'e2e';
import {installStoreFixture} from './store-fixture';

test('store results support keyboard selection and cancellation',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await app.open('/');
 await screen.getByRole('button',{name:'Change store'}).click();
 const input=screen.getByRole('textbox',{name:'ZIP code or city'});
 await expect(input).toHaveAttribute('id','store-search');
 await input.fill('Brooklyn');
 await browser.evaluate(async()=>{
  const {uiAgent}=await import(document.querySelector<HTMLScriptElement>('script[type="module"][src]')!.src);
  await uiAgent.act({steps:[{ref:'ZIP code or city',action:'setValue',args:['x'.repeat(121)]}]});
 });
 await expect(input).toHaveValue('Brooklyn');
 await browser.keyboard.press('Enter');
 const results=screen.getByRole('radiogroup',{name:'Select a store'});
 const first=results.getByRole('radio',{name:/104 Jay St/});
 const second=results.getByRole('radio',{name:/6 Metro Tech at Jay Street/});
 const confirm=screen.getByRole('button',{name:'Use this store'});
 await expect(confirm).toBeDisabled();
 await first.click();
 await browser.keyboard.press('ArrowDown');
 await expect(second).toHaveAttribute('aria-checked','true');
 await expect(first).toHaveAttribute('aria-checked','false');
 await expect(confirm).toBeEnabled();
 await screen.getByRole('button',{name:'Keep current store'}).click();
 await expect(screen.getByRole('heading',{name:'Choose your store'})).toHaveCount(0);
});
