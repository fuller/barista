import test from 'node:test';
import assert from 'node:assert/strict';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with { type: 'json' };
import { applyCommands, createOrder } from '../src/domain/order.mjs';
import { quoteDemoOrder } from '../src/domain/demo-pricing.mjs';
import { drinkComposition } from '../src/ui/drink-composition.mjs';
import { interpretLocal } from '../src/domain/local-interpreter.mjs';
import { correctTranscript } from '../src/application/transcript.mjs';

function turn(text, order = createOrder()) {
  const before = structuredClone(order);
  const commands = interpretLocal({ text, order }, menu);
  assert.deepEqual(order, before);
  assert.equal(commands?.length, 1, text);
  return applyCommands(order, commands);
}

test('spoken ordinal edits change only a single unambiguous cup', () => {
  const items=[{type:'add-menu',identity:'407:Hot'},{type:'add-menu',identity:'407:Iced'}];
  const order=applyCommands(createOrder(),items);
  const text='Make the second one oat milk.';
  const edited=turn(text,order);
  assert.deepEqual(edited.menuItems[0],order.menuItems[0]);
  assert.equal(drinkComposition(edited.menuItems[1]).layers.find(layer=>layer.kind==='milk').label,'Oatmilk');
  const grouped=applyCommands(createOrder(),[{...items[0],quantity:2},items[1]]);
  assert.equal(interpretLocal({text,order:grouped},menu),null);
  assert.equal(interpretLocal({text,order,activeItemId:'menu-1'},menu),null);
  assert.equal(interpretLocal({text:'Make the third one oat milk.',order},menu),null);
  assert.equal(interpretLocal({text:'Make the second one oat milk or soy.',order},menu),null);
});

test('one latte and corrections update the same cup, layers, history and estimate', () => {
  const latte = turn('one latte');
  const [item] = latte.menuItems;
  assert.equal(item.identity, '407:Hot');
  assert.equal(item.size, null);
  assert.equal(item.quantity, 1);
  assert.equal(quoteDemoOrder(latte).subtotalCents, 525);
  const original = drinkComposition(item);
  assert.equal(original.shots, 2);
  assert.equal(original.capacityOz, 16);
  const extra = turn('add an extra shot', latte);
  assert.equal(quoteDemoOrder(extra).subtotalCents, 650);
  const half = turn('halve the milk', extra);
  const flat = turn('remove the foam', half);
  const edited = drinkComposition(flat.menuItems[0]);
  const milk = cup => cup.layers.find(layer => layer.kind === 'milk').volumeMl;
  assert.equal(edited.shots, 3);
  assert.equal(milk(edited), milk(drinkComposition(extra.menuItems[0])) / 2);
  assert.equal(edited.layers.some(layer => layer.kind === 'foam'), false);
  assert.equal(quoteDemoOrder(flat).subtotalCents, 650);
  const venti = turn('make it venti', flat);
  assert.equal(venti.menuItems[0].id, item.id);
  assert.equal(drinkComposition(venti.menuItems[0]).capacityOz, 20);
  assert.equal(drinkComposition(venti.menuItems[0]).shots, 3);
  assert.deepEqual(turn('undo', venti).menuItems, flat.menuItems);
  assert.deepEqual(turn('undo', extra).menuItems, latte.menuItems);
});

test('plain orders resolve the exact menu row and an offered size, preserving the transcript', () => {
  for (const [text, identity, size] of [
    ['I want a large black coffee', '480:Hot', 'Venti'],
    ['Large black coffee.', '480:Hot', 'Venti'],
    ['a small iced coffee', '2123863:Iced', 'Tall'],
    ['One grande hot latte!', '407:Hot', 'Grande'],
    ['a tall iced latte', '407:Iced', 'Tall'],
    ['one americano', '406:Hot', null],
    ['one cappuccino', '409:Hot', null],
    ['a cold brew', '2121255:Iced', null],
  ]) {
    const [item] = turn(text).menuItems;
    assert.deepEqual([item.identity, item.size, item.instructions], [identity, size, [text]]);
  }
});

