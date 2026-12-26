import {createHash} from 'node:crypto';
import {parseArgs} from 'node:util';
import {fileURLToPath} from 'node:url';
import dialogs from '../evals/everyday-dev.json' with {type:'json'};
import {createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {correctTranscript} from '../src/application/transcript.mjs';
import {requestTurn} from '../src/application/turn-client.mjs';
import {buildTurnRequest} from '../src/application/turn-request.mjs';
import {interpretInput} from '../src/application/turns.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
import {cartDifferences} from '../src/evals/cart-facts.mjs';

function options(args){
  const {values}=parseArgs({args,options:{
    live:{type:'boolean'},'max-requests':{type:'string'},seed:{type:'string',default:'1'},limit:{type:'string',default:'10'},
  }});
  const live=values.live??false;
  const seed=Number(values.seed),limit=Number(values.limit),maxRequests=Number(values['max-requests']??0);
  if(!Number.isSafeInteger(seed)||seed<0||!Number.isSafeInteger(limit)||limit<1||limit>1000||
    !Number.isInteger(maxRequests)||maxRequests>5000||(live?maxRequests<1:values['max-requests']!==undefined)){
    throw new Error('Invalid shadow arguments');
  }
  return {live,seed,limit,maxRequests};
}

async function localCommits(seed){
  const commits=[];
  const deferred=Symbol('deferred');
  for(const {id,turns} of dialogs){
    let order=createOrder();
    for(const [index,[raw,expected]] of turns.entries()){
      const turnId=id+'-'+(index+1);
      const input={turnId,order,text:correctTranscript(raw,order)};
      const gold=expected?applyCommands(order,expected):order;
      try{
        const {commands}=await requestTurn(input,{local:true,fetchImpl:()=>{throw deferred;}});
        const cart=applyCommands(order,commands);
        const localDifferences=cartDifferences(cart,commands,gold,expected);
        const rank=createHash('sha256').update(seed+':'+turnId).digest('hex');
        commits.push({rank,input,commands,cart,localDifferences});
        order=localDifferences.length?gold:cart;
      }catch(error){
        if(error!==deferred)throw error;
        order=gold;
      }
    }
  }
  return commits.sort((a,b)=>a.rank.localeCompare(b.rank));
}

export async function shadowLocal(args,{apiKey=process.env.OPENROUTER_API_KEY,fetchImpl=fetch}={}){
  const {live,seed,limit,maxRequests}=options(args);
  let requests=0;
  const budget=new Error('Request budget exhausted');
  const adapter=live?createMenuDeciderAdapter({
    apiKey,model:process.env.DECISION_MODEL||undefined,
    async fetchImpl(url,init){
      if(requests>=maxRequests)throw budget;
      requests++;
      return fetchImpl(url,{...init,redirect:'error'});
    },
  }):null;
  const commits=await localCommits(seed);
  const sample=commits.slice(0,limit);
  const results=[];
  for(const {input,commands,cart,localDifferences} of sample){
    const row={turnId:input.turnId,localDifferences,status:'offline'};
    results.push(row);
    if(!live)continue;
    try{
      const remote=await interpretInput(buildTurnRequest(input),adapter,{},{replayLegacySlots:false});
      if(remote.commands.length){
        const other=applyCommands(input.order,remote.commands);
        row.differences=cartDifferences(other,remote.commands,cart,commands);
        row.status=row.differences.length?'different':'match';
      }else row.status='clarification';
    }catch(error){
      row.status=error===budget?'budget':'error';
      break;
    }
    if(requests>=maxRequests)break;
  }
  return {mode:live?'live':'offline',seed,eligible:commits.length,sampled:sample.length,maxRequests,requests,results};
}

if(process.argv[1]===fileURLToPath(import.meta.url)){
  shadowLocal(process.argv.slice(2)).then(report=>{
    console.log(JSON.stringify(report,null,2));
    if(report.results.some(row=>row.status==='error'||row.status==='budget'||row.localDifferences.length))process.exitCode=1;
  }).catch(()=>{
    console.error('Check --seed, --limit and live requirements (--live --max-requests N and OPENROUTER_API_KEY).');
    process.exitCode=2;
  });
}
