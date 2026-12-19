import {validateOrder} from '../domain/order.mjs';
import {effectiveMenuSize,unverifiedMenuInstructions} from '../domain/menu-order-instructions.mjs';
import {validateMenuDirectory} from '../catalog/menu-directory.mjs';
import {validateCatalogSnapshot} from '../catalog/validate-snapshot.mjs';

const same=(a,b)=>a===b||Array.isArray(a)&&Array.isArray(b)&&a.length===b.length&&a.every((v,i)=>same(v,b[i]))||a!==null&&b!==null&&typeof a==='object'&&typeof b==='object'&&!Array.isArray(a)&&!Array.isArray(b)&&Object.keys(a).length===Object.keys(b).length&&Object.keys(a).every(k=>Object.hasOwn(b,k)&&same(a[k],b[k]));
const validSku=value=>typeof value==='string'&&/^\d{1,16}$/.test(value);
function configured(item,sku){return {itemId:item.id,sku,quantity:item.quantity,modifiers:[]};}

export async function resolveOrderQuote(order,{directory,catalog,resolveProduct,signal}={}){
 signal?.throwIfAborted();
 validateOrder(order);validateMenuDirectory(directory);validateCatalogSnapshot(catalog);
 const lines=[...order.items,...(order.menuItems??[])];
 if(lines.length>50||lines.reduce((total,item)=>total+item.quantity,0)>100)return {items:[],unpriced:lines.map(item=>({itemId:item.id,reason:'pricing_limit_exceeded'}))};
 const items=[],unpriced=[];
 const unavailable=(item,reason)=>unpriced.push({itemId:item.id,reason});
 for(const item of order.items){
  signal?.throwIfAborted();
  const product=catalog.products.find(p=>p.productId===item.productId&&p.temperature===item.temperature);
  const size=product?.sizes.find(s=>s.size===item.size);
  if(order.catalogVersion!==catalog.version||!size||!validSku(size.sku)){unavailable(item,'catalog_unavailable');continue;}
  const defaults=size.recipe.defaults;
  if(Object.entries(defaults).some(([key,value])=>!['quantity'].includes(key)&&!same(item[key],value))){unavailable(item,'unsupported_configuration');continue;}
  items.push(configured(item,size.sku));
 }
 const menu=order.menuItems??[],results=new Array(menu.length),details=new Map();let next=0;
 const findProduct=identity=>directory.products.find(product=>product.identity===identity);
 const resolveMenuLine=async item=>{
  signal?.throwIfAborted();
  const missing=reason=>({unpriced:{itemId:item.id,reason}});
  const product=findProduct(item.identity);
  if(!product||item.size!==null&&!product.sizes.some(s=>s.sizeCode===item.size))return missing('product_unavailable');
  if(unverifiedMenuInstructions(item,product).length)return missing('unsupported_instructions');
  const effectiveSize=effectiveMenuSize(item,product);
  if(effectiveSize===null||effectiveSize===product.defaultSize?.displayName)return validSku(product.defaultSize?.sku)?{item:configured(item,product.defaultSize.sku)}:missing('size_unavailable');
  try{
   if(!details.has(product.identity))details.set(product.identity,Promise.resolve().then(()=>{signal?.throwIfAborted();return resolveProduct(product.identity,{signal});}));
   const raw=await details.get(product.identity);
   signal?.throwIfAborted();
   const matches=raw?.products?.filter(p=>String(p.productNumber)===product.productNumber&&p.formCode===product.formCode);
   const sizes=matches?.length===1?matches[0].sizes?.filter(s=>s.sizeCode===effectiveSize):[];
   if(sizes?.length!==1||!validSku(sizes[0].sku))return missing('size_unavailable');
   return {item:configured(item,sizes[0].sku)};
  }catch(error){signal?.throwIfAborted();if(error?.name==='AbortError')throw error;return missing('product_unavailable');}
 };
 await Promise.all(Array.from({length:Math.min(4,menu.length)},async()=>{
  for(;;){signal?.throwIfAborted();const index=next++;if(index>=menu.length)return;results[index]=await resolveMenuLine(menu[index]);}
 }));
 for(const result of results){if(result.item)items.push(result.item);else unpriced.push(result.unpriced);}
 return {items,unpriced};
}
