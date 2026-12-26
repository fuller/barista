import test from 'node:test';
import assert from 'node:assert/strict';
import {correctTranscript} from '../src/application/transcript.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
const empty=createOrder();
const latte=applyCommands(empty,[{type:'add-menu',identity:'407:Hot',size:'Grande'}]);
const structured=applyCommands(empty,[{type:'add',productId:'latte'}]);
const multiple=applyCommands(latte,[{type:'add',productId:'latte'}]);

test('native speech can mistake foam for phone only on a single foamy hot drink',()=>{
 const heard='remove the phone please';
 const edited=applyCommands(latte,[{type:'update-menu',itemId:'menu-1',changes:{instructions:['extra shot','light milk']}}]);
 assert.equal(correctTranscript(heard,edited),'remove the foam please');
 assert.equal(correctTranscript('Remove the phone, please.',latte),'Remove the foam, please.');
 const without=applyCommands(edited,[{type:'update-menu',itemId:'menu-1',changes:{instructions:['extra shot','light milk','no foam']}}]);
 for(const order of [empty,multiple,without,{...latte,confirmed:true},
   applyCommands(empty,[{type:'add-menu',identity:'407:Hot',quantity:2}]),
   applyCommands(empty,[{type:'add-menu',identity:'407:Iced'}]),
   applyCommands(empty,[{type:'add-menu',identity:'406:Hot'}])]){
  assert.equal(correctTranscript(heard,order),heard);
 }
 assert.equal(correctTranscript(heard,latte,true),heard);
 for(const text of ['Remove the phone number','remove my phone','remove the phone from the counter','Remove the phone?','do not remove the phone']){
  assert.equal(correctTranscript(text,latte),text);
 }
});

test('speech repairs preserve surrounding quantities, instructions and punctuation and are idempotent',()=>{
 for(const [heard,wanted] of [
  ['One Trent a cold brew and a shaken espresso with half the syrup.','One trenta cold brew and a shaken espresso with half the syrup.'],
  ['Two Trenti iced coffees','Two trenta iced coffees'],
  ['A caramel marshmallow with no vanilla and extra caramel drizzle.','A caramel macchiato with no vanilla and extra caramel drizzle.'],
  ['One tall caramel marshmallow to go','One tall caramel macchiato to go'],
  ['Have the milk.','Halve the milk.'],
  ['Could you have the milk please?','Could you halve the milk please?'],
  ['Could you half the milk please?','Could you halve the milk please?'],
  ['Please half the milk in my latte.','Please halve the milk in my latte.'],
  ['Actually, hard the milk for me.','Actually, halve the milk for me.'],
 ]){
  assert.equal(correctTranscript(heard,latte),wanted);
  assert.equal(correctTranscript(wanted,latte),wanted);
 }
 assert.equal(correctTranscript('have the milk',structured),'halve the milk');
});

test('milk amounts require a single current milk drink and no pending clarification',()=>{
 for(const order of [empty,multiple,{...latte,confirmed:true},
   applyCommands(empty,[{type:'add',productId:'americano'}]),
   applyCommands(empty,[{type:'add-menu',identity:'2121255:Iced',size:'Grande'}]),
   {...latte,menuItems:[{...latte.menuItems[0],instructions:['no milk']}]}]){
  assert.equal(correctTranscript('Have the milk.',order),'Have the milk.');
 }
 assert.equal(correctTranscript('Have the milk.',latte,true),'Have the milk.');
 for(const text of ['Please half the milk.', 'Actually, hard the milk for me.']){
  assert.equal(correctTranscript(text,latte,true),text);
  assert.equal(correctTranscript(text,multiple),text);
 }
});

test('real milk requests, ingredient names, unsupported sizes and names survive speech correction',()=>{
 for(const text of ['Can I have the milk on the side?', 'I’ll have the milk','Can I have the milk steamed',
  'Have the milk with the coffee','Have the milk?','Don’t have the milk','Have the milk and add a shot',
  'A caramel marshmallow latte','Add caramel marshmallow syrup','A latte with caramel marshmallow',
  'A hot chocolate with marshmallow syrup','One Trent a latte','Get Trent a cold brew','For Trent a cold brew',
  'Hold the caramel marshmallow','I want a latte with no vanilla','Quote “have the milk”']){
  assert.equal(correctTranscript(text,latte),text);
 }
});

test('question punctuation and split size sounds retain drink boundaries',()=>{
 assert.equal(correctTranscript('Could I get an iced caramel marshmallow?',empty),'Could I get an iced caramel macchiato?');
 assert.equal(correctTranscript('A trend to cold brew with light ice.',empty),'A trenta cold brew with light ice.');
 assert.equal(correctTranscript('A trend to cold weather',empty),'A trend to cold weather');
 assert.equal(correctTranscript('A caramel marshmallow with sprinkles on my hot chocolate',empty),'A caramel marshmallow with sprinkles on my hot chocolate');
 assert.equal(correctTranscript('A latte and a Trent a cold brew',empty),'A latte and a trenta cold brew');
 assert.equal(correctTranscript('Have the milk.',{...latte,menuItems:[{...latte.menuItems[0],quantity:2}]}),'Have the milk.');
});

