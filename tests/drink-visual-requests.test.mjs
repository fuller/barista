import assert from 'node:assert/strict';
import test from 'node:test';
import { drinkVisual } from '../src/ui/drink-visual.mjs';

const latte = Object.freeze({ identity: '407:Hot', name: 'Caffè Latte', size: 'grande' });
const visual = (instructions, item = latte) => drinkVisual({ ...item, instructions });
const height = (drink, kind) => drink.layers.find(layer => layer.kind === kind)?.height;

test('projects explicit espresso counts relative to the illustrated baseline', () => {
  const shot = instructions => height(visual(instructions), 'espresso');
  const baseline = shot([]);
  assert.ok(shot(['one Grande latte with an extra shot']) > baseline);
  assert.ok(shot(['2extra shots']) > shot(['extra shot']));
  assert.equal(shot(['two extra shots']), shot(['2 extra shots']));
  assert.equal(shot(['extra shot', 'double shot']), baseline);
  assert.equal(shot(['triple shots total']), shot(['extra shot']));
  assert.equal(shot(['2 extra shots', 'no extra shot']), baseline);
});

test('projects the last milk amount and leaves unrelated half amounts alone', () => {
  const milk = instructions => height(visual(instructions), 'milk');
  const baseline = milk([]);
  assert.equal(milk(['no milk']), undefined);
  assert.ok(milk(['light milk']) < baseline);
  assert.ok(milk(['half milk']) < baseline);
  assert.ok(milk(['no milk', 'actually extra milk', 'half syrup']) > baseline);
  assert.equal(milk(['light milk', 'regular milk']), baseline);
});

test('restores the product-specific foam baseline and keys cold foam separately', () => {
  const cappuccino = { ...latte, name: 'Cappuccino' };
  const baseline = height(visual([], cappuccino), 'foam');
  assert.equal(height(visual(['no foam'], cappuccino), 'foam'), undefined);
  assert.ok(height(visual(['light foam'], cappuccino), 'foam') < baseline);
  assert.ok(height(visual(['extra foam']), 'foam') > height(visual([]), 'foam'));
  const corrected = visual(['no foam', 'standard foam'], cappuccino);
  assert.equal(height(corrected, 'foam'), baseline);
  const separate = visual(['no foam and extra cold foam']);
  assert.equal(height(separate, 'foam'), undefined);
  assert.ok(height(separate, 'coldFoam') > 0);
  const removed = visual(['extra cold foam', 'no cold foam']);
  assert.equal(height(removed, 'foam'), height(visual([]), 'foam'));
  assert.equal(height(removed, 'coldFoam'), undefined);
});

test('projects ice only for iced drinks that have an ice display', () => {
  const iced = { ...latte, identity: '407:Iced' };
  assert.equal(visual(['extra ice', 'actually no ice'], iced).ice, 'none');
  assert.equal(visual(['no ice', 'light ice'], iced).ice, 'light');
  assert.equal(visual(['no ice', 'extra ice'], iced).ice, 'extra');
  assert.equal(visual(['extra ice', 'standard ice'], iced).ice, 'regular');
  assert.equal(visual(['extra ice']).ice, 'none');
});

test('ignores quoted, speculative, negated, and unrelated snippets', () => {
  const history = [
    'decaf', 'half syrup', 'extra milk chocolate', 'two shots of vanilla syrup',
    'the note says "no milk"', "'no foam'", 'please say “extra shot”',
    'do not add extra milk', "don’t make it extra foam", 'is there extra milk?',
    'could extra ice come on the side?', 'if possible, no milk', 'light or extra foam',
    'write a note with extra milk', 'extra shots',
  ];
  assert.deepEqual(visual(history), visual([]));
});

test('projects each frozen request history independently', () => {
  const history = Object.freeze(['extra shot and no milk', 'regular milk']);
  const changed = visual(history);
  const other = visual(Object.freeze([]));
  assert.ok(height(changed, 'espresso') > height(other, 'espresso'));
  assert.equal(height(changed, 'milk'), height(other, 'milk'));
  assert.deepEqual(history, ['extra shot and no milk', 'regular milk']);
});

