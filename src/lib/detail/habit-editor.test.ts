// What building a habit by hand leans on: a weekly plan with no day is said before it is saved, a fill rule takes
// every level a grouping has, a new cost or jar starts in the person's own money, and an empty unit reads cleanly.
import { describe, expect, it } from 'vitest';
import { habitForm, type HabitForm } from '../forms';
import { checkHabit } from '../rules/habit';
import { currencySymbol } from './currency';
import { costWords, jarWords } from './words';

const V = '00000000-0000-4000-8000-000000000001';
const habit = (more: Partial<HabitForm> = {}): HabitForm =>
	habitForm.parse({ name: 'Read', direction: 'build', startDate: '2026-12-01', variants: [{ id: V, name: 'A', slots: [] }], schedule: { kind: 'weekly', days: { '0': V } }, ...more });

describe('building a habit', () => {
	it('warns when fixed weekdays have none picked, since it would never come up', () => {
		const none = habit({ schedule: { kind: 'weekly', days: {} } });
		expect(checkHabit(none).warnings.map((w) => w.reason)).toContain('No day is picked, so it never comes up. Pick at least one day');
		expect(checkHabit(none).errors).toEqual([]);
		expect(checkHabit(habit()).warnings).toEqual([]);
		// A tracker's days are when it asks: none is "logged any day".
		expect(checkHabit({ ...none, scoring: 'track' }).warnings).toEqual([]);
		// One empty phase among others is a rest phase; all of them empty never comes up.
		const phase = (days: Record<string, string>) => ({ length: 1, unit: 'week' as const, schedule: { kind: 'weekly' as const, days } });
		expect(checkHabit(habit({ schedule: { kind: 'phases', start: '2026-12-01', phases: [phase({ '0': V }), phase({})] } })).warnings).toEqual([]);
		expect(checkHabit(habit({ schedule: { kind: 'phases', start: '2026-12-01', phases: [phase({}), phase({})] } })).warnings.map((w) => w.reason)).toContain('No day is picked, so it never comes up. Pick at least one day');
	});

	it('takes a fill rule at any level a grouping can have, not only the first three', () => {
		const slot = { id: '00000000-0000-4000-8000-000000000002', taskId: null, sets: null, fillRule: { must: { legs: 5 }, mustNot: { arms: 4 }, prefer: [] } };
		const parsed = habitForm.safeParse({ ...habit(), variants: [{ id: V, name: 'A', slots: [slot] }] });
		expect(parsed.success).toBe(true);
		expect(habitForm.safeParse({ ...habit(), variants: [{ id: V, name: 'A', slots: [{ ...slot, fillRule: { must: { legs: 100 }, mustNot: {}, prefer: [] } }] }] }).success).toBe(false);
	});

	it('starts a cost or a jar in the money of the place the language names', () => {
		expect(currencySymbol('en-GB')).toBe('£');
		expect(currencySymbol('de-DE')).toBe('€');
		expect(currencySymbol('ja-JP')).toMatch(/^[¥￥]$/);
		// A language with no place takes its likely one.
		expect(currencySymbol('fr')).toBe('€');
		expect(currencySymbol('en-US')).toBe('$');
		// None known, or nothing asked: the unit is left to type.
		expect(currencySymbol('en-001')).toBe('');
		expect(currencySymbol(undefined)).toBe('');
		expect(currencySymbol('not a language')).toBe('');
	});

	it('reads a cost or a jar with no unit without a gap', () => {
		expect(costWords({ amount: 2, unit: '', perDay: null })).toBe('2 each.');
		expect(jarWords({ amount: 1, unit: '', goal: '' })).toBe('1 each time.');
	});
});
