// The chime at the end of a clock (a round of focus, the rest between two sets): a soft two notes. A browser plays sound
// only once the page was pressed, so what may chime later calls `hearing` in a press before.

let audio: AudioContext | null = null;
export function hearing() {
	try {
		audio ??= new AudioContext();
		// Suspended until a press, and again after a call or a lock.
		if (audio.state !== 'running') audio.resume().catch(() => {});
	} catch {
		/* no sound here */
	}
}
export function chime() {
	const a = audio;
	if (!a || a.state !== 'running') return;
	const t = a.currentTime;
	[659.25, 880].forEach((f, i) => {
		const o = a.createOscillator();
		const g = a.createGain();
		const from = t + i * 0.22;
		o.type = 'sine';
		o.frequency.value = f;
		g.gain.setValueAtTime(0, from);
		g.gain.linearRampToValueAtTime(0.1, from + 0.03);
		g.gain.exponentialRampToValueAtTime(0.0001, from + 1.4);
		o.connect(g).connect(a.destination);
		o.start(from);
		o.stop(from + 1.5);
	});
}
