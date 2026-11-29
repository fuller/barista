import test from 'node:test';
import assert from 'node:assert/strict';
import timelines from '../evals/voice-preparation-timelines.json' with {type:'json'};
import menu from '../evals/menu-selection-dev.json' with {type:'json'};
import {parseVoiceBenchmarkArgs,runVoiceBenchmark,selectTimelines,summarizeVoiceRollout} from '../scripts/benchmark-voice-preparation.mjs';

test('fixture replays real preparation without network and captures gains and wasted work',async()=>{
 const {selected}=selectTimelines(timelines,menu);
 const report=await runVoiceBenchmark(selected,{fetchImpl:()=>assert.fail('Fixture must not call the network')});
 assert.equal(report.upstreamRequests,0);
 assert.equal(report.pass,true);
 const [control,candidate]=report.conditions;
 assert.ok(candidate.discardedRequests>control.discardedRequests);
 assert.ok(candidate.discardedRequestsAbortedBeforeHeaders>0);
 const trial=(timelineId,delayMs)=>report.results.find(row=>row.timelineId===timelineId&&row.delayMs===delayMs);
 assert.equal(trial('endpoint-gap',300).attempts.at(-1).disposition,'reused');
 assert.equal(trial('slow-endpoint',300).readyAtFinal,true);
 assert.equal(trial('slow-endpoint',300).finalToCartMs,0);
 assert.equal(trial('punctuation-revision',650).attempts[0].disposition,'discarded');
 assert.equal(trial('long-multiple-pauses',300).attempts.filter(attempt=>attempt.kind==='speculative').length,2);
 for(const id of ['withdrawn-speech','cart-revision-change']){
  const row=trial(id,300);
  assert.equal(row.finalToCartMs,null);
  assert.ok(row.attempts.length>0);
  assert.ok(row.attempts.every(attempt=>attempt.disposition==='discarded'));
 }
 assert.ok(report.pairedCart.some(row=>row.savedMs>0));
 assert.ok(report.pairedCart.some(row=>row.savedMs<0));
});

test('live mode requires an explicit request ceiling shared by both conditions',async()=>{
 assert.throws(()=>parseVoiceBenchmarkArgs(['--live']),/requires --max-requests/);
 assert.throws(()=>parseVoiceBenchmarkArgs(['--live','--max-requests','251']),/bounds/);
 assert.throws(()=>parseVoiceBenchmarkArgs(['--repeats','5']),/bounds/);
 const quick={id:'budget',caseId:'plain-latte',interims:[[1,'a latte']],endMs:2};
 const {selected}=selectTimelines([quick],menu);
 const report=await runVoiceBenchmark(selected,{
  live:true,maxRequests:1,apiKey:'test-only-secret',
  fetchImpl:async()=>Response.json({}),
  adapterFactory:({fetchImpl})=>({async interpretTurn(_input,{signal}){
   await fetchImpl('/decisions',{signal});
   return {commands:[{type:'add-menu',identity:'407:Hot',size:null,quantity:1}],clarification:null};
  }}),
 });
 assert.equal(report.upstreamRequests,1);
 assert.equal(report.results[0].pass,true);
 assert.equal(report.results[1].pass,false);
 assert.equal(report.results[1].requestBudgetDenials,1);
 assert.doesNotMatch(JSON.stringify(report),/test-only-secret/);
});


test('rollout requires complete correct live evidence with faster cart and no additional calls',()=>{
 const arm=(delayMs,medianMs)=>({
  delayMs,trials:2,passed:2,unsafeMutations:0,requestBudgetDenials:0,requests:5,discardedRequests:1,
  finalToCart:{count:1,medianMs},
 });
 const report={
  mode:'live',pass:true,expectedTrialsPerCondition:2,conditions:[arm(650,410),arm(300,320)],
  pairedCart:[{timelineId:'endpoint-gap',repeat:0,savedMs:90}],
 };
 assert.deepEqual(summarizeVoiceRollout(report),{rolloutRecommended:true,reasons:[]});
 const changes=[
  [{requests:6},'total_requests_increased'],
  [{discardedRequests:2},'discarded_requests_increased'],
  [{trials:1,passed:1},'incomplete_trials'],
  [{requestBudgetDenials:1},'request_budget_denied'],
  [{passed:1},'correctness_failed'],
  [{unsafeMutations:1},'correctness_failed'],
  [{finalToCart:{count:0,medianMs:null}},'incomplete_cart_pairs'],
  [{finalToCart:{count:1,medianMs:420}},'median_cart_latency_not_improved'],
 ];
 for(const [change,reason] of changes){
  const evaluation={...report,conditions:[report.conditions[0],{...report.conditions[1],...change}]};
  assert.deepEqual(summarizeVoiceRollout(evaluation),{rolloutRecommended:false,reasons:[reason]});
 }
 assert.deepEqual(summarizeVoiceRollout({...report,mode:'fixture'}),{
  rolloutRecommended:false,reasons:['live_evidence_required'],
 });
});
