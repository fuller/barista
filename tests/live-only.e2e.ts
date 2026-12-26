import {enableDebugMode} from './debug-fixture';
import {chooseStore} from './store-fixture';
import {expect,test} from 'e2e';
import type {TurnRequest} from '../src/contracts';
test('all typed ordering is Live with no interpreter or test menu UI',async({app,screen,browser})=>{
 const turns:TurnRequest[]=[];await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,provider:'Mocked',model:'fixture'}}));
 await browser.route('**/api/turn',async route=>{const request=JSON.parse(route.request.postData??'{}') as TurnRequest;turns.push(request);await route.fulfill({json:{turnId:request.turnId,baseRevision:request.baseRevision,commands:[],clarification:'Live request handled.',pending:null,source:'mock-live'}});});
 await app.open('/');await chooseStore(screen);await expect(screen.getByLabel('Interpreter')).toHaveCount(0);await expect(screen.getByRole('button',{name:'Test menu',exact:true})).toHaveCount(0);
 await screen.getByRole('textbox',{name:'Tell us your order'}).fill('a latte');await screen.getByRole('button',{name:'Send order'}).click();await expect(screen.getByText('Live request handled.',{exact:true})).toBeVisible();expect(turns.length).toBe(1);expect(Object.hasOwn(turns[0],'mode')).toBe(false);
});
test('unavailable live service blocks ordering and reconnects without fallback',async({app,screen,browser})=>{
 let available=false;let calls=0;await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:available,provider:'Mocked',model:'fixture'}}));await browser.route('**/api/turn',async route=>{calls++;const r=JSON.parse(route.request.postData??'{}') as TurnRequest;await route.fulfill({json:{turnId:r.turnId,baseRevision:r.baseRevision,commands:[],clarification:'Connected.',pending:null,source:'mock-live'}});});
 await app.open('/');await chooseStore(screen);await screen.getByRole('textbox',{name:'Tell us your order'}).fill('a latte');await expect(screen.getByRole('button',{name:'Send order'})).toBeDisabled();await expect(screen.getByRole('alert')).toContainText('Voice and typed ordering are unavailable. You can still add items from the menu.');expect(calls).toBe(0);available=true;await screen.getByRole('button',{name:'Retry connection'}).click();await screen.getByRole('button',{name:'Send order'}).click();await expect(screen.getByText('Connected.',{exact:true})).toBeVisible();expect(calls).toBe(1);
});
test('pending connection blocks submissions then sends once without a mode field',async({app,screen,browser})=>{
 let delayed=false,release:()=>void=()=>{};const ready=new Promise<void>(resolve=>{release=resolve;});const turns:TurnRequest[]=[];
 await browser.route('**/api/config',async route=>{if(delayed)await ready;await route.fulfill({json:{liveAvailable:true,provider:'Mocked',model:'fixture'}});});
 await browser.route('**/api/turn',async route=>{const r=JSON.parse(route.request.postData??'{}') as TurnRequest;turns.push(r);await route.fulfill({json:{turnId:r.turnId,baseRevision:r.baseRevision,commands:[],clarification:'Ready.',pending:null,source:'mock-live'}});});
 await app.open('/');await chooseStore(screen);delayed=true;await browser.reload();await chooseStore(screen);try{await screen.getByRole('textbox',{name:'Tell us your order'}).fill('a latte');await expect(screen.getByRole('button',{name:'Send order'})).toBeDisabled();await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeDisabled();await browser.evaluate(()=>document.querySelector('form')!.requestSubmit());await expect(screen.getByRole('alert')).toContainText('Connecting to live ordering…');expect(turns.length).toBe(0);release();await screen.getByRole('button',{name:'Send order'}).click();await expect(screen.getByText('Ready.',{exact:true})).toBeVisible();expect(turns.length).toBe(1);expect(Object.hasOwn(turns[0],'mode')).toBe(false);}finally{release();}
});
test('connection timeout becomes actionable and retry can recover',async({app,screen,browser})=>{
 let delayed=false,release:()=>void=()=>{};const ready=new Promise<void>(resolve=>{release=resolve;});
 await browser.route('**/api/config',async route=>{if(delayed)await ready;try{await route.fulfill({json:{liveAvailable:true,provider:'Mocked',model:'fixture'}});}catch{                                    }});
 await app.open('/');await chooseStore(screen);delayed=true;await browser.reload();await chooseStore(screen);try{await expect(screen.getByRole('alert')).toContainText('connection timed out',{timeout:12_000});await screen.getByRole('textbox',{name:'Tell us your order'}).fill('a latte');await expect(screen.getByRole('button',{name:'Send order'})).toBeDisabled();delayed=false;release();await screen.getByRole('button',{name:'Retry connection'}).click();await expect(screen.getByRole('button',{name:'Send order'})).toBeEnabled();await expect(screen.getByRole('alert')).toHaveCount(0);}finally{release();}
});
test('manual cart edit stops microphone and ignores a late transcript',async({app,screen,browser})=>{
 await browser.addInitScript(()=>{class Recognition{lang='';continuous=false;interimResults=false;onresult:((event:unknown)=>void)|null=null;onend=null;onerror=null;start(){(window as unknown as {testRecognition:Recognition}).testRecognition=this;}stop(){}abort(){}};(window as unknown as {SpeechRecognition:typeof Recognition}).SpeechRecognition=Recognition;});
 let requests=0;await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,provider:'Mocked',model:'fixture'}}));await browser.route('**/api/turn',route=>{requests++;return route.fulfill({status:503,json:{error:'Unexpected request'}});});
 await app.open('/');await chooseStore(screen);await enableDebugMode(screen);await screen.getByRole('button',{name:'Talk to barista'}).click();await expect(screen.getByRole('button',{name:'End conversation'})).toBeVisible();await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();await expect(screen.getByRole('button',{name:'Talk to barista'})).toBeVisible();await browser.evaluate(()=>{const recognition=(window as unknown as {testRecognition:{onresult:(event:unknown)=>void}}).testRecognition;recognition.onresult({results:[{isFinal:true,0:{transcript:'a cold brew'}}]});});await expect(screen.getByText('a cold brew',{exact:true})).toHaveCount(0);expect(requests).toBe(0);await expect(screen.getByRole('complementary',{name:'Your order'}).getByRole('heading',{name:'Caffè Latte'})).toBeVisible();
});
test('live failure preserves the existing cart and never substitutes another interpreter',async({app,screen,browser})=>{
 const turns:TurnRequest[]=[];await browser.route('**/api/config',route=>route.fulfill({json:{liveAvailable:true,provider:'Mocked',model:'fixture'}}));await browser.route('**/api/turn',route=>{turns.push(JSON.parse(route.request.postData??'{}') as TurnRequest);return route.fulfill({status:503,json:{error:'Live service is unavailable. Retry your request.'}});});
 await app.open('/');await chooseStore(screen);await screen.getByRole('button',{name:'Add Caffè Latte',exact:true}).click();await screen.getByRole('textbox',{name:'Tell us your order'}).fill('make it iced');await screen.getByRole('button',{name:'Send order'}).click();await expect(screen.getByRole('alert')).toContainText('Live service is unavailable');const cart=screen.getByRole('complementary',{name:'Your order'});await expect(cart.getByRole('heading',{name:'Caffè Latte'})).toBeVisible();await expect(cart.getByRole('region',{name:'Order ticket'}).getByText('1 item',{exact:true})).toBeVisible();expect(turns.length).toBe(1);expect(Object.hasOwn(turns[0],'mode')).toBe(false);
});

test('local ordering stays available without a remote provider and rejects an unsupported edit safely',async({app,screen,browser})=>{
 let turns=0;
 await browser.route('**/api/config',r=>r.fulfill({json:{liveAvailable:false,localDecisions:true,provider:'decider',pricing:{available:false}}}));
 await browser.route('**/api/turn',r=>{turns++;return r.fulfill({status:503,json:{}});});
 await app.open('/');
 await chooseStore(screen,{browse:false});
 const cart=screen.getByRole('complementary',{name:'Your order'});
 const submit=async(text:string)=>{
  await screen.getByRole('textbox',{name:'Tell us your order'}).fill(text);
  await screen.getByRole('button',{name:'Send order'}).click();
 };
 await submit('A grande iced oat milk latte with an extra shot');
 await expect(cart.getByText('$6.50',{exact:true}).first()).toBeVisible();
 await submit('make this one taste like the last order');
 await expect(screen.getByText(/Try a simpler order or edit the item/i)).toBeVisible();
 await expect(cart.getByText('$6.50',{exact:true}).first()).toBeVisible();
 expect(turns).toBe(0);
});
