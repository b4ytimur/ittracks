// A server that stops answering is gone until it answers again, whatever the browser's online flag says.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { ask, heard, isGone, online, reach, setReachability, subscribe } from './reachability';

let up = true;
const doc = Object.assign(new EventTarget(), { visibilityState: 'visible' });
beforeEach(() => {
	vi.useFakeTimers();
	up = true;
	doc.visibilityState = 'visible';
	vi.stubGlobal('window', new EventTarget());
	vi.stubGlobal('document', doc);
	vi.stubGlobal('navigator', { onLine: true });
	vi.stubGlobal('fetch', async (url: string) => {
		if (!up) throw new TypeError('Failed to fetch');
		return new Response(url === '/api/up' ? '{"up":true}' : 'an answer');
	});
	setReachability('navigator');
	heard(true);
});
afterEach(() => {
	heard(true);
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

it('one request without an answer, and it is asked until it answers', async () => {
	const told: boolean[] = [];
	const stop = subscribe((v) => told.push(v));
	up = false;
	await expect(ask('/x')).rejects.toThrow(TypeError);
	expect([isGone(), online()]).toEqual([true, false]);
	await vi.advanceTimersByTimeAsync(5_000);
	expect(isGone()).toBe(true);
	up = true;
	await vi.advanceTimersByTimeAsync(10_000);
	expect([isGone(), online()]).toEqual([false, true]);
	expect(told).toEqual([false, true]);
	stop();
});

it("a proxy's answer for a server that is down is none", async () => {
	vi.stubGlobal('fetch', async () => new Response('', { status: 502 }));
	await expect(ask('/x')).rejects.toThrow(TypeError);
	expect(isGone()).toBe(true);
	vi.stubGlobal('fetch', async () => new Response('broken', { status: 500 }));
	expect((await ask('/x')).status).toBe(500);
	expect(isGone()).toBe(false);
});

it('a hidden page asks nothing; coming back to it asks at once', async () => {
	up = false;
	expect(await reach()).toBe(false);
	doc.visibilityState = 'hidden';
	up = true;
	await vi.advanceTimersByTimeAsync(120_000);
	expect(isGone()).toBe(true);
	doc.visibilityState = 'visible';
	doc.dispatchEvent(new Event('visibilitychange'));
	await vi.advanceTimersByTimeAsync(0);
	expect(isGone()).toBe(false);
});

it('a server on this computer is never gone', async () => {
	setReachability('loopback');
	heard(false);
	expect([isGone(), online(), await reach()]).toEqual([false, true, true]);
});
