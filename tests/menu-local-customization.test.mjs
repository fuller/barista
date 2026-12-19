import assert from 'node:assert/strict';
import test from 'node:test';
import {gradeMenuResult} from '../src/evals/menu-runner.mjs';
import corpus from '../evals/menu-local-customization-regression.json' with {type:'json'};
import {buildMenuIdentityPacket} from '../src/adapters/menu-identity.mjs';
import {buildMenuIdentityGroups,createMenuDeciderAdapter} from '../src/adapters/menu-decider.mjs';
import {createOrder,applyCommands} from '../src/domain/order.mjs';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};

const group=buildMenuIdentityGroups(directory.products).find(group=>group.label==='Beverage');
const text='one latte with oat milk and one americano and one cold brew with vanilla and one cappuccino';
const identities=['407:Hot','406:Hot','2121255:Iced','409:Hot'];

test('local flavor guidance distinguishes generic bases from fully named specialty products only in the current profile',()=>{
 const question=buildMenuIdentityPacket({group,text:'one cold brew with vanilla',questionProfile:'lean-v10'}).questions.identity;
 assert.match(question.instructions,/^First select/);
 assert.match(question.instructions,/cold brew with vanilla/i);
 assert.match(question.instructions,/never infer.*sweet cream/i);
 assert.match(question.instructions,/full.*menu name.*authoritative/i);
 for(const id of ['2121255:Iced','2121859:Iced','2123880:Iced'])assert.ok(question.criteria[id]);
 for(const questionProfile of ['lean-v8','lean-v9'])assert.doesNotMatch(buildMenuIdentityPacket({group,text,questionProfile}).questions.identity.instructions,/cold brew with vanilla/i);
});

test('four independent customized drinks commit atomically in two calls and retain local notes',async()=>{
 let calls=0;
 const adapter=createMenuDeciderAdapter({apiKey:'fixture',scheduling:'guarded-overlap',fetchImpl:async(url,init)=>{
  calls++;const {questions}=JSON.parse(init.body);
  const answers=Object.fromEntries(Object.entries(questions).map(([key,question])=>{
   let choice;
   if(/^b\d+$/.test(key))choice='split';
   else{
    const [,index,field]=key.match(/^c(\d+)_(.*)$/);
    if(field==='identity')assert.match(question.instructions,/cold brew with vanilla/i);
    choice={coverage:'complete',action:'add',group:group.id,identity:identities[Number(index)],quantity:'1',size:'unchanged'}[field];
   }
   const keys=Object.keys(question.criteria);assert.ok(keys.includes(choice));
   return [key,{type:'choice',choice,probabilities:Object.fromEntries(keys.map(key=>[key,key===choice?1:0]))}];
  }));
  return Response.json({answers});
 }});
 const before=createOrder(),result=await adapter.interpretTurn({text,order:before});
 assert.equal(result.clarification,null);assert.equal(calls,2);assert.equal(result.metrics.totalRequests,2);
 const after=applyCommands(before,result.commands);
 const {expected}=corpus.cases.find(c=>c.text===text);
 assert.equal(expected.items.filter(item=>item.drink).length,4);
 assert.deepEqual(gradeMenuResult({before,after,result,expected}).failures,[]);
 assert.equal(after.revision,before.revision+1);assert.equal((before.menuItems??[]).length,0);
 assert.deepEqual(after.menuItems.map(item=>item.identity),identities);
 assert.deepEqual(after.menuItems.map(item=>item.instructions),[['one latte with oat milk '],['and one americano '],['and one cold brew with vanilla '],['and one cappuccino']]);
 assert.match(after.menuItems[0].instructions.join(' '),/oat milk/);
 assert.doesNotMatch(after.menuItems[0].instructions.join(' '),/vanilla/);
 assert.match(after.menuItems[2].instructions.join(' '),/vanilla/);
 assert.doesNotMatch(after.menuItems[2].instructions.join(' '),/oat milk/);
});
