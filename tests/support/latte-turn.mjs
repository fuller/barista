import assert from 'node:assert/strict';
import {mock} from 'node:test';
import {handleApi} from '../../src/server/api.mjs';
import {applyCommands} from '../../src/domain/order.mjs';
import {resolveOrderQuote} from '../../src/application/resolve-order-quote.mjs';
import catalog from '../../src/catalog/data/starbucks.snapshot.json' with {type:'json'};
import directory from '../../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};

function choose(key,question,state){
 if(/^b\d+$/.test(key))return 'split';
 const [id,field]=key.split('_');
 const clause=state.clauses?.find(item=>item.id===id);
 if(clause)return {
  coverage:'complete',action:'add',
  group:Object.keys(question.criteria).find(choice=>question.criteria[choice].startsWith('Prepared coffee')),
  identity:clause.transcript.includes('iced')?'407:Iced':'407:Hot',quantity:'1',size:'unchanged',
 }[field];
 return {
  coverage:'complete',action:'update',replacementRequested:'absent',productGroup:'unchanged',
  target:'none',sizeRequested:'absent',quantityRequested:'absent',
  targetScope:state.transcript?.startsWith('both ')?'all_cart':'item',
 }[key];
}

export async function latteTurn(body){
 const transport=mock.method(globalThis,'fetch',async(url,init)=>{
  assert.equal(url,'https://openrouter.ai/api/alpha/decisions');
  const {state,questions}=JSON.parse(init.body);
  const answers=Object.fromEntries(Object.entries(questions).map(([key,question])=>{
   const choice=choose(key,question,JSON.parse(state));
   assert.ok(Object.hasOwn(question.criteria,choice),key);
   const probabilities=Object.fromEntries(Object.keys(question.criteria).map(value=>[value,Number(value===choice)]));
   return [key,{type:'choice',choice,probabilities}];
  }));
  return Response.json({answers});
 });
 try{
  const request=new Request('https://barista.example/api/turn',{method:'POST',headers:{'content-type':'application/json'},body});
  const response=await handleApi(request,{OPENROUTER_API_KEY:'offline-latte-fixture'});
  const result=await response.json();
  assert.equal(response.status,200,JSON.stringify(result));
  const {order}=JSON.parse(body);
  const after=result.commands.length?applyCommands(order,result.commands):order;
  const quote=await resolveOrderQuote(after,{directory,catalog,resolveProduct:()=>assert.fail('Unexpected product fetch')});
  return {result,skus:quote.items.map(item=>item.sku)};
 }finally{transport.mock.restore();}
}
