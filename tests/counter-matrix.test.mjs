import test from 'node:test';
import assert from 'node:assert/strict';
import {counterScenarios} from '../src/evals/counter-scenarios.mjs';
import {correctTranscript} from '../src/application/transcript.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
import {interpretLocal} from '../src/domain/local-interpreter.mjs';
import {cartDifferences} from '../src/evals/cart-facts.mjs';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};

const groups=Map.groupBy(counterScenarios(),([suite])=>suite);
for(const [suite,cases] of groups)test(suite+' · '+cases.length+' counter scenarios',()=>{
  const failures=[];
  for(const [,seed,heard,expected] of cases){
    const order=seed.length?applyCommands(createOrder(),seed):createOrder();
    const text=correctTranscript(heard,order);
    const result=interpretLocal({order,text},menu);
    if(!expected || !result){
      if(expected!==result)failures.push([heard,expected?'deferred':'unsafe commit']);
      continue;
    }
    const errors=cartDifferences(applyCommands(order,result),result,applyCommands(order,expected),expected);
    if(errors.length)failures.push([heard,errors]);
  }
  assert.equal(failures.length,0,JSON.stringify(failures.slice(0,4)));
});
