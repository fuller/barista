import type {Browser} from '@e2e-dev/web';
import {expect,test,type Screen} from 'e2e';
import {fixtureStores,storeLookupRoute} from './store-fixture';

function gate(){
 let release=()=>{};
 const held=new Promise<void>(resolve=>{release=resolve;});
 return {held,release};
}

async function holdDefaultStore(browser:Browser){
 const requested=gate(),response=gate();
 await browser.route('**/api/stores?*',async route=>{
  requested.release();
  await response.held;
  return route.fulfill({json:{stores:fixtureStores}});
 });
 return {requested:requested.held,release:response.release};
}

async function configureDemo(browser:Browser){
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
}

function cart(screen:Screen){
 return screen.getByRole('complementary',{name:'Your order',exact:true});
}

function checkout(screen:Screen){
 return screen.getByRole('dialog',{name:'Review demo checkout',exact:true});
}

function receipt(screen:Screen){
 return cart(screen).getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true});
}

async function addLatteFromMenu(screen:Screen){
 const browse=screen.getByRole('button',{name:'Browse menu',exact:true});
 await expect(browse).toBeVisible();
 await browse.click();
 await screen.getByRole('region',{name:'Full menu',exact:true}).getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await screen.getByRole('button',{name:'Close menu',exact:true}).click();
 await expect(cart(screen).getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
}

test('manual and typed orders work while the default store and a turn are pending',async({app,screen,browser})=>{
 await configureDemo(browser);
 const store=await holdDefaultStore(browser),turnStarted=gate(),turnResponse=gate();
 let turns=0;
 await browser.route('**/api/turn',async route=>{
  turns++;
  const {turnId,baseRevision}=JSON.parse(route.request.postData??'{}');
  turnStarted.release();
  await turnResponse.held;
  return route.fulfill({json:{
   turnId,baseRevision,commands:[{type:'add-menu',identity:'407:Hot',size:'Venti'}],pending:null,clarification:null,
  }});
 });
 try{
  await app.open('/');
  await store.requested;
  await expect(screen.getByRole('heading',{name:'Hello.',exact:true})).toBeVisible();
  await addLatteFromMenu(screen);
  await expect(cart(screen).getByText('Demo estimate',{exact:true})).toBeVisible();
  await screen.getByRole('button',{name:'Type instead',exact:true}).click();
  await screen.getByLabel('Tell us your order',{exact:true}).fill('a venti latte too');
  await screen.getByRole('button',{name:'Send order',exact:true}).click();
  await turnStarted.held;
  store.release();
  await expect(screen.getByText('104 Jay St · Brooklyn, NY',{exact:true})).toBeVisible();
  turnResponse.release();
  await expect(cart(screen).getByRole('heading',{name:'Caffè Latte',exact:true})).toHaveCount(2);
  expect(turns).toBe(1);
 }finally{
  store.release();
  turnResponse.release();
 }
});

test('after both store searches fail, the picker can return to demo checkout',async({app,screen,browser})=>{
 await configureDemo(browser);
 let searches=0;
 await browser.route(storeLookupRoute,route=>{
  searches++;
  return route.fulfill({status:503,json:{error:'offline'}});
 });
 await app.open('/');
 await expect.poll(()=>searches).toBe(1);
 await expect(screen.getByRole('heading',{name:'Hello.',exact:true})).toBeVisible();
 await expect(screen.getByText('Local store prices are unavailable. You can keep ordering with demo prices.',{exact:true})).toBeVisible();
 await addLatteFromMenu(screen);
 await screen.getByRole('button',{name:'Change store',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'Choose your store',exact:true})).toBeVisible();
 await screen.getByLabel('ZIP code or city').fill('Brooklyn');
 await screen.getByRole('button',{name:'Search stores',exact:true}).click();
 await expect(screen.getByRole('alert')).toBeVisible();
 expect(searches).toBe(2);
 await screen.getByRole('button',{name:'Keep ordering',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'Choose your store',exact:true})).toHaveCount(0);
 await expect(cart(screen).getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
 await cart(screen).getByRole('button',{name:'Review order',exact:true}).click();
 await expect(checkout(screen).getByText('Estimated subtotal before tax',{exact:true})).toBeVisible();
 await checkout(screen).getByRole('button',{name:'Simulate payment',exact:true}).click();
 await expect(receipt(screen)).toBeVisible();
});

