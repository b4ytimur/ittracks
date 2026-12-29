// @ts-nocheck: it runs in the browser's own thread for sound, which has names of its own.
// Hands what the microphone hears to the page (ears.ts), in blocks. It plays nothing.
const BLOCK = 2048;
class Tap extends AudioWorkletProcessor {
	kept = new Float32Array(BLOCK);
	n = 0;
	process([[heard]]) {
		if (heard) {
			this.kept.set(heard, this.n);
			this.n += heard.length;
			if (this.n >= BLOCK) {
				this.port.postMessage(this.kept);
				this.n = 0;
			}
		}
		return true;
	}
}
registerProcessor('tap', Tap);
