import {test} from 'node:test';
import assert from 'node:assert/strict';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {interpretLocal} from '../src/domain/local-interpreter.mjs';
import {correctTranscript} from '../src/application/transcript.mjs';
import {applyCommands,createOrder} from '../src/domain/order.mjs';
import {drinkComposition} from '../src/ui/drink-composition.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';

function commands(text,order=createOrder()){
  return interpretLocal({text:correctTranscript(text,order),order},menu);
}
function turn(text,order=createOrder()){
  const next=commands(text,order);
  assert.ok(next,text);
  return applyCommands(order,next);
}

test('an explicit size correction changes only size and commits one revision',()=>{
  for(const text of ['Grande latte with oat milk, actually make that a venti','A grande latte with oat milk — sorry, a large instead','Grande latte with oat milk, no wait, make it a venti']){
    const order=turn(text);
    assert.equal(order.revision,1);
    assert.equal(order.menuItems.length,1);
    assert.equal(order.menuItems[0].size,'Venti');
    assert.deepEqual(drinkComposition(order.menuItems[0]),drinkComposition(turn('Venti latte with oat milk').menuItems[0]));
    assert.equal(quoteDemoOrder(order).subtotalCents,quoteDemoOrder(turn('Venti latte with oat milk')).subtotalCents);
  }
  for(const text of ['A latte, actually make it a trenta','Two lattes and a mocha, actually make that a venti','a latte, actually cancel that','one latte, actually make that a grande if you have oat milk','a large latte or actually a tall','one latte, actually one tea or two'])
    assert.equal(commands(text),null,text);
});

test('picking a format, substituting milk and closing use the current drink',()=>{
  const start=turn('Could I please get a medium chai latte, hot?');
  const iced=turn('Can you do that iced instead?',start);
  const oat=turn('Oat instead of regular milk please',iced);
  assert.equal(oat.menuItems[0].identity,'466:Iced');
  assert.match(JSON.stringify(drinkComposition(oat.menuItems[0])),/oatmilk/i);
  assert.equal(commands('Soy milk instead of regular',oat),null);
  const light=turn('Light ice on that one please',oat);
  assert.equal(drinkComposition(light.menuItems[0]).ice,'light');
  for(const text of ["That's it for us",'All done, thanks',"Yes, that's everything."]){
    assert.equal(turn(text,light).confirmed,true);
  }
});

test('corrections preserve named lines and decline conflicting targets',()=>{
  const pair=turn('One tall latte with whole milk and a grande iced coffee');
  assert.equal(pair.menuItems.length,2);
  const edited=turn('Make the iced coffee venti',pair);
  assert.equal(edited.menuItems[1].size,'Venti');
  assert.deepEqual(edited.menuItems[0],pair.menuItems[0]);
  for(const text of ['Make that one tall','Light ice on that one','Make the latte iced on the second one','An extra shot on both if it is free','Make one of those decaf']){
    assert.equal(commands(text,pair),null,text);
  }
});

test('milk as an addition, default and replacement requires real recipe evidence',()=>{
  const classic=turn('A large iced coffee with whole milk');
  assert.match(JSON.stringify(drinkComposition(classic.menuItems[0])),/whole milk/i);
  assert.equal(commands('Half the milk',turn('a large black coffee')),null);
  const flat=turn('A flat white with whole milk');
  assert.deepEqual(drinkComposition(flat.menuItems[0]),drinkComposition(turn('flat white').menuItems[0]));
  assert.equal(commands('Extra shot',turn('cold brew')),null);
  assert.equal(commands('One pink drink with a splash of something else'),null);
});

test('contextual speech variants cannot turn a question or negation into an order',()=>{
  for(const [text,identity] of [['one American','406:Hot'],['a tall iced Americana','406:Iced'],['grand day ice oat meal latte','407:Iced'],['one trenti cold brew','2121255:Iced']]){
    const [item]=turn(text).menuItems;
    assert.equal(item.identity,identity);
    if(text.includes('oat'))assert.match(JSON.stringify(drinkComposition(item)),/oatmilk/i);
  }
  for(const text of ['An American flag','I am American','Oat meal','An American or a latte','Is this an American?','I said grand day ice oat meal latte','not an American','a latte and an American maybe']){
    assert.equal(commands(text),null,text);
  }
});

