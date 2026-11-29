import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {setTimeout as sleep} from 'node:timers/promises';
import {createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {runMenuEvaluation,validateMenuCases,menuHash} from '../src/evals/menu-runner.mjs';
import {DEFAULT_MODEL} from '../src/adapters/config.mjs';
import {resolveReportOutput,preflightReportOutput} from './report-output.mjs';

const item=(identity,instructionIncludes=[])=>({identity,size:null,quantity:1,instructionIncludes});
const latte=item('407:Hot'),americano=item('406:Hot'),coldBrew=item('2121255:Iced'),cappuccino=item('409:Hot'),flatWhite=item('565:Hot');
const sample=(id,text,items,outcome='commit')=>({id,split:'dev',text,tags:['parallelism-trial'],seedCommands:[],expected:{outcome,items}});
export const cases=[
 sample('single','one latte',[latte]),
 sample('pair','one latte and one cold brew',[latte,coldBrew]),
 sample('three','one latte and one americano and one cold brew',[latte,americano,coldBrew]),
 sample('four','one latte and one americano and one cold brew and one cappuccino',[latte,americano,coldBrew,cappuccino]),
 sample('five','one latte and one americano and one cold brew and one cappuccino and one flat white',[latte,americano,coldBrew,cappuccino,flatWhite]),
 sample('local-modifiers','one latte with oat milk and one americano and one cold brew with vanilla and one cappuccino',[item('407:Hot',['oat milk']),americano,item('2121255:Iced',['vanilla']),cappuccino]),
 sample('invalid-first','one Trenta latte and one americano and one cold brew and one cappuccino',[],'clarify'),
 sample('invalid-last','one latte and one americano and one cold brew and one Trenta cappuccino',[],'clarify'),
 sample('shared-modifier','one latte and one americano and one cold brew and one cappuccino, all with oat milk',[item('407:Hot',['oat milk']),item('406:Hot',['oat milk']),item('2121255:Iced',['oat milk']),item('409:Hot',['oat milk'])]),
];

export async function compareAddParallelism({apiKey,model=DEFAULT_MODEL,repeats=1,maxRequests=160,fetchImpl=fetch,selected=cases,experiment='parallelism',requestPaceMs=0,pause=sleep}={}){
 validateMenuCases(selected);
 if(!['parallelism','packet-size'].includes(experiment)||!Number.isInteger(requestPaceMs)||requestPaceMs<0||requestPaceMs>30000||!Number.isInteger(repeats)||repeats<1||repeats>5||!Number.isInteger(maxRequests)||maxRequests<1||maxRequests>250)throw Error('Invalid benchmark bounds');
 let requests=0;const trials=[];
 trialLoop: for(let repeat=0;repeat<repeats;repeat++)for(const c of selected){
  for(const width of repeat%2?[2,1]:[1,2]){
   if(requests>=maxRequests)break trialLoop;
   const adapterOptions=experiment==='packet-size'?{addBatchConcurrency:1,addBatchSize:width===1?2:4}:{addBatchConcurrency:width,addBatchSize:2};
   const questionCounts=[],batchQuestionCounts=[];
   const captureQuestionCounts=(url,init)=>{
    const keys=Object.keys(JSON.parse(init.body).questions??{});
    questionCounts.push(keys.length);
    if(keys.length&&keys.every(key=>/^c\d+_/.test(key)))batchQuestionCounts.push(keys.length);
    return fetchImpl(url,init);
   };
   const report=await runMenuEvaluation([c],{apiKey,model,profile:'lean-v10',maxRequests:maxRequests-requests,concurrency:1,fetchImpl:captureQuestionCounts,adapterFactory:options=>createMenuDeciderAdapter({...options,scheduling:'guarded-overlap',...adapterOptions})});
   requests+=report.summary.requests;
   const trial=report.results[0];
   trials.push({...trial,caseId:c.id,repeat,condition:width===1?'control':'candidate',questionCounts,batchQuestionCounts,...adapterOptions,...(experiment==='parallelism'?{width}:{})});
   if(requestPaceMs)await pause(Math.max(0,trial.requestCount*requestPaceMs-trial.latencyMs));
  }
 }
 const pairs=trials.filter(t=>t.condition==='control').map(control=>{
  const candidate=trials.find(t=>t.condition==='candidate'&&t.caseId===control.caseId&&t.repeat===control.repeat);
  if(!candidate)return {caseId:control.caseId,repeat:control.repeat,controlPass:control.pass,candidatePass:false,extraRequests:null};
  const passingCommit=control.pass&&candidate.pass&&control.expectedOutcome==='commit';
  const instructionParity=passingCommit?JSON.stringify(control.actual.items.map(item=>item.instructions))===JSON.stringify(candidate.actual.items.map(item=>item.instructions)):null;
  const measuredPacketSavings=passingCommit&&control.requestCount===3&&candidate.requestCount===2&&candidate.batchQuestionCounts.includes(24);
  return {caseId:control.caseId,repeat:control.repeat,controlPass:control.pass,candidatePass:candidate.pass,controlMs:control.latencyMs,candidateMs:candidate.latencyMs,savedMs:control.latencyMs-candidate.latencyMs,controlRequests:control.requestCount,candidateRequests:candidate.requestCount,extraRequests:candidate.requestCount-control.requestCount,instructionParity,measuredPacketSavings};
 });
 const complete=trials.length===selected.length*repeats*2;
 const accuracyPreserved=complete&&pairs.every(pair=>pair.controlPass&&pair.candidatePass);
 const noExtraCalls=complete&&pairs.every(pair=>pair.extraRequests!==null&&pair.extraRequests<=0);
 const instructionParity=complete&&pairs.every(pair=>pair.instructionParity!==false);
 const localModifierPairs=pairs.filter(pair=>pair.caseId==='four-local-modifiers');
 const measuredPacketSavings=complete&&(localModifierPairs.length?localModifierPairs.every(pair=>pair.measuredPacketSavings):pairs.some(pair=>pair.measuredPacketSavings));
 const median=values=>values.length?values.sort((a,b)=>a-b)[Math.floor(values.length/2)]:null;
 const successful=pairs.filter(pair=>experiment==='packet-size'?pair.measuredPacketSavings:pair.controlPass&&pair.candidatePass);
 const controlMedianMs=median(successful.map(pair=>pair.controlMs)),candidateMedianMs=median(successful.map(pair=>pair.candidateMs));
 const latencyImproved=controlMedianMs!==null&&candidateMedianMs<controlMedianMs;
 return {measurement:'real-model interpretation through atomic cart application; no microphone, browser paint or cache; pacing only between trials',experiment,requestPaceMs,model,repeats,maxRequests,requests,corpusSHA:menuHash(selected),complete,accuracyPreserved,noExtraCalls,instructionParity,measuredPacketSavings,latencyImproved,rolloutRecommended:accuracyPreserved&&noExtraCalls&&instructionParity&&latencyImproved&&(experiment!=='packet-size'||measuredPacketSavings),controlMedianMs,candidateMedianMs,eligible:successful.length,pairs,trials};
}

async function main(args){
 const live=args.includes('--live');const value=(name,fallback)=>{const index=args.indexOf(name);return index<0?fallback:args[index+1];};
 const repeats=Number(value('--repeats','1')),maxRequests=Number(value('--max-requests','160')),experiment=value('--experiment','parallelism'),requestPaceMs=Number(value('--pace-ms','0'));
 if(!['parallelism','packet-size'].includes(experiment))throw Error('Invalid benchmark experiment');
 const corpus=experiment==='packet-size'?JSON.parse(await fs.readFile(new URL('../evals/menu-four-drink-packet-regression.json',import.meta.url),'utf8')):cases;
 const selected=validateMenuCases(corpus);
 if(!live){console.log(JSON.stringify({live:false,cases:selected.caseCount,repeats,maxRequests,inferenceCalls:0}));return;}
 const root=fileURLToPath(new URL('../',import.meta.url));
 const output=resolveReportOutput(root,value('--output',undefined),`parallel-add-${Date.now()}.json`);await preflightReportOutput(output);
 if(existsSync(new URL('../.env',import.meta.url)))process.loadEnvFile(fileURLToPath(new URL('../.env',import.meta.url)));
 if(!process.env.OPENROUTER_API_KEY)throw Error('Missing configured OpenRouter credentials');
 const files=['src/adapters/menu-add-batch.mjs','src/adapters/menu-decider.mjs','src/adapters/menu-identity.mjs','src/adapters/menu-boundary-locator.mjs','scripts/benchmark-add-parallelism.mjs',...(experiment==='packet-size'?['evals/menu-four-drink-packet-regression.json']:[])];
 const fingerprint=async()=>menuHash(await Promise.all(files.map(async file=>[file,await fs.readFile(new URL('../'+file,import.meta.url),'utf8')])));
 const sourceSHA=await fingerprint(),startedAt=new Date().toISOString();
 const report=await compareAddParallelism({apiKey:process.env.OPENROUTER_API_KEY,model:process.env.DECISION_MODEL??DEFAULT_MODEL,repeats,maxRequests,selected:selected.cases,experiment,requestPaceMs});
 report.manifest={startedAt,finishedAt:new Date().toISOString(),sourceSHA,sourceChangedDuringRun:sourceSHA!==await fingerprint(),runtime:process.version};
 if(report.manifest.sourceChangedDuringRun)report.rolloutRecommended=false;
 await fs.writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,complete:report.complete,accuracyPreserved:report.accuracyPreserved,noExtraCalls:report.noExtraCalls,instructionParity:report.instructionParity,measuredPacketSavings:report.measuredPacketSavings,rolloutRecommended:report.rolloutRecommended,requests:report.requests,pairs:report.pairs},null,2));
}
if(process.argv[1]===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(()=>{console.error('Parallelism benchmark failed; check bounds, credentials, budget and output.');process.exitCode=2;});
