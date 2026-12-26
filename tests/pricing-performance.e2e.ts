import {expect,test} from 'e2e';
import {chooseStore} from './store-fixture';

test('a quote cooldown survives edits and refresh, keeps cached prices and recovers only the current cart',async({app,screen,browser})=>{
 const carts:string[][]=[];
 let limitedAt=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'cooldown'}}}));
 await browser.route('**/api/quote',route=>{
  const {order,storeId}=JSON.parse(route.request.postData??'{}');
  carts.push(order.menuItems.map(item=>item.name));
  if(carts.length===2){
   limitedAt=Date.now();
   return route.fulfill({status:429,headers:{'Retry-After':'3'},json:{}});
  }
  const items=order.menuItems.map(item=>({itemId:item.id,quantity:1,unitCents:777,totalCents:777,lines:[{label:'Store drink',amountCents:777}]}));
  const total=items.length*777;
  return route.fulfill({json:{cacheScope:'cooldown',source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items,subtotalCents:total,taxCents:0,totalCents:total}});
 });
 await app.open('/');
 await chooseStore(screen);
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const add=(name:string)=>screen.getByRole('button',{name:'Add '+name,exact:true}).click();
 await add('Caffè Latte');
 await expect(cart.getByText('$7.77',{exact:true}).first()).toBeVisible();
 await add('Cold Brew');
 await expect(cart.getByText(/live pricing unavailable/i)).toBeVisible();
 await cart.getByRole('button',{name:'Undo',exact:true}).click();
 await expect(cart.getByText('$7.77',{exact:true}).first()).toBeVisible();
 await cart.getByRole('button',{name:'Clear order',exact:true}).click();
 await add('Cold Brew');
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
 await expect(cart.getByRole('button',{name:'Refresh prices',exact:true})).toBeDisabled();
 expect(carts.length).toBe(2);
 await expect(cart.getByText('$7.77',{exact:true}).first()).toBeVisible();
 expect(Date.now()-limitedAt).toBeGreaterThanOrEqual(3000);
 expect(carts).toEqual([['Caffè Latte'],['Caffè Latte','Cold Brew'],['Cold Brew']]);
});

test('a second 429 waits for manual refresh after its own cooldown',async({app,screen,browser})=>{
 let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'busy'}}}));
 await browser.route('**/api/quote',route=>{
  calls++;
  return calls<=2?route.fulfill({status:429,headers:{'Retry-After':'1'},json:{}}):route.fulfill({status:503,json:{}});
 });
 await app.open('/');
 await chooseStore(screen);
 await screen.getByRole('button',{name:'Add Cold Brew',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const refresh=cart.getByRole('button',{name:'Refresh prices',exact:true});
 await expect(cart.getByText(/Refresh prices to try again/i)).toBeVisible();
 await expect(refresh).toBeEnabled();
 expect(calls).toBe(2);
 await refresh.click();
 await expect.poll(()=>calls).toBe(3);
 await expect(cart.getByText('Demo estimate',{exact:true})).toBeVisible();
});

