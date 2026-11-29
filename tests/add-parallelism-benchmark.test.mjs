import test from 'node:test';
import assert from 'node:assert/strict';
import {cases,compareAddParallelism} from '../scripts/benchmark-add-parallelism.mjs';

const fakeFetch=async(url,init)=>{
 const {questions}=JSON.parse(init.body);
 const plans=['407:Hot','406:Hot','2121255:Iced','409:Hot'];
 const answers=Object.fromEntries(Object.entries(questions).map(([key,question])=>{
  const match=key.match(/^c(\d+)_(.*)$/);
  const value=match?{coverage:'complete',action:'add',group:'group_0',identity:plans[Number(match[1])],quantity:'1',size:'unchanged'}[match[2]]:'split';
  const options=Object.keys(question.criteria);assert.ok(options.includes(value));
  return [key,{type:'choice',choice:value,probabilities:Object.fromEntries(options.map(option=>[option,option===value?.99:.01/(options.length-1)]))}];
 }));
 return Response.json({answers});
};

test('parallel benchmark pairs repeats correctly and counts real dispatches for both widths',async()=>{
 const report=await compareAddParallelism({apiKey:'fixture',selected:[cases[0],cases[3]],repeats:2,maxRequests:30,fetchImpl:fakeFetch});
 assert.equal(report.complete,true);
 assert.equal(report.accuracyPreserved,true);
 assert.equal(report.noExtraCalls,true);
 assert.equal(report.pairs.length,4);
 assert.deepEqual(report.pairs.map(pair=>pair.repeat),[0,0,1,1]);
 assert.equal(report.requests,16);
 for(const pair of report.pairs)assert.equal(pair.controlRequests,pair.candidateRequests);
});

test('exhausting benchmark budget cannot appear as an accurate zero-call win',async()=>{
 let calls=0;
 const report=await compareAddParallelism({apiKey:'fixture',selected:[cases[0]],maxRequests:1,fetchImpl:async(...args)=>{calls++;return fakeFetch(...args);}});
 assert.equal(calls,1);
 assert.equal(report.requests,1);
 assert.equal(report.complete,false);
 assert.equal(report.accuracyPreserved,false);
 assert.equal(report.noExtraCalls,false);
 assert.equal(report.rolloutRecommended,false);
});

test('packet experiment compares size two versus four without increasing concurrency',async()=>{
 const pauses=[];
 const report=await compareAddParallelism({apiKey:'fixture',selected:[cases[3]],experiment:'packet-size',maxRequests:10,requestPaceMs:1000,pause:async ms=>{pauses.push(ms);},fetchImpl:fakeFetch});
 assert.equal(report.complete,true);
 assert.equal(report.accuracyPreserved,true);
 assert.equal(report.noExtraCalls,true);
 assert.equal(report.requests,5);
 assert.equal(report.pairs[0].controlRequests,3);
 assert.equal(report.pairs[0].candidateRequests,2);
 assert.deepEqual(report.trials.map(trial=>trial.questionCounts),[[3,12,12],[3,24]]);
 assert.equal(report.pairs[0].measuredPacketSavings,true);
 assert.equal(report.measuredPacketSavings,true);
 assert.equal(report.instructionParity,true);
 assert.deepEqual(report.trials.map(trial=>trial.addBatchSize),[2,4]);
 assert.deepEqual(report.trials.map(trial=>trial.addBatchConcurrency),[1,1]);
 assert.equal(pauses.length,2);
 assert.ok(pauses.every(ms=>ms>0));
});

test('packet experiment cannot recommend rollout on equal calls alone',async()=>{
 let calls=0;
 const report=await compareAddParallelism({apiKey:'fixture',selected:[cases[0]],experiment:'packet-size',fetchImpl:async(...args)=>{
  if(++calls===1)await new Promise(resolve=>setTimeout(resolve,25));
  return fakeFetch(...args);
 }});
 assert.equal(report.accuracyPreserved,true);
 assert.equal(report.noExtraCalls,true);
 assert.equal(report.measuredPacketSavings,false);
 assert.equal(report.rolloutRecommended,false);
});
