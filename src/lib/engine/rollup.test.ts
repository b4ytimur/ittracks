import { describe, expect, it } from 'vitest';
import { rollupDay, rollupFinished, rollupText } from './rollup';

const all = { target: null, minimum: null };
const days = (...s: ('due' | 'done' | 'skipped' | 'missed')[]) => s.map((status) => ({ status }));

describe('rollupDay: a group day from the habits inside it', () => {
	it('is done when every habit due is done', () => {
		expect(rollupDay(days('done', 'done'), all, { past: true })).toEqual({ status: 'done', level: null, done: 2, total: 2 });
	});

	it('stays due today while a habit inside is still due', () => {
		expect(rollupDay(days('done', 'due'), all, { past: false })).toMatchObject({ status: 'due', done: 1, total: 2 });
	});

	it('is missed once the day is over and it fell short', () => {
		expect(rollupDay(days('done', 'missed'), all, { past: true })).toMatchObject({ status: 'missed', done: 1, total: 2 });
	});

	it('a target of N needs N of the habits due, or all of them when fewer were due', () => {
		const two = { target: 2, minimum: null };
		expect(rollupDay(days('done', 'done', 'missed'), two, { past: true })?.status).toBe('done');
		expect(rollupDay(days('done', 'missed', 'missed'), two, { past: true })?.status).toBe('missed');
		expect(rollupDay(days('done'), two, { past: true })?.status).toBe('done');
	});

	it('a day that reaches the Minimum is done at the Minimum', () => {
		const r = rollupDay(days('done', 'missed', 'missed'), { target: null, minimum: 1 }, { past: true });
		expect(r).toMatchObject({ status: 'done', level: 'minimum', done: 1, total: 3 });
	});

	it('today, the Minimum counts once nothing inside is left to do', () => {
		const rule = { target: null, minimum: 1 };
		expect(rollupDay(days('done', 'due'), rule, { past: false })?.status).toBe('due');
		expect(rollupDay(days('done', 'skipped', 'missed'), rule, { past: false })).toMatchObject({ status: 'done', level: 'minimum' });
	});

	it('skipped habits count neither way; all skipped makes a skipped day', () => {
		expect(rollupDay(days('done', 'skipped'), all, { past: true })).toMatchObject({ status: 'done', done: 1, total: 1 });
		expect(rollupDay(days('skipped', 'skipped'), all, { past: true })).toMatchObject({ status: 'skipped', total: 0 });
	});

	it('nothing due inside means no day; extra logs and unjudged past days do not count', () => {
		expect(rollupDay([], all, { past: true })).toBeNull();
		expect(rollupDay([{ status: 'done', extra: true }], all, { past: true })).toBeNull();
		expect(rollupDay([{ status: 'done' }, { status: 'due' }], all, { past: true })).toMatchObject({ status: 'done', total: 1 });
	});

	it('is done at Stretch only when every habit that counted was', () => {
		const stretch = [{ status: 'done' as const, level: 'stretch' as const }, { status: 'done' as const, level: 'stretch' as const }];
		expect(rollupDay(stretch, all, { past: true })).toMatchObject({ status: 'done', level: 'stretch' });
		expect(rollupDay([stretch[0], { status: 'done' }], all, { past: true })).toMatchObject({ status: 'done', level: null });
		// One of two is enough for the target, but not for Stretch.
		expect(rollupDay([stretch[0], { status: 'missed' }], { target: 1, minimum: null }, { past: true })).toMatchObject({ level: null });
	});

	it('says how many were done', () => {
		expect(rollupText({ done: 2, total: 3 })).toBe('2 of 3 habits');
		expect(rollupText({ done: 1, total: 1 })).toBe('1 of 1 habit');
	});
});

describe('rollupFinished: when a group day was done', () => {
	const at = (h: number) => new Date(Date.UTC(2026, 10, 2, h));
	const inside = (...hours: (number | null)[]) => hours.map((h) => ({ status: 'done' as const, finishedAt: h === null ? null : at(h) }));
	const finished = (kids: ReturnType<typeof inside>, rule: { target: number | null; minimum: number | null }) => rollupFinished(kids, rollupDay(kids, rule, { past: true })!, rule);

	it('with the last habit, whichever way they are listed', () => {
		expect(finished(inside(9, 21, 7), all)).toEqual(at(21));
	});

	it('with the habit that reached the target, not the ones after it', () => {
		expect(finished(inside(9, 21, 7), { target: 2, minimum: null })).toEqual(at(9));
	});

	it('at no known time when the habit that completed it has none', () => {
		expect(finished(inside(9, null), all)).toBeNull();
		expect(finished(inside(9, null), { target: 1, minimum: null })).toEqual(at(9));
	});
});
