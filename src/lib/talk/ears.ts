// The microphone, open for as long as somebody talks. Whoever uses it knows only this: it opens, it says when the first
// sound really came through, hands on everything it hears from then on, and it closes. Nothing is recorded or kept here.
//
// "Open" and "hears" are two moments: a browser gives the microphone away before it delivers anything, and until then it
// delivers silence that is exactly zero. A real microphone in a quiet room is never exactly zero.
import { RATE } from './hear.ts';
import { resampler } from './resample.ts';
import tap from './tap.js?url&no-inline';

export interface Ears {
	/** How loud it is, 0 to 1. */
	level(): number;
	close(): void;
}
export interface Hears {
	/** The browser gave the microphone. */
	opened?(): void;
	/** The first sound came through. */
	heard(): void;
	/** What is heard from then on: one channel, RATE samples a second. */
	sound(block: Float32Array): void;
	/** Somebody else ended it: the phone, or the microphone was unplugged. */
	lost(): void;
}

/** One step of a 16-bit sample: anything under it is no sound at all. */
const STEP = 1 / 32768;
/** Speech close to a phone is about this loud (its root mean square), so the level fills with it. */
const LOUD = 0.12;

export async function openEars(on: Hears): Promise<Ears> {
	if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No microphone can be opened here.', 'NotSupportedError');
	// As it is: what makes a voice pleasant for a person on the phone takes away what tells words apart, and opens later.
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: false, noiseSuppression: false, autoGainControl: true } });
	on.opened?.();
	let open = true;
	let level = 0;
	let hears = false;
	const context = new AudioContext();
	function close() {
		if (!open) return;
		open = false;
		level = 0;
		for (const t of stream.getTracks()) t.stop();
		void context.close().catch(() => undefined);
	}
	// Only ends that aren't ours: stop() sends no event.
	stream.getAudioTracks()[0]?.addEventListener('ended', () => {
		if (!open) return;
		close();
		on.lost();
	});
	try {
		// Not waited for: a browser that wants a tap first never answers, and then nothing is heard, which is what is said.
		if (context.state !== 'running') void context.resume().catch(() => undefined);
		await context.audioWorklet.addModule(tap);
		const node = new AudioWorkletNode(context, 'tap', { channelCount: 1, channelCountMode: 'explicit' });
		const slower = resampler(context.sampleRate, RATE);
		node.port.onmessage = ({ data }: MessageEvent<Float32Array>) => {
			if (!open) return;
			if (!hears && data.some((v) => Math.abs(v) >= STEP)) {
				hears = true;
				on.heard();
			}
			if (!hears) return;
			level = Math.min(1, Math.sqrt(data.reduce((a, v) => a + v * v, 0) / data.length) / LOUD);
			on.sound(slower(data));
		};
		context.createMediaStreamSource(stream).connect(node);
		// It gives silence; without a way out a browser may not run it at all.
		node.connect(context.destination);
	} catch (e) {
		close();
		throw e;
	}
	return { level: () => level, close };
}
