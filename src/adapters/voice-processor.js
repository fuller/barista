class BaristaPCM extends AudioWorkletProcessor {
  phase = 0;
  sum = 0;
  count = 0;
  samples = new Int16Array(800);
  position = 0;

  process(inputs) {
    const channel = inputs[0]?.[0];
    if (!channel) return true;
    for (const value of channel) {
      this.sum += value;
      this.count++;
      this.phase += 16000;
      if (this.phase < sampleRate) continue;
      this.phase -= sampleRate;
      const pcm = Math.round(this.sum / this.count * 32768);
      this.samples[this.position++] = Math.max(-32768, Math.min(32767, pcm));
      this.sum = this.count = 0;
      if (this.position === this.samples.length) {
        const frame = this.samples.buffer;
        this.port.postMessage(frame, [frame]);
        this.samples = new Int16Array(800);
        this.position = 0;
      }
    }
    return true;
  }
}
registerProcessor('barista-pcm', BaristaPCM);
