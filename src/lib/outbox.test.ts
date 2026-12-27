import { beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('$app/forms', () => ({ deserialize: (text: string) => JSON.parse(text) }));
vi.mock('$app/env', () => ({ browser: true }));

import { discard, enqueue, flush, onItsWay, openOutbox, outbox, retry, save, sendAhead, startOutbox } from './outbox.svelte';
import { trip } from './queueable';
import { heard } from './reachability';
import { waitingOn } from './queue';

const answer = (status: number, body: unknown) => new Response(JSON.stringify(body), { status });
const saved = () => answer(200, { type: 'success', status: 200 });
const crashed = () => answer(500, { type: 'error', error: { message: 'Internal Error' } });
const refused = () => answer(200, { type: 'failure', status: 400, data: { error: 'Too far back.' } });
const payloads = () => outbox.items.map((q) => q.fields[0][1]);
const put = (v: string) => save('/log/1?/save', [['payload', v]], 'Gym');

describe('saving', () => {
	let disk: Record<string, string>;
	beforeEach(() => {
		disk = {};
		outbox.items = [];
		vi.stubGlobal('localStorage', { getItem: (k: string) => disk[k] ?? null, setItem: (k: string, v: string) => void (disk[k] = v), removeItem: (k: string) => void delete disk[k] });
		openOutbox('me');
	});

	it('waits here unless it was saved or refused', async () => {
		vi.stubGlobal('fetch', async () => crashed());
		expect(await put('a')).toEqual({ kind: 'later' });
		expect(payloads()).toEqual(['a']);
		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});
		expect(await put('b')).toEqual({ kind: 'later' });
		expect(payloads()).toEqual(['b']);
	});
	it('a refused save is not called saved, and keeps what waits', async () => {
		enqueue('/log/1?/save', [['payload', 'older']], 'Gym');
		vi.stubGlobal('fetch', async () => refused());
		expect(await put('b')).toEqual({ kind: 'refused', why: 'Too far back.' });
		expect(payloads()).toEqual(['older']);
	});
	it('once it is saved, an older one of the same log goes, so it never overwrites it', async () => {
		enqueue('/log/1?/save', [['payload', 'older']], 'Gym');
		enqueue('/log/2?/save', [['payload', 'another log']], 'Run');
		vi.stubGlobal('fetch', async () => saved());
		expect(await put('newer')).toEqual({ kind: 'saved' });
		expect(payloads()).toEqual(['another log']);
	});
	it('an older save that fails late does not replace a newer one, nor a Finish', async () => {
		let fail!: () => void;
		vi.stubGlobal('fetch', () => new Promise<Response>((ok) => (fail = () => ok(crashed()))));
		const slow = put('older');
		enqueue('/log/1?/save', [['payload', 'finish']], 'Gym');
		fail();
		await slow;
		expect(payloads()).toEqual(['finish']);

		outbox.items = [];
		disk = {};
		const first = put('first');
		const failFirst = fail;
		vi.stubGlobal('fetch', async () => saved());
		await put('second');
		failFirst();
		await first;
		expect(payloads()).toEqual([]);
	});
	it('keeps more than one in memory when storage is full', () => {
		vi.stubGlobal('localStorage', {
			getItem: () => null,
			setItem: () => {
				throw new Error('QuotaExceededError');
			}
		});
		enqueue('/log/1?/save', [['payload', 'a']], 'Gym');
		enqueue('/log/2?/save', [['payload', 'b']], 'Run');
		expect(payloads()).toEqual(['a', 'b']);
	});
	it('a discarded change can be taken back, a refused one tried again', async () => {
		enqueue('/log/1?/save', [['payload', 'a']], 'Gym');
		const id = outbox.items[0].id;
		const undo = discard(id);
		expect(payloads()).toEqual([]);
		undo();
		expect(payloads()).toEqual(['a']);
		outbox.items = [{ ...outbox.items[0], refused: 'Too far back.' }];
		disk['ittracks-outbox:me'] = JSON.stringify(outbox.items);
		await retry(id);
		expect(outbox.items[0].refused).toBeUndefined();
	});
	it("one person's waiting saves are never another's, and are there when they sign in again", async () => {
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		vi.stubGlobal('navigator', { onLine: true });
		enqueue('/journal?/dayNote', [['payload', 'private']], 'Day note');
		openOutbox('someone else');
		expect(outbox.items).toEqual([]);
		expect(await flush()).toBe(0);
		expect(sent).toEqual([]);
		openOutbox('me');
		expect(payloads()).toEqual(['private']);
		expect(await flush()).toBe(1);
		expect(sent).toEqual(['/journal?/dayNote']);
	});
	const swap = (slot: string, task: string) => enqueue('/log/1?/swap', [['slot', slot], ['task', task]], 'Gym');
	const swaps = () => outbox.items.filter((q) => q.url === '/log/1?/swap').map((q) => q.fields.map(([, v]) => v).join(' → '));

	it('two swaps of different Slots in one log both wait; a second swap of the same Slot replaces the first', () => {
		swap('bench', 'incline');
		swap('row', 'pull-up');
		expect(swaps()).toEqual(['bench → incline', 'row → pull-up']);
		swap('bench', 'dumbbell');
		expect(swaps()).toEqual(['row → pull-up', 'bench → dumbbell']);
		enqueue('/log/1?/reroll', [['slot', 'finisher']], 'Gym');
		enqueue('/log/1?/reroll', [['slot', 'core']], 'Gym');
		expect(outbox.items.filter((q) => q.url === '/log/1?/reroll')).toHaveLength(2);
	});
	it('a swap that waits is sent before the save of the same log that follows it', async () => {
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		swap('bench', 'incline');
		enqueue('/log/2?/save', [['payload', 'another log']], 'Run');
		expect(await put('after the swap')).toEqual({ kind: 'saved' });
		expect(sent).toEqual(['/log/1?/swap', '/log/1?/save']);
		expect(payloads()).toEqual(['another log']);
	});
	it('a swap goes after the save of its log that waits from before it, so what was ticked there reaches the server first', async () => {
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		enqueue('/log/1?/save', [['payload', 'ticked offline']], 'Gym');
		expect(await save('/log/1?/swap', [['slot', 'bench'], ['task', 'incline']], 'Gym')).toEqual({ kind: 'saved' });
		expect(sent).toEqual(['/log/1?/save', '/log/1?/swap']);
		expect(outbox.items).toEqual([]);
	});
	it('while that swap gets no answer, the save waits behind it, and a Finish knows to', async () => {
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), crashed()));
		enqueue('/log/1?/save', [['payload', 'ticked before the swap']], 'Gym');
		swap('bench', 'incline');
		expect(await put('after the swap')).toEqual({ kind: 'later' });
		expect(sent).toEqual(['/log/1?/swap']);
		expect(outbox.items.map((q) => q.fields[0][1])).toEqual(['bench', 'after the swap']);
		expect(await sendAhead('/log/1?/save', [])).toBe(false);
		vi.stubGlobal('fetch', async () => saved());
		expect(await sendAhead('/log/1?/save', [])).toBe(true);
	});
	it('a swap that was refused holds nothing up', async () => {
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		swap('bench', 'gone');
		outbox.items = [{ ...outbox.items[0], refused: 'It is no longer there.' }];
		disk['ittracks-outbox:me'] = JSON.stringify(outbox.items);
		expect(await put('after the swap')).toEqual({ kind: 'saved' });
		expect(sent).toEqual(['/log/1?/save']);
		expect(outbox.items).toMatchObject([{ url: '/log/1?/swap', refused: 'It is no longer there.' }]);
	});
	it('two +1 taps made offline both wait and are both sent; Done again still replaces Done', async () => {
		const plus = () => enqueue('/?/plus', [['occurrence', 'o1']], 'Water');
		plus();
		plus();
		expect(outbox.items.filter((q) => q.url === '/?/plus')).toHaveLength(2);
		enqueue('/?/done', [['occurrence', 'o2']], 'Read');
		enqueue('/?/done', [['occurrence', 'o2'], ['level', 'stretch']], 'Read');
		expect(outbox.items.filter((q) => q.url === '/?/done')).toHaveLength(1);
		// Discarding one tap and taking that back leaves the other where it is.
		const undo = discard(outbox.items[0].id);
		expect(outbox.items.filter((q) => q.url === '/?/plus')).toHaveLength(1);
		undo();
		expect(outbox.items.filter((q) => q.url === '/?/plus')).toHaveLength(2);
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		expect(await flush()).toBe(3);
		expect(sent).toEqual(['/?/plus', '/?/done', '/?/plus']);
		expect(outbox.items).toEqual([]);
	});
	it('two +1 taps from Today offline leave the row open, count two, and are both sent', async () => {
		// Today's +1 goes through queueable, which enqueues when there is no connection.
		enqueue('/?/plus', [['occurrence', 'o1']], 'Water');
		expect(waitingOn(outbox.items).finished.has('o1')).toBe(false);
		enqueue('/?/plus', [['occurrence', 'o1']], 'Water');
		expect(waitingOn(outbox.items).finished.has('o1')).toBe(false);
		expect(waitingOn(outbox.items).taps.get('o1')).toBe(2);
		const sent: [string, string | null][] = [];
		vi.stubGlobal('fetch', async (url: string, init: { body: FormData }) => (sent.push([url, init.body.get('occurrence') as string | null]), saved()));
		expect(await flush()).toBe(2);
		expect(sent).toEqual([['/?/plus', 'o1'], ['/?/plus', 'o1']]);
		expect(outbox.items).toEqual([]);
		expect(waitingOn(outbox.items).taps.size).toBe(0);
	});
	it('one time of a habit done several times a day waits by itself, and never as the whole day', () => {
		enqueue('/?/quick', [['occurrence', 'o1'], ['at', '08:00']], 'Vitamin D');
		enqueue('/?/quick', [['occurrence', 'o2'], ['at', 'all']], 'Vitamin K');
		const w = waitingOn(outbox.items);
		expect([...w.finished]).toEqual(['o2']);
		expect([...w.times].map(([o, t]) => [o, ...t])).toEqual([['o1', '08:00']]);
	});
	it('a +1 saved now takes no tap that waits with it: that one is still sent', async () => {
		enqueue('/?/plus', [['occurrence', 'o1']], 'Water');
		const sent: string[] = [];
		vi.stubGlobal('fetch', async (url: string) => (sent.push(url), saved()));
		expect(await save('/?/plus', [['occurrence', 'o1']], 'Water')).toEqual({ kind: 'saved' });
		expect(sent).toEqual(['/?/plus', '/?/plus']);
		expect(outbox.items).toEqual([]);

		vi.stubGlobal('fetch', async () => crashed());
		await save('/?/plus', [['occurrence', 'o1']], 'Water');
		await save('/?/plus', [['occurrence', 'o1']], 'Water');
		expect(outbox.items).toHaveLength(2);
	});
	it('what waited says for how long; what goes straight from its page does not, nor what is kept over a later change', async () => {
		vi.useFakeTimers();
		const waited: (string | null)[] = [];
		const answerWith = (body: () => Response) => vi.stubGlobal('fetch', async (_: string, init: { headers: Record<string, string> }) => (waited.push(init.headers['x-ittracks-waited'] ?? null), body()));
		answerWith(saved);
		await save('/?/done', [['occurrence', 'o1']], 'Read');
		enqueue('/?/done', [['occurrence', 'o2']], 'Run');
		vi.advanceTimersByTime(10 * 3_600_000);
		answerWith(() => answer(200, { type: 'failure', status: 409, data: { error: 'Changed on another device after you did this.', stale: true } }));
		expect(await flush()).toBe(0);
		expect(outbox.items).toMatchObject([{ refused: 'Changed on another device after you did this.', stale: true }]);
		// Keep mine: as if it were made now.
		answerWith(saved);
		expect(await retry(outbox.items[0].id)).toBe(1);
		expect(waited).toEqual([null, '36000000', '0']);
		vi.useRealTimers();
	});
	it('one refused over a later change is told too, once, so the page shows what it is now', async () => {
		vi.useFakeTimers();
		enqueue('/?/done', [['occurrence', 'o1']], 'Read');
		enqueue('/?/done', [['occurrence', 'o2']], 'Run');
		const told: number[] = [];
		vi.stubGlobal('fetch', async (_: string, init: { body: FormData }) => (init.body.get('occurrence') === 'o1' ? answer(200, { type: 'failure', status: 409, data: { error: 'Changed.', stale: true } }) : refused()));
		const stop = startOutbox('me', (n) => told.push(n));
		await vi.advanceTimersByTimeAsync(100_000);
		stop();
		expect(told).toEqual([0]);
		expect(outbox.items.map((q) => !!q.stale)).toEqual([true, false]);
		vi.useRealTimers();
	});
	it('what waited before there was one per account is taken over once', () => {
		disk['ittracks-outbox'] = JSON.stringify([{ id: 'x', url: '/log/9?/save', fields: [['payload', 'old']], label: 'Gym', at: 1 }]);
		openOutbox('me');
		expect(payloads()).toEqual(['old']);
		openOutbox('someone else');
		expect(outbox.items).toEqual([]);
	});
	it('a tap whose app was closed before an answer waits when it opens next, in the place of an older one', () => {
		enqueue('/?/done', [['occurrence', 'o1'], ['level', 'minimum']], 'Run');
		onItsWay('/?/done', [['occurrence', 'o1'], ['level', 'target']], 'Run');
		const landed = onItsWay('/?/skip', [['occurrence', 'o2']], 'Read');
		landed();
		// Nothing waits yet as far as the page is concerned: it is on its way.
		expect(outbox.items).toHaveLength(1);
		openOutbox('me');
		expect(outbox.items.map((q) => [q.url, q.fields.at(-1)![1]])).toEqual([['/?/done', 'target']]);
		openOutbox('me');
		expect(outbox.items).toHaveLength(1);
	});
	it('a form waits once the server stops answering, and only then; its answer coming late changes nothing', async () => {
		vi.useFakeTimers();
		const q = { url: '/?/done', fields: [['occurrence', 'o1']] as [string, string][], label: 'Run' };
		const queued = vi.fn();
		vi.stubGlobal('fetch', async () => new Response('{"up":true}'));
		const slow = trip(q, new AbortController(), queued);
		await vi.advanceTimersByTimeAsync(60_000);
		expect(queued).not.toHaveBeenCalled();
		expect(slow.answered({ type: 'success', status: 200, location: '/' })).toBe(true);
		expect(outbox.items).toEqual([]);

		vi.stubGlobal('fetch', async () => {
			throw new TypeError('Failed to fetch');
		});
		const form = new AbortController();
		const lost = trip(q, form, queued);
		await vi.advanceTimersByTimeAsync(10_000);
		expect(queued).toHaveBeenCalledTimes(1);
		expect(form.signal.aborted).toBe(true);
		expect(outbox.items).toHaveLength(1);
		expect(lost.answered({ type: 'success', status: 200, location: '/' })).toBe(false);
		expect(outbox.items).toHaveLength(1);
		expect(Object.keys(disk).filter((k) => k.endsWith(':going'))).toEqual([]);
		heard(true);
		vi.useRealTimers();
	});
});