test('ambiguous, unsupported or incomplete turns fall through without partial changes', () => {
  const latte = turn('one latte');
  for (const text of [
    'one latte and one americano', 'one latte or mocha', 'one latte then undo',
    'not one latte', 'do not add an extra shot', 'say "one latte"', 'latte?',
    'one latte with oat milk unless sold out', 'one latte maybe', 'tall venti latte', 'iced hot latte',
    'short iced coffee', 'trenta latte', 'one iced cappuccino', 'latte without foam',
    'add an extra shot and halve the milk', 'make it venti but tall', 'remove the foam except on top',
    "that's everything except the latte", 'confirm', 'clear', '', null,
  ]) assert.equal(interpretLocal({ text, order: latte }, menu), null, text);
  for (const context of [{ pending: {} }, { clarificationContext: {} }, { targetClarificationId: 'menu-1' }]) {
    assert.equal(interpretLocal({ text: 'one latte', order: latte, ...context }, menu), null);
  }
  assert.equal(interpretLocal({ text: 'undo', order: createOrder() }, menu), null);
  assert.equal(interpretLocal({ text: 'one latte', order: createOrder() }, { products: [] }), null);
});

test('corrections preserve the spoken target and support the no foam request', () => {
  const latte = turn('one latte');
  for (const heard of ['Please half the milk in my latte.', 'Actually, hard the milk for me.', 'Could you have the milk please?']) {
    const text = correctTranscript(heard, latte);
    const line = turn(text, latte).menuItems[0];
    assert.equal(line.instructions.at(-1), text);
    const milk = cup => drinkComposition(cup).layers.find(layer => layer.kind === 'milk').volumeMl;
    assert.equal(milk(line), milk(latte.menuItems[0]) / 2);
  }
  assert.equal(interpretLocal({ text: 'Please halve the milk in my latte.', order: turn('one cappuccino') }, menu), null);
  assert.equal(drinkComposition(turn('no foam', latte).menuItems[0]).layers.some(layer => layer.kind === 'foam'), false);
});

test('closeout confirms a complete cart and defers when a request remains unresolved', () => {
  const latte = turn('add an extra shot', turn('one latte'));
  const both = turn('large black coffee', latte);
  for (const text of ["that's everything", 'That’s all.', 'nothing else']) {
    const confirmed = turn(text, both);
    assert.equal(confirmed.confirmed, true);
    assert.deepEqual(confirmed.menuItems, both.menuItems);
    for (const order of [createOrder(), confirmed]) assert.equal(interpretLocal({ text, order }, menu), null);
    assert.equal(interpretLocal({ text, order: both, pending: {} }, menu), null);
  }
  const unknown = applyCommands(latte, [{ type: 'add-menu', identity: '407:Hot', instructions: ['something mysterious'] }]);
  assert.equal(interpretLocal({ text: "that's everything", order: unknown }, menu), null);
});

test('store availability does not restrict a listed size in a demo order', () => {
  const latte = menu.products.find(product => product.identity === '407:Hot');
  const directory = { products: [{ ...latte, availability: 'Unavailable' }] };
  assert.equal(interpretLocal({ text: 'one latte', order: createOrder() }, directory)[0].identity, '407:Hot');
});

test('edits require a single compatible drink and a real recipe change', () => {
  const latte = turn('one latte');
  const coffee = turn('large black coffee');
  const multi = applyCommands(latte, [{ type: 'add-menu', identity: '406:Hot' }]);
  const pair = applyCommands(latte, [{ type: 'update-menu', itemId: 'menu-1', changes: { quantity: 2 } }]);
  for (const order of [createOrder(), multi, pair]) {
    for (const text of ['extra shot', 'halve the milk', 'remove the foam', 'make it venti']) {
      assert.equal(interpretLocal({ text, order }, menu), null, text);
    }
  }
  for (const text of ['halve the milk', 'remove the foam', 'add an extra shot']) {
    assert.equal(interpretLocal({ text, order: coffee }, menu), null, text);
  }
  assert.equal(interpretLocal({ text: 'remove the foam', order: turn('iced latte') }, menu), null);
  assert.equal(interpretLocal({ text: 'extra shot', order: latte, activeItemId: 'menu-9' }, menu), null);
  assert.equal(interpretLocal({ text: 'remove foam', order: turn('remove the foam', latte) }, menu), null);
  assert.equal(drinkComposition(turn('add extra shot', latte).menuItems[0]).shots, 3);
});

