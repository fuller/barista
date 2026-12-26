import assert from 'node:assert/strict';
import {cartDifferences} from './cart-facts.mjs';
import {correctTranscript} from '../application/transcript.mjs';
import {createOrder,applyCommands} from '../domain/order.mjs';

const provider = Symbol('remote');
const offline = {local:true, fetchImpl:()=>{throw provider;}};
export const distribution = values => {
  values.sort((a,b)=>a-b);
  const ms = q => values.length ? +values[Math.ceil(values.length*q)-1].toFixed(3) : null;
  return {samples:values.length,p50:ms(.5),p95:ms(.95)};
};

async function route(client,input) {
  const start = performance.now();
  try {
    const result = await client(input,offline);
    const order = applyCommands(input.order,result.commands);
    const ms = performance.now()-start;
    assert.equal(result.metrics.totalRequests,0);
    assert.equal(result.source,'local');
    return {order,commands:result.commands,ms};
  } catch(error) {
    if(error!==provider) throw error;
    return {ms:performance.now()-start};
  }
}

export async function evaluate(client,dialogs,verbose,summary,transcribe=correctTranscript) {
  const turns=[], failures=[], misses=[];
  let whole=0, guards=0;
  const ids=summary.ids;
  for(const {id,turns:steps} of dialogs) {
    assert.ok(id && !ids.has(id) && steps.length);
    ids.add(id);
    let gold=createOrder(), order=gold, complete=true;
    for(const [index,[raw,expected]] of steps.entries()) {
      assert.ok(raw.trim() && (expected===null || expected.length));
      const turnId=id+'-'+(index+1);
      const input={order,text:transcribe(raw,order),turnId};
      const original=structuredClone(input);
      const result=await route(client,input);
      assert.deepEqual(input,original);
      if(expected) gold=applyCommands(gold,expected);
      else {assert.equal(index,steps.length-1,'required deferral must end the dialogue');guards++;}
      const local=!!result.order;
      turns.push({input,local});
      summary.replay.push({input,expected,local});
      if(!local) {
        complete=false;
        if(expected) misses.push(turnId);
        order=gold;
        continue;
      }
      const errors=cartDifferences(result.order,result.commands,gold,expected);
      if(errors.length) {
        failures.push({turnId,errors});
        complete=false;
        order=gold;
      } else {
        order=result.order;
        summary.handled.add(turnId);
      }
    }
    if(complete) whole++;
  }
  const local=turns.filter(t=>t.local).length;
  const localTimes=[],fallbackTimes=[];
  for(let round=0;round<12;round++) {
    for(const turn of turns) {
      const result=await route(client,turn.input);
      assert.equal(!!result.order,turn.local);
      if(round>=2)(turn.local?localTimes:fallbackTimes).push(result.ms);
    }
  }
  const correct=local-failures.length;
  summary.local.push(...localTimes);
  summary.remote.push(...fallbackTimes);
  summary.correct+=correct;
  summary.turns+=turns.length;
  summary.whole+=whole;
  summary.dialogs+=dialogs.length;
  summary.guards+=guards;
  summary.deferred+=turns.length-local;
  return {turns:turns.length,guards,local,correct,localPct:+(100*correct/turns.length).toFixed(1),
    deferred:turns.length-local,whole,dialogs:dialogs.length,failures,...(verbose?{misses}:{}),
    localCartMs:distribution(localTimes),deferMs:distribution(fallbackTimes)};
}

export const summary=()=>({ids:new Set(),handled:new Set(),replay:[],turns:0,correct:0,deferred:0,guards:0,whole:0,dialogs:0,local:[],remote:[]});
export function report({ids,local,remote,replay,handled,...counts}){
  const ms=[...local,...remote].reduce((a,b)=>a+b,0)/(local.length+remote.length);
  const accepted=counts.turns-counts.deferred;
  return {...counts,wrong:accepted-counts.correct,precisionPct:accepted?+(100*counts.correct/accepted).toFixed(2):null,localPct:+(100*counts.correct/counts.turns).toFixed(1),localCartMs:distribution(local),
    meanProcessingMs:+ms.toFixed(4)};
}
