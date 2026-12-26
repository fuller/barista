import assert from 'node:assert/strict';
import test from 'node:test';
import { mixCafe } from '../src/evals/cafe.mjs';

function tone(hz, samples = 16000, amplitude = 3000) {
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    pcm.writeInt16LE(Math.round(amplitude * Math.sin(2 * Math.PI * hz * i / 16000)), i * 2);
  }
  return pcm;
}

const speech = tone(210, 64000);
const voices = [tone(140, 8000), tone(230), tone(320, 24000)];
const options = { seed: 87, snrDb: 10 };

test('mix is repeatable per seed and preserves input buffers and duration', () => {
  const originals = [speech, ...voices].map(pcm => Buffer.from(pcm));
  const mix = mixCafe(speech, voices, options);
  assert.ok(Buffer.isBuffer(mix));
  assert.equal(mix.length, speech.length);
  assert.deepEqual(mix, mixCafe(speech, voices, options));
  assert.ok(!mix.equals(mixCafe(speech, voices, { ...options, seed: 88 })));
  assert.deepEqual([speech, ...voices], originals);
});

test('whole-clip SNR tracks the requested dB including during pauses', () => {
  const paused = Buffer.concat([speech, Buffer.alloc(32000)]);
  for (const snrDb of [0, 10, 20]) {
    const mix = mixCafe(paused, voices, { ...options, snrDb });
    let signal = 0;
    let noise = 0;
    for (let i = 0; i < mix.length; i += 2) {
      const clean = paused.readInt16LE(i);
      signal += clean ** 2;
      noise += (mix.readInt16LE(i) - clean) ** 2;
    }
    assert.ok(Math.abs(10 * Math.log10(signal / noise) - snrDb) < 0.02);
    assert.ok(mix.subarray(speech.length).some(Boolean));
  }
});

test('each background voice contributes alongside non-speech ambience', () => {
  const mix = mixCafe(speech, voices, options);
  for (const index of voices.keys()) {
    const muted = voices.with(index, Buffer.alloc(voices[index].length));
    assert.ok(!mix.equals(mixCafe(speech, muted, options)));
  }
  const room = mixCafe(speech, voices.map(pcm => Buffer.alloc(pcm.length)), options);
  assert.ok(!room.equals(speech));
});

test('full scale inputs get headroom and silent foreground stays silent', () => {
  const loud = mixCafe(tone(200, 16000, 32767), voices, options);
  for (let i = 0; i < loud.length; i += 2) {
    assert.ok(Math.abs(loud.readInt16LE(i)) < 32767);
  }
  const silent = Buffer.alloc(32000);
  assert.deepEqual(mixCafe(silent, voices, options), silent);
});

test('rejects malformed samples, missing voices, invalid seeds and nonfinite SNR', () => {
  assert.throws(() => mixCafe(Buffer.alloc(3), voices, options), /PCM/);
  assert.throws(() => mixCafe(speech, voices.slice(1), options), /chatter/);
  assert.throws(() => mixCafe(speech, voices.with(2, Buffer.alloc(0)), options), /chatter/);
  assert.throws(() => mixCafe(speech, voices, { ...options, seed: 0 }), /seed/);
  assert.throws(() => mixCafe(speech, voices, { ...options, snrDb: NaN }), /snrDb/);
  assert.throws(() => mixCafe(speech, voices, { ...options, snrDb: -1e6 }), /snrDb/);
});
