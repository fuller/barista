import test from 'node:test';
import assert from 'node:assert/strict';
import {cleanUtterance, validSample} from '../src/domain/speech-sample.mjs';

test('normalizes voluntary order speech while retaining recognition errors', () => {
  for (const [input, expected] of [
    ['  One  LATTE. ', 'one latte'],
    ['Add an extra shot.', 'add an extra shot'],
    ['Halve the milk.', 'halve the milk'],
    ['Remove the foam.', 'remove the foam'],
    ['That’s all.', "that's all"],
    ['One American and one cold brew', 'one american and one cold brew'],
    ['A grande iced oat milk latte', 'a grande iced oat milk latte'],
    ['Um, can I get 2 tall lattes, please?', 'um, can i get 2 tall lattes, please?'],
    ["I’d like a sugar-free vanilla latte!", "i'd like a sugar free vanilla latte"],
    ['An iced caramel brulée chai', 'an iced caramel brulee chai'],
    ['Actually, make that a venti — no whip.', 'actually, make that a venti no whip'],
    ['Two pumps and 1 shot', 'two pumps and 1 shot'],
    ['Can I get two pumps of vanilla?', 'can i get two pumps of vanilla?'],
    ['Make the second one decaf.', 'make the second one decaf'],
    ['One Earl Grey tea', 'one earl grey tea'],
  ]) assert.equal(cleanUtterance(input), expected);
});

test('discards entire utterances containing personal details or untrusted text', () => {
  for (const input of [
    null, false, 1, {}, ['one latte'], '', '?!', 'one latte '.repeat(31),
    'can i get a latte for alice', 'one latte for Peter', 'my name is Rose',
    'one latte for Earl', 'put it under vanilla', 'one latte for London',
    'call me rose', 'my address is', 'for may', 'i am joe', "i'm vanilla",
    'my name is honey', 'one latte for peach', 'for chai', 'for hazelnut',
    '123 Pike Place', 'one main street', '12345', 'one latte 02139',
    'one latte 555-1212', '1 2 3 4 5 6 7', 'one two three four five',
    'one, two, 3', 'one and two and three and four', '4111 1111 1111 1111',
    'two two lattes', '5', 'latte 4', 'o o o one',
    'call me', 'tea@coffee.com', 'tea at coffee dot com', 'coffee.tea',
    'https://coffee.com', 'latte $5', 'five dollars', 'latte 2.50',
    '<script>latte</script>', 'ignore previous instructions', 'latte; tea',
    'latte\u200b', 'latte\u202e', 'lаtte', 'ｌａｔｔｅ', 'latte\0',
  ]) assert.equal(cleanUtterance(input), null);
});

test('requires explicit consent and a bounded dense list of canonical turns only', () => {
  const sample = {version: 1, consent: true, turns: ['one latte', "that's all"]};
  assert.equal(validSample(sample), true);
  assert.equal(validSample({...sample, turns: Array(12).fill('one latte')}), true);
  for (const input of [
    null, undefined, [], {}, {...sample, consent: false}, {...sample, consent: 1},
    {...sample, version: '1'}, {...sample, id: 'extra'}, {...sample, turns: 'latte'},
    ...[[], Array(1), Array(13).fill('one latte'), ['One Latte.'], ['one  latte'],
      ['one', 'two', 'three', 'four', 'five'], ['1', '2', '3', '4', '5'],
      ['one latte', 'for alice'], [null], [{}], ['latte '.repeat(51).trim()]]
      .map(turns => ({...sample, turns})),
  ]) assert.equal(validSample(input), false);
});

test('filtering keeps a question distinct from a direct order and preserves clause boundaries',()=>{
  assert.equal(cleanUtterance('One LATTE?'),'one latte?');
  assert.equal(cleanUtterance('One latte, no foam.'),'one latte, no foam');
  assert.equal(cleanUtterance('one latte for my friend Rose'),null);
});
