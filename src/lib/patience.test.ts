// A request is waited for as long as the server answers a small one, and given up on once it doesn't.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { CHECK_MS, isDown, isUp, NoAnswer, whileUp } from './patience';

beforeEach(() => void vi.useFakeTimers());
afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});
const never = new Promise<string>(() => {});

it('an answer in time asks nothing', async () => {
	const up = vi.fn(async () => true);
	await expect(whileUp(Promise.resolve('here'), { up })).resolves.toBe('here');
	await vi.advanceTimersByTimeAsync(CHECK_MS * 5);
	expect(up).not.toHaveBeenCalled();
});

it('a slow request goes on while the server answers, however long', async () => {
	const up = vi.fn(async () => true);
	let done!: (s: string) => void;
	const got = whileUp(new Promise<string>((ok) => (done = ok)), { up });
	await vi.advanceTimersByTimeAsync(CHECK_MS * 10);
	expect(up).toHaveBeenCalledTimes(10);
	done('at last');
	await expect(got).resolves.toBe('at last');
	await vi.advanceTimersByTimeAsync(CHECK_MS * 5);
	expect(up).toHaveBeenCalledTimes(10);
});

it('it is given up on once the server stops answering, as a dropped connection is', async () => {
	const answers = [true, false];
	const got = whileUp(never, { up: async () => answers.shift()! }).catch((e) => e);
	await vi.advanceTimersByTimeAsync(CHECK_MS * 2);
	const e = await got;
	expect(e).toBeInstanceOf(NoAnswer);
	expect(e).toBeInstanceOf(TypeError);
});

it('a failed request fails as it did', async () => {
	await expect(whileUp(Promise.reject(new Error('its own')), { up: async () => true })).rejects.toThrow('its own');
});

it('only this server counts as an answer', async () => {
	const says = (r: Response | Error) => vi.stubGlobal('fetch', async () => (r instanceof Error ? Promise.reject(r) : r));
	says(new Response('{"up":true}'));
	expect(await isUp()).toBe(true);
	for (const r of [new Response('', { status: 502 }), new Response('<html>Sign in to the hotel</html>'), new Response('null'), new TypeError('Failed to fetch')]) {
		says(r);
		expect(await isUp()).toBe(false);
	}
	expect([500, 502, 503, 504, 404, undefined].filter(isDown)).toEqual([502, 503, 504]);
});
