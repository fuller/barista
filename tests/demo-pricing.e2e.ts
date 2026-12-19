import {enableDebugMode} from './debug-fixture';
import {expect,test} from 'e2e';
import {chooseStore} from './store-fixture';

test('menu and cart demo prices render before a held live request and remain after failure',async({app,screen,browser})=>{
 let release:()=>void=()=>{};const held=new Promise<void>(resolve=>{release=resolve;});let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'demo-fallback-session'}}}));
 await browser.route('**/api/quote',async route=>{calls++;await held;return route.fulfill({status:503,json:{error:'Live pricing unavailable'}});});
 await app.open('/');await chooseStore(screen);
 const menu=screen.getByRole('region',{name:'Full menu'}),cart=screen.getByRole('complementary',{name:'Your order'});
 await expect(menu.getByText('Demo estimate',{exact:true}).first()).toBeVisible();
 await menu.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 try{
  await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
  await expect(cart.getByText(/^\$\d+\.\d{2}$/).first()).toBeVisible();
  expect(await browser.evaluate(()=>document.querySelector('[data-subtotal]')?.textContent)).toMatch(/^\$\d+\.\d{2}$/);
  await expect.poll(()=>calls).toBe(1);
  expect(await browser.evaluate(()=>sessionStorage.getItem('barista:price-quotes:v2'))).toBe(null);
 }finally{release();}
 await expect(cart.getByText(/live pricing unavailable/i)).toBeVisible();
 const original=await browser.evaluate(()=>document.querySelector('aside.cart [data-item-price]')?.textContent);
 await cart.getByLabel('Edit Caffè Latte',{exact:true}).click();await cart.getByLabel('Caffè Latte size',{exact:true}).selectOption('Tall');
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
 await expect.poll(()=>browser.evaluate(()=>document.querySelector('aside.cart [data-item-price]')?.textContent)).not.toBe(original);
 expect(await browser.evaluate(()=>sessionStorage.getItem('barista:price-quotes:v2'))).toBe(null);
});

test('a verified whole-cart quote replaces demo pricing and alone enters the live cache',async({app,screen,browser})=>{
 let release:()=>void=()=>{};const held=new Promise<void>(resolve=>{release=resolve;});
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'verified-demo-session'}}}));
 await browser.route('**/api/quote',async route=>{
  const {order,storeId}=JSON.parse(route.request.postData??'{}');await held;
  return route.fulfill({json:{cacheScope:'verified-demo-session',source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items:order.menuItems.map(item=>({itemId:item.id,quantity:item.quantity,unitCents:500,totalCents:500*item.quantity,lines:[{label:'Verified drink',amountCents:500}]})),subtotalCents:500,taxCents:44,totalCents:544}});
 });
 await app.open('/');await chooseStore(screen);await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 try{await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();}finally{release();}
 await expect(cart.getByText('$5.00',{exact:true}).first()).toBeVisible();await expect(cart.getByText('Tax $0.44',{exact:true})).toBeVisible();await expect(cart.getByText('$5.44',{exact:true})).toBeVisible();
 await expect(cart.getByText('Demo estimate',{exact:true})).toHaveCount(0);
 await expect(cart.getByText('Live prices · 104 Jay St',{exact:true})).toBeVisible();
 const records=await browser.evaluate(()=>JSON.parse(sessionStorage.getItem('barista:price-quotes:v2')??'{"entries":[]}').entries);
 expect(records.length).toBeGreaterThan(0);expect(records.every((entry:any)=>entry[1].quote.estimated===false&&entry[1].quote.source==='starbucks')).toBe(true);
});

