import assert from 'node:assert/strict';
import test from 'node:test';
import { drinkGeometry } from '../src/ui/drink-geometry.mjs';
import { drinkVisual } from '../src/ui/drink-visual.mjs';

const amounts = ['none', 'light', 'regular', 'extra'];
const sizes = ['short', 'tall', 'grande', 'venti', 'trenta'];
const ignored = [
  'half syrup', 'warm the mug', 'extra milk chocolate', '2 shots of vanilla syrup',
  '"no milk"', 'please say “light foam”', "'extra shot'", 'note: add extra ice',
  "don't add extra milk and no foam", "don’t make it extra foam", 'never add extra cold foam',
  'not with extra cold foam', 'is there extra milk?', 'if you can, extra ice', '1.5 extra shots',
];

function seededCases(property, seed) {
  let state = seed;
  const next = () => {
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    return state >>> 0;
  };
  const pick = values => values[next() % values.length];
  for (let index = 0; index < 1024; index++) {
    try {
      property(pick, index);
    } catch (error) {
      throw new Error(`seed 0x${seed.toString(16)}, case ${index}: ${error.message}`, { cause: error });
    }
  }
}

function render(item) {
  const visual = drinkVisual(item);
  return { visual, ...drinkGeometry(visual) };
}

function pixels(result, kind) {
  return result.parts.find(part => part.kind === kind).displayHeight;
}

function verifyStack(result) {
  const { visual, parts, liquidScale } = result;
  assert.ok(Number.isFinite(visual.capacity) && visual.capacity > 0);
  assert.ok(Number.isFinite(liquidScale) && liquidScale > 0);
  assert.equal(new Set(parts.map(part => part.kind)).size, parts.length);
  assert.deepEqual(parts.filter(part => part.height > 0).map(part => part.kind),
    visual.layers.map(layer => layer.kind));
  let currentBottom = 114;
  for (const part of parts) {
    assert.ok(Number.isFinite(part.height) && part.height >= 0, part.kind);
    assert.ok(Number.isFinite(part.displayHeight) && part.displayHeight >= 0, part.kind);
    assert.ok(Number.isFinite(part.top) && part.top <= part.bottom, part.kind);
    assert.equal(part.bottom, currentBottom, part.kind);
    assert.equal(part.displayHeight, part.height * liquidScale, part.kind);
    assert.ok(Math.abs(part.bottom - part.top - part.displayHeight) < 1e-9, part.kind);
    currentBottom = part.top;
  }
}

function verifyUnrelatedPixels(before, after, changed) {
  assert.equal(after.visual.capacity, before.visual.capacity);
  assert.equal(after.liquidScale, before.liquidScale);
  assert.deepEqual(after.parts.map(part => part.kind), before.parts.map(part => part.kind));
  for (const part of before.parts) {
    if (!changed.includes(part.kind)) {
      assert.equal(pixels(after, part.kind), part.displayHeight, part.kind);
    }
  }
}

