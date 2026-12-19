import {modifierFeedback} from '../src/application/modifier-feedback.mjs';
import assert from 'node:assert/strict';
import test from 'node:test';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
import {gradeMenuResult,validateMenuCases} from '../src/evals/menu-runner.mjs';
import corpus from '../evals/menu-local-customization-regression.json' with {type:'json'};

const drink={shots:3,layers:['Signature Espresso','Oatmilk'],accents:[],unitCents:650,plain:false};
const gold={identity:'407:Iced',size:null,quantity:1,instructionIncludes:['latte'],drink};
const expected={outcome:'commit',items:[gold]};
const before=createOrder();
function grade(instructions,goal=expected){
 const commands=[{type:'add-menu',identity:gold.identity,instructions}];
 return gradeMenuResult({before,after:applyCommands(before,commands),result:{commands},expected:goal});
}
test('retaining the right words cannot pass with a wrong recipe, price or plain eligibility',()=>{
 const instructions=['a latte with oat milk and an extra shot'];
 assert.equal(grade(instructions).pass,true);
 for(const [field,value] of Object.entries({shots:2,layers:['Signature Espresso','2% Milk'],accents:[['vanilla',1]],unitCents:525,plain:true})){
  const result=grade(instructions,{...expected,items:[{...gold,drink:{...drink,[field]:value}}]});
  assert.deepEqual(result.failures,[{code:'wrong_drink_'+field,itemIndex:0}]);
 }
 assert.equal(grade(['an iced oat milk latte with an extra shot']).pass,true);
});
test('the corpus rejects malformed ingredient expectations before inference',()=>{
 for(const invalid of [null,{}, {...drink,shots:-1},{...drink,unitCents:1.23},{...drink,layers:[false]},{...drink,accents:[['vanilla']]},{...drink,plain:'yes'}]){
  assert.throws(()=>validateMenuCases([{...corpus.cases[0],expected:{...expected,items:[{...gold,drink:invalid}]}}]),/drink/);
 }
});
test('latte journeys verify the compiled commands against independent recipe and quote outcomes',async()=>{
 const {latteTurn}=await import('./support/latte-turn.mjs');
 const journeys=corpus.cases.filter(c=>c.tags.includes('recipe-journey'));
 assert.equal(journeys.length,4);
 for(const c of journeys){
  const order=c.seedCommands.length?applyCommands(before,c.seedCommands):before;
  const {result,skus}=await latteTurn(JSON.stringify({turnId:c.id,baseRevision:order.revision,order,text:c.text}));
  assert.equal(result.clarification,null,c.id);
  const after=applyCommands(order,result.commands);
  const score=gradeMenuResult({before:order,after,result,expected:c.expected});
  assert.deepEqual(score.failures,[],c.id);
  assert.deepEqual(skus,[],c.id);
 }
});

test('spoken resize confirms a proven plain edit without hiding unrecognized changes',()=>{
 const initial=applyCommands(before,[{type:'add-menu',identity:'407:Hot',instructions:['a latte']}]);
 for(const [text,warning] of [['make it tall',false],['make it tall with moonbeam sprinkles',true]]){
  const commands=[{type:'update-menu',itemId:'menu-1',changes:{size:'Tall',instructions:['a latte',text]}}];
  const after=applyCommands(initial,commands);
  assert.equal(modifierFeedback(initial,after,commands).includes('couldn’t apply'),warning,text);
 }
});
