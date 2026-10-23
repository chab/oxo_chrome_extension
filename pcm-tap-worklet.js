// Audio thread: collects the tab's audio into interleaved stereo blocks of
// FRAMES frames and hands them to offscreen.js (which sends them to Oxo Simple).
const FRAMES = 512;

class OxoPcmTap extends AudioWorkletProcessor {
  constructor() {
    super();
    this.buffer = new Float32Array(FRAMES * 2);
    this.fill = 0;
  }

  process(inputs) {
    const input = inputs[0] || [];
    const left = input[0];
    const right = input[1] || input[0];
    const count = left ? left.length : 128;
    for (let i = 0; i < count; i++) {
      this.buffer[this.fill * 2] = left ? left[i] : 0;
      this.buffer[this.fill * 2 + 1] = right ? right[i] : 0;
      if (++this.fill === FRAMES) {
        this.port.postMessage(this.buffer, [this.buffer.buffer]);
        this.buffer = new Float32Array(FRAMES * 2);
        this.fill = 0;
      }
    }
    return true;
  }
}

registerProcessor("oxo-pcm-tap", OxoPcmTap);
