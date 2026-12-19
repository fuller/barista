import {expect,test} from 'e2e';
import {chooseStore,installStoreFixture} from './store-fixture';
import {openConversationSettings} from './debug-fixture';

test('the counter clearly shows listening and processing without exposing a transcript',async({app,screen,browser})=>{
 await installStoreFixture(browser);
 await browser.addInitScript(()=>{
  const scope=window as unknown as {counterEmit:(text:string)=>void;SpeechRecognition:unknown};
  scope.SpeechRecognition=class {
   onresult:((event:unknown)=>void)|null=null;
   start(){scope.counterEmit=text=>this.onresult?.({results:[{isFinal:true,0:{transcript:text}}]});}
   stop(){}abort(){}
  };
 });
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 let release=()=>{},requests=0;
 const held=new Promise<void>(resolve=>{release=resolve;});
 await browser.route('**/api/turn',async route=>{
  requests++;const {turnId,baseRevision,text}=JSON.parse(route.request.postData??'{}');
  await held;
  await route.fulfill({json:{turnId,baseRevision,commands:[{type:'add-menu',identity:'407:Iced',instructions:[text]}],clarification:null,pending:null}});
 });
 await app.open('/');await chooseStore(screen,{browse:false,typing:false});
 await openConversationSettings(screen);await screen.getByRole('checkbox',{name:'Spoken replies',exact:true}).uncheck();
 await screen.getByRole('button',{name:'Talk to barista',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'I’m listening.',exact:true})).toBeVisible();
 await browser.evaluate(()=>(window as unknown as {counterEmit:(text:string)=>void}).counterEmit('one iced latte with oat milk'));
 await expect(screen.getByRole('heading',{name:'Coming right up.',exact:true})).toBeVisible();
 release();
 const cart=screen.getByRole('complementary',{name:'Your order',exact:true});
 await expect(cart.getByRole('heading',{name:'Iced Caffè Latte',exact:true})).toBeVisible();
 await expect(screen.getByText('one iced latte with oat milk',{exact:true})).toHaveCount(0);
 await screen.getByRole('button',{name:'End conversation',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'Anything else?',exact:true})).toBeVisible();
 await cart.getByLabel('Edit Iced Caffè Latte',{exact:true}).click();
 await expect(cart.getByText('one iced latte with oat milk',{exact:true})).toBeVisible();
 expect(requests).toBe(1);
});

test('mobile order shortcut reaches an honest price review and demo receipt',async({app,screen,browser})=>{
 await browser.setViewport({width:390,height:844});await installStoreFixture(browser);
 await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,pricing:{available:false}}}));
 await app.open('/');await chooseStore(screen,{typing:false});
 await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();
 const shortcut=screen.getByRole('link',{name:/View your order/});
 await expect(shortcut).toBeVisible();
 const rect=await browser.locator('.mobile-order-shortcut').boundingBox();
 expect(rect!.y+rect!.height).toBeLessThanOrEqual(844);
 await shortcut.click();
 const cart=screen.getByRole('complementary',{name:'Your order',exact:true});
 await expect(cart.getByRole('button',{name:'Review order',exact:true})).toBeVisible();
 await expect(cart.getByText('Final total',{exact:true})).toHaveCount(0);
 await expect(cart.getByText('Tax not included',{exact:true})).toBeVisible();
 await cart.getByRole('button',{name:'Review order',exact:true}).click();
 const review=screen.getByRole('dialog',{name:'Review demo checkout',exact:true});
 await expect(review.getByText('No charge. No order will be sent to the café.',{exact:true})).toBeVisible();
 await review.getByRole('button',{name:'Simulate payment',exact:true}).click();
 await expect(cart.getByText('Simulated receipt only. No payment taken or café order placed.',{exact:true})).toBeVisible();
 await expect(cart.getByText('Served',{exact:true})).toBeVisible();
 await expect(cart.getByRole('region',{name:'Order ticket'}).getByText('Demo receipt')).toBeVisible();
 await expect(shortcut).toHaveCount(0);
 expect(await browser.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth)).toBe(true);
 let release=()=>{};
 const held=new Promise<void>(resolve=>{release=resolve;});
 await browser.route('**/api/turn',async route=>{
  const {turnId,baseRevision}=JSON.parse(route.request.postData??'{}');await held;
  await route.fulfill({json:{turnId,baseRevision,commands:[{type:'add-menu',identity:'2121255:Iced'}],clarification:null,pending:null}});
 });
 await screen.getByRole('button',{name:'Type instead',exact:true}).click();
 await screen.getByRole('textbox',{name:'Tell us your order',exact:true}).fill('one cold brew');
 await screen.getByRole('button',{name:'Send order',exact:true}).click();
 await expect(screen.getByRole('heading',{name:'Coming right up.',exact:true})).toBeVisible();
 release();
 await expect(cart.getByRole('heading',{name:'Cold Brew',exact:true})).toBeVisible();
 await expect(shortcut).toBeVisible();
});
