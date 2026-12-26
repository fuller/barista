import test from 'node:test';
import assert from 'node:assert/strict';
import {scoreSpeech} from '../src/evals/speech.mjs';
import original from '../evals/voice-orders.json' with {type:'json'};
import accents from '../evals/voice-accents.json' with {type:'json'};

const locales = {
  Samantha: 'en_US', Daniel: 'en_GB', Moira: 'en_IE',
  Rishi: 'en_IN', Tessa: 'en_ZA', Karen: 'en_AU',
};

test('accent cases are short, distinct and balanced across English voices', () => {
  assert.equal(accents.length, 18);
  const all = [...original, ...accents];
  assert.equal(new Set(all.map(clip => clip.id)).size, all.length);
  assert.equal(new Set(all.map(clip => clip.text.toLowerCase())).size, all.length);
  for (const [voice, locale] of Object.entries(locales)) {
    const cases = accents.filter(clip => clip.voice === voice);
    assert.equal(cases.length, 3, voice);
    for (const clip of cases) {
      assert.equal(clip.locale, locale);
      assert.match(clip.id, /^[a-z][a-z0-9-]*$/);
      assert.ok(['order', 'multi', 'edit', 'close'].includes(clip.cohort));
      assert.equal(clip.context, clip.cohort === 'edit' ? 'latte' : undefined);
      assert.ok(Number.isInteger(clip.rate) && clip.rate >= 165 && clip.rate <= 190);
      const count = clip.text.trim().split(/\s+/).length;
      assert.ok(count >= 3 && count <= 10, clip.id);
    }
  }
});

test('critical phrases score verbatim and cover each recurring error across voices', () => {
  const rows = accents.map(({id, text}) => ({id, finals: [text], finalMs: 300}));
  const report = scoreSpeech(accents, rows);
  assert.equal(report.critical, 18);
  assert.equal(report.passed, true);
  for (const phrase of ['trenta cold brew', 'caramel macchiato', 'halve the milk']) {
    const cases = accents.filter(clip => clip.critical.includes(phrase));
    assert.ok(new Set(cases.map(clip => clip.voice)).size >= 2, phrase);
  }
});

test('controls catch false corrections of ordinary milk and syrup requests', () => {
  for (const [phrase, replacement] of [
    ['have the milk on the side', 'halve the milk on the side'],
    ['marshmallow syrup', 'half the syrup'],
  ]) {
    const clip = accents.find(entry => entry.text.toLowerCase().includes(phrase));
    assert.ok(clip, phrase);
    const wrong = clip.text.toLowerCase().replace(phrase, replacement);
    const report = scoreSpeech([clip], [{id: clip.id, finals: [wrong], finalMs: 300}]);
    assert.equal(report.critical, 0);
  }
});
