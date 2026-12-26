import {rememberVoiceCooldown} from '../adapters/voice-cooldown.ts';
import {SpeechSharing} from './SpeechSharing';
import {loadMaterials} from './drink-textures.mjs';
import {GuidedExamples} from './GuidedExamples';
import {menuTargetLabel} from '../domain/menu-target.mjs';
import {Button} from '@ui-sdk/react/button';
import {Input} from '@ui-sdk/react/input';
import {Field,FieldLabel} from '@ui-sdk/react/field';
import {Checkbox,CheckboxIndicator} from '@ui-sdk/react/checkbox';
import {useCallback,useEffect,useLayoutEffect,useMemo,useRef,useState} from 'react';
import type {Drink,IngredientPath,Order,Quote} from '../contracts';
import {StorePicker,defaultStoreZip,searchStores,storeAddress} from './StorePicker';
import type {Store} from './StorePicker';
import {VoicePreview} from './VoicePreview';
import {MenuView} from './MenuView';
import {OrderPanel} from './OrderPanel';
import {DemoCheckout} from './DemoCheckout';
import {useLiveQuote} from './quote-query';
import {expiryTime,pricingAvailable} from './quote-cache.mjs';
import {streamingSupported} from '../adapters/streaming-input';
import {useOrdering} from './use-ordering';
import {MenuDirectoryVersionError} from './menu-directory-cache.mjs';
import {useCatalog,useMenuDirectory} from './catalog-query';
import {defaultCatalogService} from '../catalog/service.mjs';
import {formatMoney} from '../domain/pricing.mjs';
function Icon({kind}:{kind:'mic'|'stop'|'arrow'}){return <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" aria-hidden="true">{kind==='stop'?<rect x="4" y="4" width="16" height="16" rx="3" fill="currentColor" stroke="none"/>:kind==='mic'?<><rect x="9" y="3" width="6" height="12" rx="3"/><path d="M6 10v2a6 6 0 0012 0v-2M12 18v4m-4 0h8"/></>:<path d="M5 12h14m-6-6 6 6-6 6"/>}</svg>}
function MenuSheet({children,onClose}:{children:React.ReactNode;onClose:()=>void}){
 const closeButton=useRef<HTMLButtonElement>(null);
 useEffect(()=>{closeButton.current?.focus();},[]);
 return <section id="browse-menu" className="menu-sheet" role="region" aria-label="Browse menu" onKeyDown={event=>{if(event.key==='Escape'&&!event.defaultPrevented){event.preventDefault();onClose();}}}><div className="menu-sheet-top"><span>Something for every kind of day.</span><Button ref={closeButton} type="button" onClick={onClose} aria-label="Close menu">Close <span aria-hidden="true">×</span></Button></div>{children}</section>;
}
type ReviewedOrder={order:Order;storeId:string|null};
type DemoReceipt=ReviewedOrder&{quote:Quote};
const checkoutPriceKey=(quote:Quote)=>JSON.stringify([quote.estimated,quote.subtotalCents,quote.taxCents,quote.totalCents,quote.provenance]);
export default function App(){
 const catalog=useCatalog(),menuDirectory=useMenuDirectory();
 const [demoOnly,setDemoOnly]=useState(false);
 const [debug,setDebug]=useState(false);
 const [menuOpen,setMenuOpen]=useState(false),[typing,setTyping]=useState(false),[text,setText]=useState('');
 const menuTrigger=useRef<HTMLButtonElement>(null),textInput=useRef<HTMLInputElement>(null);
 const [store,setStore]=useState<Store|null>(null),[choosingStore,setChoosingStore]=useState(false),[storeError,setStoreError]=useState('');
 const defaultStoreRequest=useRef<AbortController|null>(null);
 const activeStore=choosingStore?null:store;
 const activeStoreId=activeStore?.storeId??null;
 const [checkout,setCheckout]=useState<ReviewedOrder|null>(null),[demoReceipt,setDemoReceipt]=useState<DemoReceipt|null>(null);
 const [configReady,setConfigReady]=useState(false);
 const [connectionAttempt,setConnectionAttempt]=useState(0),[connectionError,setConnectionError]=useState('');
 const [config,setConfig]=useState({speechSharing:false,localDecisions:false,voiceStreaming:false,liveAvailable:false,model:'',provider:'',pricingAvailable:false,cacheScope:null as string|null});
 const workflow=useOrdering({ready:configReady,available:config.liveAvailable,error:connectionError},config.voiceStreaming,config.localDecisions);
 const {notice,order,change,pending,messages,error,busy,listening,voiceSupported,replies,metrics,interim,preparing,preview,localTiming,commit,cancel,cancelQuestion,setReplies,setError,conversation,speaking,startConversation,endConversation}=workflow;
 useEffect(()=>{if(conversation)void loadMaterials();},[conversation]);
 const liveReady=configReady&&(config.liveAvailable||config.localDecisions);
 const setOrderingStore=workflow.changeStore,resolveOrderingStore=workflow.resolveStore;
 const resolveDefaultStore=useCallback((next:Store)=>{
  resolveOrderingStore(next.storeId);setStore(next);
  setCheckout(current=>current?.storeId===null?{...current,storeId:next.storeId}:current);
  setDemoReceipt(current=>current?.storeId===null?{...current,storeId:next.storeId}:current);
 },[resolveOrderingStore]);
 const confirmStore=useCallback((next:Store)=>{setOrderingStore(next.storeId);setStore(next);setChoosingStore(false);},[setOrderingStore]);
 function changeStore(){defaultStoreRequest.current?.abort();setOrderingStore(null);setStoreError('');setChoosingStore(true);setMenuOpen(false);}
 function selectProduct(identity:string,size:string|null){setError('');return commit([{type:'add-menu',identity,size}]);}
 function startNewOrder(){workflow.newOrder(catalog.data?.version??defaultCatalogService.version);}
 function submit(value:string){if(workflow.submit(value))setText('');}
 function toggleTyping(){if(conversation)endConversation();setTyping(current=>!current);}
 function openMenu(){if(conversation)endConversation();setMenuOpen(true);}
 const closeMenu=useCallback(()=>{setMenuOpen(false);menuTrigger.current?.focus({preventScroll:true});},[]);
 useEffect(()=>{if(typing)textInput.current?.focus();},[typing]);
 useEffect(()=>{
  const controller=new AbortController();
  defaultStoreRequest.current=controller;
  const start=window.setTimeout(async()=>{
   try{
    const signal=AbortSignal.any([controller.signal,AbortSignal.timeout(50000)]);
    const [first]=await searchStores(new URLSearchParams({q:defaultStoreZip}),signal);
    if(signal.aborted)throw signal.reason;
    if(!first?.storeId||!first.selectionToken)throw new Error('No default store');
    resolveDefaultStore(first);
   }catch{
    if(controller.signal.aborted)return;
    setStoreError('Local store prices are unavailable. You can keep ordering with demo prices.');
   }
  },0);
  return()=>{window.clearTimeout(start);controller.abort();};
 },[resolveDefaultStore]);
 useEffect(()=>{
  const controller=new AbortController();let timedOut=false;
  setConfigReady(false);setConnectionError('');
  const timer=window.setTimeout(()=>{timedOut=true;controller.abort();setConfigReady(true);setConfig(current=>({...current,liveAvailable:false}));setConnectionError('The live ordering connection timed out. Retry connection.');setError(current=>current==='Connecting to live ordering…'?'':current);},8000);
  fetch('/api/config',{signal:controller.signal}).then(async response=>{
   if(!response.ok)throw new Error('Connection failed');const data=await response.json();if(controller.signal.aborted)return;
   if(typeof data.liveAvailable!=='boolean')throw new Error('Invalid connection response');
   if(data.voiceCooldownMs>0)rememberVoiceCooldown(data.voiceCooldownMs);
   setConfig({speechSharing:data.speechSharing===true,localDecisions:data.localDecisions===true,voiceStreaming:data.voiceStreaming===true,liveAvailable:data.liveAvailable,model:typeof data.model==='string'?data.model:'',provider:typeof data.provider==='string'?data.provider:'',pricingAvailable:pricingAvailable(data),cacheScope:typeof data.pricing?.cacheScope==='string'?data.pricing.cacheScope:null});
   if(!data.liveAvailable&&!data.localDecisions)setConnectionError('Voice and typed ordering are unavailable. You can still add items from the menu.');
  }).catch(()=>{if(!controller.signal.aborted)setConnectionError('Could not reach your barista. Try again, or add items from the menu.');}).finally(()=>{
   window.clearTimeout(timer);if(!controller.signal.aborted){setConfigReady(true);setError(current=>current==='Connecting to live ordering…'?'':current);}
  });
  return()=>{window.clearTimeout(timer);if(!timedOut)controller.abort();};
 },[connectionAttempt]);
 const menuSelectRef=useRef(selectProduct);menuSelectRef.current=selectProduct;
 const stableMenuSelect=useCallback((identity:string,size:string|null)=>menuSelectRef.current(identity,size),[]);
 const menuView=useMemo(()=><MenuView menuDirectory={menuDirectory.data} onSelect={stableMenuSelect}/>,[menuDirectory.data,stableMenuSelect]);
 const demoPaid=demoReceipt?.order===order&&demoReceipt.storeId===activeStoreId;
 const pricing=useLiveQuote(order,!demoPaid&&configReady&&config.pricingAvailable,demoOnly?null:activeStore,config.cacheScope);
 const quote=demoPaid?demoReceipt.quote:pricing.quote;
 const {setCloseoutQuote}=workflow;
 const verifiedQuote=pricing.verifiedQuote;
 useLayoutEffect(()=>{
  setCloseoutQuote(verifiedQuote&&verifiedQuote.totalCents!==null?{revision:verifiedQuote.revision,storeId:verifiedQuote.storeId,expiresAt:expiryTime(verifiedQuote.expiresAt),totalCents:verifiedQuote.totalCents}:null);
 },[setCloseoutQuote,verifiedQuote]);
 const update=useCallback((item:Drink,changes:Partial<Drink>,touched?:IngredientPath[])=>{setError('');commit([{type:'update',itemId:item.id,changes,...(touched?.length?{touched}:{})}]);},[setError,commit]);
 const hasItems=order.items.length+(order.menuItems?.length??0)>0;
 const priceKey=checkoutPriceKey(quote);
 const checkoutOpen=hasItems&&!busy&&!pending&&checkout?.order===order&&checkout.storeId===activeStoreId;
 useLayoutEffect(()=>{
  if(checkout&&!checkoutOpen)setCheckout(null);
  if(demoReceipt&&!demoPaid&&!choosingStore)setDemoReceipt(null);
 },[checkout,checkoutOpen,demoReceipt,demoPaid,choosingStore]);
 const openCheckout=useCallback(()=>{
  if(!hasItems||demoPaid||busy||pending)return;
  if(conversation)endConversation();
  setCheckout({order,storeId:activeStoreId});
 },[activeStoreId,hasItems,demoPaid,busy,pending,conversation,endConversation,order]);
 function simulatePayment(){
  if(!checkoutOpen||!checkout||demoPaid||quote.subtotalCents===null||!quote.estimated&&(quote.totalCents===null||!verifiedQuote||expiryTime(verifiedQuote.expiresAt)<=Date.now()))return false;
  const confirmed=workflow.confirmDemoOrder(checkout.order,checkout.storeId);
  if(!confirmed)return false;
  setDemoReceipt({order:confirmed,storeId:checkout.storeId,quote});
  setCheckout(null);
  return true;
 }
 const greeting=busy?'Coming right up.':pending?'One quick question.':listening?'I’m listening.':order.confirmed?'All set.':hasItems?'Anything else?':'Hello.';
 const itemCount=[...order.items,...(order.menuItems??[])].reduce((sum,item)=>sum+item.quantity,0);
 const lastUserIndex=messages.reduce((index,message,current)=>message.role==='user'?current:index,-1);
 const lastRequest=lastUserIndex>=0?messages[lastUserIndex].text:undefined;
 const lastAnswer=messages.slice(lastUserIndex+1).filter(message=>message.role==='assistant').at(-1)?.text;
 const listeningStatus=config.voiceStreaming&&!workflow.streaming?'Listening with browser speech.':'Listening. What can I get you?';
 const voiceState=speaking?'Your barista is speaking…':busy?'Getting that ready…':listening?listeningStatus:conversation?'Just a moment…':voiceSupported?workflow.streaming?'Inworld transcribes via OpenRouter. If streaming is slow to start or rate limited, your browser may transcribe up to five seconds of buffered speech and continue listening. The decision service receives partial text and cart details.':`Your browser transcribes speech. ${config.provider&&config.provider!=='decider'?config.provider:'OpenRouter'} receives order text, including partial phrases, and cart details.`:'Voice isn’t available in this browser. You can type your order.';
 return <div className="page"><main>
  {choosingStore?<StorePicker onConfirm={confirmStore} onCancel={()=>{if(store)confirmStore(store);else setChoosingStore(false);}} cancelLabel={store?'Keep current store':'Keep ordering'} initialError={storeError}/>:<>
   <section className="counter-conversation" aria-label="Order conversation">
    <h1 className="sr-only">{greeting}</h1>
    <Button type="button" className="talk-button" data-listening={listening||undefined} data-active={conversation||undefined} title={conversation?'End conversation':'Talk to barista'} aria-label={conversation?'End conversation':'Talk to barista'} aria-describedby="voice-status" aria-pressed={conversation} disabled={!conversation&&(!voiceSupported||!liveReady||busy)} onClick={()=>conversation?endConversation():startConversation()}><Icon kind={conversation?'stop':'mic'}/></Button>
    {(conversation||busy||!voiceSupported||workflow.streaming)&&<p id="voice-status" className="voice-state" role="status">{voiceState}</p>}
    {debug?<div className="counter-reply" role="log" aria-label="Order messages" aria-live="polite" aria-relevant="additions text">{lastRequest&&<p className="last-request"><span className="sr-only">You said: </span>“{lastRequest}”</p>}{messages.length>1&&lastAnswer&&<p className="barista-answer">{lastAnswer}</p>}</div>:<div className="counter-reply" role="status" aria-label="Barista message">{notice&&!(notice.kind==='question'&&pending)&&<p className="barista-answer">{notice.text}</p>}{!notice&&change&&<span key={change.after.revision} className="sr-only">Order updated.</span>}</div>}
    {debug&&<VoicePreview transcript={interim} preparing={preparing} preview={preview}/>}
    {pending&&<div className="clarification">
     <p role="status">{pending.question}</p>
     {pending.kind==='menu-target'&&<div className="target-choices">
      {order.menuItems?.map((item,index)=>pending.targetIds.includes(item.id)&&
       <Button key={item.id} type="button" disabled={busy||speaking} onClick={()=>workflow.chooseTarget(item.id,pending.revision)}>
        {index+1}. {menuTargetLabel(item)}
       </Button>)}
     </div>}
     <Button type="button" onClick={cancelQuestion}>Cancel question</Button>
    </div>}
    {busy&&<Button className="cancel-request" type="button" onClick={()=>{cancel();setError('Request cancelled. Your cart is unchanged.');}}>Cancel request</Button>}
    {error&&<p className="error" role="alert">{error}</p>}
    {error&&lastRequest&&!lastAnswer&&!text&&!busy&&<Button type="button" onClick={()=>{
     if(conversation)endConversation();
     setText(lastRequest);
     setError('');
     setTyping(true);
     textInput.current?.focus();
    }}>Edit last request</Button>}
    {(!configReady||connectionError)&&<div className="live-connection">{!configReady?<p role="status">Connecting to your barista…</p>:<><p className="error" role="alert">{connectionError}</p><Button type="button" onClick={()=>{cancel();setConfig(current=>({...current,liveAvailable:false}));setConfigReady(false);setError('');setConnectionAttempt(attempt=>attempt+1);}}>Retry connection</Button></>}</div>}
    {typing&&<form id="typed-order" className="typed-order" onSubmit={event=>{event.preventDefault();submit(text);}}><Field className="typed-order-field"><FieldLabel className="sr-only">Tell us your order</FieldLabel><Input ref={textInput} id="order-input" enterKeyHint="send" maxLength={600} value={text} onFocus={()=>{if(conversation)endConversation();}} onValueChange={(value,details)=>{if(value.length>600){details.cancel();return;}if(conversation)endConversation();setText(value);}} placeholder="An iced latte with oat milk…" autoComplete="off"/></Field><Button type="submit" disabled={!text.trim()||!liveReady||busy} aria-label="Send order"><Icon kind="arrow"/></Button></form>}
   </section><div className="counter-order"><OrderPanel debug={debug} storeLabel={store?storeAddress(store):'Default café'} menuDirectory={menuDirectory.data} order={order} quote={quote} pricingStatus={demoPaid?'Price at demo checkout':demoOnly?'Demo prices only':pricing.status} pricingLoading={pricing.loading} onRefreshPrices={demoOnly?undefined:pricing.refresh} change={change} commit={commit} update={update} demoPaid={demoPaid} checkoutDisabled={busy||Boolean(pending)} onCheckout={openCheckout}/></div>
   <div className="counter-tools">
    <div className="counter-alternatives"><Button type="button" aria-expanded={typing} aria-controls="typed-order" onClick={toggleTyping}>{typing?'Hide typing':'Type instead'}</Button><span aria-hidden="true">·</span><Button type="button" ref={menuTrigger} aria-controls="browse-menu" aria-expanded={menuOpen} onClick={openMenu}>Browse menu</Button>{!conversation&&!busy&&<><span aria-hidden="true">·</span><GuidedExamples/></>}</div>
    <details className="counter-details"><summary>Conversation settings & details</summary>
     {config.speechSharing&&voiceSupported&&<SpeechSharing subscribe={workflow.subscribeSamples} active={conversation||busy||listening||speaking} canStart={order.revision===0&&!pending}/>}
     {config.voiceStreaming&&streamingSupported()&&<label className="spoken-replies">
      <Checkbox checked={workflow.preferStreaming} disabled={conversation||busy} onCheckedChange={checked=>workflow.selectStreaming(checked===true)}><CheckboxIndicator/></Checkbox>
      Stream audio to Inworld via OpenRouter when available
     </label>}
     <label className="spoken-replies"><Checkbox checked={replies} onCheckedChange={checked=>setReplies(checked===true)}><CheckboxIndicator/></Checkbox> Spoken replies</label><label className="spoken-replies"><Checkbox checked={demoOnly} onCheckedChange={checked=>setDemoOnly(checked===true)}><CheckboxIndicator/></Checkbox> Use demo prices only</label><label className="spoken-replies"><Checkbox checked={debug} onCheckedChange={checked=>setDebug(checked===true)}><CheckboxIndicator/></Checkbox> Debug mode</label>{debug&&<><div className="conversation-history">{messages.map((message,index)=><p key={index}><strong>{message.role==='assistant'?'barista':'You'}</strong> {message.text}</p>)}</div>{localTiming&&<details className="diagnostics" aria-label="Local voice timing"><summary>Local voice timing</summary><p>Milliseconds from microphone click to the next animation callback.</p><pre>{JSON.stringify(localTiming)}</pre></details>}{metrics&&<details className="diagnostics"><summary>Turn diagnostics</summary><p>{metrics.route??'primary'} · {metrics.totalRequests} requests · {Math.round(metrics.totalMs)} ms · {metrics.costUsd==null?'Cost unavailable':'Reported cost $'+metrics.costUsd.toFixed(6)}</p></details>}<p>Decision engine · {config.provider} · {config.model}</p><p>Menu version {order.catalogVersion}</p></>}<Button type="button" onClick={startNewOrder}>Start new order</Button></details>
   <div className="counter-location"><span>{store?store.name:'Default café'}<span className="location-detail"> · {store?[store.address.city,store.address.region].filter(Boolean).join(', '):'Demo prices'}</span></span><Button type="button" onClick={changeStore}>Change store</Button></div>
   {storeError&&<p className="pricing-note" role="status">{storeError}</p>}
    {!workflow.streaming&&!conversation&&!busy&&voiceSupported&&<p id="voice-status" className="voice-state" role="status">{voiceState}</p>}
   </div>
   {hasItems&&!demoPaid&&<a className="mobile-order-shortcut" href="#order-ticket" aria-label={'View your order, '+itemCount+' '+(itemCount===1?'item':'items')}><span>View order <span className="shortcut-count">{itemCount}</span></span><strong>{quote.subtotalCents===null?'Review':formatMoney(quote.estimated?quote.subtotalCents:quote.totalCents??quote.subtotalCents)}{quote.subtotalCents!==null&&<small>{quote.estimated?'estimated · before tax':'total'}</small>}</strong><Icon kind="arrow"/></a>}
   {checkoutOpen&&<DemoCheckout debug={debug} order={order} store={activeStore} quote={quote} priceKey={priceKey} expiresAt={verifiedQuote?expiryTime(verifiedQuote.expiresAt):null} menuDirectory={menuDirectory.data} onClose={()=>setCheckout(null)} onPayment={simulatePayment}/>}
   {menuOpen&&<MenuSheet onClose={closeMenu}>{menuView}<div className="catalog-note"><p>Product photos show menu items. Demo menu prices; live store quotes when available.</p>{menuDirectory.error instanceof MenuDirectoryVersionError
    ?<p role="status">A newer menu is available. Finish this order before reloading to switch menus.</p>
    :(menuDirectory.isError||catalog.isError)&&<p>Refresh failed. Showing the last good menu.</p>}<Button type="button" disabled={menuDirectory.isFetching||catalog.isFetching} onClick={()=>{void menuDirectory.refetch();void catalog.refetch();}}>Refresh menu</Button></div></MenuSheet>}
  </>}
  <footer><a className="brand" href="/" aria-label="barista home">barista<span className="brand-dot">.</span></a><span>No payment or café order placed.</span></footer>
 </main></div>;
}
