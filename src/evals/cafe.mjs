const rate = 16000;

function randomSource(seed) {
  let state = seed >>> 0;
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state / 2 ** 32;
  };
}

function rms(samples) {
  let power = 0;
  for (const sample of samples) power += sample * sample;
  return Math.sqrt(power / samples.length);
}

function decode(pcm) {
  const samples = new Float32Array(pcm.length / 2);
  for (let i = 0; i < samples.length; i++) samples[i] = pcm.readInt16LE(i * 2);
  return samples;
}

function addVoice(room, pcm, random) {
  const voice = decode(pcm);
  const level = rms(voice);
  if (!level) return;
  const gain = (0.35 + random() * 0.15) / level;
  let position = Math.floor(random() * voice.length);
  let distant = 0;
  for (let i = 0; i < room.length; i++) {
    // Soften the joins when a short utterance loops across a longer order.
    const fade = Math.min(1, (position + 1) / 320, (voice.length - position) / 320);
    distant += 0.4 * (voice[position] * fade - distant);
    room[i] += distant * gain;
    position = (position + 1) % voice.length;
  }
}

function ambience(length, random) {
  const room = new Float32Array(length);
  const steamStart = Math.floor(random() * length * 0.55);
  const steamLength = rate * (0.7 + random());
  let machinery = 0;
  let previous = 0;
  for (let i = 0; i < length; i++) {
    const air = 2 * random() - 1;
    machinery += 0.05 * (air - machinery);
    const elapsed = i - steamStart;
    const steam = Math.max(0, Math.min(1, elapsed / 800, (steamLength - elapsed) / 4000));
    room[i] = 3 * machinery + 0.16 * air + steam * 0.64 * (air - previous);
    previous = air;
  }
  // Short ceramic impacts with two resonances decaying at different rates.
  let start = Math.floor(random() * Math.min(length, rate));
  while (start < length) {
    const pitch = 1600 + 900 * random();
    for (let i = 0; i < 3200 && start + i < length; i++) {
      const phase = 2 * Math.PI * pitch * i / rate;
      room[start + i] += 2 * Math.sin(phase) * Math.exp(-i / 580)
        + Math.sin(phase * 2.38) * Math.exp(-i / 250);
    }
    start += Math.floor(rate * (1.2 + 2 * random()));
  }
  return room;
}

// Mono 16 kHz PCM16LE. Use whole-clip RMS, including pauses. Common gain
// preserves SNR when the combined peaks need extra headroom.
export function mixCafe(pcm, chatter, { snrDb, seed }) {
  if (!Buffer.isBuffer(pcm) || pcm.length % 2) throw Error('Expected PCM16LE');
  if (!Array.isArray(chatter) || chatter.length !== 3 ||
      !Array.from(chatter).every(track => Buffer.isBuffer(track) && track.length && track.length % 2 === 0)) {
    throw Error('Expected three nonempty PCM16LE chatter tracks');
  }
  if (!Number.isSafeInteger(seed) || seed < 1) throw Error('Expected positive integer seed');
  const ratio = 10 ** (-snrDb / 20);
  if (!Number.isFinite(snrDb) || !Number.isFinite(Math.fround(ratio)) || !Math.fround(ratio)) {
    throw Error('Expected snrDb with a finite, positive noise ratio');
  }

  const output = Buffer.alloc(pcm.length);
  const clean = decode(pcm);
  const level = rms(clean);
  if (!level) return output;
  const random = randomSource(seed);
  const room = ambience(clean.length, random);
  for (const track of chatter) addVoice(room, track, random);
  const noiseGain = level / rms(room) * ratio;
  let peak = 0;
  for (let i = 0; i < room.length; i++) {
    peak = Math.max(peak, Math.abs(clean[i] + noiseGain * room[i]));
  }
  const gain = Math.min(1, 32000 / peak);
  for (let i = 0; i < room.length; i++) {
    output.writeInt16LE(Math.round((clean[i] + noiseGain * room[i]) * gain), i * 2);
  }
  return output;
}
