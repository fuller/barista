import type { VoiceCallbacks, VoiceErrorReason, VoiceInput } from './voice.ts';

const silence = 'I didn’t catch any speech. Try the microphone again, or type your order.';
const transport = 'The voice connection stopped. Try again, or type your order.';
const limited = 'Voice limit reached. You can type your order.';
const maxQueuedBytes = 16000 * 2 * 5;

export function streamingSupported(): boolean {
  return typeof window !== 'undefined' && typeof window.WebSocket === 'function'
    && typeof window.AudioContext === 'function' && typeof window.AudioWorkletNode === 'function'
    && typeof window.navigator.mediaDevices?.getUserMedia === 'function';
}

export function createStreamingInput(callbacks: VoiceCallbacks): VoiceInput & {pauseTurn(): void} {
  let socket: WebSocket | undefined, ready = false, disposed = false, dirty = false;
  let stream: MediaStream | undefined, context: AudioContext | undefined;
  let source: MediaStreamAudioSourceNode | undefined, processor: AudioWorkletNode | undefined;
  let awaitingSpeechStart = false;
  let rateLimited = false;
  let active = false, finishing = false, spoke = false, generation = 0;
  let frames: ArrayBuffer[] = [], bytes = 0;
  let timer: ReturnType<typeof setTimeout> | undefined;

  function disconnectMic() {
    if (processor) {
      processor.onprocessorerror = null;
      processor.port.onmessage = null;
      processor.port.close();
      processor.disconnect();
    }
    source?.disconnect();
    stream?.getTracks().forEach(track => { track.onended = null; track.stop(); });
    if (context) void context.close().catch(() => {});
    processor = undefined; source = undefined; stream = undefined; context = undefined;
  }
  function pause() {
    generation++;
    active = false;
    clearTimeout(timer);
    disconnectMic();
    frames = []; bytes = 0;
  }
  function closeSocket() {
    const old = socket;
    ready = false; dirty = false; awaitingSpeechStart = false; socket = undefined;
    if (old) {
      old.onmessage = old.onerror = old.onclose = null;
      old.close();
    }
  }
  function fail(message: string, reason?: VoiceErrorReason) {
    const notify = active;
    pause(); closeSocket();
    if (notify) {
      callbacks.onState(false);
      callbacks.onError(message, reason);
    }
  }
  function deadline(ms: number, message: string, reason: 'transport' | 'silence') {
    clearTimeout(timer);
    const current = generation;
    timer = setTimeout(() => { if (active && generation === current) fail(message, reason); }, ms);
  }
  function send(data: ArrayBuffer | string) {
    if (!socket || socket.readyState !== 1 || socket.bufferedAmount > maxQueuedBytes) {
      fail(transport, 'transport'); return false;
    }
    try { socket.send(data); dirty = true; return true; }
    catch { fail(transport, 'transport'); return false; }
  }
  function listenDeadline() {
    deadline(finishing ? 8000 : 60000, finishing ? transport : silence, finishing ? 'transport' : 'silence');
  }
  function connect() {
    const url = new URL('/api/voice', window.location.href);
    url.protocol = url.protocol === 'https:' ? 'wss:' : 'ws:';
    const current = new window.WebSocket(url);
    socket = current;
    current.onerror = current.onclose = () => { if (socket === current) fail(transport, 'transport'); };
    current.onmessage = event => {
      if (socket !== current) return;
      let message;
      try { message = JSON.parse(event.data); } catch { fail(transport, 'transport'); return; }
      if (message?.type === 'error' && message.reason === 'rate-limit') {
        rateLimited = true;
        fail(limited, finishing ? 'transport' : 'rate-limit');
        return;
      }
      if (!message || message.type === 'error') { fail(transport, 'transport'); return; }
      if (message.type === 'ready') {
        if (ready) return;
        ready = true;
        if (!active) return;
        for (const frame of frames) if (!send(frame)) return;
        frames = []; bytes = 0;
        if (finishing && !send('finish')) return;
        listenDeadline(); return;
      }
      if (!active || !ready || !dirty) return;
      if (!['start', 'partial', 'final'].includes(message.type)) return;
      if (message.type === 'start') awaitingSpeechStart = false;
      if (awaitingSpeechStart) return;
      const text = typeof message.text === 'string' ? message.text.trim() : '';
      if (!spoke && (message.type === 'start' || text)) {
        spoke = true; callbacks.onTiming?.('speechStart');
      }
      if (message.type === 'partial') {
        callbacks.onTiming?.('interimTranscript'); callbacks.onInterimTranscript?.(text);
      }
      if (message.type !== 'final') return;
      dirty = false;
      awaitingSpeechStart = true;
      pause();
      callbacks.onState(false);
      if (!text) { callbacks.onError(silence, 'silence'); return; }
      callbacks.onTiming?.('speechEnd');
      callbacks.onTiming?.('finalTranscript'); callbacks.onTranscript(text);
    };
  }
  async function capture(turn: number) {
    try {
      const audio = new window.AudioContext();
      context = audio;
      const resumed = audio.resume();
      const module = audio.audioWorklet.addModule('/assets/voice-processor.js');
      const mic = window.navigator.mediaDevices.getUserMedia({audio:{channelCount:1,echoCancellation:true}})
        .then(value => {
          if (turn !== generation || finishing) value.getTracks().forEach(track => track.stop());
          else stream = value;
        });
      await Promise.all([resumed, module, mic]);
      if (turn !== generation || finishing || !stream) return;
      for (const track of stream.getTracks()) track.onended = () => {
        if (turn === generation && !finishing) fail('Microphone disconnected. Check your microphone or type your order.');
      };
      source = audio.createMediaStreamSource(stream);
      processor = new window.AudioWorkletNode(audio, 'barista-pcm', {numberOfOutputs:0});
      processor.onprocessorerror = () => { if (turn === generation && !finishing) fail(transport, 'transport'); };
      processor.port.onmessage = event => {
        if (turn !== generation || finishing || !(event.data instanceof ArrayBuffer)) return;
        if (ready) { send(event.data); return; }
        bytes += event.data.byteLength;
        if (bytes > maxQueuedBytes) { fail(transport, 'transport'); return; }
        frames.push(event.data);
      };
      source.connect(processor);
      callbacks.onTiming?.('audioStart');
    } catch (error) {
      if (turn !== generation || finishing) return;
      if (error instanceof DOMException && error.name === 'NotAllowedError')
        fail('Microphone permission was denied. Type your order below.');
      else fail(transport, 'transport');
    }
  }
  return {
    supported: streamingSupported(),
    start() {
      if (disposed || active) return;
      if (dirty) closeSocket();
      active = true; finishing = false; spoke = false;
      if (rateLimited) { fail(limited, 'rate-limit'); return; }
      const turn = ++generation;
      try { if (!socket) connect(); }
      catch { fail(transport, 'transport'); return; }
      if (ready) listenDeadline(); else deadline(10000, transport, 'transport');
      callbacks.onTiming?.('recognitionStart'); callbacks.onState(true);
      void capture(turn);
    },
    finish() {
      if (!active || finishing) return;
      finishing = true; disconnectMic();
      if (ready && send('finish')) listenDeadline();
    },
    pauseTurn() { pause(); },
    stop() { pause(); closeSocket(); if (!disposed) callbacks.onState(false); },
    dispose() { disposed = true; pause(); closeSocket(); },
  };
}
