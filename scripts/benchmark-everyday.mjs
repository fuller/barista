import {sampleOrders} from '../src/evals/order-sampler.mjs';
import {distribution,evaluate,report,summary} from '../src/evals/conversation-benchmark.mjs';
import {createServer} from 'node:http';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {requestTurn} from '../src/application/turn-client.mjs';
import {applyCommands} from '../src/domain/order.mjs';

async function measureLoopback(runs){
  const replies=new Map(runs[0].data.replay.map(({input,expected})=>[input.turnId,expected]));
  const server=createServer(async (req,res)=>{
    let body='';
    for await(const chunk of req)body+=chunk;
    const {turnId,baseRevision}=JSON.parse(body);
    const commands=replies.get(turnId);
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({turnId,baseRevision,commands:commands??[],clarification:commands?null:'Please clarify'}));
  });
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  const endpoint='http://127.0.0.1:'+server.address().port;
  const fetchImpl=(path,init)=>fetch(endpoint+path,init);
  try{
    for(let round=0;round<8;round++){
      for(const {client,data,times} of round%2?[...runs].reverse():runs){
        for(const {input,local} of data.replay){
          const start=performance.now();
          const result=await client(input,{local:true,fetchImpl});
          if(result.commands.length)applyCommands(input.order,result.commands);
          if(round>=2)times.push(performance.now()-start);
          assert.equal(result.source==='local',local);
        }
      }
    }
  }finally{
    server.close();
  }
  for(const {name,times} of runs)console.log(name,'localhost HTTP fixture ms',JSON.stringify(distribution(times)));
}

const baseline=process.argv.indexOf('--baseline');
const before=baseline<0?null:(await import(new URL('../'+process.argv[baseline+1]+'/src/application/turn-client.mjs',import.meta.url))).requestTurn;
const priorText=before && (await import(new URL('../'+process.argv[baseline+1]+'/src/application/transcript.mjs',import.meta.url))).correctTranscript;
const old=summary(),current=summary();
const development=['dev','regression','validation','blind','counter','pickup','rush','walkin','morning','afternoon','cafe','register','customers','takeout','field','window'];
const recent=['orders','speech','regulars'];
const developmentSeed=20261214;
const sampleArg=process.argv.indexOf('--sample');
const seed=sampleArg>=0?Number(process.argv[sampleArg+1]):null;
if(seed!==null)assert.ok(Number.isSafeInteger(seed) && seed>0 && seed<=0xffffffff,'expected --sample <positive 32-bit seed>');
if(seed)console.log('sample seed',seed);
const splits=seed?['sample']:process.argv.includes('--dev')?development:process.argv.includes('--recent')?recent:[...development,...recent];
const subset={turns:0,correct:0,whole:0,dialogs:0};
const corpus=split=>readFile(new URL('../evals/everyday-'+split+'.json',import.meta.url),'utf8').then(JSON.parse);
const key=text=>text.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]/g,'');
const previous=new Set();
if(seed || splits.some(split=>recent.includes(split))){
  for(const split of seed?[...development,...recent]:development)for(const {turns} of await corpus(split))for(const [text] of turns)previous.add(key(text));
}
const novel=new Set();
function independentSample(seed){
  const seen=new Set(previous);
  if(seed!==developmentSeed)for(const {turns} of sampleOrders(developmentSeed,500)){
    for(const [raw] of turns)previous.add(key(raw));
    seen.add(key(turns[0][0]));
  }
  const dialogs=[];
  for(const dialog of sampleOrders(seed,1500)){
    const opening=key(dialog.turns[0][0]);
    if(seen.has(opening))continue;
    seen.add(opening);
    dialogs.push(dialog);
    if(dialogs.length===500)return dialogs;
  }
  throw Error('Too few distinct opening orders');
}
for(const split of splits) {
  const dialogs=seed?independentSample(seed):await corpus(split);
  if(seed || recent.includes(split))for(const {id,turns} of dialogs)for(const [i,[text]] of turns.entries()){
    if(!previous.has(key(text)))novel.add(id+'-'+(i+1));
  }
  if(before)console.log(split,'baseline',JSON.stringify(await evaluate(before,dialogs,false,old,priorText)));
  const result=await evaluate(requestTurn,dialogs,development.includes(split) && process.argv.includes('--verbose'),current);
  console.log(split,'current',JSON.stringify(result));
  if(result.failures.length) process.exitCode=1;
  if(seed || recent.includes(split))for(const key of Object.keys(subset))subset[key]+=result[key];
}
const now=report(current);
console.log('overall current',JSON.stringify(now));
if(novel.size){
  const correct=[...novel].filter(id=>current.handled.has(id)).length;
  console.log('new phrasings',JSON.stringify({turns:novel.size,correct,localPct:+(100*correct/novel.size).toFixed(1)}));
}
if(subset.turns)console.log('subset',JSON.stringify({...subset,localPct:+(100*subset.correct/subset.turns).toFixed(1)}));
if(now.correct*100<now.turns*85 || subset.correct*100<subset.turns*85)process.exitCode=1;
if(before){
  const prior=report(old);
  console.log('overall baseline',JSON.stringify(prior));
  const lost=[...old.handled].filter(id=>!current.handled.has(id));
  assert.deepEqual(lost,[],'previously correct local turns must remain local');
  const avoided=prior.deferred-now.deferred;
  const breakEvenMs=avoided>0?Math.max(0,(now.meanProcessingMs-prior.meanProcessingMs)*now.turns/avoided):null;
  console.log('comparison',JSON.stringify({avoided,breakEvenMs:breakEvenMs===null?null:+breakEvenMs.toFixed(4)}));
}

if(process.argv.includes('--loopback')){
  const runs=[{name:'current',client:requestTurn,data:current,times:[]}];
  if(before)runs.push({name:'baseline',client:before,data:old,times:[]});
  await measureLoopback(runs);
}
