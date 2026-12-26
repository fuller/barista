class BaristaPCM extends AudioWorkletProcessor {
  phase = 0;
  sum = 0;
  count = 0;
  samples = new Int16Array(800);
  position = 0;

  constructor(options) {
    super();
    if (options?.processorOptions?.handoff) {
      this.history = new Float32Array(sampleRate * 5);
      this.saved = 0;
      this.cursor = 0;
      this.port.onmessage = ({data}) => {
        if (data === 'replay' && this.history) this.replaying = true;
      };
    }
  }

  process(inputs, outputs) {
    const channel = inputs[0]?.[0];
    const output = outputs?.[0]?.[0];
    if (this.replaying) {
      // Freeze the delay at takeover. Each live sample replaces the oldest one.
      if (!this.saved) {
        if (channel) output.set(channel);
        else output.fill(0);
        return true;
      }
      for (let i = 0; i < output.length; i++) {
        output[i] = this.history[this.cursor];
        this.history[this.cursor++] = channel?.[i] ?? 0;
        if (this.cursor === this.saved) this.cursor = 0;
      }
      return true;
    }
    output?.fill(0);
    if (this.history && (channel || this.saved)) {
      const length = channel?.length ?? output.length;
      if (this.saved + length >= this.history.length) {
        this.history = null;
        this.port.postMessage('expired');
      } else {
        if (channel) this.history.set(channel, this.saved);
        this.saved += length;
      }
    }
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