test('group references never create a second copy or accept a contradictory count',()=>{
  const pair=turn('Two grande lattes');
  assert.equal(commands('One of the two lattes',pair),null);
  assert.equal(commands('one of the lattes',pair),null);
  assert.equal(commands('one of the bacon gouda sandwiches',pair)[0].quantity,1);
  for(const text of ['American','Americana','an iced latte, hot','a cold brew, hot','a grande coffee with oat milk, black','an oat milk latte with almond milk, actually a tall']){
    assert.equal(commands(text),null,text);
  }
});

test('when the first instruction changes mid-sentence preserve quantity and ingredients',()=>{
  for(const text of ['Can I have a large hot latte, actually a small?','I’d love one large latte, wait, make it a tall','I’ll take a venti latte, actually just a tall']){
    const latte=turn(text);
    assert.equal(latte.menuItems[0].identity,'407:Hot');
    assert.equal(latte.menuItems[0].size,'Tall');
  }
});

test('a roast clarification cannot create a second cup',()=>{
  for(const text of ['Can I do a large hot coffee, Pike Place?','a medium coffee, Pike','one tall coffee, Pike Place roast coffee']){
    const order=turn(text);
    assert.equal(order.menuItems.length,1);
    assert.equal(order.menuItems[0].identity,'480:Hot');
    assert.equal(order.menuItems[0].quantity,1);
  }
  assert.equal(turn('a tall coffee, one Pike Place').menuItems.length,2);
  assert.equal(turn('a tall coffee and a Pike').menuItems.length,2);
  assert.equal(commands('a tall coffee, decaf Pike'),null);
});

test('total shots, relative flavor pumps and amount must be distinct',()=>{
  const latte=turn('one grande latte with two pumps of vanilla');
  const four=turn('Make it four shots total',latte);
  assert.equal(drinkComposition(four.menuItems[0]).shots,4);
  const plus=turn('Add two pumps of vanilla syrup',four);
  assert.equal(drinkComposition(plus.menuItems[0]).accents.find(a=>a.id==='vanilla').quantity,4);
  const coffee=turn('A tall coffee with a splash of whole milk');
  assert.equal(drinkComposition(coffee.menuItems[0]).layers.find(l=>l.kind==='milk').label,'Whole Milk');
  assert.ok(drinkComposition(coffee.menuItems[0]).layers.find(l=>l.kind==='milk').volumeMl < drinkComposition(turn('a tall coffee with whole milk').menuItems[0]).layers.find(l=>l.kind==='milk').volumeMl);
});

test('numeric repairs and specific references carry the full prior customization',()=>{
  const order=turn('two grande lattes, both hot with oat milk');
  const solo=turn('Actually, just one',order);
  assert.equal(solo.menuItems[0].quantity,1);
  assert.deepEqual(solo.menuItems[0].instructions,order.menuItems[0].instructions);
  assert.equal(commands('actually one of those with soy',order),null);
  const pair=turn('A tall mocha and a venti mocha');
  const noWhip=turn('Hold the whip on the small one',pair);
  assert.equal(drinkComposition(noWhip.menuItems[0]).whip,false);
  assert.equal(drinkComposition(noWhip.menuItems[1]).whip,true);
  assert.equal(commands('Hold the whip on mine',pair),null);
});

test('flavor changes stay with the requested item and never infer a scope for leftovers',()=>{
  const start=turn('A grande cold brew and a butter croissant');
  assert.equal(turn('Add two pumps of caramel syrup to the cold brew',start).menuItems[0].id,'menu-1');
  assert.equal(turn('Make that three butter croissants',start).menuItems[1].quantity,3);
  for(const text of ['Make that three chocolate croissants','Make that three croissants or maybe two','Make that three of each','Switch that to the usual']){
    assert.equal(commands(text,start),null,text);
  }
});

test('a named swap checks the source, target and existing modifiers before replacing anything',()=>{
  const order=turn('A tall latte and a butter croissant');
  const next=turn('Could we switch the latte to a cappuccino?',order);
  assert.deepEqual(next.menuItems.map(i=>[i.id,i.identity,i.size]),[['menu-1','409:Hot','Tall'],['menu-2','1033:Single',null]]);
  const drink=turn('A large mango dragonfruit refresher with lemonade');
  assert.equal(drink.menuItems[0].identity,'2122726:Iced');
  assert.equal(turn('Make that the lemonade version',turn('a tall strawberry acai refresher')).menuItems[0].identity,'2122677:Iced');
  for(const bad of ['Switch the mocha to a cappuccino','Switch the latte to an impossible sandwich','Change the latte to a cappuccino or a mocha']){
    assert.equal(commands(bad,order),null,bad);
  }
  assert.equal(commands('switch the latte to a cappuccino',turn('A latte with oat milk')),null);
});