test('plain independent drink orders are atomic and preserve each size and form',()=>{
 const order=createOrder();
 for(const [text,expected] of [
  ['One Americano and one cold brew.',[['406:Hot',null],['2121255:Iced',null]]],
  ['A tall hot latte and a venti iced latte',[['407:Hot','Tall'],['407:Iced','Venti']]],
  ['Could I get an iced caramel macchiato please?',[['413:Iced',null]]],
  ['Can I get a trenta cold brew please',[['2121255:Iced','Trenta']]],
  ['one latte, one mocha, one cappuccino and a large black coffee',[['407:Hot',null],['408:Hot',null],['409:Hot',null],['480:Hot','Venti']]],
 ]){
  const commands=interpretLocal({text,order},menu);
  assert.ok(commands,text);
  const next=applyCommands(order,commands);
  assert.deepEqual(next.menuItems.map(i=>[i.identity,i.size]),expected);
  assert.equal(next.revision,1);
  assert.deepEqual(applyCommands(next,[{type:'undo'}]).menuItems??[],[]);
 }
 for(const text of ['one latte and a mocha with no foam','a latte, actually a cappuccino','a latte and an americano both iced','one latte and no coffee','one latte and a trenta hot latte','one latte and a mocha and a coffee and a latte and a latte','one latte,','a latte and a coffee?']){
  assert.equal(interpretLocal({text,order},menu),null,text);
 }
});

test('milk and espresso must both match the exact recipe delta before skipping inference',()=>{
 const text='A grande iced oat milk latte with an extra shot';
 const order=turn(text);
 const item=order.menuItems[0];
 assert.equal(item.identity,'407:Iced');
 assert.equal(item.size,'Grande');
 assert.deepEqual(item.instructions,[text]);
 const visual=drinkComposition(item);
 assert.equal(visual.shots,3);
 assert.match(JSON.stringify(visual),/oatmilk/i);
 assert.equal(quoteDemoOrder(order).subtotalCents,650);
 for(const other of ['an iced oat milk latte with an extra shot or two','an iced latte with almond milk and oat milk','one iced oat milk latte and one mocha','one cold brew with an extra shot']){
  assert.equal(interpretLocal({text:other,order:createOrder()},menu),null,other);
 }
});

test('spoken breakfast keeps each modifier with its drink and resolves named changes', () => {
  const start=createOrder();
  const commands=interpretLocal({order:start,text:'Hi, could I do a tall iced latte with soy milk and a butter croissant?'}, menu);
  assert.equal(commands?.length,2);
  const breakfast=applyCommands(start,commands);
  assert.deepEqual(breakfast.menuItems.map(i=>i.identity),['407:Iced','1033:Single']);
  const extra=turn('Put an extra shot in the latte',breakfast);
  assert.equal(drinkComposition(extra.menuItems[0]).shots,2);
  assert.match(JSON.stringify(drinkComposition(extra.menuItems[0])),/soy milk/i);
  assert.equal(quoteDemoOrder(extra).subtotalCents-quoteDemoOrder(breakfast).subtotalCents,125);
  assert.deepEqual(extra.menuItems[1],breakfast.menuItems[1]);
  const solo=turn('Scratch the croissant',extra);
  assert.deepEqual(solo.menuItems,[extra.menuItems[0]]);
  assert.deepEqual(turn('undo that',solo).menuItems,extra.menuItems);
});

test('spoken corrections preserve quantity, milk and item id across size and format changes',()=>{
  const latte=turn("I'll do a tall latte with almond milk please");
  const iced=turn('Could you make it iced instead?',latte);
  const large=turn('Actually make that a large',iced);
  const pair=turn('Make that two of those',large);
  const [item]=pair.menuItems;
  assert.deepEqual([item.id,item.identity,item.size,item.quantity],['menu-1','407:Iced','Venti',2]);
  assert.match(JSON.stringify(drinkComposition(item)),/almond ?milk/i);
  assert.equal(quoteDemoOrder(pair).subtotalCents,2*quoteDemoOrder(large).subtotalCents);
  assert.equal(turn("That's it, thank you!",pair).confirmed,true);
});

test('do not guess the target, discard unmatched words or split shared modifiers',()=>{
  const order=applyCommands(createOrder(),[{type:'add-menu',identity:'407:Hot'},{type:'add-menu',identity:'407:Iced'}]);
  for(const text of ['make the latte tall','add an extra shot to the latte','drop the latte','light ice on the hot one','make the first iced unless it costs more','could you remove one of those?','no thanks, keep listening']){
    assert.equal(interpretLocal({order,text},menu),null,text);
  }
  for(const text of ['A latte with two pumps of vanilla and a mystery cookie','a coffee and a latte both with soy milk','hey can I get a latte or a mocha?','I need a grande latte if you have time','two lattes with soy milk on just one','one small grande latte','two lattes with regular and extra foam']){
    assert.equal(interpretLocal({order:createOrder(),text},menu),null,text);
  }
});