test('fresh exact-cart prices survive undo and changed line IDs without extra requests; refresh bypasses cache',async({app,screen,browser})=>{
 let calls=0,unitCents=500,prepares=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'price-scope-a'}}}));
 await browser.route('**/api/pricing/prepare',route=>{prepares++;return route.fulfill({json:{ready:true,cacheScope:'price-scope-a'}});});
 await browser.route('**/api/quote',async route=>{
  calls++;const {order,storeId}=JSON.parse(route.request.postData??'{}');
  const items=[...order.items,...(order.menuItems??[])].map(item=>({itemId:item.id,quantity:item.quantity,unitCents,totalCents:item.quantity*unitCents,lines:[{label:'Fixture drink',amountCents:unitCents}]}));
  const total=items.reduce((sum,item)=>sum+item.totalCents,0);
  await route.fulfill({json:{cacheScope:'price-scope-a',source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items,subtotalCents:total,taxCents:0,totalCents:total}});
 });
 await app.open('/');expect(prepares).toBe(0);await chooseStore(screen);
 expect(prepares).toBe(0);expect(calls).toBe(0);
 const cart=screen.getByRole('complementary',{name:'Your order'});
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(cart.getByText('$5.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(1);expect(prepares).toBe(0);
 await screen.getByRole('button',{name:'Add Cold Brew',exact:true}).click();
 await expect(cart.getByText('$10.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(2);
 await cart.getByRole('button',{name:'Undo',exact:true}).click();
 await expect(cart.getByText('$5.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(2);
 await cart.getByRole('button',{name:'Clear order',exact:true}).click();
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(cart.getByText('$5.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(2);
 unitCents=700;await cart.getByRole('button',{name:'Refresh prices',exact:true}).click();
 await expect(cart.getByText('$7.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(3);
});

test('local quote cache survives reload only inside the same caller scope',async({app,screen,browser})=>{
 let calls=0,scope='reload-scope-a';
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:scope}}}));
 await browser.route('**/api/pricing/prepare',route=>route.fulfill({json:{ready:true,cacheScope:scope}}));
 await browser.route('**/api/quote',route=>{
  calls++;const {order,storeId}=JSON.parse(route.request.postData??'{}');const items=order.menuItems.map(item=>({itemId:item.id,quantity:item.quantity,unitCents:500,totalCents:500,lines:[{label:'Fixture drink',amountCents:500}]}));
  return route.fulfill({json:{cacheScope:scope,source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items,subtotalCents:500,taxCents:0,totalCents:500}});
 });
 const add=async()=>{await chooseStore(screen);await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();await expect(screen.getByRole('complementary',{name:'Your order'}).getByText('$5.00',{exact:true}).first()).toBeVisible();};
 await app.open('/');await add();expect(calls).toBe(1);
 await browser.reload();await add();expect(calls).toBe(1);
 scope='reload-scope-b';await browser.reload();await add();expect(calls).toBe(2);
});

test('a rotated caller scope adopts fresh prices and persists the new namespace',async({app,screen,browser})=>{
 let calls=0,scope='before-cookie-rotation';
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:scope}}}));
 await browser.route('**/api/pricing/prepare',route=>route.fulfill({json:{ready:true}}));
 await browser.route('**/api/quote',route=>{
  calls++;scope='after-cookie-rotation';const {order,storeId}=JSON.parse(route.request.postData??'{}');
  return route.fulfill({json:{cacheScope:scope,source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items:order.menuItems.map(item=>({itemId:item.id,quantity:1,unitCents:500,totalCents:500,lines:[{label:'Fixture drink',amountCents:500}]})),subtotalCents:500,taxCents:0,totalCents:500}});
 });
 await app.open('/');await chooseStore(screen);await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(screen.getByRole('complementary',{name:'Your order'}).getByText('$5.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(1);
 await browser.reload();await chooseStore(screen);await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(screen.getByRole('complementary',{name:'Your order'}).getByText('$5.00',{exact:true}).first()).toBeVisible();expect(calls).toBe(1);
});

test('first item creates the caller scope once; page load and store selection create no pricing session',async({app,screen,browser})=>{
 let quotes=0,prepares=0,scope:string|null=null;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:scope}}}));
 await browser.route('**/api/pricing/prepare',route=>{prepares++;return route.fulfill({json:{ready:true}});});
 await browser.route('**/api/quote',route=>{
  quotes++;scope='lazy-caller-scope';const {order,storeId}=JSON.parse(route.request.postData??'{}');
  return route.fulfill({json:{cacheScope:scope,source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+60000,items:order.menuItems.map(item=>({itemId:item.id,quantity:1,unitCents:500,totalCents:500,lines:[{label:'Fixture drink',amountCents:500}]})),subtotalCents:500,taxCents:0,totalCents:500}});
 });
 await app.open('/');expect(prepares).toBe(0);expect(quotes).toBe(0);
 await chooseStore(screen);expect(prepares).toBe(0);expect(quotes).toBe(0);
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(screen.getByRole('complementary',{name:'Your order'}).getByText('$5.00',{exact:true}).first()).toBeVisible();expect(quotes).toBe(1);expect(prepares).toBe(0);
 await browser.reload();await chooseStore(screen);expect(quotes).toBe(1);expect(prepares).toBe(0);
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 await expect(screen.getByRole('complementary',{name:'Your order'}).getByText('$5.00',{exact:true}).first()).toBeVisible();expect(quotes).toBe(1);expect(prepares).toBe(0);
});


test('a failed refresh lets the previous live price expire without another request',async({app,screen,browser})=>{
 let calls=0;
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'expiry'}}}));
 await browser.route('**/api/quote',route=>{
  if(++calls>1)return route.fulfill({status:503,json:{}});
  const {order,storeId}=JSON.parse(route.request.postData??'{}');
  const items=order.menuItems.map(item=>({itemId:item.id,quantity:1,unitCents:777,totalCents:777,lines:[{label:'Fixture drink',amountCents:777}]}));
  return route.fulfill({json:{cacheScope:'expiry',source:'starbucks',estimated:false,storeId,storeNumber:'85278-313836',revision:order.revision,currency:'USD',expiresAt:Date.now()+3500,items,subtotalCents:777,taxCents:0,totalCents:777}});
 });
 await app.open('/');
 await chooseStore(screen);
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const liveAmount=cart.getByText('$7.77',{exact:true}).first();
 await expect(liveAmount).toBeVisible();
 await cart.getByRole('button',{name:'Refresh prices',exact:true}).click();
 await expect.poll(()=>calls).toBe(2);
 await expect(liveAmount).toBeVisible();
 await expect(cart.getByText('Demo prices · live pricing unavailable',{exact:true})).toBeVisible();
 await expect(liveAmount).toHaveCount(0);
 expect(calls).toBe(2);
});