test('sound-alike drink names are corrected only in drink position, including size and form',()=>{
 assert.equal(correctTranscript('Make it a grande caramel marshyato with no drizzle.',empty),'Make it a grande caramel macchiato with no drizzle.');
 assert.equal(correctTranscript('Add marshmallow syrup to a caramel latte.',empty),'Add marshmallow syrup to a caramel latte.');
 assert.equal(correctTranscript('A mocha with caramel marshmallow syrup and oat milk',empty),'A mocha with caramel marshmallow syrup and oat milk');
 assert.equal(correctTranscript('Half the milk.',latte),'Half the milk.');
 for(const text of ['Half the milk in my latte.', 'Could you half the milk on the side?', 'Please hard the milk and add a shot.']){
  assert.equal(correctTranscript(text,latte),text);
 }
});

test('an ingredient list or a modifier target does not start a new drink',()=>{
 for(const text of [
  'Add caramel marshmallow with extra vanilla to my latte.',
  'A hot chocolate with vanilla and caramel marshmallow with extra syrup',
  'I want mocha with vanilla and caramel marshmallow',
  'Add caramel marshmallow',
  'Add a caramel marshmallow to the latte',
  'A caramel marshmallow with extra vanilla in my coffee',
 ])assert.equal(correctTranscript(text,latte),text);
});

test('a milk edit must match its named target and cannot modify a side',()=>{
 const mocha=applyCommands(empty,[{type:'add-menu',identity:'408:Hot',size:'Grande'}]);
 const text='Could you have the milk in my latte?';
 assert.equal(correctTranscript(text,mocha),text);
 for(const note of ['milk on side','milk on the side','on the side milk','without oat milk','no whole milk']){
  const order={...latte,menuItems:[{...latte.menuItems[0],instructions:[note]}]};
  assert.equal(correctTranscript('Have the milk.',order),'Have the milk.');
 }
});

test('corrected milk requests actually halve the latte layer and keep the paid shot',async()=>{
 const {drinkComposition}=await import('../src/ui/drink-composition.mjs');
 const {quoteDemoOrder}=await import('../src/domain/demo-pricing.mjs');
 const update=(order,text)=>applyCommands(order,[{type:'update-menu',itemId:order.menuItems[0].id,changes:{instructions:[...order.menuItems[0].instructions,text]}}]);
 const order=update(latte,'Add an extra shot.');
 const milk=cart=>drinkComposition(cart.menuItems[0]).layers.find(layer=>layer.kind==='milk').volumeMl;
 for(const heard of ['Could you half the milk please?','Could you have the milk, please?','Please half the milk in my latte.','Actually, hard the milk for me.']){
  const changed=update(order,correctTranscript(heard,order));
  assert.equal(milk(changed),milk(order)/2,heard);
  assert.equal(quoteDemoOrder(changed).subtotalCents,650);
 }
 for(const text of ["Don't halve the milk for me.",'Could you halve the milk or add ice?','What if I halve the milk?','Could you halve the milk and tell me the cost?','"Halve the milk for me."']){
  assert.equal(milk(update(order,text)),milk(order),text);
 }
});

test('size repairs keep the final modifiers and recover only a matching earlier lead',()=>{
 const partial='Make it a grand de caramel marshmallow with extra vanilla.';
 const previous=correctTranscript(partial,empty);
 assert.equal(previous,'Make it a grande caramel macchiato with extra vanilla.');
 assert.equal(correctTranscript('Make a grand caramel marshyato with no drizzle.',empty,false,previous),'Make it a grande caramel macchiato with no drizzle.');
 assert.equal(correctTranscript('Make a grand caramel marshmallow with an extra shot.',empty),'Make a grande caramel macchiato with an extra shot.');
 assert.equal(correctTranscript('Make a tall caramel macchiato.',empty,false,previous),'Make a tall caramel macchiato.');
 assert.equal(correctTranscript('Want Trent a cold brew and a mocha.',empty,false,'One trenta cold brew and a latte'),'One trenta cold brew and a mocha.');
 assert.equal(correctTranscript('Want Trent a cold brew?',empty,false,'Two iced lattes'),'Want trenta cold brew?');
 for(const text of ['Want Trent to pick it up','Make a grand entrance','Make it a grand caramel marshmallow latte','Make a grand piano','A grande latte with caramel marshmallow syrup']){
  assert.equal(correctTranscript(text,empty,false,previous),text);
 }
});
