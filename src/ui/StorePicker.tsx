import {useEffect,useRef,useState} from 'react';
import {Button} from '@ui-sdk/react/button';
import {Field,FieldLabel} from '@ui-sdk/react/field';
import {Input} from '@ui-sdk/react/input';
import {Radio,RadioGroup,RadioIndicator} from '@ui-sdk/react/radio';
export type Store={storeId:string;source:'starbucks';sourceStoreNumber:string;name:string;address:{lines:string[];city:string;region:string;postalCode:string;countryCode:string};coordinates:{latitude:number;longitude:number};selectionToken:string};
type StoreQuery=string|{latitude:number;longitude:number};
export const defaultStoreZip='11201';
export async function searchStores(query:URLSearchParams|StoreQuery,signal:AbortSignal):Promise<Store[]>{
 const response=query instanceof URLSearchParams?await fetch('/api/stores?'+query,{signal}):await fetch('/api/stores',{
  method:'POST',mode:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({query}),signal,
 });
 if(!response.ok)throw new Error('Store search is unavailable. Try again.');
 const data=await response.json();
 if(!Array.isArray(data.stores))throw new Error('Store search is unavailable. Try again.');
 return data.stores;
}
export function storeAddress(store:Store){const lines=store.address.lines.filter(Boolean);return (lines.length?lines:[[store.address.city,store.address.region,store.address.postalCode].filter(Boolean).join(', ')]).join(' · ');}
export function StorePicker({onConfirm,onCancel,cancelLabel='Keep current store',initialError=''}:{onConfirm:(store:Store)=>void;onCancel?:()=>void;cancelLabel?:string;initialError?:string}){
 const [query,setQuery]=useState(defaultStoreZip),[stores,setStores]=useState<Store[]>([]),[selected,setSelected]=useState<string|null>(null),[phase,setPhase]=useState<'idle'|'locating'|'searching'>('idle'),[searched,setSearched]=useState(false),[error,setError]=useState(initialError);
 const controller=useRef<AbortController|null>(null),heading=useRef<HTMLHeadingElement>(null);
 useEffect(()=>{heading.current?.focus();return()=>controller.current?.abort();},[]);
 function beginSearch(phase:'locating'|'searching'){
  controller.current?.abort();const current=new AbortController();controller.current=current;
  setPhase(phase);setError('');setStores([]);setSelected(null);setSearched(false);return current;
 }
 async function search(request:StoreQuery=query.trim(),current=beginSearch('searching')){
  if(current.signal.aborted)return;setPhase('searching');
  try{
   const results=await searchStores(request,current.signal);
   if(current.signal.aborted)return;setStores(results);setSearched(true);
  }catch(reason){if(!current.signal.aborted)setError(reason instanceof Error?reason.message:'Store search is unavailable. Try again.');}
  finally{if(!current.signal.aborted)setPhase('idle');}
 }
 function useLocation(){
  const current=beginSearch('locating');
  const fail=(message:string)=>{if(!current.signal.aborted){setError(message+' Enter a ZIP code or city instead.');setPhase('idle');}};
  if(!navigator.geolocation){fail('Location is unavailable in this browser.');return;}
  try{
   navigator.geolocation.getCurrentPosition(position=>{
    if(current.signal.aborted)return;
    const latitude=Number(position.coords.latitude.toFixed(4)),longitude=Number(position.coords.longitude.toFixed(4));
    void search({latitude,longitude},current);
   },reason=>fail(reason.code===1?'Location permission was denied.':reason.code===3?'Location request timed out.':'Could not find your location.'),{enableHighAccuracy:false,timeout:10000,maximumAge:60000});
  }catch{fail('Could not find your location.');}
 }
 const choice=stores.find(store=>store.storeId===selected);
 return (
  <section className="store-picker panel" aria-labelledby="store-picker-title">
   <h1 id="store-picker-title" ref={heading} tabIndex={-1}>Choose your store</h1>
   <p>Find a café for live prices. Your cart stays with you when you change stores.</p>
   <p>Store search shares your ZIP code, city, or location with Starbucks.</p>
   <Field render={<form onSubmit={event=>{event.preventDefault();if(query.trim())void search();}}/>}>
    <FieldLabel render={<label htmlFor="store-search"/>}>ZIP code or city</FieldLabel>
    <div className="store-search">
     <Input render={<input id="store-search"/>} value={query} maxLength={120} onValueChange={(value,details)=>{if(value.length>120){details.cancel();return;}setQuery(value);}} autoComplete="postal-code"/>
     <Button type="submit" disabled={!query.trim()}>Search stores</Button>
    </div>
   </Field>
   <div className="location-search">
    <Button className="use-location" disabled={phase==='locating'} onClick={useLocation}>Use my location</Button>
    <span>Find nearby cafés with browser permission.</span>
   </div>
   {phase!=='idle'&&<p role="status">{phase==='locating'?'Finding your location…':'Finding stores…'}</p>}
   {error&&<p role="alert" className="error">{error}</p>}
   {searched&&<p role="status">{stores.length?`${stores.length} stores found`:'No stores found. Try another ZIP code or city.'}</p>}
   {stores.length>0&&
    <fieldset>
     <legend id="store-results-title">Select a store</legend>
     <RadioGroup className="store-results" aria-labelledby="store-results-title" value={selected} onValueChange={setSelected}>
      {stores.map(store=>(
       <label className="store-card" key={store.storeId}>
        <Radio value={store.storeId}><RadioIndicator/></Radio>
        <span><strong>{store.name}</strong><span>{storeAddress(store)}</span></span>
       </label>
      ))}
     </RadioGroup>
    </fieldset>}
   <div className="store-actions">
    <Button disabled={!choice} onClick={()=>{if(choice)onConfirm(choice);}}>Use this store</Button>
    {onCancel&&<Button onClick={onCancel}>{cancelLabel}</Button>}
   </div>
  </section>
 );
}
