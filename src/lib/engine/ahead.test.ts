// What is due on days to come, from each habit's schedule alone.
import { describe, expect, it } from 'vitest';
import { dueAhead, waits, type AheadHabit } from './ahead';
import type { Plain, Rotation, Schedule } from './schedule';

const today = '2026-12-27'; // a Sunday
const h = (id: string, schedule: Schedule, more: Partial<AheadHabit> = {}): AheadHabit => ({ id, parentId: null, startDate: '2026-12-01', schedule, history: [], ...more });
const daily = (v = 'v'): Plain => ({ kind: 'interval', every: 1, start: '2026-12-01', variantId: v });
const run = (habits: AheadHabit[], count = 7, paused?: (id: string, date: string) => boolean) => dueAhead(habits, today, count, paused);
const ids = (r: ReturnType<typeof run>) => r.days.map((d) => d.due.map((x) => x.id).join(' '));

describe('what is due on days to come', () => {
	it('starts tomorrow and follows weekdays and every so many days', () => {
		const r = run([h('gym', { kind: 'weekly', days: { 0: 'A', 3: 'B' } }), h('read', { kind: 'interval', every: 2, start: '2026-12-26', variantId: 'r' })]);
		expect(r.days[0].date).toBe('2026-12-28');
		expect(ids(r)).toEqual(['gym read', '', 'read', 'gym', 'read', '', 'read']);
		expect(r.days[3].due).toEqual([{ id: 'gym', variantId: 'B' }]);
	});
	it('takes a rotation round, as if each day due gets done', () => {
		const rot: Rotation = { kind: 'rotation', step: 'variant', order: [{ variantId: 'A', restDays: 1 }, { variantId: 'B', restDays: 2 }], onMiss: 'wait', weekdays: [], start: '2026-12-01' };
		const r = run([h('lift', rot, { history: [{ date: '2026-12-27', variantId: 'A', status: 'done' }] })]);
		expect(r.days.map((d) => d.due[0]?.variantId ?? '-')).toEqual(['-', 'B', '-', '-', 'A', '-', 'B']);
		expect([waits(rot), waits({ ...rot, onMiss: 'skip' }), waits({ kind: 'phases', start: today, phases: [{ length: null, unit: 'week', schedule: rot }] })]).toEqual([true, false, true]);
	});
	it('gives a habit in a routine the routine’s days and the Variant that goes with them', () => {
		const r = run([h('in', { kind: 'follow', variantId: 'x', on: ['A', 'B'], map: { B: 'y' } }, { parentId: 'out' }), h('out', { kind: 'weekly', days: { 0: 'A', 1: 'B', 2: 'C' } })], 3);
		expect(r.days.map((d) => d.due)).toEqual([[{ id: 'in', variantId: 'x' }, { id: 'out', variantId: 'A' }], [{ id: 'in', variantId: 'y' }, { id: 'out', variantId: 'B' }], [{ id: 'out', variantId: 'C' }]]);
	});
	it('leaves out what is paused or hasn’t begun, and a group itself', () => {
		const r = run([h('a', daily()), h('b', daily(), { startDate: '2026-12-30' }), h('g', { kind: 'group', target: null, minimum: null })], 4, (id, d) => id === 'a' && d <= '2026-12-29');
		expect(ids(r)).toEqual(['', '', 'a b', 'a b']);
	});
	it('goes from phase to phase, and on to a schedule that applies later', () => {
		const phased: Schedule = { kind: 'phases', start: '2026-12-25', phases: [{ length: 5, unit: 'day', schedule: daily('one') }, { length: 2, unit: 'day', schedule: daily('two') }] };
		expect(run([h('p', phased)], 5).days.map((d) => d.due[0]?.variantId ?? '-')).toEqual(['one', 'one', 'two', 'two', '-']);
		expect(run([h('e', daily('new'), { earlier: [{ until: '2026-12-29', schedule: daily('old') }] })], 3).days.map((d) => d.due[0].variantId)).toEqual(['old', 'old', 'new']);
	});
	it('puts "so many times a week" on no day, and says what is left of it', () => {
		const run3: Schedule = { kind: 'frequency', times: 3, period: 'week', variantId: 'r' };
		const done = (date: string) => ({ date, variantId: 'r', status: 'done' as const });
		const r = run([h('run', run3, { history: [done('2026-12-20'), done('2026-12-22'), done('2026-12-27')] }), h('clean', { kind: 'frequency', times: 2, period: 'month', variantId: 'c' })]);
		expect(ids(r).join('')).toBe('');
		expect(r.anyDay).toEqual([{ id: 'run', times: 3, period: 'week', left: 1 }, { id: 'clean', times: 2, period: 'month', left: 2 }]);
		// Seven times a week leaves no day free.
		const all = run([h('walk', { ...run3, times: 7 })]);
		expect([ids(all), all.anyDay]).toEqual([Array(7).fill('walk'), []]);
	});
});