test('projects spoken corrections from their original wording in order', () => {
  const history = ['one latte'];
  const baseline = visual(history);
  history.push('extra foam');
  assert.ok(height(visual(history), 'foam') > height(baseline, 'foam'));
  history.push('half the milk');
  assert.ok(height(visual(history), 'milk') < height(baseline, 'milk'));
  history.push('add an extra shot');
  assert.ok(height(visual(history), 'espresso') > height(baseline, 'espresso'));
  history.push('no foam');
  assert.equal(height(visual(history), 'foam'), undefined);
});

test('leaves fractional shot amounts and negated ingredient lists unprojected', () => {
  assert.deepEqual(visual(['1.5 extra shots', 'not with caramel and extra milk']), visual([]));
});

test('relative wording adjusts illustrated levels and later corrections take precedence', () => {
  const baseline = visual([]);
  const fuller = visual(['more milk and more foam', 'more espresso']);
  for (const kind of ['milk', 'foam', 'espresso']) {
    assert.ok(height(fuller, kind) > height(baseline, kind));
  }
  const reduced = visual(['more milk and more foam', 'extra espresso', 'half as much milk and light foam', 'less espresso']);
  for (const kind of ['milk', 'foam']) {
    assert.ok(height(reduced, kind) < height(baseline, kind));
  }
  assert.equal(height(reduced, 'espresso'), height(baseline, 'espresso'));
  assert.ok(height(visual(['extra espresso']), 'espresso') > height(baseline, 'espresso'));
  assert.equal(height(visual(['more espresso', 'no extra shot']), 'espresso'), height(baseline, 'espresso'));
  assert.deepEqual(visual(['more syrup', 'more espresso powder', 'half as much syrup']), baseline);
});

test('ignores negated ingredient lists while applying a later affirmative clause', () => {
  const baseline = visual([]);
  const corrected = visual(["don't add extra milk, make it light foam"]);
  assert.equal(height(corrected, 'milk'), height(baseline, 'milk'));
  assert.ok(height(corrected, 'foam') < height(baseline, 'foam'));
  assert.deepEqual(visual(["don't add extra milk and extra foam"]), baseline);
});

test('fixes the illustrated scale at the drink family capacity', () => {
  assert.equal(visual([]).capacity, 82);
  for (const requests of [['no milk'], ['extra milk'], ['extra shot']]) {
    assert.equal(visual(requests).capacity, 82);
  }
  assert.equal(visual(['extra milk'], { ...latte, identity: '407:Iced' }).capacity, 72);
  assert.equal(drinkVisual({ productId: 'latte', temperature: 'hot', shots: 0, milk: 'none', milkAmount: 'none' }).capacity, 82);
  assert.equal(visual(['no milk'], { ...latte, name: 'Earl Grey Tea Latte' }).capacity, 84);
});

test('removing an ingredient drains only that layer in the accepted voice sequence', () => {
  const history = ['one latte', 'add an extra shot', 'half the milk'];
  const before = visual(history);
  const after = visual([...history, 'remove the foam']);
  assert.equal(height(after, 'foam'), undefined);
  assert.equal(height(after, 'milk'), height(before, 'milk'));
  assert.equal(height(after, 'espresso'), height(before, 'espresso'));
  assert.equal(after.capacity, before.capacity);
  assert.deepEqual(history, ['one latte', 'add an extra shot', 'half the milk']);
  for (const phrase of ['omit the foam', 'skip foam']) assert.equal(height(visual([phrase]), 'foam'), undefined);
  assert.equal(height(visual(['extra cold foam', 'remove the cold foam']), 'coldFoam'), undefined);
  assert.equal(height(visual(['extra shot', 'remove the extra shot']), 'espresso'), height(visual([]), 'espresso'));
  assert.deepEqual(visual(['remove the milk chocolate', "don't remove foam", 'remove ice cream']), visual([]));
});
