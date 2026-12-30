import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RATE, SAMPLES_MAX } from './hear.ts';
import { listen, type Answered, type Piece } from './listen.svelte.ts';
import { resampler } from './resample.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] }));
afterEach(() => vi.useRealTimers());

/** A server that answers when it is told to. */
function server() {
	const got: (Piece & { answer: (a: Answered) => Promise<void> })[] = [];
	const failed: string[] = [];
	const it = listen({ id: 'a', failed: (why) => failed.push(why), send: (p) => new Promise((ok) => got.push({ ...p, answer: async (a) => (ok(a), void (await vi.advanceTimersByTimeAsync(0))) })) });
	return { it, got, failed, says: (words: string) => got.at(-1)!.answer({ ok: true, words }) };
}
const sound = (s: number) => new Float32Array(s * RATE).fill(0.5);

describe('what is said, on its way to words', () => {
	it('goes one piece at a time, the first one empty, and the words come as they are answered', async () => {
		const s = server();
		expect(s.got.map((p) => [p.n, p.sound.length])).toEqual([[0, 0]]);
		s.it.take(sound(0.2));
		s.it.take(sound(0.4));
		expect(s.got.length).toBe(1);
		await s.says('');
		expect(s.got[1]).toMatchObject({ n: 1, sound: { length: 0.6 * RATE } });
		s.it.take(sound(0.1));
		await s.says('Two glasses');
		expect([s.it.words, s.got.length]).toEqual(['Two glasses', 2]);
		// Too little for a request, until it is over.
		const end = s.it.end();
		await vi.advanceTimersByTimeAsync(0);
		expect(s.got[2]).toMatchObject({ n: 2, last: 'end', sound: { length: 0.1 * RATE } });
		await s.says('Two glasses of water.');
		expect(await end).toBe('Two glasses of water.');
	});
	it('sends what piled up in pieces a server takes, and ends with the last', async () => {
		const s = server();
		s.it.take(sound(25));
		const end = s.it.end();
		for (let i = 0; i < 4; i++) await s.says(`${i}`);
		expect(s.got.map((p) => [p.sound.length / RATE, p.last])).toEqual([[0, undefined], [SAMPLES_MAX / RATE, undefined], [SAMPLES_MAX / RATE, undefined], [5, 'end']]);
		expect(await end).toBe('3');
	});
	it('sends a piece again whose answer got lost, and gives up in the end with the words it has', async () => {
		const s = server();
		s.it.take(sound(1));
		await s.says('');
		await s.got[1].answer({ ok: false, why: 'gone', lost: true });
		await vi.advanceTimersByTimeAsync(1000);
		expect(s.got[2]).toMatchObject({ n: 1, sound: { length: RATE } });
		await s.says('One');
		s.it.take(sound(1));
		const end = s.it.end();
		await vi.advanceTimersByTimeAsync(0);
		for (let i = 0; i < 5; i++) {
			await s.got.at(-1)!.answer({ ok: false, why: 'gone', lost: true });
			await vi.advanceTimersByTimeAsync(1000);
		}
		expect([s.failed, await end, s.got.length]).toEqual([['gone'], 'One', 8]);
	});
	it('stops at once where the server says no, or nobody wants it', async () => {
		const s = server();
		await s.got[0].answer({ ok: false, why: 'Talking is off.' });
		expect([s.failed, s.got.length]).toEqual([['Talking is off.'], 1]);
		const t = server();
		t.it.drop();
		expect(t.got[1]).toMatchObject({ id: 'a', last: 'drop' });
		await t.got[0].answer({ ok: true, words: 'late' });
		expect([t.it.words, t.failed, t.got.length]).toEqual(['', [], 2]);
	});
});

describe('sound at another rate', () => {
	const tone = (hz: number, rate: number, s = 1) => Float32Array.from({ length: rate * s }, (_, i) => Math.sin((2 * Math.PI * hz * i) / rate));
	const loud = (x: Float32Array) => Math.sqrt(x.reduce((a, v) => a + v * v, 0) / x.length);
	const through = (x: Float32Array, from: number, block: number) => {
		const to = resampler(from, RATE);
		const out: number[] = [];
		for (let i = 0; i < x.length; i += block) out.push(...to(x.slice(i, i + block)));
		return Float32Array.from(out);
	};
	it.each([48_000, 44_100, 24_000, 8_000])('keeps a voice as it is from %i, whatever the blocks', (from) => {
		const x = tone(440, from);
		const out = through(x, from, 2048);
		expect(Math.abs(out.length - RATE)).toBeLessThan(80);
		// The same tone, as late as the filter looks ahead of itself at the start.
		const want = tone(440, RATE);
		const off = out.slice(200, 15_000).map((v, i) => v - want[i + 200]);
		expect(loud(off)).toBeLessThan(0.02);
		const small = through(x, from, 128);
		expect(small.slice(0, 15_000)).toEqual(out.slice(0, 15_000));
	});
	it('leaves out what the slower rate can’t hold', () => {
		expect(loud(through(tone(11_000, 48_000), 48_000, 2048).slice(200))).toBeLessThan(0.01);
	});
	it('hands on what has the rate already', () => {
		const x = tone(440, RATE);
		expect(resampler(RATE, RATE)(x)).toEqual(x);
	});
});
