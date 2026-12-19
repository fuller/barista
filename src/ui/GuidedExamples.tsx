import {useEffect,useMemo,useState} from 'react';
import {Button} from '@ui-sdk/react/button';
import {Dialog,DialogClose,DialogContent,DialogDescription,DialogTitle,DialogTrigger} from '@ui-sdk/react/dialog';
import examples from '../examples/guided-orders.json' with {type:'json'};
import directory from '../catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {defaultCatalogService} from '../catalog/service.mjs';
import {applyCommands,createOrder} from '../domain/order.mjs';
import {quoteDemoOrder} from '../domain/demo-pricing.mjs';
import {formatMoney} from '../domain/pricing.mjs';
import type {Order} from '../contracts';
import {DrinkVisual} from './DrinkVisual';
import './guided-examples.css';

function price(cents:number|null){
 return cents===null?'Unavailable':formatMoney(cents);
}

function Replay({steps}:typeof examples[number]){
 const [index,setIndex]=useState(0);
 const [playing,setPlaying]=useState(false);
 const [run,setRun]=useState(0);
 const step=steps[index],last=index===steps.length-1;
 const {order,quote}=useMemo(()=>{
  let order:Order=createOrder(defaultCatalogService.version);
  for(const turn of steps.slice(0,index+1))order=applyCommands(order,turn.commands);
  return {order,quote:quoteDemoOrder(order)};
 },[steps,index]);
 useEffect(()=>{
  if(!playing||last)return;
  const timer=window.setTimeout(()=>setIndex(i=>i+1),3500);
  return ()=>window.clearTimeout(timer);
 },[playing,last,index]);
 function seek(next:number){setPlaying(false);setIndex(next);}
 function play(){
  if(last){setRun(n=>n+1);setIndex(0);setPlaying(steps.length>1);}
  else setPlaying(!playing);
 }
 return <>
  <div aria-live="polite" aria-atomic="true">
   <p className="example-meta">Step {index+1} of {steps.length} · {step.calls} recorded model {step.calls===1?'call':'calls'}</p>
   <p className="example-request">“{step.text}”</p>
   <p>{step.detail}</p>
   <div key={run} className="example-cups">
    {order.menuItems?.map(item=><div key={item.id}>
     <DrinkVisual item={item} product={directory.products.find(product=>product.identity===item.identity)}/>
     <strong>{item.name}</strong>
     {order.menuItems!.length>1&&<span>{price(quote.items.find(line=>line.itemId===item.id)?.totalCents??null)}</span>}
    </div>)}
   </div>
   <div className="example-total"><span>Demo subtotal before tax</span><strong>{price(quote.subtotalCents)}</strong></div>
  </div>
  <div className="example-actions">
   {steps.length>1&&<Button disabled={!index} onClick={()=>seek(index-1)}>Back</Button>}
   <Button className="example-play" onClick={play}>{last?'Replay':playing?'Pause':'Play'}</Button>
   {steps.length>1&&<Button disabled={last} onClick={()=>seek(index+1)}>Next step</Button>}
  </div>
 </>;
}

export function GuidedExamples(){
 const [example,setExample]=useState(examples[0]);
 return <Dialog onOpenChange={open=>{if(open)setExample(examples[0]);}}>
  <DialogTrigger>Guided examples</DialogTrigger>
  <DialogContent className="demo-checkout examples" initialFocus='[data-slot="dialog-close"]'>
   <div className="example-heading"><DialogTitle>Guided examples</DialogTitle><DialogClose aria-label="Close examples">×</DialogClose></div>
   <DialogDescription>Replay saved OpenRouter decisions with demo prices. Your order stays untouched.</DialogDescription>
   <div className="example-choices" role="group" aria-label="Choose an example">
    {examples.map(item=><Button key={item.name} aria-pressed={item===example} onClick={()=>setExample(item)}>{item.name}</Button>)}
   </div>
   <Replay key={example.name} {...example}/>
  </DialogContent>
 </Dialog>;
}
