import test from 'node:test';
import assert from 'node:assert/strict';
import {shadowLocal} from '../scripts/shadow-local.mjs';

const apiKey='private-key';
const live=['--live','--max-requests','20'];

test('offline sampling is reproducible, unique, and content free',async()=>{
  let calls=0;
  const options={apiKey,fetchImpl:()=>{calls++;}};
  const run=seed=>shadowLocal(['--seed',seed,'--limit','4'],options);
  const report=await run('1');
  assert.deepEqual(report,await run('1'));
  assert.notDeepEqual(report.results,(await run('2')).results);
  assert.equal(new Set(report.results.map(row=>row.turnId)).size,4);
  assert.equal(report.requests,0);
  assert.equal(calls,0);
  assert.ok(report.results.every(row=>row.status==='offline'));
  assert.doesNotMatch(JSON.stringify(report),/private-key|instructions|transcript|latte|menuItems/i);
});

test('requires explicit live opt-in, positive finite budget and credentials',async()=>{
  for(const args of [['--live'],['--max-requests','2'],['--live','--max-requests','0'],
    ['--live','--max-requests','1.5'],['--live','--max-requests','Infinity'],
    ['--limit','0'],['--corpus','external.json'],['--seed','-2']]){
    await assert.rejects(shadowLocal(args,{apiKey}));
  }
  await assert.rejects(shadowLocal(live,{apiKey:''}));
});

const continued=questions=>Response.json({answers:Object.fromEntries(Object.entries(questions).map(([key,q])=>
  [key,{type:'choice',choice:'continue',probabilities:Object.fromEntries(Object.keys(q.criteria).map(k=>[k,k==='continue'?1:0]))}]))});

test('physical budget stops a multi-call turn before another fetch',async()=>{
  let calls=0;
  const report=await shadowLocal(['--seed','2','--live','--max-requests','1','--limit','4'],{apiKey,fetchImpl:async(url,init)=>{
    calls++;
    return continued(JSON.parse(init.body).questions);
  }});
  assert.equal(calls,1);
  assert.equal(report.requests,1);
  assert.equal(report.results[0].status,'budget');
  assert.equal(report.results.length,1);
});

test('remote clarifications and failures stay distinct and redact provider errors',async()=>{
  let calls=0;
  const report=await shadowLocal([...live,'--seed','2','--limit','2'],{apiKey,fetchImpl:async()=>{
    if(++calls===1)return Response.json({truncated:true});
    throw new Error('private-key customer text');
  }});
  assert.deepEqual(report.results.map(row=>row.status),['clarification','error']);
  assert.doesNotMatch(JSON.stringify(report),/private-key|customer text|instructions|transcript/i);
});

test('same remote cart matches while another quantity changes lines and subtotal',async()=>{
  for(const quantity of ['1','2']){
    const report=await shadowLocal([...live,'--seed','9','--limit','1'],{apiKey,fetchImpl:async(url,init)=>{
      const {questions}=JSON.parse(init.body);
      const plan={c0_action:'add',c0_coverage:'complete',c0_group:'group_0',c0_quantity:quantity,c0_identity:'2121255:Iced',c0_size:'unchanged'};
      return Response.json({answers:Object.fromEntries(Object.entries(questions).map(([key,q])=>{
        const choice=plan[key];
        return [key,{type:'choice',choice,probabilities:Object.fromEntries(Object.keys(q.criteria).map(k=>[k,k===choice?1:0]))}];
      }))});
    }});
    const [row]=report.results;
    assert.equal(row.turnId,'late-start-1');
    assert.equal(row.status,quantity==='1'?'match':'different');
    if(quantity==='1')assert.deepEqual(row.differences,[]);
    else{
      assert.ok(row.differences.includes('lines'));
      assert.ok(row.differences.includes('subtotal'));
    }
  }
});

test('a discarded batch attempt spends budget before sequential fallback',async()=>{
  let calls=0;
  const report=await shadowLocal(['--live','--max-requests','1','--seed','9'],{apiKey,fetchImpl:async()=>{
    calls++;
    return Response.json({truncated:true});
  }});
  assert.equal(calls,1);
  assert.equal(report.requests,1);
  assert.equal(report.results[0].status,'budget');
});