test('everyday confirmations require a complete order and reject questions',()=>{
  for(const text of ["That's correct","Yes, that's right","We're good, thanks","That’s all I wanted","Nope, that’s it"]){
    assert.equal(turn(text,turn('one latte')).confirmed,true);
    assert.equal(commands(text),null);
    assert.equal(commands(text+' except for the latte',turn('one latte')),null);
  }
  for(const text of ["That's right?",'Can you confirm my order total?','Looks good but wait',"I'm good with extra milk"]){
    assert.equal(commands(text,turn('one latte')),null,text);
  }
});

test('polite requests keep the product, serving size, and scope',()=>{
  const order=turn('How about an iced white mocha please, with oat milk?');
  const edited=turn('A grande with no whipped cream',order);
  assert.equal(edited.menuItems[0].size,'Grande');
  assert.equal(drinkComposition(edited.menuItems[0]).whip,false);
  const two=turn('Tall. And a small hot chocolate.',edited);
  assert.deepEqual(two.menuItems.map(i=>[i.identity,i.size]),[['420:Iced','Tall'],['471:Hot','Tall']]);
  assert.equal(commands('A grande with no whipped cream',two),null);
  assert.equal(commands('Tall. And an unknown drink.',edited),null);
  assert.equal(commands('A short, iced.',order),null);
  assert.equal(turn('I just need a latte').menuItems[0].identity,'407:Hot');
  assert.equal(turn('Make mine a medium iced coffee').menuItems[0].identity,'2123863:Iced');
});

test('explicit shared size expands across exactly two compatible cups',()=>{
  const pair=turn('I need a cold brew and an iced latte, both grande');
  assert.deepEqual(pair.menuItems.map(i=>i.size),['Grande','Grande']);
  const two=turn('Two iced mochas, both tall');
  assert.deepEqual(two.menuItems.map(i=>[i.quantity,i.size]),[[2,'Tall']]);
  for(const bad of ['a short latte and a mocha both venti','two lattes and a mocha both tall','a latte and a cold brew both short','a coffee and a brownie both grande','a latte, both tall']){
    assert.equal(commands(bad),null,bad);
  }
});

test('a temperature or size after the drink keeps all subsequent requests',()=>{
  const order=turn('A caramel macchiato, iced, with an extra shot');
  const expected=turn('An iced caramel macchiato with an extra shot');
  assert.deepEqual(drinkComposition(order.menuItems[0]),drinkComposition(expected.menuItems[0]));
  const sized=turn('a vanilla sweet cream cold brew in a venti with light ice');
  assert.equal(sized.menuItems[0].size,'Venti');
  assert.equal(drinkComposition(sized.menuItems[0]).ice,'light');
  const mixed=turn('a tall hot coffee, Pike Place, and a plain bagel');
  assert.deepEqual(mixed.menuItems.map(i=>i.identity),['480:Hot','321:Single']);
  assert.equal(commands('a venti latte in a grande'),null);
});

test('relative quantities and duplicate commands only use unique matching items',()=>{
  const order=turn('A tall iced latte with oat milk');
  const copy=turn('One more just like that',order);
  assert.deepEqual(copy.menuItems.map(drink=>drinkComposition(drink)),Array(2).fill(drinkComposition(order.menuItems[0])));
  assert.equal(commands('one more just like that',copy),null);
  const croissant=turn('a chocolate croissant',order);
  const two=turn('Make that two chocolate croissants total',croissant);
  assert.equal(two.menuItems[1].quantity,2);
  assert.equal(commands('two chocolate croissants instead of three',croissant),null);
  assert.equal(turn('two chocolate croissants instead of one',croissant).menuItems[1].quantity,2);
  assert.equal(turn('Actually add a grande americano to that',order).menuItems.length,2);
  assert.equal(turn('A mocha, same size',order).menuItems[1].size,'Tall');
});

test('qualifying size and add-ons cannot hide unrecognized words',()=>{
  for(const bad of ['A large iced latte in a tall cup','A tall latte to that extra large coffee','One more but without sugar','Go up to a grande unless there is a fee','no more drinks and add a muffin','a mocha and that other thing, both large','a coffee, the decaf Pike, and a latte']){
    assert.equal(commands(bad,turn('one tall latte')),null,bad);
  }
});

