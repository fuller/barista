import {memo,useEffect,useId,useLayoutEffect,useMemo,useRef,useState} from 'react';
import {Button} from '@ui-sdk/react/button';
import {Textarea} from '@ui-sdk/react/textarea';
import type {Command,Drink,IngredientPath,Order,Quote,ItemQuote} from '../contracts';
import type {MenuDirectory,MenuDirectoryProduct} from '../catalog/menu-directory-contracts';
import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {CATALOG} from '../domain/catalog.mjs';
import {activeModifierLabels} from '../application/modifier-feedback.mjs';
import {formatMoney} from '../domain/pricing.mjs';
import {Customizer,Components} from './Customizer';
import {NumberDraft} from './NumberDraft';
import {DrinkVisual} from './DrinkVisual';
import {diffOrder} from './order-diff.mjs';
export type CommittedChange={before:Order;after:Order;diff:ReturnType<typeof diffOrder>};
type Props={debug?:boolean;demoPaid:boolean;checkoutDisabled:boolean;onCheckout:()=>void;storeLabel:string;menuDirectory?:MenuDirectory;order:Order;quote:Quote;pricingStatus:string;pricingLoading:boolean;onRefreshPrices?:()=>void;change:CommittedChange|null;commit:(commands:Command[])=>boolean;update:(item:Drink,changes:Partial<Drink>,touched?:IngredientPath[])=>void};
const displayPrice=(amount:number|null)=>amount===null?'Price unavailable':formatMoney(amount);
type MenuLine=NonNullable<Order['menuItems']>[number];
function modifierSummary(item:MenuLine){
 return item.instructions.length?activeModifierLabels(item).map(label=>label.replace('no Milk foam','no foam').replace(' of Espresso','').replace('2% Milk','2% milk')).join(' · '):'';
}

