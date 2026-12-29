// The microphone, open for as long as somebody listens. Whoever uses it knows only this: it opens, it says when the first
// sound really came through, how loud it is now, and it closes. Nothing is recorded, kept or sent from here.
//
// "Open" and "hears" are two moments: a browser gives the microphone away before it delivers anything, and until then it
// delivers silence that is exactly zero. A real microphone in a quiet room is never exactly zero.

export interface Ears {
	/** How loud it is, 0 to 1. */
	level(): number;
	/** Whether it still listens. */
	readonly open: boolean;
	close(): void;
}
export interface Hears {
	/** The browser gave the microphone. */
	opened?(): void;
	/** The first sound came through. */
	heard(): void;
	/** Somebody else ended it: the phone, or the microphone was unplugged. */
	lost(): void;
}
export interface Way {
	/** Take what the phone itself plays out of what is heard. It can take the browser longer to open that way. */
	echo: boolean;
}

/** One step of a 16-bit sample: anything under it is no sound at all. */
const STEP = 1 / 32768;
/** Speech close to a phone is about this loud (its root mean square), so the level fills with it. */
const LOUD = 0.12;

export async function openEars(way: Way, on: Hears): Promise<Ears> {
	if (!navigator.mediaDevices?.getUserMedia) throw new DOMException('No microphone can be opened here.', 'NotSupportedError');
	const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: way.echo, noiseSuppression: way.echo, autoGainControl: true } });
	on.opened?.();
	const sound = new AudioContext();
	const from = sound.createMediaStreamSource(stream);
	const meter = sound.createAnalyser();
	meter.fftSize = 1024;
	from.connect(meter);
	// Not waited for: a browser that wants a tap first never answers, and then nothing is heard, which is what is said.
	if (sound.state !== 'running') void sound.resume().catch(() => undefined);

	const now = new Float32Array(meter.fftSize);
	const read = () => (meter.getFloatTimeDomainData(now), now);
	let open = true;
	let frame = requestAnimationFrame(function look() {
		if (read().some((v) => Math.abs(v) >= STEP)) return on.heard();
		frame = requestAnimationFrame(look);
	});
	function close() {
		if (!open) return;
		open = false;
		cancelAnimationFrame(frame);
		for (const t of stream.getTracks()) t.stop();
		from.disconnect();
		void sound.close().catch(() => undefined);
	}
	// Only ends that aren't ours: stop() sends no event.
	stream.getAudioTracks()[0]?.addEventListener('ended', () => {
		if (!open) return;
		close();
		on.lost();
	});
	return {
		level: () => (open ? Math.min(1, Math.sqrt(read().reduce((a, v) => a + v * v, 0) / now.length) / LOUD) : 0),
		get open() {
			return open;
		},
		close
	};
}

/** Whether the browser would ask before it opens the microphone; 'unknown' where it doesn't say. Read anew each time. */
export type May = 'granted' | 'prompt' | 'denied' | 'unknown';
export async function watchMay(): Promise<() => May> {
	try {
		const status = await navigator.permissions.query({ name: 'microphone' as PermissionName });
		return () => status.state;
	} catch {
		return () => 'unknown';
	}
}
