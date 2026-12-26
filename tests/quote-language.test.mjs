import test from 'node:test';
import assert from 'node:assert/strict';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import catalog from '../src/catalog/data/starbucks.snapshot.json' with {type:'json'};
import detail from './fixtures/starbucks/latte.json' with {type:'json'};
import {resolveOrderQuote} from '../src/application/resolve-order-quote.mjs';
import {createOrder, applyCommands} from '../src/domain/order.mjs';
import {quoteConfiguration} from '../src/ui/quote-cache.mjs';

const hotLatte = '407:Hot';
const icedLatte = '407:Iced';
const add = (identity, fields = {}) => ({type:'add-menu', identity, ...fields});
const update = (itemId, changes) => ({type:'update-menu', itemId, changes});
const cart = (...commands) => applyCommands(createOrder(), commands);
const line = (n, sku, quantity = 1) => ({itemId:`menu-${n}`, sku, quantity, modifiers:[]});
const resolve = order => resolveOrderQuote({...order, history:[]}, {directory, catalog, resolveProduct:async () => detail});

async function assertEquivalent(spoken, manual, items) {
  assert.deepEqual(await resolve(spoken), {items, unpriced:[]});
  assert.deepEqual(await resolve(manual), {items, unpriced:[]});
  assert.equal(quoteConfiguration(spoken), quoteConfiguration(manual));
}

test('connected plain orders share default SKU eligibility with menu clicks', async () => {
  const spoken = cart(
    add(hotLatte, {instructions:['Could I please get one hot latte,']}),
    add(icedLatte, {instructions:[' and one iced latte, please?']}),
  );
  await assertEquivalent(spoken, cart(add(hotLatte), add(icedLatte)), [line(1, '42'), line(2, '110570')]);
});

test('courtesy wrappers and common aliases preserve exact named drinks', async () => {
  const spoken = cart(add('406:Hot', {quantity:2, instructions:['Please, I’d like two Americanos, thanks.']}));
  await assertEquivalent(spoken, cart(add('406:Hot', {quantity:2})), [line(1, '95', 2)]);
});

test('a polite spoken resize matches a manual resize', async () => {
  const initial = cart(add(hotLatte, {instructions:['a latte']}));
  const spoken = applyCommands(initial, [update('menu-1', {size:'Tall', instructions:['a latte', 'Could you make it tall, please?']})]);
  await assertEquivalent(spoken, cart(add(hotLatte, {size:'Tall'})), [line(1, '41')]);
});

test('ordinal size edits and absolute counts stay verifiable after another edit and undo', async () => {
  const initial = cart(add(icedLatte, {instructions:['iced latte']}), add(hotLatte, {instructions:['and a latte']}));
  const resized = applyCommands(initial, [update('menu-2', {size:'Tall', instructions:['and a latte', 'Change the second one to Tall.']})]);
  const counted = applyCommands(resized, [update('menu-2', {quantity:2, instructions:[...resized.menuItems[1].instructions, 'Make that two lattes.']})]);
  const restored = applyCommands(counted, [update('menu-2', {size:null, instructions:[...counted.menuItems[1].instructions, 'Set the size to default.']})]);
  await assertEquivalent(restored, cart(add(icedLatte), add(hotLatte, {quantity:2})), [line(1, '110570'), line(2, '42', 2)]);
  await assertEquivalent(applyCommands(restored, [{type:'undo'}]), cart(add(icedLatte), add(hotLatte, {size:'Tall', quantity:2})), [line(1, '110570'), line(2, '41', 2)]);
});

test('shape edits with extra words or mismatched values stay unverified', async () => {
  for (const note of [
    'make it tall with oat milk', 'make it tall or venti', 'do not make it tall',
    'could you tell me if you can make it tall?', 'can it be tall?',
    '"make it tall"', 'make it two shots', 'make it tall, no foam',
    'make it grande', 'make it two', 'make it a tall iced latte',
  ]) {
    const plain = cart(add(hotLatte, {size:'Tall'}));
    const requested = applyCommands(plain, [update('menu-1', {instructions:[note]})]);
    assert.deepEqual(await resolve(requested), {items:[], unpriced:[{itemId:'menu-1', reason:'unsupported_instructions'}]}, note);
    assert.notEqual(quoteConfiguration(requested), quoteConfiguration(plain), note);
  }
});

test('restoring size cannot clear an unknown note or fix a previously mismatched edit', async () => {
  for (const note of ['with my usual changes', 'make it grande']) {
    const tall = cart(add(hotLatte, {size:'Tall', instructions:[note]}));
    const restored = applyCommands(tall, [update('menu-1', {size:'Grande', instructions:[note, 'make it default size']})]);
    assert.deepEqual(await resolve(restored), {items:[], unpriced:[{itemId:'menu-1', reason:'unsupported_instructions'}]}, note);
    assert.notEqual(quoteConfiguration(restored), quoteConfiguration(cart(add(hotLatte))), note);
  }
});

test('neither a claimed origin nor a client plain flag can verify unknown wording', async () => {
  const order = cart(add(hotLatte, {instructions:['with oat milk']}));
  order.menuItems[0].instructionOrigins = [{identity:hotLatte, size:null, quantity:1}];
  assert.deepEqual(await resolve(order), {items:[], unpriced:[{itemId:'menu-1', reason:'unsupported_instructions'}]});
  order.menuItems[0].plain = true;
  await assert.rejects(resolve(order), /Invalid menu item/);
});

test('common size aliases require the matching selected size',async()=>{
 for(const [alias,size,sku] of [['small','Tall','41'],['medium','Grande','42'],['large','Venti','121966']]){
  const spoken=cart(add(hotLatte,{size,instructions:['one '+alias+' latte']}));
  await assertEquivalent(spoken,cart(add(hotLatte,{size})),[line(1,sku)]);
  const mismatched=cart(add(hotLatte,{size:'Short',instructions:['one '+alias+' latte']}));
  assert.equal((await resolve(mismatched)).unpriced[0].reason,'unsupported_instructions');
 }
});

test('plain locally matched coffee orders keep manual pricing eligibility and spoken feedback',async()=>{
 const {interpretLocal}=await import('../src/domain/local-interpreter.mjs');
 const {modifierFeedback}=await import('../src/application/modifier-feedback.mjs');
 for(const [text,identity,size] of [['coffee','480:Hot',null],['a latte to go','407:Hot',null],['large black coffee','480:Hot','Venti'],['a hot mocha','408:Hot',null]]){
  const order=createOrder(),commands=interpretLocal({order,text},directory);
  const spoken=applyCommands(order,commands);
  const manual=cart(add(identity,size?{size}:{}));
  assert.equal(quoteConfiguration(spoken),quoteConfiguration(manual),text);
  assert.equal(modifierFeedback(order,spoken,commands),'',text);
  assert.deepEqual(await resolve(spoken),await resolve(manual),text);
 }
 for(const text of ['coffee with milk','two black coffees','venti black coffee','iced coffee','black coffee with syrup']){
  const spoken=cart(add('480:Hot',{instructions:[text]}));
  assert.notEqual(quoteConfiguration(spoken),quoteConfiguration(cart(add('480:Hot'))),text);
 }
});
