import {useState} from 'react';
import {Button} from '@ui-sdk/react/button';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle} from '@ui-sdk/react/dialog';
import type {Order,Quote} from '../contracts';
import type {MenuDirectory} from '../catalog/menu-directory-contracts';
import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {CATALOG} from '../domain/catalog.mjs';
import {formatMoney} from '../domain/pricing.mjs';
import {activeModifierLabels} from '../application/modifier-feedback.mjs';
import {Components} from './Customizer';
import {storeAddress,type Store} from './StorePicker';
import './demo-checkout.css';

type Props={
 debug?:boolean;
 order:Order;
 store:Store|null;
 quote:Quote;
 priceKey:string;
 expiresAt:number|null;
 menuDirectory?:MenuDirectory;
 onClose:()=>void;
 onPayment:()=>boolean;
};

export function DemoCheckout({debug=false,order,store,quote,priceKey,expiresAt,menuDirectory,onClose,onPayment}:Props){
 const [reviewedPriceKey,setReviewedPriceKey]=useState(priceKey);
 const priceChanged=reviewedPriceKey!==priceKey;
 const [error,setError]=useState<{quote:Quote;message:string}|null>(null);
 const price=quote.estimated?quote.subtotalCents:quote.totalCents;
 const count=[...order.items,...(order.menuItems??[])].reduce((sum,item)=>sum+item.quantity,0);
 function pay(){
  if(price===null||!count)return;
  if(expiresAt!==null&&expiresAt<=Date.now()){
   setError({quote,message:'This store price expired. Wait for the updated price and review it before trying again.'});
   return;
  }
  if(priceChanged){
   setReviewedPriceKey(priceKey);
   return;
  }
  if(!onPayment())setError({quote,message:'Your order changed. Go back and review it again.'});
 }
 return <Dialog defaultOpen closeOnOutsidePress={false} onOpenChangeComplete={open=>{if(!open)onClose();}}>
 <DialogContent className="demo-checkout" initialFocus='[data-slot="dialog-close"]'>
  <div className="demo-checkout-heading">
   <span className="eyebrow">DEMO CHECKOUT</span>
   <DialogTitle>Review demo checkout</DialogTitle>
   <DialogDescription>No charge. No order will be sent to the café.</DialogDescription>
  </div>
  <p className="demo-checkout-store"><strong>{store?.name??'Default café'}</strong><span>{store?storeAddress(store):'Demo prices · local store optional'}</span></p>
  <h3>{count} {count===1?'item':'items'}</h3>
  <ul className="demo-checkout-items">
   {order.items.map(item=><li key={item.id}>
    <p><strong>{CATALOG.find((product:{id:string})=>product.id===item.productId)?.name??item.productId}</strong><span>Qty {item.quantity}</span></p>
    <p><span>{item.size}</span><span>{item.temperature}</span></p>
    <Components item={item} catalogVersion={order.catalogVersion}/>
   </li>)}
   {(order.menuItems??[]).map(item=>{
    const product=(menuDirectory?.products??directory.products).find(product=>product.identity===item.identity);
    const size=item.size??product?.defaultSize?.displayName;
    return <li key={item.id}>
     <p><strong>{item.name}</strong><span>Qty {item.quantity}</span></p>
     {size&&<p>{size}</p>}
     {activeModifierLabels(item).map((label:string,index:number)=><p key={index}>{label}</p>)}
     {item.instructions.length>0&&(debug?<ul className="demo-checkout-requests">{item.instructions.map((instruction,index)=><li key={index}>{instruction}</li>)}</ul>:<details><summary>Custom requests</summary><ul className="demo-checkout-requests">{item.instructions.map((instruction,index)=><li key={index}>{instruction}</li>)}</ul></details>)}
    </li>;
   })}
  </ul>
  <div className="demo-checkout-pricing" aria-live="polite">
   {quote.estimated
    ? <><p><strong>Estimated subtotal before tax</strong><b>{price===null?'Unavailable':formatMoney(price)}</b></p><p className="pricing-note">Tax and final total are unavailable. {quote.provenance}</p></>
    : <><p>Live store prices</p><p><span>Subtotal</span><span>{formatMoney(quote.subtotalCents!)}</span></p><p><span>Tax</span><span>{formatMoney(quote.taxCents!)}</span></p><p><strong>Verified total</strong><b>{formatMoney(price!)}</b></p></>}
   {priceChanged&&<p role="status">The price changed. Review the updated amount.</p>}
   {price===null&&<p role="status">A price is required to simulate payment. Go back to edit your order.</p>}
   {error?.quote===quote&&<p role="alert">{error.message}</p>}
  </div>
  <div className="demo-checkout-actions">
   <DialogClose>Back to order</DialogClose>
   <Button className="confirm" data-agent-confirm={priceChanged?undefined:'Simulates checkout. No payment is taken.'} onClick={pay} disabled={!count||price===null||error?.quote===quote}>{priceChanged?'Review updated price':'Simulate payment'}</Button>
  </div>
 </DialogContent>
 </Dialog>;
}