test('mixed edits are atomic and never drop outstanding customizations',()=>{
  const latte=turn("I'll have a tall latte with whole milk");
  const iced=turn('Make it iced instead',latte);
  assert.equal(drinkComposition(iced.menuItems[0]).layers.find(l=>l.kind==='milk').label,'Whole Milk');
  const mix=interpretLocal({text:'Make that a venti and add a butter croissant',order:iced},menu);
  assert.deepEqual(mix?.map(c=>c.type),['update-menu','add-menu']);
  const cart=applyCommands(iced,mix);
  assert.equal(cart.menuItems[0].size,'Venti');
  assert.deepEqual(turn('Undo that',cart).menuItems,iced.menuItems);
  const swap=interpretLocal({text:'Drop the croissant and add a plain bagel instead',order:cart},menu);
  assert.deepEqual(applyCommands(cart,swap).menuItems.map(i=>i.identity),['407:Iced','321:Single']);
  for(const text of ['Make it a venti and add a made up thing','Remove the croissant and add something good','Make it iced instead and add a muffin']){
    assert.equal(interpretLocal({text,order:cart},menu),null,text);
  }
});

test('specific substitutions require an exact match on the original drink',()=>{
  const latte=turn('Grande iced latte with oat milk');
  const changed=turn('Actually soy milk instead of oat',latte);
  assert.equal(drinkComposition(changed.menuItems[0]).layers.find(l=>l.kind==='milk').label,'Soy Milk');
  assert.equal(interpretLocal({text:'Soy milk instead of almond',order:latte},menu),null);
  assert.equal(interpretLocal({text:'Sorry, a venti mocha',order:latte},menu),null);
  assert.equal(interpretLocal({text:'Make it iced',order:turn('a latte with no foam')},menu),null);
  assert.equal(interpretLocal({text:'Make it iced',order:turn('a short latte')},menu),null);
});

test('only complete orders are actionable',()=>{
  for(const text of ['a latte and','a mocha plus','one latte and a croissant and','a latte, and','a latte with an extra shot and','a latte, not a mocha','latte with oat milk, soy milk instead','a latte with milk or syrup']){
    assert.equal(interpretLocal({text,order:createOrder()},menu),null,text);
  }
});

test('polite incremental requests never turn an extra shot into an absolute quantity',()=>{
  const latte=turn('Can I have a medium latte?');
  for(const phrase of ['Could I add a shot?', 'Add another shot please', 'One more shot', 'Add a shot of espresso']){
    assert.equal(drinkComposition(turn(phrase,latte).menuItems[0]).shots,3,phrase);
  }
  assert.equal(interpretLocal({text:'Can you remove the espresso?',order:turn('a shaken espresso')},menu),null);
  assert.equal(interpretLocal({text:'Can you remove the foam?',order:turn('a cold brew')},menu),null);
  assert.equal(interpretLocal({text:'Take the latte off and leave the cookie',order:latte},menu),null);
});

test('explicit follow-ups handle named targets, form and quantity without guessing',()=>{
  const order=applyCommands(createOrder(),[{type:'add-menu',identity:'407:Iced'},{type:'add-menu',identity:'407:Hot'}]);
  assert.equal(turn('Make the iced latte a tall please',order).menuItems[0].size,'Tall');
  assert.equal(turn('Take the hot latte off',order).menuItems[0].identity,'407:Iced');
  assert.equal(interpretLocal({text:'Make the latte a tall please',order},menu),null);
  assert.equal(interpretLocal({text:'Make the second drink two slices',order},menu),null);
  const latte=turn('one latte with oat milk');
  assert.match(JSON.stringify(drinkComposition(turn('Make that iced',latte).menuItems[0])),/oatmilk/i);
  assert.equal(turn('No, thank you',latte).confirmed,true);
});

test('milk alternatives, syrup, toppings and shot corrections preserve prices and cups',()=>{
  const base=turn('Morning! Could I grab a tall iced latte with soy?');
  const shot=turn('Mind adding an extra shot in there too?',base);
  assert.equal(drinkComposition(shot.menuItems[0]).shots,2);
  const back=turn('Actually skip the extra shot',shot);
  assert.deepEqual(drinkComposition(back.menuItems[0]),drinkComposition(base.menuItems[0]));
  assert.equal(quoteDemoOrder(back).subtotalCents,quoteDemoOrder(base).subtotalCents);
  const foam=turn('Add vanilla sweet cream cold foam',base);
  assert.ok(quoteDemoOrder(foam).subtotalCents>quoteDemoOrder(base).subtotalCents);
  const plain=turn('Remove the vanilla sweet cream cold foam',foam);
  assert.equal(quoteDemoOrder(plain).subtotalCents,quoteDemoOrder(base).subtotalCents);
  assert.equal(interpretLocal({text:'Skip the extra shot',order:base},menu),null);
});

