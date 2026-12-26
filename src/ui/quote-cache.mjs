import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {getCatalogService} from '../catalog/service.mjs';
import {effectiveMenuSize,unverifiedMenuInstructions} from '../domain/menu-order-instructions.mjs';

export const pricingAvailable=config=>config?.pricing?.available===true;
export function expiryTime(value){return typeof value==='number'?value:Date.parse(value);}
const canonical=value=>Array.isArray(value)?value.map(canonical):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,canonical(value[key])])):value;
const products=new Map(directory.products.map(product=>[product.identity,product]));
const findProduct=identity=>products.get(identity);

export function quoteConfiguration(order){
 const items=order.items.map(({id,...configuration})=>configuration);
 const menuItems=(order.menuItems??[]).map(item=>{
  const product=findProduct(item.identity);
  return {identity:item.identity,size:effectiveMenuSize(item,product),quantity:item.quantity,
   unverifiedInstructions:unverifiedMenuInstructions(item,product)};
 });
 return JSON.stringify(canonical({catalogVersion:order.catalogVersion??null,items,menuItems}));
}

export function quoteKey(order,store,cacheScope=null){return ['live-quote-v2',cacheScope,store?.storeId??null,store?.sourceStoreNumber??null,store?.selectionToken??null,quoteConfiguration(order)];}
export function unknownQuote(order){const items=[...order.items,...(order.menuItems??[])];return {currency:'USD',items:items.map(item=>({itemId:item.id,quantity:item.quantity,unitCents:null,totalCents:null,lines:[]})),subtotalCents:null,taxCents:null,totalCents:null,pricedSubtotalCents:0,unpricedItemCount:items.reduce((sum,item)=>sum+item.quantity,0),estimated:false,taxLabel:'Tax unavailable',provenance:'Live pricing unavailable'};}
const money=value=>Number.isSafeInteger(value)&&value>=0;
export function quoteRefreshInterval(state,now=Date.now()){if(state.status==='error'||!state.data?.expiresAt)return false;return Math.max(1000,expiryTime(state.data.expiresAt)-now);}
const quoteReasons = new Map([
 ['unsupported_instructions','has a request that could not be verified'],
 ['unsupported_configuration','has changes that could not be verified'],
 ['catalog_unavailable','has no matching catalog price'],
 ['product_unavailable','has no matching store item'],
 ['size_unavailable','has no store price in the selected size'],
]);
export function partialQuoteStatus(order,quote){
 const blocked=new Set(quote.items.filter(line=>line.totalCents===null).map(line=>line.itemId));
 const reasons=new Map((quote.unavailable??[]).map(({itemId,reason})=>[itemId,reason]));
 if(blocked.size&&[...blocked].every(id=>reasons.get(id)==='pricing_limit_exceeded'))return 'Demo prices · this order exceeds the live pricing limit';
 const catalog=order.items.length?getCatalogService(order.catalogVersion):null;
 const explanations=[...order.items,...(order.menuItems??[])].flatMap((item,index)=>{
  if(!blocked.has(item.id))return [];
  const name=item.name??catalog?.getProduct(item.productId,item.temperature)?.name??item.productId;
  const reason=quoteReasons.get(reasons.get(item.id))??'has no verified store price';
  return [`Item ${index+1} (${name}) ${reason}.`];
 });
 return explanations.length?`Demo prices · ${explanations.join(' ')}`:'Demo prices · some prices could not be verified';
}
export function acceptQuote(order,value,store,now=Date.now()){
 const items=[...order.items,...(order.menuItems??[])];
 if(!store||!value||value.storeId!==store.storeId||value.revision!==order.revision||value.source!=='starbucks'||value.storeNumber!==store.sourceStoreNumber||!(expiryTime(value.expiresAt)>now)||!Array.isArray(value.items))return null;
 const ids=new Set();
 for(const line of value.items){const item=items.find(item=>item.id===line.itemId);if(!item||ids.has(line.itemId)||line.quantity!==item.quantity||!Array.isArray(line.lines)||![line.unitCents,line.totalCents].every(amount=>amount===null||(Number.isSafeInteger(amount)&&amount>=0)))return null;if((line.unitCents===null)!==(line.totalCents===null))return null;if(line.lines.some(part=>typeof part.label!=='string'||!Number.isSafeInteger(part.amountCents)))return null;if(line.unitCents!==null&&(line.totalCents!==line.unitCents*line.quantity||line.lines.reduce((sum,part)=>sum+part.amountCents,0)!==line.unitCents))return null;ids.add(line.itemId);}
 const resolved=items.map(item=>value.items.find(line=>line.itemId===item.id)??{itemId:item.id,quantity:item.quantity,unitCents:null,totalCents:null,lines:[]});
 const missing=resolved.filter(line=>line.totalCents===null).reduce((sum,line)=>sum+line.quantity,0);
 const suppliedMissing=value.items.some(line=>line.totalCents===null);
 if(!suppliedMissing){const subtotal=value.items.reduce((sum,line)=>sum+line.totalCents,0);if(!money(subtotal)||value.subtotalCents!==subtotal||!money(value.taxCents)||!money(value.totalCents)||value.totalCents!==subtotal+value.taxCents)return null;}
 else if(value.subtotalCents!==null||value.taxCents!==null||value.totalCents!==null)return null;
 return {...value,items:resolved,unpricedItemCount:missing,pricedSubtotalCents:resolved.reduce((sum,line)=>sum+(line.totalCents??0),0),...(missing?{subtotalCents:null,taxCents:null,totalCents:null}:{})};
}

export class QuoteRateLimitError extends Error{
 constructor(retryAfter,now=Date.now()){
  super('Live pricing unavailable');
  const raw=retryAfter?.trim()??'';
  const delay=/^\d+$/.test(raw)?Number(raw)*1000:raw.endsWith(' GMT')?Date.parse(raw)-now:NaN;
  this.retryAt=now+(Number.isNaN(delay)?60000:Math.min(3600000,Math.max(1000,delay)));
 }
}

export async function requestQuote(order,store,signal,options={}){
 const {cacheScope=null,refresh=false}=options;
 signal?.throwIfAborted();
 if(!store)throw new Error('Choose a store first.');
 const {catalogVersion,revision,items,menuItems,confirmed,nextId}=order;
 const currentOrder={catalogVersion,revision,items,menuItems,confirmed,nextId,history:[]};
 const response=await fetch('/api/quote',{
  method:'POST',headers:{'Content-Type':'application/json',...(refresh?{'X-Price-Refresh':'1'}:{})},
  body:JSON.stringify({order:currentOrder,storeId:store.storeId,selectionToken:store.selectionToken}),signal,
 });
 if(!response.ok){
  if(response.status===429){
   void response.body?.cancel().catch(()=>{});
   throw new QuoteRateLimitError(response.headers.get('Retry-After'));
  }
  let failure=null;
  try{failure=await response.json();}catch{}
  throw new Error(failure?.code==='store_selection_required'?'Choose your store again to refresh live prices.':'Live pricing unavailable');
 }
 const value=await response.json();
 signal?.throwIfAborted();
 if(cacheScope&&(typeof value?.cacheScope!=='string'||!value.cacheScope||value.cacheScope.length>256))throw new Error('Live pricing unavailable');
 const quote=acceptQuote(order,value,store);
 if(!quote)throw new Error('Live pricing unavailable');
 return quote;
}
