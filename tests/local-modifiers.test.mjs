import assert from 'node:assert/strict';
import test from 'node:test';
import { isLocalModifier, localInstructions } from '../src/domain/local-modifiers.mjs';

const latte = {identity:'407:Hot', name:'Caffè Latte', size:'Grande', quantity:1};
const iced = {identity:'407:Iced', name:'Iced Caffè Latte', size:'Grande', quantity:1};
const mocha = {identity:'408:Hot', name:'Caffè Mocha', size:'Tall', quantity:1};

test('modifier recognition consumes a full clause with unambiguous units', () => {
  for (const phrase of ['oat milk', 'an extra shot', 'three pumps of vanilla', 'no whip', 'regular ice']) {
    assert.equal(isLocalModifier(phrase), true, phrase);
  }
  for (const phrase of ['no foam on the iced latte', 'not oat milk', 'extra shot or two', 'two pump vanilla',
    'swap vanilla syrup for hazelnut syrup', 'vanilla', 'no whip?', 'no ice and extra ice']) {
    assert.equal(isLocalModifier(phrase), false, phrase);
  }
});

test('milk, shots and syrup validate as separate changes and retain earlier requests', () => {
  const notes = localInstructions(latte, ['oat milk', 'three pumps of caramel', 'an extra shot']);
  assert.deepEqual(notes, ['oat milk', '3 pumps caramel syrup', 'extra shot']);
  assert.deepEqual(localInstructions(latte, ['one pump of caramel'], {...latte, instructions:notes}),
    ['oat milk', '3 pumps caramel syrup', 'extra shot', '1 pump caramel syrup']);
  assert.deepEqual(localInstructions(latte, ['2 pumps of hazelnut']), ['2 pumps hazelnut']);
  assert.deepEqual(localInstructions(latte, ['add an extra shot']), ['extra shot']);
});

test('light amounts and restoration work when the quantity stays at one', () => {
  assert.deepEqual(localInstructions(iced, ['regular ice'], {...iced, instructions:['light ice']}), ['light ice','regular ice']);
  assert.deepEqual(localInstructions(latte, ['halve the milk', 'light foam']), ['halve the milk','light foam']);
  assert.deepEqual(localInstructions(mocha, ['no whip']), ['no whipped cream']);
  assert.deepEqual(localInstructions(mocha, ['whipped cream'], {...mocha, instructions:['no whipped cream']}),
    ['no whipped cream','whipped cream']);
  const matcha = {...iced, identity:'468:Iced', name:'Iced Matcha Latte'};
  assert.deepEqual(localInstructions(matcha, ['coconut milk','no classic syrup']), ['coconut milk','no classic syrup']);
});

test('unsupported, redundant, conflicting or partially applied requests defer as a whole', () => {
  const coffee = {...latte, identity:'480:Hot', name:'Medium Roast - Pike Place® Roast'};
  for (const phrase of ['add an extra shot','halve the milk','remove foam']) {
    assert.equal(localInstructions(coffee,[phrase]), null);
  }
  assert.equal(localInstructions(iced,['no foam']), null);
  assert.equal(localInstructions(latte,['oat milk','no whip']), null);
  assert.equal(localInstructions(latte,['oat milk','almond milk']), null);
  assert.equal(localInstructions(latte,['extra shot','extra shot']), null);
  assert.equal(localInstructions(latte,['light ice']), null);
  assert.equal(localInstructions(latte,['two pumps vanilla','magic']), null);
});

test('shot totals and syrup adjustments differ from relative extras', () => {
  assert.deepEqual(localInstructions(latte, ['three shots']), ['3 shots']);
  assert.deepEqual(localInstructions(latte, ['two extra shots']), ['2 extra shots']);
  assert.deepEqual(localInstructions(latte, ['two pumps of sugar free vanilla']), ['2 pumps sugar-free vanilla']);
  const macchiato = {...latte, identity:'413:Hot', name:'Caramel Macchiato'};
  assert.deepEqual(localInstructions(macchiato, ['extra vanilla syrup']), ['extra vanilla syrup']);
  assert.deepEqual(localInstructions(macchiato, ['no vanilla syrup']), ['no vanilla syrup']);
  assert.equal(localInstructions(macchiato, ['three pumps of vanilla']), null);
  assert.equal(localInstructions(latte, ['two shots']), null);
  assert.equal(localInstructions(latte, ['one extra shot','single shot']), null);
});

test('edits respect the existing recipe and note limit', () => {
  const previous = {...mocha, instructions:['no whipped cream']};
  assert.equal(localInstructions(mocha, ['no whip'], previous), null);
  assert.deepEqual(localInstructions(mocha, ['whip'], previous), ['no whipped cream','whipped cream']);
  assert.deepEqual(previous.instructions, ['no whipped cream']);
  assert.equal(localInstructions(latte, ['extra shot'], {...latte, instructions:Array(20).fill('latte')}), null);
});
