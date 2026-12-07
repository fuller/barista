import {expect,test} from 'e2e';
import {fixtureStores} from './store-fixture';

test('fresh visits select the first ZIP result without starting pricing',async({app,screen,browser})=>{
 let lookups=0,prepares=0,quotes=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true}}}));
 await browser.route('**/api/stores?*',route=>{
  expect(new URL(route.request.url).searchParams.get('q')).toBe('11201');
  lookups++;
  return route.fulfill({json:{stores:fixtureStores}});
 });
 await browser.route('**/api/pricing/prepare',route=>{prepares++;return route.fulfill({json:{}});});
 await browser.route('**/api/quote',route=>{quotes++;return route.fulfill({json:{}});});
 await app.open('/');
 await expect(screen.getByRole('heading',{name:'Hello.'})).toBeVisible();
 await expect(screen.getByText('104 Jay St · Brooklyn, NY',{exact:true})).toBeVisible();
 await expect(screen.getByRole('button',{name:'Change store'})).toBeVisible();
 await expect(screen.getByRole('heading',{name:'Choose your store'})).toHaveCount(0);
 expect(lookups).toBe(1);
 expect(prepares).toBe(0);
 expect(quotes).toBe(0);
});

test('manual selection wins over a delayed default store lookup',async({app,screen,browser})=>{
 let release=()=>{},started=()=>{},defaultFinished=()=>{};
 const held=new Promise<void>(resolve=>{release=resolve;});
 const entered=new Promise<void>(resolve=>{started=resolve;});
 const finished=new Promise<void>(resolve=>{defaultFinished=resolve;});
 await browser.route('**/api/stores?*',async route=>{
  const query=new URL(route.request.url).searchParams.get('q');
  if(query==='11201'){
   started();
   await held;
   try{await route.fulfill({json:{stores:[fixtureStores[0]]}});}catch{}
   finally{defaultFinished();}
   return;
  }
  return route.fulfill({json:{stores:[fixtureStores[1]]}});
 });
 await app.open('/');
 await entered;
 await screen.getByRole('button',{name:'Change store'}).click();
 await screen.getByLabel('ZIP code or city').fill('Brooklyn');
 await screen.getByRole('button',{name:'Search stores'}).click();
 await screen.getByRole('radio').first().click();
 await screen.getByRole('button',{name:'Use this store'}).click();
 release();
 await finished;
 await expect(screen.getByText('6 Metro Tech at Jay Street · Brooklyn, NY',{exact:true})).toBeVisible();
});

test('failed default lookup lets the visitor retry through store search',async({app,screen,browser})=>{
 let lookups=0;
 await browser.route('**/api/stores?*',route=>{
  lookups++;
  return lookups===1?route.fulfill({status:503,json:{error:'offline'}}):route.fulfill({json:{stores:fixtureStores}});
 });
 await app.open('/');
 await expect(screen.getByRole('heading',{name:'Hello.',exact:true})).toBeVisible();
 await expect.poll(()=>lookups).toBe(1);
 await expect(screen.getByRole('heading',{name:'Choose your store'})).toHaveCount(0);
 await screen.getByRole('button',{name:'Change store'}).click();
 await screen.getByRole('button',{name:'Search stores'}).click();
 await screen.getByRole('radio').first().click();
 await screen.getByRole('button',{name:'Use this store'}).click();
 await expect(screen.getByRole('heading',{name:'Hello.'})).toBeVisible();
 expect(lookups).toBe(2);
});
