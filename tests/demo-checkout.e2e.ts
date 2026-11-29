import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';

test('mobile demo checkout reviews the cart and requires explicit simulated payment',async({app,screen,browser})=>{
 await browser.setViewport({width:390,height:340});
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  Object.defineProperty(window,'SpeechRecognition',{value:class{
   start(){document.documentElement.dataset.demoMic='on';}
   abort(){document.documentElement.dataset.demoMic='off';}
  },configurable:true});
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 let turns=0;
 await browser.route('**/api/turn',route=>{
  turns++;
  const {turnId,baseRevision}=JSON.parse(route.request.postData??'{}');
  return route.fulfill({json:{turnId,baseRevision,commands:[{type:'add-menu',identity:'407:Hot',size:'Venti',quantity:2,instructions:['extra foam']}],pending:null,clarification:null}});
 });
 await app.open('/');
 await chooseStore(screen,{browse:false,typing:true});
 await screen.getByLabel('Tell us your order',{exact:true}).fill('two venti lattes with extra foam');
 await screen.getByRole('button',{name:'Send order',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const review=cart.getByRole('button',{name:'Confirm order',exact:true});
 const checkout=screen.getByRole('dialog',{name:'Review demo checkout',exact:true});
 const back=checkout.getByRole('button',{name:'Back to order',exact:true});
 const receipt=cart.getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true});
 await expect(review).toBeEnabled();
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 const microphone=()=>browser.evaluate(()=>document.documentElement.dataset.demoMic);
 expect(await microphone()).toBe('on');
 await review.click();
 await expect(checkout).toBeVisible();
 expect(await microphone()).toBe('off');
 await expect(back).toBeFocused();
 await expect(checkout.getByText('104 Jay St',{exact:true})).toBeVisible();
 await expect(checkout.getByText('2 items',{exact:true})).toBeVisible();
 await expect(checkout.getByText('Caffè Latte',{exact:true})).toBeVisible();
 await expect(checkout.getByText('Venti',{exact:true})).toBeVisible();
 await expect(checkout.getByText('extra foam',{exact:true})).not.toBeVisible();
 await expect(checkout.getByText('Estimated subtotal before tax',{exact:true})).toBeVisible();
 await expect(checkout.getByText(/Tax and final total are unavailable/)).toBeVisible();
 expect(await browser.evaluate(()=>document.querySelector('.demo-checkout')!.scrollHeight>document.querySelector('.demo-checkout')!.clientHeight)).toBe(true);
 await browser.keyboard.press('Tab');
 await expect(checkout.getByRole('button',{name:'Simulate payment',exact:true})).toBeFocused();
 await checkout.getByText('Custom requests',{exact:true}).click();
 await expect(checkout.getByText('extra foam',{exact:true})).toBeVisible();
 await browser.keyboard.press('Escape');
 await expect(checkout).toHaveCount(0);
 await expect(review).toBeFocused();
 await expect(receipt).toHaveCount(0);
 await review.click();
 await checkout.getByRole('button',{name:'Simulate payment',exact:true}).click();
 await expect(checkout).toHaveCount(0);
 await expect(receipt).toBeFocused();
 expect(turns).toBe(1);
 await cart.getByLabel('Edit Caffè Latte',{exact:true}).click();
 await cart.getByLabel('Caffè Latte size',{exact:true}).selectOption('Tall');
 await expect(receipt).toHaveCount(0);
 await expect(review).toBeEnabled();
});

test('a live price arriving during checkout requires review and an already confirmed order stays unpaid',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:true,cacheScope:'demo-checkout'}}}));
 let release=()=>{};
 const delayedQuote=new Promise<void>(resolve=>{release=resolve;});
 let quoteRequests=0,turns=0;
 await browser.route('**/api/quote',async route=>{
  quoteRequests++;
  const {order,storeId}=JSON.parse(route.request.postData??'{}');
  await delayedQuote;
  const item=order.menuItems[0];
  return route.fulfill({json:{
   revision:order.revision,source:'starbucks',estimated:false,cacheScope:'demo-checkout',storeId,storeNumber:'85278-313836',expiresAt:Date.now()+60000,currency:'USD',
   items:[{itemId:item.id,quantity:1,unitCents:615,totalCents:615,lines:[{label:'Verified drink',amountCents:615}]}],
   subtotalCents:615,taxCents:54,totalCents:669,
  }});
 });
 await browser.route('**/api/turn',route=>{
  turns++;
  const {turnId,baseRevision}=JSON.parse(route.request.postData??'{}');
  return route.fulfill({json:{turnId,baseRevision,commands:[{type:'add-menu',identity:'407:Hot'},{type:'confirm'}],pending:null,clarification:null}});
 });
 await app.open('/');
 await chooseStore(screen,{browse:false,typing:true});
 await screen.getByLabel('Tell us your order',{exact:true}).fill('one latte');
 await screen.getByRole('button',{name:'Send order',exact:true}).click();
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const receipt=cart.getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true});
 const checkout=screen.getByRole('dialog',{name:'Review demo checkout',exact:true});
 try{
  await expect(cart.getByRole('heading',{name:'Caffè Latte',exact:true})).toBeVisible();
  await expect(receipt).toHaveCount(0);
  await cart.getByRole('button',{name:'Confirm order',exact:true}).click();
  await expect(checkout.getByText('Estimated subtotal before tax',{exact:true})).toBeVisible();
 }finally{release();}
 await expect(checkout.getByText('Verified total',{exact:true})).toBeVisible();
 await expect(checkout.getByText('$6.69',{exact:true})).toBeVisible();
 await checkout.getByRole('button',{name:'Review updated price',exact:true}).click();
 await expect(checkout).toBeVisible();
 await expect(receipt).toHaveCount(0);
 await checkout.getByRole('button',{name:'Simulate payment',exact:true}).click();
 await expect(receipt).toBeFocused();
 expect(turns).toBe(1);
 expect(quoteRequests).toBe(1);
});
