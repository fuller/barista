import assert from 'node:assert/strict';
import test from 'node:test';
import { buildMenuIdentityGroups, createMenuDeciderAdapter } from '../src/adapters/menu-decider.mjs';
import { tryMenuAddBatch } from '../src/adapters/menu-add-batch.mjs';
import { createOrder } from '../src/domain/order.mjs';
import directory from '../src/catalog/data/starbucks-menu-directory.json' with { type: 'json' };

const groups = buildMenuIdentityGroups(directory.products);
const beverage = groups.find(group => group.label === 'Beverage');
const text = 'I want a large black coffee';
const pike = beverage.products.find(product => product.name === 'Medium Roast - Pike Place® Roast');
const iced = beverage.products.find(product => product.name === 'Iced Coffee');
const dark = beverage.products.find(product => product.name.startsWith('Featured Dark Roast - '));

function answers(questions, choose, low = false) {
  return Object.fromEntries(Object.entries(questions).map(([key, question]) => {
    const choice = choose(key, question);
    const keys = Object.keys(question.criteria);
    assert.ok(keys.includes(choice), `${key}: ${choice}`);
    const confidence = low && key.endsWith('identity') ? .8 : 1;
    return [key, { type: 'choice', choice, probabilities: Object.fromEntries(
      keys.map(key => [key, key === choice ? confidence : (1 - confidence) / (keys.length - 1)]),
    ) }];
  }));
}

function verifyCoffeeQuestion(question) {
  assert.ok(question.criteria[pike.identity]);
  assert.ok(question.criteria[iced.identity]);
  assert.ok(question.instructions.includes(pike.identity), 'ordinary coffee default names an offered Pike Place row');
  assert.ok(question.instructions.includes(iced.identity), 'iced coffee names the exact offered Iced Coffee row');
  assert.match(question.instructions, /black coffee/i);
  assert.match(question.instructions, /cold brew/i);
  assert.ok(question.instructions.includes(dark.identity), 'dark roast alias names an offered Featured Dark Roast row');
  assert.ok(question.instructions.includes('medium roast coffee'), 'medium roast is a brewed-coffee identity alias');
  assert.match(question.instructions, /explicitly named roast/i);
}

function verifySizeQuestion(question) {
  assert.match(question.instructions, /small.*Tall.*medium.*Grande.*large.*Venti/i);
  assert.match(question.instructions, /cup/i);
}

for (const lowConfidence of [false, true]) {
  test(`sequential coffee questions preserve verbatim source at ${lowConfidence ? 'low' : 'high'} confidence`, async () => {
    const requests = [];
    const adapter = createMenuDeciderAdapter({
      apiKey: 'test', questionProfile: 'lean-v10',
      fetchImpl: async (_url, init) => {
        const { state, questions } = JSON.parse(init.body);
        assert.equal(JSON.parse(state).transcript, text);
        assert.ok(!questions.c0_identity, 'pending context forces sequential decision');
        requests.push(questions);
        if (questions.productGroup) {
          assert.match(questions.productGroup.instructions, /black coffee/i);
          assert.match(questions.productGroup.instructions, /medium roast and dark roast.*prepared Beverage/i);
        }
        if (questions.sizeRequested) verifySizeQuestion(questions.sizeRequested);
        if (questions.identity) verifyCoffeeQuestion(questions.identity);
        if (questions.size) verifySizeQuestion(questions.size);
        const selections = { coverage: 'complete', action: 'add', replacementRequested: 'absent',
          productGroup: beverage.id, target: 'none', targetScope: 'item', sizeRequested: 'requested',
          quantityRequested: 'absent', singleAddQuantity: 'detail', quantity: '1',
          identity: pike.identity, size: 'Venti' };
        return Response.json({ answers: answers(questions, key => selections[key], lowConfidence) });
      },
    });

    const result = await adapter.interpretTurn({ text, order: createOrder(), pending: {} });
    assert.equal(requests.length, lowConfidence ? 2 : 3);
    if (lowConfidence) {
      assert.ok(result.clarification);
      assert.deepEqual(result.commands, []);
    } else {
      assert.equal(result.clarification, null);
      assert.deepEqual(result.commands, [
        { type: 'add-menu', identity: pike.identity, size: 'Venti', quantity: 1, instructions: [text] },
      ]);
    }
  });
}

test('batch coffee and explicit iced-coffee prompts retain independent notes and validate per-product sizes', async () => {
  const clauses = [{ text }, { text: 'and a small iced coffee' }];
  const run = (secondSize, lowConfidence) => tryMenuAddBatch({
    clauses, groups, post: async (_route, { state, questions }) => {
      assert.deepEqual(state.clauses.map(clause => clause.transcript), clauses.map(clause => clause.text));
      return { answers: answers(questions, (key, question) => {
        const [, index, field] = key.match(/^c(\d+)_(.+)$/);
        if (field === 'identity') verifyCoffeeQuestion(question);
        if (field === 'size') verifySizeQuestion(question);
        if (field === 'group') assert.match(question.instructions, /medium roast and dark roast.*prepared Beverage/i);
        return { coverage: 'complete', action: 'add', group: beverage.id,
          identity: index === '0' ? pike.identity : iced.identity, quantity: '1',
          size: index === '0' ? 'Venti' : secondSize }[field];
      }, lowConfidence) };
    },
  });
  assert.deepEqual(await run('Tall'), [
    { type: 'add-menu', identity: pike.identity, size: 'Venti', quantity: 1, instructions: [text] },
    { type: 'add-menu', identity: iced.identity, size: 'Tall', quantity: 1, instructions: [clauses[1].text] },
  ]);
  assert.equal(await run('Short'), null, 'Iced Coffee does not offer Short');
  assert.equal(await run('Tall', true), null);
});
