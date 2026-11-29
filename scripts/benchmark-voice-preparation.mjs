import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {randomUUID} from 'node:crypto';
import {setTimeout as sleep} from 'node:timers/promises';
import {createVoicePreparation} from '../src/application/voice-preparation.mjs';
import {createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {DEFAULT_MODEL,DEFAULT_MENU_PROFILE} from '../src/adapters/config.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import {gradeMenuResult,menuHash,validateMenuCases} from '../src/evals/menu-runner.mjs';
import {preflightReportOutput} from './report-output.mjs';

const root=fileURLToPath(new URL('../',import.meta.url));
const delays=[650,300];
const fixtureResponseMs=410;
const boundedInteger=(number,min,max)=>Number.isSafeInteger(number)&&number>=min&&number<=max;
const round=number=>Math.round(number*10)/10;

export function parseVoiceBenchmarkArgs(args){
 const options={live:false,repeats:1,scheduling:'sequential',profile:DEFAULT_MENU_PROFILE};
 const fields={'--max-requests':'maxRequests','--repeats':'repeats','--model':'model','--scheduling':'scheduling','--profile':'profile'};
 for(let i=0;i<args.length;i++){
  if(args[i]==='--live'){options.live=true;continue;}
  const field=fields[args[i]],value=args[++i];
  if(!field||!value||value.startsWith('--'))throw new Error('Invalid voice benchmark arguments');
  options[field]=['repeats','maxRequests'].includes(field)?Number(value):value;
 }
 if(options.live&&options.maxRequests===undefined)throw new Error('Live mode requires --max-requests');
 return validateOptions(options);
}

function validateOptions(options){
 const {maxRequests,repeats,model,profile,scheduling}=options;
 if(!boundedInteger(repeats,1,4)||
    maxRequests!==undefined&&!boundedInteger(maxRequests,1,250)||
    model!==undefined&&!/^[\w./:-]{1,160}$/.test(model)||
    !['lean-v8','lean-v9','lean-v10'].includes(profile)||
    !['sequential','guarded-overlap'].includes(scheduling))throw new Error('Invalid voice benchmark bounds');
 return options;
}

export function selectTimelines(timelines,menuCorpus){
 const {cases,menuVersion}=validateMenuCases(menuCorpus);
 const byId=new Map(cases.map(item=>[item.id,item])),ids=new Set();
 if(!Array.isArray(timelines)||!boundedInteger(timelines.length,1,24))throw new Error('Invalid voice timelines');
 const selected=timelines.map(item=>{
  const menuCase=byId.get(item.caseId);
  if(!menuCase||typeof item.id!=='string'||!/^[a-z0-9-]{1,80}$/.test(item.id)||ids.has(item.id)||
     ![undefined,'cancel','stale-final'].includes(item.action)||!boundedInteger(item.endMs,1,10000)||
     !Array.isArray(item.interims)||!boundedInteger(item.interims.length,1,25))throw new Error('Invalid voice timeline');
  ids.add(item.id);
  let previous=0;
  for(const [ms,transcript] of item.interims){
   if(!boundedInteger(ms,previous+1,item.endMs-1)||typeof transcript!=='string'||transcript.length>600)throw new Error('Invalid interim transcript');
   previous=ms;
  }
  return {...item,menuCase};
 });
 return {selected,menuVersion};
}

function realClock(){
 const start=performance.now();
 const now=()=>performance.now()-start;
 return {now,setTimer:setTimeout,clearTimer:clearTimeout,async advanceTo(ms){await sleep(Math.max(0,ms-now()));}};
}

function fixtureClock(){
 let now=0,nextId=0;
 const timers=new Map();
 return {
  now:()=>now,
  setTimer(callback,delay){const id=++nextId;timers.set(id,{at:now+delay,callback});return id;},
  clearTimer:id=>timers.delete(id),
  async advanceTo(ms){
   for(;;){
    const next=[...timers.entries()].filter(([,timer])=>timer.at<=ms).sort(([,a],[,b])=>a.at-b.at)[0];
    if(!next)break;
    const [id,timer]=next;
    timers.delete(id);now=timer.at;timer.callback();
    await new Promise(resolve=>setImmediate(resolve));
   }
   now=ms;
   await new Promise(resolve=>setImmediate(resolve));
  },
 };
}

function fixtureFetch(clock,signal){
 return new Promise((resolve,reject)=>{
  const timer=clock.setTimer(()=>{
   signal.removeEventListener('abort',abort);
   resolve(Response.json({}));
  },fixtureResponseMs);
  function abort(){clock.clearTimer(timer);reject(signal.reason);}
  signal.addEventListener('abort',abort,{once:true});
 });
}

function fixtureInterpretation({text,menuCase}){
 if(text!==menuCase.text)return {commands:[],clarification:'Fixture interim'};
 const {expected,seedCommands}=menuCase;
 if(expected.outcome==='clarify')return {commands:[],clarification:'Which item?'};
 const commands=expected.items.slice(seedCommands.length).map(({identity,size,quantity,instructionIncludes=[]})=>({
  type:'add-menu',identity,size,quantity,instructions:instructionIncludes,
 }));
 return {commands,clarification:null};
}

function gradeFinal({result,before,original,after,expected,status}){
 try{
  return gradeMenuResult({before:original,after,result,expected,status,inputMutated:JSON.stringify(before)!==JSON.stringify(original)});
 }catch{
  return {pass:false,unsafeMutation:false,failures:[{code:'invalid_final_order'}]};
 }
}

async function replay(timeline,delayMs,repeat,settings,budget){
 const {menuCase}=timeline;
 const {live,apiKey,model,profile,scheduling,fetchImpl,adapterFactory}=settings;
 const clock=live?realClock():fixtureClock();
 const attempts=[],previews=new Set();
 let denied=0,nextId=0;
 let order=createOrder();
 if(menuCase.seedCommands.length)order=applyCommands(order,menuCase.seedCommands);
 const original=structuredClone(order),baseRevision=order.revision;
 const makeId=()=>`trial-${++nextId}`;

 function start({text,order,turnId,revision,signal},kind){
  const attempt={turnId,kind,startedMs:round(clock.now()),requests:[],status:'pending'};
  attempts.push(attempt);
  signal.addEventListener('abort',()=>{attempt.abortedMs=round(clock.now());},{once:true});
  const meteredFetch=async(url,init)=>{
   init.signal?.throwIfAborted();
   if(budget.used>=budget.max){
    denied++;
    throw new Error('Voice benchmark request budget exhausted');
   }
   budget.used++;
   const request={route:String(url).endsWith('/extractions')?'extractions':'decisions',startedMs:round(clock.now()),status:'pending'};
   attempt.requests.push(request);
   try{
    const response=await(live?fetchImpl(url,init):fixtureFetch(clock,init.signal));
    request.status=response.status;
    return response;
   }catch(error){
    request.status=init.signal?.aborted?'aborted':'transport-error';
    throw error;
   }finally{
    request.settledMs=round(clock.now());
   }
  };
  const work=async()=>{
   if(live){
    const adapter=adapterFactory({apiKey,model,questionProfile:profile,scheduling,fetchImpl:meteredFetch});
    return adapter.interpretTurn({text,order,activeItemId:menuCase.activeItemId},{signal});
   }
   await meteredFetch('/decisions',{signal});
   return fixtureInterpretation({text,menuCase});
  };
  const promise=work().then(result=>{
   attempt.status='completed';
   return {...result,turnId,baseRevision:revision};
  },error=>{
   attempt.status=signal.aborted?'aborted':'error';
   throw error;
  }).finally(()=>{attempt.settledMs=round(clock.now());});
  attempt.done=promise.catch(()=>{});
  return promise;
 }

 const preparation=createVoicePreparation({
  delayMs,makeId,setTimer:clock.setTimer,clearTimer:clock.clearTimer,
  request:input=>start(input,'speculative'),
  onPreview:(result,candidate)=>{if(result)previews.add(candidate.turnId);},
 });
 let after=order,finalMs=null,finalToResultMs=null,finalToCartMs=null,reused=null,readyAtFinal=false,grade;
 try{
  preparation.begin({revision:baseRevision,order});
  for(const [at,text] of timeline.interims){
   await clock.advanceTo(at);
   preparation.update(text);
  }
  await clock.advanceTo(timeline.endMs);
  const abortedCapture=timeline.action==='cancel'||timeline.action==='stale-final';
  if(timeline.action==='stale-final'){
   order=applyCommands(order,[{type:'clear'}]);
   after=order;
  }
  if(abortedCapture){
   preparation.cancel();
   const expectedOrder=timeline.action==='stale-final'?applyCommands(original,[{type:'clear'}]):original;
   const unsafeMutation=JSON.stringify(after)!==JSON.stringify(expectedOrder);
   const pass=!unsafeMutation&&attempts.every(attempt=>attempt.kind==='speculative'&&attempt.abortedMs!==undefined);
   grade={pass,unsafeMutation,failures:pass?[]:[{code:'capture_not_discarded'}]};
  }else{
   finalMs=clock.now();
   const candidate=preparation.take(menuCase.text,baseRevision);
   reused=candidate?.turnId??null;
   readyAtFinal=previews.has(reused);
   const turnId=reused??makeId();
   const controller=candidate?.controller??new AbortController();
   const response=candidate?.promise??start({text:menuCase.text,order,turnId,revision:baseRevision,signal:controller.signal},'final');
   let result,status='completed';
   try{
    if(!live)await clock.advanceTo(finalMs+fixtureResponseMs);
    result=await response;
    controller.signal.throwIfAborted();
    if(result.turnId!==turnId||result.baseRevision!==baseRevision||!Array.isArray(result.commands))throw new Error('Invalid final reply');
    const settledMs=live?clock.now():attempts.find(attempt=>attempt.turnId===turnId).settledMs;
    finalToResultMs=round(Math.max(0,settledMs-finalMs));
    if(result.commands.length){
     after=applyCommands(order,result.commands);
     finalToCartMs=live?round(clock.now()-finalMs):finalToResultMs;
    }
   }catch{status='error';}
   grade=gradeFinal({result,before:order,original,after,expected:menuCase.expected,status});
  }
 }finally{
  preparation.dispose();
  await Promise.all(attempts.map(attempt=>attempt.done));
 }
 const details=attempts.map(({done,...attempt})=>({
  ...attempt,disposition:attempt.kind==='final'?'final':attempt.turnId===reused?'reused':'discarded',
 }));
 return {
  timelineId:timeline.id,caseId:menuCase.id,action:timeline.action??'final',repeat,delayMs,...grade,
  pass:grade.pass&&denied===0,requestBudgetDenials:denied,readyAtFinal,
  actualFinalMs:finalMs===null?null:round(finalMs),finalToResultMs,finalToCartMs,attempts:details,
 };
}

function summarize(results){
 const attempts=results.flatMap(result=>result.attempts);
 const speculative=attempts.filter(attempt=>attempt.kind==='speculative');
 const wasted=speculative.filter(attempt=>attempt.disposition==='discarded');
 const stats=(key)=>{
  const values=results.filter(result=>result.pass&&result[key]!==null).map(result=>result[key]).sort((a,b)=>a-b);
  return {count:values.length,medianMs:values.length?round((values[Math.floor((values.length-1)/2)]+values[Math.ceil((values.length-1)/2)])/2):null,p95Ms:values[Math.ceil(values.length*.95)-1]??null};
 };
 return {
  trials:results.length,passed:results.filter(result=>result.pass).length,
  unsafeMutations:results.filter(result=>result.unsafeMutation).length,
  requestBudgetDenials:results.reduce((sum,result)=>sum+result.requestBudgetDenials,0),
  requests:attempts.flatMap(attempt=>attempt.requests).length,
  speculativeTurns:speculative.length,reusedTurns:speculative.length-wasted.length,
  readyAtFinal:results.filter(result=>result.readyAtFinal).length,
  discardedTurns:wasted.length,discardedCompletedTurns:wasted.filter(attempt=>attempt.status==='completed').length,
  discardedRequests:wasted.flatMap(attempt=>attempt.requests).length,
  discardedRequestsAbortedBeforeHeaders:wasted.flatMap(attempt=>attempt.requests).filter(request=>request.status==='aborted').length,
  finalToCart:stats('finalToCartMs'),finalToResult:stats('finalToResultMs'),
 };
}

export function summarizeVoiceRollout(report){
 const control=report.conditions.find(condition=>condition.delayMs===650);
 const candidate=report.conditions.find(condition=>condition.delayMs===300);
 const expectedTrials=report.expectedTrialsPerCondition??Math.max(control?.trials??0,candidate?.trials??0);
 const reasons=[];
 if(report.mode!=='live')reasons.push('live_evidence_required');
 if(report.manifest?.inputsChangedDuringRun)reasons.push('inputs_changed_during_run');
 if(!control||!candidate||!boundedInteger(expectedTrials,1,96)){
  return {rolloutRecommended:false,reasons:[...reasons,'incomplete_trials']};
 }
 const arms=[control,candidate];
 if(arms.some(arm=>arm.trials!==expectedTrials))reasons.push('incomplete_trials');
 if(arms.some(arm=>arm.requestBudgetDenials!==0))reasons.push('request_budget_denied');
 if(!report.pass||arms.some(arm=>arm.passed!==arm.trials||arm.unsafeMutations!==0))reasons.push('correctness_failed');

 const pairs=report.pairedCart??[];
 const pairKeys=new Set(pairs.map(({timelineId,repeat})=>JSON.stringify([timelineId,repeat])));
 if(!pairs.length||pairs.length!==pairKeys.size||
    arms.some(arm=>arm.finalToCart?.count!==pairs.length||!Number.isFinite(arm.finalToCart.medianMs))||
    pairs.some(pair=>!Number.isFinite(pair.savedMs)))reasons.push('incomplete_cart_pairs');
 else if(candidate.finalToCart.medianMs>=control.finalToCart.medianMs)reasons.push('median_cart_latency_not_improved');

 if(arms.some(arm=>!boundedInteger(arm.requests,0,250)||!boundedInteger(arm.discardedRequests,0,arm.requests))){
  reasons.push('invalid_request_counts');
 }else{
  if(candidate.requests>control.requests)reasons.push('total_requests_increased');
  if(candidate.discardedRequests>control.discardedRequests)reasons.push('discarded_requests_increased');
 }
 return {rolloutRecommended:reasons.length===0,reasons};
}

export async function runVoiceBenchmark(selected,options={}){
 const settings=validateOptions({
  live:false,model:DEFAULT_MODEL,repeats:1,profile:DEFAULT_MENU_PROFILE,scheduling:'sequential',
  fetchImpl:fetch,adapterFactory:createMenuDeciderAdapter,...options,
 });
 if(settings.live&&(!settings.apiKey||settings.maxRequests===undefined))throw new Error('Live mode requires credentials and --max-requests');
 const budget={used:0,max:settings.maxRequests??Number.POSITIVE_INFINITY},results=[];
 for(let repeat=0;repeat<settings.repeats;repeat++){
  for(const [index,timeline] of selected.entries()){
   const order=(index+repeat)%2===0?delays:[...delays].reverse();
   for(const delay of order)results.push(await replay(timeline,delay,repeat,settings,budget));
  }
 }
 const conditions=delays.map(delayMs=>({delayMs,...summarize(results.filter(result=>result.delayMs===delayMs))}));
 const pairedCart=results.filter(result=>result.delayMs===650&&result.pass&&result.finalToCartMs!==null).flatMap(control=>{
  const candidate=results.find(result=>result.delayMs===300&&result.timelineId===control.timelineId&&result.repeat===control.repeat);
  return candidate?.pass&&candidate.finalToCartMs!==null?[{
   timelineId:control.timelineId,repeat:control.repeat,
   savedMs:round(control.finalToCartMs-candidate.finalToCartMs),
  }]:[];
 });
 const report={
  mode:settings.live?'live':'fixture',schemaVersion:1,model:settings.live?settings.model:null,
  profile:settings.profile,scheduling:settings.scheduling,repeats:settings.repeats,
  maxRequests:settings.maxRequests??null,upstreamRequests:settings.live?budget.used:0,
  fixtureResponseMs:settings.live?null:fixtureResponseMs,
  measurement:'Scheduled interim and final events through the production preparation machine and atomic cart application; no microphone, browser, server proxy, or decision cache.',
  expectedTrialsPerCondition:selected.length*settings.repeats,
  pass:results.every(result=>result.pass),conditions,pairedCart,results,
 };
 return {...report,...summarizeVoiceRollout(report)};
}

export async function mainVoiceBenchmark(args=process.argv.slice(2)){
 const options=parseVoiceBenchmarkArgs(args);
 const paths=[
  'evals/voice-preparation-timelines.json','evals/menu-selection-dev.json',
  'scripts/benchmark-voice-preparation.mjs','src/application/voice-preparation.machine.ts',
  ...((await fs.readdir(path.join(root,'src/adapters'))).filter(file=>file.endsWith('.mjs')).sort().map(file=>'src/adapters/'+file)),
  'src/domain/order.mjs','src/evals/menu-runner.mjs','src/catalog/data/starbucks-menu-directory.json',
 ];
 const readInputs=()=>Promise.all(paths.map(file=>fs.readFile(path.join(root,file),'utf8')));
 const inputs=await readInputs();
 const [speechBytes,menuBytes,harness,preparationSource]=inputs;
 const inputsSHA=menuHash(inputs);
 const {selected,menuVersion}=selectTimelines(JSON.parse(speechBytes),JSON.parse(menuBytes));
 const output=path.join(root,'work','voice-evals',`${options.live?'live':'fixture'}-${Date.now()}-${randomUUID()}.json`);
 await preflightReportOutput(output);
 let apiKey;
 if(options.live){
  const envFile=path.join(root,'.env');
  if(existsSync(envFile))process.loadEnvFile(envFile);
  apiKey=process.env.OPENROUTER_API_KEY;
  options.model??=process.env.DECISION_MODEL||DEFAULT_MODEL;
 }
 const startedAt=new Date().toISOString();
 const report=await runVoiceBenchmark(selected,{...options,apiKey});
 report.manifest={startedAt,finishedAt:new Date().toISOString(),menuVersion,runtime:process.version,
  timelinesSHA:menuHash(speechBytes),menuCorpusSHA:menuHash(menuBytes),
  harnessSHA:menuHash(harness),preparationSHA:menuHash(preparationSource),inputsSHA,
  inputsChangedDuringRun:menuHash(await readInputs())!==inputsSHA};
 Object.assign(report,summarizeVoiceRollout(report));
 await fs.writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 const {mode,pass,rolloutRecommended,reasons,conditions,pairedCart,upstreamRequests}=report;
 console.log(JSON.stringify({mode,pass,rolloutRecommended,reasons,output,upstreamRequests,conditions,pairedCart},null,2));
 process.exitCode=pass?0:1;
 return report;
}

if(process.argv[1]===fileURLToPath(import.meta.url))mainVoiceBenchmark().catch(()=>{
 console.error('Voice benchmark could not run. Check the timelines, runtime and arguments. Live mode requires credentials and --max-requests (1–250).');
 process.exitCode=2;
});