function MenuOrderRow({debug,item,product,commit,itemQuote}:{debug:boolean;itemQuote?:ItemQuote;item:MenuLine;product?:MenuDirectoryProduct;commit:(commands:Command[])=>boolean}){
 const modifiers=useMemo(()=>modifierSummary(item),[item]);
 const [notes,setNotes]=useState(item.instructions.join('\n'));
 const [notesError,setNotesError]=useState('');
 const [editing,setEditing]=useState(false);
 const notesHelpId=useId(),notesErrorId=useId();
 const savedNotes=item.instructions.join('\n');
 useEffect(()=>{setNotes(savedNotes);setNotesError('');},[savedNotes]);
 const saveNotes=()=>{
  const instructions=notes.split('\n').map(value=>value.trim()).filter(Boolean);
  if(instructions.length>20){setNotesError('Keep up to 20 requests. Your edits are still here.');return;}
  if(instructions.some(value=>value.length>600)){setNotesError('Keep each request within 600 characters. Your edits are still here.');return;}
  if(JSON.stringify(instructions)===JSON.stringify(item.instructions)){setNotesError('');return;}
  if(commit([{type:'update-menu',itemId:item.id,changes:{instructions}}]))setNotesError('');
  else setNotesError('Requests could not be saved. Your edits are still here.');
 };
 return <article className="drink" data-item-id={item.id}>
  <div className="drink-overview"><DrinkVisual item={item} product={product}/><div className="drink-overview-copy"><div className="drink-heading"><h2 data-change-key="name"><span data-change-key="quantity">{item.quantity>1&&item.quantity+' × '}</span><span data-change-key="identity">{item.name}</span></h2><strong data-item-price={item.id}>{displayPrice(itemQuote?.totalCents??null)}</strong></div>
  <p className="drink-summary">{item.size&&<><span data-change-key="size">{item.size}</span> · </>}<span data-change-key="quantity">Qty {item.quantity}</span></p>
  {modifiers&&<p className="drink-edits">{modifiers}</p>}
  </div></div>
  {debug&&item.instructions.length>0&&<p className="request-summary" data-change-key="instructions">{item.instructions.join(' · ')}</p>}
  <details className="menu-item-editor" onToggle={event=>setEditing(event.currentTarget.open)}><summary aria-label={'Edit '+item.name}>Edit item <span aria-hidden="true">+</span></summary><div className="custom-fields">
   {(product?.sizes.length??0)>1&&<label data-change-key="size">Size<select aria-label={item.name+' size'} value={item.size??''} onChange={event=>commit([{type:'update-menu',itemId:item.id,changes:{size:event.target.value||null}}])}><option value="">Default size</option>{product?.sizes.map(option=><option key={option.sizeCode} value={option.sizeCode}>{option.sizeCode}</option>)}</select></label>}
   <div className="number-field" data-change-key="quantity">Quantity<NumberDraft label={item.name+' quantity'} value={item.quantity} revision={item} min={1} max={100} steppers onCommit={quantity=>commit([{type:'update-menu',itemId:item.id,changes:{quantity}}])}/></div>
   {!debug&&editing&&item.instructions.length>0&&<div className="saved-requests"><strong>Your requests</strong><ul>{item.instructions.map((request,index)=><li key={index}><span>{request}</span>
    <Button type="button" aria-label={'Remove request '+(index+1)} onClick={()=>commit([{
     type:'update-menu',itemId:item.id,changes:{instructions:item.instructions.filter((_,position)=>position!==index)}
    }])}>Remove</Button>
   </li>)}</ul></div>}
   {debug&&<><label data-change-key="instructions">Request history<Textarea aria-label={item.name+' instructions'} aria-describedby={notesHelpId+(notesError?' '+notesErrorId:'')} aria-invalid={Boolean(notesError)} value={notes} maxLength={2400} onValueChange={value=>{setNotes(value);setNotesError('');}} onBlur={saveNotes}/></label>
   <p className="pricing-note" id={notesHelpId}>One request per line, up to 20. Saved when you leave the field.</p></>}
  </div></details>
  {notesError&&<p className="request-error" id={notesErrorId} role="alert">{notesError}</p>}
  <div className="item-actions"><Button onClick={()=>commit([{type:'duplicate',itemId:item.id}])}>Duplicate</Button><Button onClick={()=>commit([{type:'remove',itemId:item.id}])}>Remove</Button></div>
 </article>;

}
export const OrderPanel=memo(function OrderPanel({debug=false,storeLabel,menuDirectory,order,quote,pricingStatus,pricingLoading,onRefreshPrices,change,commit,update,demoPaid,checkoutDisabled,onCheckout}:Props){
 const panel=useRef<HTMLElement>(null);
 const keyboardInput=useRef(false);
 const receipt=useRef<HTMLParagraphElement>(null);
 useLayoutEffect(()=>{
  if(demoPaid)receipt.current?.focus();
 },[demoPaid]);
 useEffect(()=>{
  document.documentElement.dataset.inputModality='pointer';
  const keyboard=()=>{keyboardInput.current=true;document.documentElement.dataset.inputModality='keyboard';};
  const pointer=()=>{keyboardInput.current=false;document.documentElement.dataset.inputModality='pointer';};
  document.addEventListener('keydown',keyboard,true);
  document.addEventListener('pointerdown',pointer,true);
  return()=>{document.removeEventListener('keydown',keyboard,true);document.removeEventListener('pointerdown',pointer,true);};
 },[]);
 const [removed,setRemoved]=useState<Array<Drink|MenuLine>>([]);
 useEffect(()=>{
  const root=panel.current;if(!root||!change)return;
  const animations:Animation[]=[];
  if(keyboardInput.current||window.matchMedia('(prefers-reduced-motion: reduce)').matches){setRemoved([]);return;}
  const animate=(node:Element|null)=>{if(node&&node.getClientRects().length>0)animations.push(node.animate([{opacity:.55,transform:'translateY(3px)'},{opacity:1,transform:'translateY(0)'}],{duration:180,easing:'cubic-bezier(0.23, 1, 0.32, 1)'}));};
  for(const item of change.diff.updated){const card=root.querySelector('[data-item-id="'+item.id+'"]');for(const key of [...item.fields,...item.ingredients])card?.querySelectorAll('[data-change-key="'+key+'"]').forEach(animate);}
  setRemoved([...change.before.items,...(change.before.menuItems??[])].filter(item=>change.diff.removed.includes(item.id)));
  const timer=setTimeout(()=>setRemoved([]),180);return()=>{clearTimeout(timer);animations.forEach(animation=>animation.cancel());};
 },[change]);
 const menuItems=order.menuItems??[],hasItems=order.items.length+menuItems.length>0,count=[...order.items,...menuItems].reduce((n,item)=>n+item.quantity,0);
 const quotesById=useMemo(()=>new Map(quote.items.map(line=>[line.itemId,line])),[quote]);
 const productsByIdentity=useMemo(()=>new Map((menuDirectory?.products??directory.products).map(product=>[product.identity,product])),[menuDirectory]);
 const countLabel=menuItems.length?(count===1?'item':'items'):(count===1?'drink':'drinks');
 return <aside id="your-order" tabIndex={-1} ref={panel} className="cart panel" data-served={demoPaid||undefined} data-empty={!hasItems} aria-label="Your order" data-commit-revision={change?.after.revision}><div className="panel-top"><span className="eyebrow" aria-live="polite">{demoPaid?'Served':hasItems?'At the bar':'Your order'}</span><span className="count">{count} {countLabel}</span></div>{!hasItems?<div className="empty"><div className="empty-order-mark" aria-hidden="true">＋</div><h2>Your next favorite, coming up.</h2><p>Tell me your order. We’ll make it yours.</p></div>:<div className="items" role="region" aria-label="Serving counter">{order.items.map(item=>{
 const product=CATALOG.find((p:{id:string})=>p.id===item.productId),itemQuote=quotesById.get(item.id);
 return <article className="drink" key={item.id} data-item-id={item.id}><div className="drink-overview"><DrinkVisual item={item}/><div className="drink-overview-copy"><div className="drink-heading"><h2 data-change-key="productId"><span data-change-key="quantity">{item.quantity>1&&item.quantity+' × '}</span>{product?.name||item.productId}</h2>{itemQuote&&<strong data-item-price={item.id}>{displayPrice(itemQuote.totalCents)}</strong>}</div><p className="drink-summary"><span data-change-key="size">{item.size}</span> · <span data-change-key="temperature">{item.temperature}</span> · <span data-change-key="milk">{item.milk.replaceAll('_',' ')}</span></p></div></div><Components item={item} catalogVersion={order.catalogVersion}/><details><summary>Customize <span>+</span></summary><Customizer item={item} catalogVersion={order.catalogVersion} onChange={(changes,touched)=>update(item,changes,touched)}/></details>{itemQuote&&<details className="price-details"><summary>Price details · per drink</summary>{itemQuote.lines.map((line,index)=><div className="price-line" key={index}><span>{line.label}</span><span>{formatMoney(line.amountCents)}</span></div>)}<div className="price-line"><span>{item.quantity} × {displayPrice(itemQuote.unitCents)}</span><span>{displayPrice(itemQuote.totalCents)}</span></div></details>}<div className="item-actions"><Button onClick={()=>commit([{type:'duplicate',itemId:item.id}])}>Duplicate</Button><Button onClick={()=>commit([{type:'remove',itemId:item.id}])}>Remove</Button></div></article>;
 })}{menuItems.map(item=><MenuOrderRow debug={debug} key={item.id} item={item} itemQuote={quotesById.get(item.id)} product={productsByIdentity.get(item.identity)} commit={commit}/>)}</div>}{removed.map(item=><div key={'removed:'+item.id} className="removed-drink" aria-hidden="true">Item removed</div>)}<div className="cart-bottom" id="order-ticket" tabIndex={-1} hidden={!hasItems}>
  {hasItems&&<section className="order-ticket" aria-label="Order ticket">
   <div className="ticket-heading"><span className="eyebrow">{demoPaid?'Demo receipt':'Order ticket'}</span><span>{count} {countLabel}</span></div>
   {[...order.items,...menuItems].map(item=>{
    const product='identity' in item?productsByIdentity.get(item.identity):null;
    const name='name' in item?item.name:CATALOG.find((entry:{id:string})=>entry.id===item.productId)?.name??item.productId;
    const detail='identity' in item?modifierSummary(item):item.temperature;
    return <div className="ticket-line" key={item.id}>
     <span className="ticket-count">{item.quantity}×</span>
     <div><strong>{name}</strong><small>{[item.size??product?.defaultSize?.displayName,detail].filter(Boolean).join(' · ')}</small></div>
     <strong>{displayPrice(quotesById.get(item.id)?.totalCents??null)}</strong>
    </div>;
   })}
  </section>}
  {quote.estimated&&<p className="demo-price-badge">Demo estimate</p>}<div className="subtotal"><span>{quote.estimated?'Estimated subtotal':'Subtotal'}</span><strong data-subtotal>{displayPrice(quote.subtotalCents)}</strong></div><p className="tax">{quote.estimated?'Tax not included':'Tax '+displayPrice(quote.taxCents)}</p>{!quote.estimated&&<div className="subtotal"><span>Total</span><strong>{displayPrice(quote.totalCents)}</strong></div>}<p className="pricing-note" role="status">{pricingStatus}</p>{!demoPaid&&onRefreshPrices&&<Button type="button" disabled={pricingLoading} onClick={onRefreshPrices}>Refresh prices</Button>}{quote.subtotalCents===null&&<p className="pricing-note">Prices unavailable for {quote.unpricedItemCount} {quote.unpricedItemCount===1?'item':'items'}. Full total cannot be calculated.{order.items.length>0&&<> Priced items subtotal: {formatMoney(quote.pricedSubtotalCents??0)}.</>}</p>}<Button className="confirm" disabled={!hasItems||demoPaid||checkoutDisabled} onClick={onCheckout}>{demoPaid?'Simulated payment complete':'Review order'}<span aria-hidden="true">↗</span></Button>{demoPaid&&<p ref={receipt} className="receipt" role="status" tabIndex={-1}>Simulated receipt only. No payment taken or café order placed.</p>}<div className="order-actions"><Button disabled={!order.history.length} onClick={()=>commit([{type:'undo'}])}>Undo</Button><Button disabled={!hasItems} onClick={()=>commit([{type:'clear'}])}>Clear order</Button></div><p className="pricing-note">{quote.estimated?quote.provenance:'Live store prices · '+storeLabel}</p></div>{!hasItems&&order.history.length>0&&<div className="order-actions empty-undo"><Button onClick={()=>commit([{type:'undo'}])}>Undo</Button></div>}</aside>;
});
