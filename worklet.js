/* Runs on the audio thread: turns microphone sound into loudness values. The sound itself is never kept or sent. */
import './engine.js';
registerProcessor('loudness', class extends AudioWorkletProcessor {
  constructor() { super(); this.env = new Clock.Envelope(sampleRate); this.out = []; this.port.postMessage({ rate: this.env.rate }); }
  process(inputs) {
    const x = inputs[0][0];
    if (x) { for (const v of this.env.process(x)) this.out.push(v); if (this.out.length >= 60) { this.port.postMessage(this.out); this.out = []; } }
    return true;
  }
});
