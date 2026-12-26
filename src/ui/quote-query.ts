import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import type {Order,Quote,ItemQuote} from '../contracts';
import type {Store} from './StorePicker';
import {quoteKey,quoteRefreshInterval,requestQuote,partialQuoteStatus,QuoteRateLimitError} from './quote-cache.mjs';
import {quoteDemoOrder} from '../domain/demo-pricing.mjs';
import {createLocalQuoteCache,materializeQuoteRecord} from './quote-local-cache.mjs';
export type LiveQuote=Quote&{revision:number;source:'starbucks';storeId:string;storeNumber:string;expiresAt:number|string;cacheScope?:string;unavailable?:Array<{itemId:string;reason:string}>};
type QuoteRecord=NonNullable<ReturnType<ReturnType<typeof createLocalQuoteCache>['set']>>;
export function useLiveQuote(order:Order,available:boolean,store:Store|null,cacheScope:string|null=null){
 const client=useQueryClient(),cache=useMemo(()=>createLocalQuoteCache(),[]),refreshFor=useRef<string|null>(null);
 const [effectiveScope,setEffectiveScope]=useState(cacheScope);
 useEffect(()=>setEffectiveScope(cacheScope),[cacheScope]);
 const key=quoteKey(order,store,effectiveScope),identity=JSON.stringify(key);
 const cached=useMemo(()=>cache.get(order,store,effectiveScope),[cache,identity]);
 useEffect(()=>()=>{void client.cancelQueries({queryKey:JSON.parse(identity),exact:true});if(refreshFor.current===identity)refreshFor.current=null;},[client,identity]);
 const enabled=available&&Boolean(store),hasItems=order.items.length+(order.menuItems?.length??0)>0;
 const [cooldown,setCooldown]=useState<{until:number;manualOnly:string|null}|null>(null);
 const paused=cooldown!==null&&cooldown.until>0,manualOnly=cooldown?.manualOnly===identity;
 useEffect(()=>{
  if(!cooldown?.until)return;
  const timer=window.setTimeout(()=>setCooldown({...cooldown,until:0}),Math.max(0,cooldown.until-Date.now()));
  return ()=>window.clearTimeout(timer);
 },[cooldown]);
 const query=useQuery<QuoteRecord,Error>({
  queryKey:key,
  queryFn:async({signal})=>{
   const refresh=refreshFor.current===identity;if(refresh)refreshFor.current=null;
   const recovery=cooldown?.manualOnly===null&&!refresh;
   if(cooldown)setCooldown(null);
   const quote=await requestQuote(order,store,signal,{cacheScope:effectiveScope,refresh}).catch(error=>{
    if(!signal.aborted&&error instanceof QuoteRateLimitError){
     setCooldown({until:error.retryAt,manualOnly:recovery?identity:null});
    }
    throw error;
   });
   const nextScope=quote.cacheScope||effectiveScope;
   if(nextScope!==effectiveScope)cache.clearScope(effectiveScope);
   const record=cache.set(order,quote,store,nextScope);if(!record)throw new Error('Live pricing unavailable');
   if(nextScope!==effectiveScope)setEffectiveScope(nextScope);return record;
  },
  initialData:cached??undefined,
  initialDataUpdatedAt:cached?.receivedAt,
  enabled:enabled&&hasItems&&!paused&&!manualOnly,retry:false,retryOnMount:false,
  staleTime:query=>query.state.data&&!(query.state.error instanceof QuoteRateLimitError)?Math.max(0,query.state.data.expiresAt-query.state.dataUpdatedAt):0,
  refetchOnWindowFocus:false,refetchOnReconnect:false,
  refetchInterval:query=>quoteRefreshInterval(query.state),
 });
 const expiresAt=query.data?.expiresAt;
 const [expiredAt,setExpiredAt]=useState<number|null>(null);
 useEffect(()=>{
  if(!enabled||expiresAt===undefined)return;
  const timer=window.setTimeout(()=>setExpiredAt(expiresAt),Math.max(0,expiresAt-Date.now()));
  return ()=>window.clearTimeout(timer);
 },[enabled,identity,expiresAt]);
 const fresh=expiresAt!==undefined&&expiresAt!==expiredAt&&expiresAt>Date.now();
 const current=useMemo(()=>enabled&&fresh?materializeQuoteRecord(order,query.data,store,effectiveScope):null,[enabled,order,query.data,store,effectiveScope,query.isFetching,fresh]);
 const verified=current&&current.subtotalCents!==null&&current.taxCents!==null&&current.totalCents!==null&&current.items.every((item:ItemQuote)=>item.unitCents!==null&&item.totalCents!==null)?current:null;
 const partial=current&&!verified;
 const demo=useMemo(()=>quoteDemoOrder(order),[order]);
 const refresh=useCallback(()=>{if(enabled&&hasItems&&!paused){cache.delete(order,store,effectiveScope);refreshFor.current=identity;void query.refetch();}},[enabled,hasItems,paused,cache,order,store,effectiveScope,identity,query.refetch]);
 let status='Demo prices';
 if(verified)status=query.isFetching?'Checking live prices…':`Live prices · ${store?.name}`;
 else if(enabled&&hasItems){
  if(paused)status='Demo prices · live pricing unavailable until '+new Date(cooldown.until).toLocaleTimeString()+'.';
  else if(manualOnly)status='Demo prices · live pricing unavailable. Refresh prices to try again.';
  else if(query.isError)status=query.error?.message==='Choose your store again to refresh live prices.'?'Demo prices · '+query.error.message:'Demo prices · live pricing unavailable';
  else if(query.isFetching)status='Demo prices · live quote pending';
  else if(partial)status=partialQuoteStatus(order,current);
 }
 return {
  quote:(verified??demo) as Quote,verifiedQuote:verified as LiveQuote|null,loading:enabled&&(query.isFetching||paused),
  refresh,status,
 };
}