test('seeded structured drink changes preserve unrelated pixel heights', () => {
  const products = [
    ['latte', ['hot', 'iced']], ['cappuccino', ['hot']], ['flat-white', ['hot', 'iced']],
    ['americano', ['hot', 'iced']], ['espresso', ['hot', 'iced']], ['brewed-coffee', ['hot']],
    ['cold-brew', ['iced']], ['chai-latte', ['hot', 'iced']], ['matcha-latte', ['hot', 'iced']],
    ['earl-grey-tea', ['hot']], ['mocha', ['hot', 'iced']], ['frappuccino', ['blended']],
  ];
  const iceCounts = { none: 0, light: 1, regular: 3, extra: 5 };
  const empty = Object.freeze([]);
  seededCases((pick, index) => {
    const [productId, temperatures] = products[index % products.length];
    const temperature = pick(temperatures);
    const milkAmount = pick(amounts);
    const item = Object.freeze({
      id: `drink-${index}`, productId, temperature, size: pick(sizes), quantity: 1,
      cupSize: pick(['standard', ...sizes]), milk: milkAmount === 'none' ? 'none' : pick(['whole', '2%', 'oat']),
      milkAmount, milkFoam: temperature === 'hot' ? pick(amounts) : 'none',
      shots: pick([0, 1, 2, 3, 4, 5, 8]), ice: temperature === 'iced' ? pick(amounts) : 'none',
      water: pick(amounts), coldFoam: Object.freeze({ id: 'vanilla-sweet-cream', amount: pick(amounts) }),
      whip: pick([false, true]), caffeine: 'regular', roast: 'signature', shotStyle: 'standard',
      heat: 'standard', milkPreparation: 'standard', room: 'none', preparation: 'standard',
      syrup: 'none', pumps: 0, decaf: false, syrups: empty, sauces: empty,
      sweeteners: empty, inclusions: empty, toppings: empty, onSide: empty, explicit: empty,
    });
    const snapshot = structuredClone(item);
    const baseline = render(item);
    verifyStack(baseline);
    assert.deepEqual(render(item), baseline);
    assert.equal(baseline.iceCount, iceCounts[item.ice]);

    const modified = render({
      ...item, shots: 0, ice: 'none', coldFoam: { id: 'none', amount: 'none' },
    });
    verifyStack(modified);
    verifyUnrelatedPixels(baseline, modified, ['espresso', 'coldFoam']);
    assert.equal(pixels(modified, 'espresso'), 0);
    assert.equal(pixels(modified, 'coldFoam'), 0);
    assert.equal(modified.iceCount, 0);

    const foam = render({ ...item, coldFoam: { id: 'vanilla-sweet-cream', amount: 'extra' } });
    verifyUnrelatedPixels(baseline, foam, ['coldFoam']);
    assert.ok(pixels(foam, 'coldFoam') > 0);
    assert.deepEqual(item, snapshot);
  }, 0x1cedc0de);
});

test('seeded per-item histories preserve geometry through quoted and negated instructions', () => {
  const variants = [
    ['Caffè Latte', 'Hot'], ['Caffè Latte', 'Iced'], ['Cappuccino', 'Hot'],
    ['Flat White', 'Hot'], ['Americano', 'Iced'], ['Cold Brew', 'Iced'], ['Matcha Latte', 'Iced'],
    ['Chai Latte', 'Hot'], ['London Fog Tea Latte', 'Hot'], ['Hot Chocolate', 'Hot'],
    ['Espresso', 'Hot'], ['Frappuccino', 'Blended'],
  ];
  const edits = ['extra shot', 'triple shots total', 'normal shots', 'extra milk', 'light milk',
    'regular milk', 'no milk', 'extra cold foam', 'no cold foam', 'light foam', 'standard foam',
    'extra ice', 'no ice', 'regular ice'];
  seededCases((pick, index) => {
    const [name, form] = variants[index % variants.length];
    const instructions = Object.freeze(Array.from({ length: pick([0, 1, 3, 5, 8]) },
      () => pick([...edits, ...ignored])));
    const item = Object.freeze({ id: `menu-${index}`, name, identity: `${index}:${form}`,
      size: pick(sizes), quantity: 1, instructions });
    const snapshot = structuredClone(item);
    const baseline = render(item);
    const noise = Array.from({ length: 4 }, () => pick(ignored));
    const renderWith = (...extra) => render({ ...item, instructions: Object.freeze([...instructions, ...extra]) });

    verifyStack(baseline);
    assert.deepEqual(renderWith(...noise), baseline);
    assert.deepEqual(render({ ...item, instructions: noise }), render({ ...item, instructions: [] }));

    const added = renderWith('extra cold foam', ...noise);
    verifyUnrelatedPixels(baseline, added, ['coldFoam']);
    assert.ok(pixels(added, 'coldFoam') > 0);
    const removed = renderWith('extra cold foam', ...noise, 'remove the cold foam');
    verifyStack(removed);
    verifyUnrelatedPixels(added, removed, ['coldFoam']);
    assert.equal(pixels(removed, 'coldFoam'), 0);
    assert.deepEqual(render(item), baseline);
    assert.deepEqual(item, snapshot);
  }, 0x5a07cafe);
});
