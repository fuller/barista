import {isDeepStrictEqual} from 'node:util';
import {resolveDrinkModifierChange} from '../src/domain/drink-ingredients.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {createStructuredDecisionAdapter} from '../src/adapters/structured-decision.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';

const examples=[
 ['A grande iced oat milk latte with an extra shot','407:Iced','Grande',1,650,[['Oatmilk',1],['Espresso',3]]],
 ['Two small americanos with one extra shot','406:Hot','Tall',2,940,[['Espresso',3]]],
 ['A caramel macchiato','413:Hot',null,1,575,[]],
 ['A venti cold brew with light ice','2121255:Iced','Venti',1,525,[['Ice',1,'light']]],
 ['A tall iced matcha latte with almond milk','468:Iced','Tall',1,545,[['Almondmilk',1]]],
 ['Two butter croissants','1033:Single',null,2,850,[]],
 ['Can I get a medium flat white with an extra shot','565:Hot','Grande',1,700,[['Espresso',4]]],
 ['An iced mocha with two pumps of vanilla','408:Iced',null,1,615,[['Vanilla syrup',2]]],
 ['One hot chai latte with soy milk','466:Hot',null,1,545,[['Soy Milk',1]]],
 ['A grande iced pumpkin spice latte with no whip','418:Iced','Grande',1,525,[['Whipped Cream',0]]],
];
const rejects=['a latte and a croissant','undo my last order','a latte or a mocha','a trenta hot latte'];

function options(args){
 const models=[];
 let maxRequests,live=false;
 for(let i=0;i<args.length;i++){
  const key=args[i];
  if(key==='--live')live=true;
  else if(key==='--model'&&/^[\w.-]+\/[\w.:/-]{1,140}$/.test(args[i+1]))models.push(args[++i]);
  else if(key==='--max-requests')maxRequests=Number(args[++i]);
  else throw Error('Invalid benchmark option');
 }
 if(models.length>6||new Set(models).size!==models.length)throw Error('Use up to six distinct models');
 if(live&&!models.length)throw Error('Live mode requires --model');
 if(live&&(!Number.isInteger(maxRequests)||maxRequests<models.length||maxRequests>60))throw Error('Set --max-requests between the model count and 60');
 const count=live?Math.min(examples.length,Math.floor(maxRequests/models.length)):examples.length;
 return {models,live,count};
}

async function measure(adapter,[text,identity,size,quantity,subtotal,ingredients]){
 const order=createOrder(),start=performance.now();
 let metrics,outcome;
 try{
  const turn=await adapter.interpretTurn({text,order},{signal:AbortSignal.timeout(12000)});
  metrics=turn.metrics;
  if(!identity)outcome=turn.commands.length===0&&turn.clarification&&metrics.totalRequests===0?'skipped':'unsafe';
  else if(turn.clarification&&turn.commands.length===0)outcome='retry';
  else{
   const after=applyCommands(order,turn.commands);
   const [item]=after.menuItems;
   const {changes,unresolved}=resolveDrinkModifierChange(undefined,item);
   const actual=changes.map(entry=>entry.group==='ice'?[entry.label,entry.quantity,entry.amount]:[entry.label,entry.quantity]);
   const correct=turn.commands.length===1&&turn.commands[0].type==='add-menu'&&item.identity===identity&&item.size===size&&item.quantity===quantity&&
    item.instructions.length===1&&item.instructions[0]===text&&unresolved.length===0&&
    isDeepStrictEqual(actual,ingredients)&&quoteDemoOrder(after).subtotalCents===subtotal;
   outcome=correct?'correct':'unsafe';
  }
 }catch(error){
  metrics=error.metrics;
  outcome=error.name==='TimeoutError'?'timeout':'error-'+(error.cause?.upstreamStatus??error.cause?.status??'unknown');
 }
 return {text,outcome,ms:Math.round(performance.now()-start),requests:metrics?.totalRequests??1,
  costUsd:metrics?.costUsd??null,promptTokens:metrics?.promptTokens??null,completionTokens:metrics?.completionTokens??null,confidence:metrics?.confidence??null};
}

export async function benchmarkBackup(args,{apiKey,fetchImpl}={}){
 const {models,live,count}=options(args);
 const report={live,models,selectedPerModel:count,negativeControls:rejects.length,totalRequests:0,results:[]};
 if(!live)return report;
 if(!apiKey)throw Error('Live mode requires configured credentials');
 for(const model of models){
  let requests=0;
  const adapter=createStructuredDecisionAdapter({model,apiKey,fetchImpl:(url,init)=>{
   if(requests>=count)throw Error('Model request budget exhausted');
   requests++;
   return (fetchImpl??fetch)(url,init);
  }});
  const cases=[];
  for(const text of rejects)cases.push(await measure(adapter,[text]));
  for(const example of examples.slice(0,count)){
   const row=await measure(adapter,example);
   cases.push(row);
   if(row.outcome.startsWith('error-')||row.outcome==='timeout')break;
  }
  const attempted=cases.filter(row=>row.requests);
  const times=attempted.map(row=>row.ms).sort((a,b)=>a-b);
  const costUsd=attempted.length&&attempted.every(row=>row.costUsd!==null)?attempted.reduce((sum,row)=>sum+row.costUsd,0):null;

  report.totalRequests+=requests;
  report.results.push({
   model,requests,correct:cases.filter(row=>row.outcome==='correct').length,
   controlsPassed:cases.filter(row=>row.outcome==='skipped').length,
   unsafeMutations:cases.filter(row=>row.outcome==='unsafe').length,
   medianMs:times[Math.floor(times.length/2)]??null,p95Ms:times[Math.ceil(.95*times.length)-1]??null,costUsd,cases,
  });
 }
 return report;
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
 const args=process.argv.slice(2);
 const envFile=fileURLToPath(new URL('../.env',import.meta.url));
 if(args.includes('--live')&&existsSync(envFile))process.loadEnvFile(envFile);
 const report=await benchmarkBackup(args,{apiKey:process.env.OPENROUTER_API_KEY});
 console.log(JSON.stringify(report,null,2));
}