for(const paidBeforeLookup of [false,true]){
 test(`default store resolution preserves ${paidBeforeLookup?'a paid demo receipt':'an open demo review'}`,async({app,screen,browser})=>{
  await configureDemo(browser);
  const store=await holdDefaultStore(browser);
  const dialog=checkout(screen);
  const pay=dialog.getByRole('button',{name:'Simulate payment',exact:true});
  try{
   await app.open('/');
   await store.requested;
   await addLatteFromMenu(screen);
   await cart(screen).getByRole('button',{name:'Review order',exact:true}).click();
   await expect(dialog.getByText('Estimated subtotal before tax',{exact:true})).toBeVisible();
   if(paidBeforeLookup){
    await pay.click();
    await expect(receipt(screen)).toBeVisible();
   }
   store.release();
   if(!paidBeforeLookup){
    await expect(dialog.getByText('104 Jay St',{exact:true})).toBeVisible();
    await expect(pay).toBeEnabled();
    await pay.click();
   }
   await expect(screen.getByText('104 Jay St · Brooklyn, NY',{exact:true})).toBeVisible();
   await expect(receipt(screen)).toBeVisible();
  }finally{
   store.release();
  }
 });
}

test('voice can start before the default store arrives and keep listening afterward',async({app,screen,browser})=>{
 await configureDemo(browser);
 const store=await holdDefaultStore(browser);
 await browser.addInitScript(()=>{
  Object.defineProperty(window,'SpeechRecognition',{configurable:true,value:class{
   start(){document.documentElement.dataset.testMic='active';}
   abort(){document.documentElement.dataset.testMic='idle';}
  }});
 });
 const micState=()=>browser.evaluate(()=>document.documentElement.dataset.testMic);
 try{
  await app.open('/');
  await store.requested;
  await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
  await expect.poll(micState).toBe('active');
  store.release();
  await expect(screen.getByText('104 Jay St · Brooklyn, NY',{exact:true})).toBeVisible();
  const end=screen.getByRole('button',{name:'End conversation',exact:true});
  await expect(end).toBeVisible();
  expect(await micState()).toBe('active');
  await end.click();
  await expect.poll(micState).toBe('idle');
 }finally{
  store.release();
 }
});

test('the default store can update an open demo review with a live price that requires explicit approval',async({app,screen,browser})=>{
 const cacheScope='optional-store-checkout';
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope}}}));
 const store=await holdDefaultStore(browser);
 let quotes=0;
 await browser.route('**/api/quote',route=>{
  quotes++;
  const {order,storeId}=JSON.parse(route.request.postData??'{}');
  expect(storeId).toBe(fixtureStores[0].storeId);
  return route.fulfill({json:{
   revision:order.revision,source:'starbucks',estimated:false,cacheScope,storeId,
   storeNumber:fixtureStores[0].sourceStoreNumber,expiresAt:Date.now()+60000,currency:'USD',
   items:[{itemId:order.menuItems[0].id,quantity:1,unitCents:600,totalCents:600,lines:[{label:'Verified drink',amountCents:600}]}],
   subtotalCents:600,taxCents:50,totalCents:650,
  }});
 });
 const dialog=checkout(screen);
 try{
  await app.open('/');
  await store.requested;
  await addLatteFromMenu(screen);
  await cart(screen).getByRole('button',{name:'Review order',exact:true}).click();
  await expect(dialog.getByText('Estimated subtotal before tax',{exact:true})).toBeVisible();
  expect(quotes).toBe(0);
  store.release();
  await expect(dialog.getByText('Verified total',{exact:true})).toBeVisible();
  await expect(dialog.getByText('$6.50',{exact:true})).toBeVisible();
  await expect(receipt(screen)).toHaveCount(0);
  await dialog.getByRole('button',{name:'Review updated price',exact:true}).click();
  await expect(dialog).toBeVisible();
  await expect(receipt(screen)).toHaveCount(0);
  await dialog.getByRole('button',{name:'Simulate payment',exact:true}).click();
  await expect(receipt(screen)).toBeVisible();
  expect(quotes).toBe(1);
 }finally{
  store.release();
 }
});