test('duplicate a resized drink without copying stale sizing instructions',()=>{
  const resized=turn('make it a venti',turn('a tall latte'));
  const copy=turn('one more like that',resized);
  assert.equal(copy.menuItems[1].size,'Venti');
  assert.deepEqual(copy.menuItems[1].instructions,[]);
  assert.deepEqual(drinkComposition(copy.menuItems[0]),drinkComposition(copy.menuItems[1]));
});

test('closeout filler leaves the cart intact and cannot conceal another request',()=>{
  const order=turn('a tall latte');
  for(const text of ["That's it for today.","That's all today.","That should be all."]){
    assert.equal(turn(text,order).confirmed,true,text);
    assert.equal(commands(text+' Wait, an iced one too',order),null);
  }
});

test('drink shorthand retains flavors, sizes and milk through added shots',()=>{
  for(const [spoken,expanded] of [
    ['A tall soy latte','a tall latte with soy milk'],
    ['A small iced vanilla latte with an extra shot','A small iced latte with vanilla syrup and an extra shot'],
    ['A nonfat cappuccino','a cappuccino with nonfat milk'],
    ['A large iced americano with a little almond milk','a large iced americano with a splash of almond milk'],
    ['An iced coffee, light ice, with almond milk','an iced coffee with light ice and almond milk'],
    ['An iced mocha, large, no whip','a large iced mocha with no whip'],
    ['An iced coffee, venti, light ice','a venti iced coffee with light ice'],
  ]){
    const actual=turn(spoken),expected=turn(expanded);
    assert.deepEqual(drinkComposition(actual.menuItems[0]),drinkComposition(expected.menuItems[0]),spoken);
    assert.equal(quoteDemoOrder(actual).subtotalCents,quoteDemoOrder(expected).subtotalCents);
  }
  for(const bad of ['a nonfat soy latte','a vanilla latte without vanilla','an almond croissant with soy milk','a tall vanilla latte in a venti','an oat latte or a soy latte'])assert.equal(commands(bad),null,bad);
});

test('shared changes require the exact count and a valid choice for each line',()=>{
  const drinks=turn('Two tall lattes, both iced');
  assert.deepEqual(drinks.menuItems.map(i=>[i.identity,i.size,i.quantity]),[['407:Iced','Tall',2]]);
  assert.equal(turn('Actually make those grande',drinks).menuItems[0].size,'Grande');
  assert.equal(turn('Two iced lattes, both grande with oat milk').menuItems[0].size,'Grande');
  const pair=turn('A pink drink and a strawberry acai refresher');
  assert.deepEqual(turn('Both venti',pair).menuItems.map(i=>i.size),['Venti','Venti']);
  assert.equal(commands('both venti',turn('an espresso and a latte')),null);
  assert.equal(commands('both venti',turn('a latte')),null);
  assert.equal(commands('Two hot lattes, both iced'),null);
});

test('filler at turn boundaries and short size answers retain meaning',()=>{
  const order=turn('Hey, um, could I get a latte?');
  for(const answer of ['Small is good.',"A tall one's fine.",'Sorry, a small one.','The small one.','Oops, make that a small.']){
    assert.equal(turn(answer,order).menuItems[0].size,'Tall');
  }
  for(const answer of ["That's everything, yes.",'Yep, correct.',"Yeah, that does it."])assert.equal(turn(answer,order).confirmed,true);
  assert.equal(turn('And then a birthday cake pop.',order).menuItems.length,2);
  assert.equal(commands('Actually, is it a tall?',order),null);
  assert.equal(commands('Is a small cheaper?',order),null);
});

test('qualified drink names keep recipe defaults when a modifier follows',()=>{
  const lemonade=turn('Could I get a strawberry acai with lemonade, venti, light ice?');
  assert.equal(lemonade.menuItems[0].identity,'2122677:Iced');
  assert.equal(lemonade.menuItems[0].size,'Venti');
  assert.equal(drinkComposition(lemonade.menuItems[0]).ice,'light');
  const plain=turn('A grande chai');
  const dirty=turn('A grande chai with a shot of espresso');
  assert.equal(drinkComposition(dirty.menuItems[0]).shots,1);
  assert.equal(quoteDemoOrder(dirty).subtotalCents-quoteDemoOrder(plain).subtotalCents,125);
  assert.equal(drinkComposition(turn('Add a shot',plain).menuItems[0]).shots,1);
  assert.equal(commands('A chai with a shot of something'),null);
  assert.equal(commands('A chai and a latte with two shots'),null);
});

