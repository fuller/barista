import assert from 'node:assert/strict';
import test from 'node:test';
import { activeModifierLabels, modifierFeedback } from '../src/application/modifier-feedback.mjs';
import { quoteDemoOrder } from '../src/domain/demo-pricing.mjs';
import { resolveDrinkModifierChange } from '../src/domain/drink-ingredients.mjs';
import { applyCommands, createOrder } from '../src/domain/order.mjs';
import { drinkComposition } from '../src/ui/drink-composition.mjs';

function addCommand(instruction, identity = '407:Hot', size = 'Grande', quantity = 1) {
  return { type: 'add-menu', identity, size, quantity, instructions: [instruction] };
}

function add(instruction, identity, size) {
  return applyCommands(createOrder(), [addCommand(instruction, identity, size)]);
}

function update(order, instruction) {
  const commands = order.menuItems.map(item => ({
    type: 'update-menu',
    itemId: item.id,
    changes: { instructions: [...item.instructions, instruction] },
  }));
  return [applyCommands(order, commands), commands];
}

const milk = item => drinkComposition(item).layers.find(layer => layer.kind === 'milk')?.label;
const shots = item => drinkComposition(item).shots;
const quote = order => quoteDemoOrder(order).subtotalCents;

for (const instruction of [
  'An iced oat milk latte with an extra shot',
  'Can I get an iced oat milk latte with an extra shot?',
  'Can I get an iced latte with an extra shot',
  'An iced latte with oat milk and an extra shot',
]) {
  test(`resolves the milk and shots in "${instruction}"`, () => {
    const order = add(instruction, '407:Iced');
    const [item] = order.menuItems;
    assert.equal(shots(item), 3);
    assert.equal(quote(order), 650);
    assert.ok(activeModifierLabels(item).includes('3 shots of Espresso'));
    if (instruction.includes('oat milk')) {
      assert.equal(milk(item), 'Oatmilk');
      assert.ok(activeModifierLabels(item).includes('Oatmilk'));
    }
    assert.equal(resolveDrinkModifierChange(undefined, item).status, 'applied');
    assert.deepEqual(item.instructions, [instruction]);
  });
}

test('identifies an unresolved modifier before the product while applying an extra shot', () => {
  const order = add('A decaf latte with an extra shot');
  const [item] = order.menuItems;
  const result = resolveDrinkModifierChange(undefined, item);
  assert.equal(result.status, 'unresolved');
  assert.match(result.unresolved.join(' '), /decaf/i);
  assert.equal(shots(item), 3);
});

test('accounts for vanilla before the validated latte name', () => {
  const order = add('A vanilla latte with an extra shot');
  const [item] = order.menuItems;
  const result = resolveDrinkModifierChange(undefined, item);
  assert.equal(result.status, 'applied');
  assert.ok(activeModifierLabels(item).includes('1 pump of Vanilla syrup'));
  assert.equal(quote(order), 670);
});

test('discards a drink connector only at the start of a validated order clause', () => {
  const order = applyCommands(createOrder(), [
    addCommand('One latte with oat milk'),
    addCommand('and one iced latte with oat milk', '407:Iced'),
  ]);
  assert.deepEqual(order.menuItems.map(milk), ['Oatmilk', 'Oatmilk']);
});

test('replays a shared milk correction on both validated lines', () => {
  const before = applyCommands(createOrder(), [addCommand('one latte'), addCommand('one iced latte', '407:Iced')]);
  const [after, commands] = update(before, 'Both with oat milk');
  assert.deepEqual(after.menuItems.map(milk), ['Oatmilk', 'Oatmilk']);
  assert.match(modifierFeedback(before, after, commands), /Oatmilk.*Oatmilk/);
});