test('food and literal customizations retain clearly estimated prices without inventing tax',async({app,screen,browser})=>{
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await app.open('/');await chooseStore(screen);const menu=screen.getByRole('region',{name:'Full menu'}),cart=screen.getByRole('complementary',{name:'Your order'});
 await menu.getByRole('searchbox',{name:'Search menu'}).fill('Bearista');await menu.getByRole('button',{name:'Add Bearista™ Cake Pop',exact:true}).click();
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();await expect(cart.getByText(/^\$\d+\.\d{2}$/).first()).toBeVisible();
 await enableDebugMode(screen);
 await cart.getByLabel('Edit Bearista™ Cake Pop',{exact:true}).click();await cart.getByLabel('Bearista™ Cake Pop instructions').fill('with extra cream');await cart.getByRole('heading',{name:'Bearista™ Cake Pop',exact:true}).click();
 await expect(cart.getByText(/Customizations may change/i).first()).toBeVisible();await expect(cart.getByText(/Tax not included/i)).toBeVisible();
 expect(await browser.evaluate(()=>sessionStorage.getItem('barista:price-quotes:v2'))).toBe(null);
});

test('an incomplete quote identifies the unverified item and leaves no requests in tab storage',async({app,screen,browser})=>{
 const note='no lid, synthetic private request';
 let quotedNote=false;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'incomplete-session'}}}));
 await browser.route('**/api/quote',route=>{
  const {order,storeId}=JSON.parse(route.request.postData??'{}');
  const blocker=order.menuItems.find(item=>item.instructions.includes(note));
  if(!blocker)return route.fulfill({status:503,json:{error:'Live pricing unavailable'}});
  quotedNote=true;
  const items=order.menuItems.map(item=>item.id===blocker.id
   ?{itemId:item.id,quantity:item.quantity,unitCents:null,totalCents:null,lines:[]}
   :{itemId:item.id,quantity:item.quantity,unitCents:777,totalCents:777*item.quantity,lines:[{label:'Fixture price',amountCents:777}]});
  return route.fulfill({json:{cacheScope:'incomplete-session',source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items,subtotalCents:null,taxCents:null,totalCents:null,unavailable:[{itemId:blocker.id,reason:'unsupported_instructions'}]}});
 });
 await app.open('/');
 await browser.evaluate(()=>sessionStorage.setItem('barista:price-quotes:v1','synthetic legacy request'));
 await browser.reload();
 await chooseStore(screen);
 const cart=screen.getByRole('complementary',{name:'Your order'});
 await enableDebugMode(screen);
 await screen.getByRole('button',{name:'Add Cold Brew',exact:true}).click();
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await cart.getByLabel('Edit Caffè Latte',{exact:true}).click();
 await cart.getByLabel('Caffè Latte instructions').fill(note);
 await cart.getByRole('heading',{name:'Caffè Latte',exact:true}).click();
 await expect.poll(()=>quotedNote).toBe(true);
 await expect(cart.getByText('Demo prices · Item 2 (Caffè Latte) has a request that could not be verified.',{exact:true})).toBeVisible();
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
 await expect(cart.getByText('Live prices · 104 Jay St',{exact:true})).toHaveCount(0);
 await expect(cart.getByText('$7.77',{exact:true})).toHaveCount(0);
 const stored=()=>browser.evaluate(()=>[sessionStorage.getItem('barista:price-quotes:v1'),sessionStorage.getItem('barista:price-quotes:v2')]);
 expect(await stored()).toEqual([null,null]);
 await cart.getByRole('button',{name:'Clear order',exact:true}).click();
 expect(await stored()).toEqual([null,null]);
 await browser.reload();
 expect(await stored()).toEqual([null,null]);
});

test('demo-only preference pins cart estimates and restores automatic quotes when cleared',async({app,screen,browser})=>{
 let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'demo-only-session'}}}));
 await browser.route('**/api/quote',route=>{calls++;return route.fulfill({status:503,json:{}});});
 await app.open('/');
 await screen.getByText('Conversation settings & details',{exact:true}).click();
 const toggle=screen.getByRole('checkbox',{name:'Use demo prices only'});
 await toggle.click();
 await chooseStore(screen,{typing:false});
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 await expect(cart.getByText('Demo prices only',{exact:true})).toBeVisible();
 expect(await browser.evaluate(()=>document.querySelector('[data-subtotal]')?.textContent)).toBe('$5.25');
 expect(calls).toBe(0);
 await toggle.click();
 await expect.poll(()=>calls).toBe(1);
 await expect(cart.getByText(/live pricing unavailable/i)).toBeVisible();
});
