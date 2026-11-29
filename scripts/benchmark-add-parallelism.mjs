import fs from 'node:fs/promises';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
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

export async function compareAddParallelism({apiKey,model=DEFAULT_MODEL,repeats=1,maxRequests=160,fetchImpl=fetch,selected=cases}={}){
 validateMenuCases(selected);
 if(!Number.isInteger(repeats)||repeats<1||repeats>5||!Number.isInteger(maxRequests)||maxRequests<1||maxRequests>250)throw Error('Invalid benchmark bounds');
 let requests=0;const trials=[];
 trialLoop: for(let repeat=0;repeat<repeats;repeat++)for(const c of selected){
  for(const width of repeat%2?[2,1]:[1,2]){
   if(requests>=maxRequests)break trialLoop;
   const report=await runMenuEvaluation([c],{apiKey,model,profile:'lean-v10',maxRequests:maxRequests-requests,concurrency:1,fetchImpl,adapterFactory:options=>createMenuDeciderAdapter({...options,scheduling:'guarded-overlap',addBatchConcurrency:width})});
   requests+=report.summary.requests;
   trials.push({...report.results[0],caseId:c.id,repeat,width});
  }
 }
 const pairs=trials.filter(t=>t.width===1).map(control=>{
  const candidate=trials.find(t=>t.width===2&&t.caseId===control.caseId&&t.repeat===control.repeat);
  if(!candidate)return {caseId:control.caseId,repeat:control.repeat,controlPass:control.pass,candidatePass:false,extraRequests:null};
  return {caseId:control.caseId,repeat:control.repeat,controlPass:control.pass,candidatePass:candidate.pass,controlMs:control.latencyMs,candidateMs:candidate.latencyMs,savedMs:control.latencyMs-candidate.latencyMs,controlRequests:control.requestCount,candidateRequests:candidate.requestCount,extraRequests:candidate.requestCount-control.requestCount};
 });
 const complete=trials.length===selected.length*repeats*2;
 const accuracyPreserved=complete&&pairs.every(pair=>pair.controlPass&&pair.candidatePass);
 const noExtraCalls=complete&&pairs.every(pair=>pair.extraRequests!==null&&pair.extraRequests<=0);
 const median=values=>values.length?values.sort((a,b)=>a-b)[Math.floor(values.length/2)]:null;
 const successful=pairs.filter(pair=>pair.controlPass&&pair.candidatePass);
 const controlMedianMs=median(successful.map(pair=>pair.controlMs)),candidateMedianMs=median(successful.map(pair=>pair.candidateMs));
 const latencyImproved=controlMedianMs!==null&&candidateMedianMs<controlMedianMs;
 return {measurement:'real-model interpretation through atomic cart application; no microphone, browser paint or cache',model,repeats,maxRequests,requests,corpusSHA:menuHash(selected),complete,accuracyPreserved,noExtraCalls,latencyImproved,rolloutRecommended:accuracyPreserved&&noExtraCalls&&latencyImproved,controlMedianMs,candidateMedianMs,eligible:successful.length,pairs,trials};
}

async function main(args){
 const live=args.includes('--live');const value=(name,fallback)=>{const index=args.indexOf(name);return index<0?fallback:args[index+1];};
 const repeats=Number(value('--repeats','1')),maxRequests=Number(value('--max-requests','160'));
 const selected=validateMenuCases(cases);
 if(!live){console.log(JSON.stringify({live:false,cases:selected.caseCount,repeats,maxRequests,inferenceCalls:0}));return;}
 const root=fileURLToPath(new URL('../',import.meta.url));
 const output=resolveReportOutput(root,value('--output',undefined),`parallel-add-${Date.now()}.json`);await preflightReportOutput(output);
 if(existsSync(new URL('../.env',import.meta.url)))process.loadEnvFile(fileURLToPath(new URL('../.env',import.meta.url)));
 if(!process.env.OPENROUTER_API_KEY)throw Error('Missing configured OpenRouter credentials');
 const files=['src/adapters/menu-add-batch.mjs','src/adapters/menu-decider.mjs','scripts/benchmark-add-parallelism.mjs'];
 const fingerprint=async()=>menuHash(await Promise.all(files.map(async file=>[file,await fs.readFile(new URL('../'+file,import.meta.url),'utf8')])));
 const sourceSHA=await fingerprint(),startedAt=new Date().toISOString();
 const report=await compareAddParallelism({apiKey:process.env.OPENROUTER_API_KEY,model:process.env.DECISION_MODEL??DEFAULT_MODEL,repeats,maxRequests});
 report.manifest={startedAt,finishedAt:new Date().toISOString(),sourceSHA,sourceChangedDuringRun:sourceSHA!==await fingerprint(),runtime:process.version};
 await fs.writeFile(output,JSON.stringify(report,null,2)+'\n',{flag:'wx'});
 console.log(JSON.stringify({output,complete:report.complete,accuracyPreserved:report.accuracyPreserved,noExtraCalls:report.noExtraCalls,rolloutRecommended:report.rolloutRecommended,requests:report.requests,pairs:report.pairs},null,2));
}
if(process.argv[1]===fileURLToPath(import.meta.url))main(process.argv.slice(2)).catch(()=>{console.error('Parallelism benchmark failed; check bounds, credentials, budget and output.');process.exitCode=2;});