test('shared shot, milk amount and foam corrections follow both recipes', () => {
  const original = applyCommands(createOrder(), [
    addCommand('one latte'), addCommand('one iced latte', '407:Iced'),
  ]);
  const [withShots] = update(original, 'Both with an extra shot');
  assert.deepEqual(withShots.menuItems.map(shots), [3, 3]);
  assert.equal(quote(withShots), 1300);
  const [withHalfMilk] = update(withShots, 'Both with half the milk');
  function milkVolume(item) {
    return drinkComposition(item).layers.find(layer => layer.kind === 'milk').volumeMl;
  }
  assert.deepEqual(withHalfMilk.menuItems.map(milkVolume), withShots.menuItems.map(item => milkVolume(item) * .5));
  const [withNoFoam, commands] = update(withHalfMilk, 'Both with no foam');
  assert.ok(withNoFoam.menuItems.every(item => !drinkComposition(item).layers.some(layer => layer.kind === 'foam')));
  assert.match(modifierFeedback(withHalfMilk, withNoFoam, commands), /no Milk foam.*already made that way/);
});

test('clamps each removal to the running recipe before applying later additions', () => {
  const original = add('a latte');
  const [removed] = update(original, 'remove three shots');
  const [added] = update(removed, 'add a shot');
  assert.equal(shots(removed.menuItems[0]), 0);
  assert.equal(shots(added.menuItems[0]), 1);
  assert.deepEqual(activeModifierLabels(added.menuItems[0]), ['1 shot of Espresso']);
});

test('less espresso subtracts one from the running recipe', () => {
  const [more] = update(add('a latte'), 'add two shots');
  const [less] = update(more, 'less espresso');
  assert.equal(shots(more.menuItems[0]), 4);
  assert.equal(shots(less.menuItems[0]), 3);
  assert.equal(quote(less), 650);
  assert.deepEqual(activeModifierLabels(less.menuItems[0]), ['3 shots of Espresso']);
});

test('unqualified quantities beyond the supported shot range leave the recipe and estimate alone', () => {
  const order = add('A latte with 20 extra shots');
  const [item] = order.menuItems;
  assert.equal(shots(item), 2);
  assert.equal(quote(order), 525);
  assert.equal(resolveDrinkModifierChange(undefined, item).status, 'unresolved');
});

test('the recipe shot count stays independent of the illustrated volume', () => {
  const order = add('A short latte with nine extra shots', '407:Hot', 'Short');
  const [item] = order.menuItems;
  assert.equal(shots(item), 10);
  assert.deepEqual(activeModifierLabels(item), ['10 shots of Espresso']);
  assert.ok(drinkComposition(item).fillFraction <= 1);
});

test('questions about cost, intent or negation cannot apply changes', () => {
  for (const text of [
    'Can I get a latte with extra espresso or oat milk?',
    'Can I get a latte with extra espresso, or with oat milk?',
    'Can I get a latte with an extra shot, or would that cost more?',
    'Can I get the price of a latte with an extra shot?',
    'Can I get a latte with extra espresso if I wanted it?',
    'Could I get a latte without adding an extra shot?',
    'Could I get “a latte with an extra shot”?',
    'Do not add oat milk and an extra shot',
    'Would that cost more with an extra shot?',
    'And no espresso',
    'No milk or add an extra shot',
  ]) {
    const order = add(text);
    const [item] = order.menuItems;
    assert.equal(milk(item), '2% Milk', text);
    assert.equal(shots(item), 2, text);
    assert.equal(quote(order), 525, text);
    assert.deepEqual(activeModifierLabels(item), [], text);
  }
});

test('plain product words are accounted for, and unsupported decaf gets feedback', () => {
  const before = createOrder();
  const plain = addCommand('a latte');
  assert.equal(resolveDrinkModifierChange(undefined, add('a latte').menuItems[0]).status, 'none');
  assert.equal(modifierFeedback(before, applyCommands(before, [plain]), [plain]), '');
  const decaf = addCommand('a decaf latte');
  assert.match(modifierFeedback(before, applyCommands(before, [decaf]), [decaf]), /couldn’t apply/);
});
