// When the engine runs, with the clock turned by hand.
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import type { Held } from '#lib/sync/types.ts';
import { startRounds, type Pace } from './rounds';

const pace: Pace = { send: 1_000, take: 15_000, tidy: 60_000, quit: 2_000 };
const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** An engine that says what it was asked for. */
function fake() {
	const calls: string[] = [];
	const f = {
		calls,
		waits: false,
		/** What the next calls wait for, or fail with. */
		until: null as Promise<void> | null,
		error: null as Error | null,
		held: [] as Held[],
		stuck: null as string | null,
		at: async (what: string) => {
			calls.push(what);
			await f.until;
			if (f.error) throw f.error;
		},
		engine: {
			publish: async () => (await f.at('publish'), (f.waits = false), 0),
			pull: async () => (await f.at('pull'), { held: f.held, stuck: f.stuck })
		},
		asked: () => calls.splice(0)
	};
	return f;
}

beforeEach(() => void vi.useFakeTimers());
afterEach(() => void vi.useRealTimers());

it('takes and sends at the start and every so often, and sends soon after a change', async () => {
	const f = fake();
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(0);
	expect(f.asked()).toEqual(['pull', 'publish']);
	await pass(5_000);
	expect(f.asked()).toEqual([]);
	f.waits = true;
	await pass(1_000);
	expect(f.asked()).toEqual(['publish']);
	await pass(9_000);
	expect(f.asked()).toEqual(['pull', 'publish']);
	expect(r.state()).toMatchObject({ error: null, held: [] });
	await r.stop();
	await pass(60_000);
	expect(f.asked()).toEqual([]);
});

it('never does two things at once', async () => {
	const f = fake();
	let go!: () => void;
	f.until = new Promise((ok) => (go = ok));
	f.waits = true;
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(40_000);
	expect(f.asked()).toEqual(['pull']);
	go();
	await pass(0);
	expect(f.asked()).toEqual(['publish']);
	await r.stop();
});

it('says each file that can’t be used yet once, with what the database said, for as long as it waits', async () => {
	const said = vi.spyOn(console, 'error').mockImplementation(() => {});
	const file = (seq: number, why: Held['why']): Held => ({ kind: 'held', device: 'd1', seq, hash8: 'abcd1234', why, cause: why === 'damaged' ? 'UNIQUE' : undefined });
	const f = fake();
	f.held = [file(1, 'damaged')];
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(31_000);
	expect(said.mock.calls).toEqual([["Sync: changes from another computer can't be used yet: d1/1-abcd1234 damaged", 'UNIQUE']]);
	expect(r.state()).toMatchObject({ error: null, held: [{ seq: 1 }] });
	f.held = [file(1, 'damaged'), file(2, 'newer')];
	await r.now();
	expect(said).toHaveBeenCalledTimes(2);
	f.held = [];
	await r.now();
	expect(r.state().held).toEqual([]);
	f.held = [file(1, 'damaged')];
	await r.now();
	expect(said).toHaveBeenCalledTimes(3);
	await r.stop();
	said.mockRestore();
});

it('goes on after an error: it is said once, and tried again at the next round, not at every change', async () => {
	const said = vi.spyOn(console, 'error').mockImplementation(() => {});
	const f = fake();
	f.error = new Error('The folder is gone');
	f.waits = true;
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(31_000);
	expect(f.asked()).toEqual(['pull', 'pull', 'pull']);
	expect(said).toHaveBeenCalledTimes(1);
	expect(r.state()).toEqual({ at: null, error: 'The folder is gone', why: 'other', waiting: true, held: [] });
	f.error = null;
	await r.now();
	expect(f.asked()).toEqual(['pull', 'publish']);
	expect(r.state()).toMatchObject({ error: null });
	expect(r.state().at).toBeInstanceOf(Date);
	await r.stop();
	said.mockRestore();
});

it('sends what is left as the app quits, and waits only so long for it', async () => {
	const f = fake();
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(0);
	f.asked();
	f.waits = true;
	await r.stop();
	expect(f.asked()).toEqual(['publish']);

	const slow = startRounds({ engine: f.engine, waiting: () => true, pace });
	await pass(0);
	f.until = new Promise(() => {});
	let over = false;
	void slow.stop().then(() => (over = true));
	await pass(1_900);
	expect(over).toBe(false);
	await pass(200);
	expect(over).toBe(true);
});

it('removes old files now and then where that is asked of it, and goes on when it can’t', async () => {
	const said = vi.spyOn(console, 'error').mockImplementation(() => {});
	const f = fake();
	let fails = false;
	const tidy = async () => {
		f.calls.push('tidy');
		if (fails) throw new Error('read-only');
	};
	const r = startRounds({ engine: { ...f.engine, tidy }, waiting: () => f.waits, pace });
	await pass(0);
	expect(f.asked()).toEqual(['pull', 'publish', 'tidy']);
	await pass(59_000);
	expect(f.asked()).not.toContain('tidy');
	fails = true;
	await pass(1_000);
	expect(f.asked()).toEqual(['pull', 'publish', 'tidy']);
	expect(r.state()).toMatchObject({ error: null });
	await r.stop();
	said.mockRestore();
});

it('says why it can’t go on when it has to start over and can’t', async () => {
	const said = vi.spyOn(console, 'error').mockImplementation(() => {});
	const f = fake();
	f.stuck = 'newer';
	const r = startRounds({ engine: f.engine, waiting: () => f.waits, pace });
	await pass(0);
	expect(r.state()).toMatchObject({ at: null, why: 'newer' });
	f.stuck = null;
	await r.now();
	expect(r.state()).toMatchObject({ why: null });
	await r.stop();
	said.mockRestore();
});
