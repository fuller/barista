import assert from 'node:assert/strict';
import test from 'node:test';
import menu from '../src/catalog/data/starbucks-menu-directory.json' with {type:'json'};
import {interpretLocal} from '../src/domain/local-interpreter.mjs';
import {applyCommands, createOrder} from '../src/domain/order.mjs';
import {quoteDemoOrder} from '../src/domain/demo-pricing.mjs';
import {drinkComposition} from '../src/ui/drink-composition.mjs';

const drinks = [
  ['latte', '407:Hot', [1,2,2], 475],
  ['iced latte', '407:Iced', [1,2,3], 475],
  ['cappuccino', '409:Hot', [1,2,2], 425],
  ['flat white', '565:Hot', [2,3,3], 525],
  ['mocha', '408:Hot', [1,2,2], 525],
  ['iced mocha', '408:Iced', [1,2,3], 525],
  ['americano', '406:Hot', [2,3,4], 345],
];
const sizes = ['Tall','Grande','Venti'];

function turn(order, text) {
  const commands = interpretLocal({order, text}, menu);
  assert.ok(commands?.length, [order.menuItems?.[0]?.name, text].join(' → '));
  return applyCommands(order, commands);
}

function observe(order) {
  const cup = drinkComposition(order.menuItems[0]);
  const quote = quoteDemoOrder(order);
  assert.equal(quote.unpricedItemCount, 0);
  const byLabel = (a,b) => a.label.localeCompare(b.label);
  return {
    cup: {...cup, accents:cup.accents.toSorted(byLabel)},
    charges:quote.items[0].lines.slice(1).toSorted(byLabel),
    cents:quote.subtotalCents,
  };
}

const portion = (cup,id) => cup.accents.find(accent => accent.id === id)?.quantity ?? 0;
const milk = cup => cup.layers.find(layer => layer.kind === 'milk')?.label;

function* permutations(values) {
  if (!values.length) yield [];
  for (const value of values) {
    for (const rest of permutations(values.filter(other => other !== value))) yield [value,...rest];
  }
}

const changes = [
  ['add an extra shot', 'remove the extra shot', 125, 1, cup => cup.shots],
  ['two pumps vanilla', 'remove the vanilla syrup', 40, 2, cup => portion(cup,'vanilla')],
  ['add caramel drizzle', 'remove the caramel drizzle', 60, 1, cup => portion(cup,'caramel-drizzle')],
  ['add vanilla sweet cream cold foam', 'remove the vanilla sweet cream cold foam', 125, 1,
    cup => cup.layers.filter(layer => layer.kind === 'coldFoam').length],
];

for (const [name, identity, shots, tallPrice] of drinks) {
  for (const [index,size] of sizes.entries()) {
    const request = 'a ' + size + ' ' + name;
    const base = turn(createOrder(), request);
    const original = observe(base);
    const price = tallPrice + 50 * index;

    test(request + ' restores every ingredient and charge after removal or undo', () => {
      assert.equal(base.menuItems[0].identity, identity);
      assert.equal(original.cup.sizeLabel, size);
      assert.equal(original.cup.shots, shots[index]);
      assert.equal(original.cents, price);
      for (const [add,remove,cents,amount,measure] of changes) {
        const edited = turn(base, add);
        const result = observe(edited);
        assert.equal(measure(result.cup), measure(original.cup) + amount, add);
        assert.deepEqual(result.charges.map(line => line.amountCents), [cents], add);
        assert.equal(result.cents, price + cents, add);
        assert.deepEqual(observe(turn(edited, remove)), original, remove);
        const undone = turn(edited, 'undo');
        assert.deepEqual(undone.menuItems, base.menuItems);
        assert.deepEqual(observe(undone), original);
      }
    });

    test(request + ' has the same recipe and price in all 24 edit orders', () => {
      let reference;
      for (const sequence of permutations(changes.map(([add]) => add))) {
        const result = observe(sequence.reduce(turn, base));
        const context = sequence.join(' → ');
        assert.equal(result.cup.shots, shots[index] + 1, context);
        assert.equal(portion(result.cup,'vanilla'), 2, context);
        assert.equal(portion(result.cup,'caramel-drizzle'), 1, context);
        assert.equal(result.cents, price + 125 + 40 + 60 + 125, context);
        reference ??= result;
        assert.deepEqual(result, reference, context);
      }
    });
  }
}