test('trailing politeness and food preparation do not discard constraints',()=>{
  const coffee=turn('Hi there! A medium Pike, black, please.');
  assert.equal(coffee.menuItems[0].identity,'480:Hot');
  assert.equal(turn('A butter croissant too please',coffee).menuItems.length,2);
  for(const text of ['a latte black','a caramel macchiato, black','a cold brew with foam or milk','a latte and,','can you do a latte if the milk is free','a cookie if you have one']){
    assert.equal(interpretLocal({text,order:createOrder()},menu),null,text);
  }
  const pastry=turn('A cheese danish, warmed up please');
  assert.deepEqual(pastry.menuItems[0].instructions,['warmed']);
  assert.equal(interpretLocal({text:'Warmed up',order:coffee},menu),null);
  assert.equal(interpretLocal({text:'A pink drink warmed up',order:createOrder()},menu),null);
});

test('warmed food is visible in the cart and can be confirmed',async()=>{
  const {activeModifierLabels,modifierFeedback}=await import('../src/application/modifier-feedback.mjs');
  const pastry=turn('a butter croissant');
  const warmed=turn('Could I get that warmed up?',pastry);
  assert.deepEqual(activeModifierLabels(warmed.menuItems[0]),['Warmed']);
  assert.match(modifierFeedback(pastry,warmed,[{type:'update-menu',itemId:'menu-1',changes:{instructions:['warmed']}}]),/Warmed/);
  assert.equal(turn("That's it",warmed).confirmed,true);
  assert.equal(interpretLocal({text:'warm that up',order:turn('a birthday cake pop')},menu),null);
});

test('conversational filler is optional but corrections must agree with prior ingredients',()=>{
  const latte=turn('Um, could I just get a venti iced latte with almond milk and light ice?');
  const soy=turn('Actually, soy instead of almond.',latte);
  const cup=drinkComposition(soy.menuItems[0]);
  assert.equal(cup.ice,'light');
  assert.equal(cup.layers.find(layer=>layer.kind==='milk').label,'Soy Milk');
  assert.equal(interpretLocal({text:'Actually half instead of almond',order:latte},menu),null);
  assert.equal(interpretLocal({text:'Could I get a small decaf cappuccino?',order:createOrder()},menu),null);
  assert.equal(interpretLocal({text:'Could I get a small cappuccino without caffeine?',order:createOrder()},menu),null);
  const hot=turn('I meant a hot latte, same size and milk',turn('a venti iced latte with almond milk'));
  assert.equal(hot.menuItems[0].identity,'407:Hot');
  assert.equal(hot.menuItems[0].size,'Venti');
  assert.match(drinkComposition(hot.menuItems[0]).layers.find(layer=>layer.kind==='milk').label,/almond/i);
});

test('distinct toppings are priced independently while conflicts defer',()=>{
  const mocha=turn('a venti iced white mocha, no whip and extra caramel drizzle');
  const cup=drinkComposition(mocha.menuItems[0]);
  assert.equal(cup.whip,false);
  assert.equal(cup.accents.find(ingredient=>ingredient.id==='caramel-drizzle').quantity,2);
  for(const text of ['an iced white mocha, no whip and extra whip','a latte and a cold brew, both hot','a cold brew with light ice and no ice']){
    assert.equal(interpretLocal({text,order:createOrder()},menu),null,text);
  }
});

test('ingredient names never authorize removing the entire drink or sandwich',()=>{
  for(const [item,part] of [['vanilla sweet cream cold brew','vanilla sweet cream'],['bacon gouda sandwich','bacon'],['brown sugar shaken espresso','brown sugar'],['a caramel macchiato','caramel']]){
    const order=turn(item);
    for(const action of ['remove','skip','take off']){
      const text=action+' the '+part;
      assert.equal(interpretLocal({order,text},menu),null,text);
    }
  }
});

test('negations and incomplete multi-item turns cannot commit a valid prefix',()=>{
  for(const name of ['latte','americano','cold brew','pink drink','mocha','butter croissant']){
    for(const text of ['do not add a '+name,'no '+name,'a '+name+' unless it costs extra','a '+name+' and a mystery drink','a '+name+' or maybe a tea','a '+name+' if available','actually do not get a '+name,'a '+name+' and and a latte']){
      assert.equal(interpretLocal({text,order:createOrder()},menu),null,text);
    }
  }
});
