import { describe, expect, it } from 'vitest';
import { chainCells } from '#lib/engine/chain.ts';
import { habitStats } from '#lib/engine/stats.ts';
import { streak, type Mark, type StreakRule } from '#lib/engine/streak.ts';
import type { Limit } from '#lib/engine/limit.ts';
import { breakDays, breakFigures, chainDays, daysSay, doneFigures, sinceStart, trackedFigures } from './chain-days';

const today = '2026-12-09'; // a Wednesday
const mark = (date: string, status: Mark['status'], level: Mark['level'] = 'target') => ({ date, status, level, variantId: null, extra: false }) as Mark;
const marks = [mark('2026-12-03', 'done'), mark('2026-12-04', 'missed'), mark('2026-12-05', 'done', 'minimum'), mark('2026-12-07', 'done', 'stretch'), mark('2026-12-08', 'done'), mark(today, 'due')];
const rule: StreakRule = { kind: 'neverTwice' };
const days = chainDays(chainCells(marks, rule, '2026-11-23', '2026-12-13', today, { start: '2026-12-03' }));

describe('the days of a chain', () => {
	it('gives each day its mark and says it', () => {
		const of = (d: string) => days.find((x) => x.date === d)!;
		expect(of('2026-12-02')).toMatchObject({ mark: null, says: 'before you started' });
		expect(of('2026-12-03')).toMatchObject({ mark: 'done', says: 'done' });
		expect(of('2026-12-04')).toMatchObject({ mark: 'forgiven', says: 'missed, forgiven' });
		expect(of('2026-12-05')).toMatchObject({ mark: 'minimum', says: 'done at minimum' });
		expect(of('2026-12-06')).toMatchObject({ mark: null, says: 'not due' });
		expect(of(today)).toMatchObject({ mark: 'due', says: 'due' });
	});
	it('leaves out whole weeks from before it began, never the one you are in', () => {
		expect(days).toHaveLength(21);
		expect(sinceStart(days, '2026-12-03')[0].date).toBe('2026-11-30');
		expect(sinceStart(days, '2026-11-30')).toHaveLength(14);
		expect(sinceStart(days, '2026-01-01')).toHaveLength(21);
		expect(sinceStart(days, '2027-01-01').map((d) => d.date).at(0)).toBe('2026-12-07');
	});
	it('says what they come to for a screen reader', () => {
		expect(daysSay(days)).toBe('4 done, 1 missed');
		expect(daysSay(days.slice(0, 7))).toBe('');
	});
	it('marks a habit to break by its slips', () => {
		const slips = [{ date: '2026-12-04', count: 1 }, { date: '2026-12-05', count: 3 }];
		const b = breakDays(slips, '2026-12-02', '2026-12-10', today, '2026-12-03', (d) => d === '2026-12-04');
		expect(b.map((d) => d.mark)).toEqual([null, 'clean', 'within', 'slip', 'clean', 'clean', 'clean', 'clean', null]);
		expect(b[2].says).toBe('1 slip, within limit');
		expect(b[3].says).toBe('3 slips');
		expect(daysSay(b)).toBe('5 clean, 2 with a slip');
	});
});

describe('the figures over them', () => {
	const figures = (r: StreakRule, ms = marks) => doneFigures(streak(ms, r, { minimumCounts: true, today }), r, habitStats(ms, today));
	it('are the streak and how many days were kept', () => {
		expect(figures(rule)).toEqual([{ value: '4', name: 'days in a row' }, { value: '80%', name: 'kept in 7 days' }]);
		expect(figures(rule, [mark(today, 'due')])).toEqual([{ value: '0', name: 'days in a row' }]);
	});
	it('are the share kept and the total where the rule has no streak', () => {
		expect(figures({ kind: 'consistency', days: 14 })).toEqual([{ value: '80%', name: 'kept in 14 days' }, { value: '4', name: 'days done in total' }]);
	});
	it('only count for a tracker', () => {
		expect(trackedFigures(habitStats(marks, today))).toEqual([{ value: '2', name: 'logged this week' }, { value: '4', name: 'logged in total' }]);
	});
	it('count from the last slip for a habit to break, or what its limit has left', () => {
		expect(breakFigures([], '2026-12-02', today, null)).toEqual([{ value: '7', name: 'days without a slip' }]);
		expect(breakFigures([{ date: '2026-12-08', count: 2 }], '2026-12-02', today, null)).toEqual([{ value: '1', name: 'day since a slip' }, { value: '6', name: 'the most so far' }]);
		const limit: Limit = { max: 2, period: 'week', start: '2026-12-01', taper: null };
		expect(breakFigures([{ date: today, count: 1 }], '2026-12-02', today, limit)[1]).toEqual({ value: '1 of 2', name: 'this week' });
	});
});