test('only a single beverage in a mixed cart can receive a bare size',()=>{
  const order=turn('A cheese danish and a latte');
  const next=turn('Small, please.',order);
  assert.equal(next.menuItems[1].size,'Tall');
  assert.deepEqual(next.menuItems[0],order.menuItems[0]);
  assert.equal(commands('Small, please.',turn('A latte and a mocha')),null);
  assert.equal(commands('Make it small',turn('A latte and an espresso')),null);
  assert.equal(commands('Remove it',order),null);
});

test('definite references modify the existing line and never silently duplicate it',()=>{
  const order=turn('A hot chocolate and a tall cappuccino');
  const next=turn('Can you do the cappuccino with skim milk?',order);
  assert.equal(next.menuItems.length,2);
  assert.deepEqual(order.menuItems[0],next.menuItems[0]);
  assert.match(JSON.stringify(drinkComposition(next.menuItems[1])),/nonfat/i);
  assert.equal(commands('The cappuccino with oat milk',turn('Two cappuccinos')),null);
  assert.equal(commands('Can you do the latte with oat milk?',turn('a latte and an iced latte')),null);
  assert.equal(turn('Can you do a cappuccino with skim milk?',order).menuItems.length,3);
});

test('spoken reference to a single syrup keeps other ingredients and recomputes price',()=>{
  const start=turn('A tall iced latte with two pumps of vanilla and oat milk');
  const next=turn('Make it three pumps instead',start);
  const expected=turn('A tall iced latte with three pumps of vanilla and oat milk');
  assert.deepEqual(drinkComposition(next.menuItems[0]),drinkComposition(expected.menuItems[0]));
  assert.equal(quoteDemoOrder(next).subtotalCents,quoteDemoOrder(expected).subtotalCents);
  assert.equal(commands('Make it three pumps',turn('a plain bagel')),null);
  assert.equal(commands('Make it three pumps',turn('a latte')),null);
});

test('form and size answers retain a single recipe and its modifiers',()=>{
  const before=turn('A grande caramel macchiato');
  assert.equal(turn('Iced, please.',before).menuItems[0].identity,'413:Iced');
  const base=turn('a strawberry acai refresher with light ice');
  const changed=turn('With lemonade, actually.',base).menuItems[0];
  assert.equal(changed.identity,'2122677:Iced');
  assert.equal(drinkComposition(changed).ice,'light');
  assert.equal(commands('With lemonade',before),null);
  assert.equal(commands('Iced, please.',turn('a latte and a mocha')),null);
  assert.equal(commands('A tall cappuccino and a grande chai latte with oat milk'),null);
  const pair=turn('A grande latte with no foam and a tall iced mocha with no whip');
  assert.equal(pair.menuItems[1].size,'Tall');
  assert.equal(pair.menuItems[0].instructions.includes('no whipped cream'),false);
});

test('everyday units and ordering preambles respect product identity',()=>{
  for(const [text,name] of [
    ['Can you start me off with a latte?','latte'],['For here, a large iced coffee','large iced coffee'],
    ['A piece of banana nut bread','a banana loaf'],['Two shots of espresso','a double espresso'],
    ['A couple of cheese danishes','two cheese danishes'],['A large green iced tea','a large iced green tea'],
    ['I think I’ll try a medium americano','a grande americano'],
  ]){
    const fields=({identity,size,quantity})=>[identity,size,quantity];
    assert.deepEqual(fields(turn(text).menuItems[0]),fields(turn(name).menuItems[0]));
  }
  assert.equal(commands('two shots of espresso',turn('a latte')),null);
  assert.equal(commands('a couple or three cake pops'),null);
});

test('a bare sized repeat is ambiguous when a matching line already exists',()=>{
  const order=turn('A coffee and a cheese danish');
  assert.equal(commands('Small coffee, thanks.',order),null);
  assert.equal(turn('And a small coffee.',order).menuItems.length,3);
  assert.equal(turn('A small coffee.',order).menuItems.length,3);
});

test('paired drinks share explicit preparation only at the requested quantity',()=>{
  const order=turn('Two grande pink drinks, light ice on both');
  assert.equal(order.menuItems[0].quantity,2);
  assert.equal(drinkComposition(order.menuItems[0]).ice,'light');
  const lattes=turn('two lattes');
  assert.equal(drinkComposition(turn('Add an extra shot in each',lattes).menuItems[0]).shots,3);
  assert.equal(commands('three lattes, no foam on both'),null);
  assert.equal(commands('an extra shot in each',turn('one latte')),null);
  const repeated=turn('A second one just like it',turn('a latte with oat milk'));
  assert.equal(repeated.menuItems[0].quantity,2);
  assert.match(JSON.stringify(drinkComposition(repeated.menuItems[0])),/oatmilk/i);
});