test('targeted edits preserve unrelated drinks, food and their prices in either order', () => {
  for (const first of sizes) for (const second of sizes) {
    const base = turn(createOrder(), 'a ' + first + ' latte and a ' + second + ' iced mocha and a butter croissant');
    assert.equal(base.menuItems.length, 3);
    const edits = [
      ['add an extra shot to the first drink', 0, 125],
      ['two pumps vanilla on the second drink', 1, 40],
      ['remove the extra shot from the first drink', 0, -125],
      ['remove the vanilla syrup from the second drink', 1, -40],
    ];
    for (const sequence of [edits, [edits[1],edits[0],edits[3],edits[2]]]) {
      let order = base;
      for (const [text,target,delta] of sequence) {
        const before = structuredClone(order.menuItems);
        const bill = quoteDemoOrder(order);
        order = turn(order, text);
        const after = quoteDemoOrder(order);
        assert.equal(after.subtotalCents, bill.subtotalCents + delta, text);
        assert.equal(order.menuItems.length, 3);
        for (const [index,item] of before.entries()) {
          if (index === target) {
            assert.equal(order.menuItems[index].id, item.id);
            const cup = drinkComposition(order.menuItems[index]);
            if (index === 0) assert.equal(cup.shots, drinkComposition(item).shots + Math.sign(delta));
            else assert.equal(portion(cup,'vanilla'), delta > 0 ? 2 : 0);
          } else {
            assert.deepEqual(order.menuItems[index], item, text);
            assert.deepEqual(after.items[index], bill.items[index], text);
          }
        }
      }
      for (const index of [0,1]) {
        assert.deepEqual(drinkComposition(order.menuItems[index]), drinkComposition(base.menuItems[index]));
      }
    }
  }
});

for (const [name,,shots,tallPrice] of drinks.filter(([name]) => name !== 'americano')) {
  test(name + ' remembers edits across ten turns and ten undos', () => {
    let order = turn(createOrder(), 'a tall ' + name);
    const snapshots = [];
    for (const [text,size,milkLabel,extra,pumps,drizzle] of [
      ['oat milk',0,'Oatmilk',0,0,0],
      ['add an extra shot',0,'Oatmilk',1,0,0],
      ['two pumps vanilla',0,'Oatmilk',1,2,0],
      ['make it grande',1,'Oatmilk',1,2,0],
      ['add caramel drizzle',1,'Oatmilk',1,2,1],
      ['soy milk',1,'Soy Milk',1,2,1],
      ['make it venti',2,'Soy Milk',1,2,1],
      ['remove the extra shot',2,'Soy Milk',0,2,1],
      ['remove the caramel drizzle',2,'Soy Milk',0,2,0],
      ['remove the vanilla syrup',2,'Soy Milk',0,0,0],
    ]) {
      snapshots.push(structuredClone(order.menuItems));
      order = turn(order, text);
      const {cup,cents} = observe(order);
      assert.equal(cup.sizeLabel, sizes[size], text);
      assert.equal(cup.shots, shots[size] + extra, text);
      assert.equal(milk(cup), milkLabel, text);
      assert.equal(portion(cup,'vanilla'), pumps, text);
      assert.equal(portion(cup,'caramel-drizzle'), drizzle, text);
      assert.equal(cents, tallPrice + size * 50 + extra * 125 + pumps * 20 + drizzle * 60, text);
    }
    for (const snapshot of snapshots.reverse()) {
      order = turn(order, 'undo');
      assert.deepEqual(order.menuItems, snapshot);
    }
  });
}

test('negated requests and background speech cannot add, edit, undo or confirm', () => {
  const latte = turn(createOrder(), 'a grande latte');
  for (const order of [createOrder(), latte, turn(latte,'add an extra shot')]) {
    const before = structuredClone(order);
    for (const prefix of ["don't ", 'please do not ', 'background noise: ', 'the person behind me said ']) {
      for (const phrase of ['add a latte','add an extra shot','make it venti','remove the latte','undo','place the order']) {
        const text = prefix + phrase;
        assert.equal(interpretLocal({text,order}, menu), null, text);
        assert.deepEqual(order, before, text);
      }
    }
  }
});
