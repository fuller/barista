import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';

// One observation per connection, including the second cafe connection.
// work/voice-eval/paired.mjs maps the browser runs to these summary files.
const readyMs = {
  'work/whisper26/inworld.json': 2710,
  'work/voice-eval/original.json': 2920.2,
  'work/voice-eval/accents.json': 2078,
  'work/voice-eval/cafe.json#0': 3362.1,
  'work/voice-eval/cafe.json#1': 2629.8,
  'work/voice-eval/report-1798270500131.json': 2022,
};
const failure = {source:'work/handoff/real.log', result:'rate-limit', ms:1921};
const deadlines = [400, 600, 800, 1200, 2500, 3000, 3500, 3600, 10000];
const nativeStartupMs = 200;
const rates = [16000, 44100, 48000];
const worklet = readFileSync(new URL('../src/adapters/voice-processor.js', import.meta.url), 'utf8');

function checkReplay(sampleRate, switchMs) {
  let Processor, expired = false;
  runInNewContext(worklet, {
    sampleRate,
    AudioWorkletProcessor: class {
      port = {postMessage(message) { if (message === 'expired') expired = true; }};
    },
    registerProcessor(name, ctor) {
      assert.equal(name, 'barista-pcm');
      Processor = ctor;
    },
  });
  const processor = new Processor({processorOptions:{handoff:true}});
  const block = 128;
  const start = Math.ceil((switchMs + nativeStartupMs) * sampleRate / 1000 / block) * block;
  // Unique exact float values expose dropped, repeated and reordered samples.
  // Continue for six seconds to exercise wraparound and release the delayed tail.
  const input = new Float32Array(start + 6 * sampleRate);
  for (let i = 0; i < input.length; i++) input[i] = (i + 1) / 2 ** 20;
  const output = new Float32Array(input.length);
  for (let i = 0; i < input.length; i += block) {
    if (i === start) processor.port.onmessage({data:'replay'});
    const channel = input.subarray(i, i + block);
    const rendered = output.subarray(i, i + block);
    rendered.fill(NaN);
    processor.process([[channel]], [[rendered]]);
  }
  assert.ok(output.subarray(0, start).every(value => value === 0), 'audio before replay');
  if (expired) {
    assert.ok(start >= sampleRate * 5, 'unexpected early expiry');
    assert.ok(output.subarray(start).every(value => value === 0), 'audio after expiry');
    return 'expired';
  }
  assert.deepEqual(output.subarray(start), input.subarray(0, output.length - start),
    `replay mismatch at ${sampleRate} Hz, switch ${switchMs} ms`);
  return 'exact';
}

const ready = Object.values(readyMs).sort((a, b) => a - b);
console.log('Historical relay ready (ms)', ready);
console.log('deadline_ms  unnecessary_switches  rate_limit_wait_ms  stalled_wait_ms  replay(limit/stall)');
for (const deadline of deadlines) {
  const unnecessary = ready.filter(ms => ms > deadline).length;
  const wait = Math.min(failure.ms, deadline);
  const stalled = rates.map(rate => checkReplay(rate, deadline));
  const limited = wait === deadline ? stalled : rates.map(rate => checkReplay(rate, wait));
  assert.ok(limited.every(result => result === 'exact'));
  assert.ok(stalled.every(result => result === (deadline === 10000 ? 'expired' : 'exact')));
  console.log(String(deadline).padStart(11), `${unnecessary}/${ready.length}`.padStart(21),
    String(wait).padStart(19), String(deadline).padStart(16), '  ', limited[0] + '/' + stalled[0]);
}
console.log('Wait ends at switch. Replay starts 200 ms later, rounded up to a render block.');
console.log('16, 44.1 and 48 kHz with continuous capture. History expires at 5 s. No browser or ASR tested.');
console.log('Small historical sample, zero preparation lead assumed. Stalled connection simulated.');