test('conversational boundaries keep both the edit and the new food item',()=>{
  for(const phrase of ['Grande, and let me get a cheese Danish.', 'Medium please, and a cheese danish.', 'Medium, please. Also a cheese danish.']){
    const order=turn(phrase,turn('a cold brew'));
    assert.deepEqual(order.menuItems.map(i=>[i.identity,i.size]),[['2121255:Iced','Grande'],['1040:Single',null]]);
  }
  const latte=turn('a latte');
  for(const phrase of ["Yup, that's my order.","I'm all set, thank you.","We're all set.","That's perfect, thanks.",'That’ll be everything.']){
    assert.equal(turn(phrase,latte).confirmed,true);
  }
  for(const phrase of ['That’s perfect, except the milk', 'I’m all set if you can make that cold','Are we all set?']){
    assert.equal(commands(phrase,latte),null);
  }
});

test('distinct add stays an add when actually comes last',()=>{
  const order=turn('Just a medium iced coffee');
  const next=turn('And a blueberry muffin actually.',order);
  assert.deepEqual(next.menuItems.map(i=>i.identity),['2123863:Iced','2123882:Single']);
  assert.equal(commands('and a latte or a mocha actually',order),null);
});

test('recipe-driven shorthand preserves milk amounts and prices paid extras',()=>{
  for(const [spoken,expected] of [
    ['a grande coffee with a splash of milk',['light milk']],
    ['a grande coffee with milk',['milk']],
    ['a grande coffee with two sugars',['2 packets sugar']],
    ['a grande coffee with vanilla and a splash of milk',['vanilla syrup','light milk']],
    ['a grande coffee with vanilla cold foam',['vanilla sweet cream cold foam']],
  ]){
    const actual=turn(spoken);
    const gold=applyCommands(createOrder(),[{type:'add-menu',identity:'480:Hot',size:'Grande',instructions:expected}]);
    assert.deepEqual(drinkComposition(actual.menuItems[0]),drinkComposition(gold.menuItems[0]),spoken);
    assert.equal(quoteDemoOrder(actual).subtotalCents,quoteDemoOrder(gold).subtotalCents,spoken);
  }
  assert.equal(commands('a latte with a splash of mystery milk'),null);
  assert.equal(commands('a latte with cold foam or vanilla'),null);
});

test('a roast can be named as coffee without erasing ambiguity',()=>{
  const order=turn('A coffee and a butter croissant');
  assert.equal(turn('Make the coffee a large',order).menuItems[0].size,'Venti');
  assert.equal(turn('Scratch the hot coffee',order).menuItems.length,1);
  assert.equal(commands('remove the coffee',turn('a coffee and an iced coffee')),null);
  assert.equal(commands('remove the coffee',turn('a decaf pike and a pike')),null);
});

test('changing a paid flavor replaces only that flavor and keeps the rest of the cart',()=>{
  const before=turn('A grande caramel latte and a blueberry muffin');
  const current=turn('Actually make the latte vanilla',before);
  const wanted=turn('a grande vanilla latte and a blueberry muffin');
  assert.deepEqual(drinkComposition(current.menuItems[0]),drinkComposition(wanted.menuItems[0]));
  assert.deepEqual(current.menuItems[1],before.menuItems[1]);
  assert.equal(quoteDemoOrder(current).subtotalCents,quoteDemoOrder(wanted).subtotalCents);
  assert.equal(commands('make it vanilla',turn('a latte with two pumps of caramel and oat milk')),null);
});

test('spoken modifiers and punctuation preserve line boundaries in compound orders',()=>{
  const next=turn('An iced mocha with just a little ice, plus a tall latte with one more shot of espresso, plus a cheese danish');
  assert.deepEqual(next.menuItems.map(i=>i.identity),['408:Iced','407:Hot','1040:Single']);
  assert.equal(drinkComposition(next.menuItems[0]).ice,'light');
  assert.equal(drinkComposition(next.menuItems[1]).shots,2);
  assert.equal(commands('A tall mocha, plus an iced latte with one more shot of something'),null);
  assert.equal(commands('A latte, plus'),null);
  assert.equal(turn('Looks good, confirm it.',next).confirmed,true);
  assert.equal(commands('Looks good, confirm it after I add my muffin',next),null);
});
