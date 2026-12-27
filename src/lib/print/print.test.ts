import { describe, expect, it } from 'vitest';
import { partOf, printHref, type Asked, type PrintLog, type PrintValue } from './print';

const habit = (kind: Asked['kind'] = 'build'): Asked => ({ id: 'h', name: 'Habit', says: 'Every day', kind });
const log = (n: number, more: Partial<PrintLog> = {}): PrintLog => ({ ref: `log:${n}`, date: `2026-12-0${n}`, kind: 'log', status: 'done', ...more });
const value = (n: number, task: string, field: string, v: PrintValue['value'], more: Partial<PrintValue> = {}): PrintValue => ({ ref: `log:${n}`, task, fieldId: field, field, type: 'number', unit: null, value: v, ...more });
const tick = (n: number, task: string) => value(n, task, 'done', true, { type: 'tick' });
const rank = (id: string) => ['High', 'Low', 'Pulse'].indexOf(id);

describe('a habit on paper', () => {
	it('has a column for each field in its Task’s order, a line for each day from the first, and what became of the others', () => {
		const p = partOf(
			habit(),
			[log(4, { status: 'due' }), log(3, { notes: ' Dizzy ' }), log(2, { status: 'missed' }), log(1)],
			[value(1, 'Pressure', 'Low', 80, { unit: 'mmHg' }), value(1, 'Pressure', 'High', 120, { unit: 'mmHg' }), value(3, 'Pressure', 'High', 131, { unit: 'mmHg' })],
			rank
		);
		expect(p.columns).toEqual(['High (mmHg)', 'Low (mmHg)']);
		expect(p.counts).toBe('Done on 2 days · missed 1');
		expect(p.days).toEqual([
			{ date: '2026-12-01', result: '', cells: ['120', '80'], note: '' },
			{ date: '2026-12-02', result: 'Missed', cells: [], note: '' },
			{ date: '2026-12-03', result: '', cells: ['131', ''], note: 'Dizzy' }
		]);
	});

	it('names the Task with the field where there are several, once where both have one name', () => {
		const p = partOf(habit(), [log(1)], [value(1, 'Weight', 'weight', 80, { unit: 'kg' }), value(1, 'Sleep', 'Hours', 7), value(1, 'Sleep', 'Woke', 2)]);
		expect(p.columns).toEqual(['weight (kg)', 'Sleep: Hours', 'Sleep: Woke']);
	});

	it('shows a planned Task that was never ticked as left out', () => {
		const ticks = ['Morning', 'Evening'];
		const p = partOf(habit(), [log(1, { ticks }), log(2, { ticks, short: '1 of 2 steps' }), log(3, { ticks, status: 'missed' })], [tick(1, 'Morning'), tick(2, 'Morning')]);
		expect(p.columns).toEqual(['Morning', 'Evening']);
		expect(p.days.map((d) => [d.result, ...d.cells])).toEqual([['', '✓', 'no'], ['1 of 2 steps', '✓', 'no'], ['Missed']]);
		// One Done for all of them writes no tick of its own.
		expect(partOf(habit(), [log(1, { ticks }), log(2, { ticks })], [tick(2, 'Morning')]).days[0]).toMatchObject({ result: '', cells: ['✓', '✓'] });
	});

	it('lists the days it was not, where a log is only done', () => {
		const p = partOf(habit(), [log(1), log(2, { status: 'missed' }), log(3, { status: 'skipped', notes: 'Away' }), log(4, { status: 'due' })], [tick(1, 'Tablet')]);
		expect([p.columns, p.days, p.counts]).toEqual([[], [], 'Done on 1 day · missed 1 · skipped 1']);
		expect(p.lists).toEqual([
			{ name: 'Missed', items: [{ date: '2026-12-02', more: '' }] },
			{ name: 'Skipped', items: [{ date: '2026-12-03', more: '' }] },
			{ name: 'Notes', items: [{ date: '2026-12-03', more: 'Away' }] }
		]);
	});

	it('says all of a day in one column where it has sets, or too many columns for a sheet', () => {
		const sets = partOf(habit(), [log(1, { pieces: ['Squat: 80 kg × 8, 6', 'Stretch: Done'] })], [value(1, 'Squat', 'Reps', 8), value(1, 'Squat', 'Reps', 6), tick(1, 'Stretch')]);
		expect([sets.columns, sets.days[0].cells]).toEqual([['What was logged'], ['Squat: 80 kg × 8, 6; Stretch: Done']]);
		const ticks = 'ABCDEFG'.split('');
		const many = partOf(habit(), [log(1, { ticks }), log(2, { ticks })], [...ticks.map((t) => tick(1, t)), ...ticks.slice(2).map((t) => tick(2, t))]);
		expect(many.days.map((d) => d.cells)).toEqual([['All done'], ['Not done: A, B']]);
	});

	it('writes a Choice of several parts with the time of each', () => {
		const p = partOf(habit('track'), [log(1, { status: 'due' })], [value(1, 'Study', 'What', 'Anki', { type: 'choice', parts: { Anki: 20, Reading: 5, Audio: 0 }, partsUnit: 'min' })]);
		expect([p.counts, p.days[0].cells, p.days[0].result]).toEqual(['Logged on 1 day', ['Anki 20 min, Reading 5 min'], '']);
	});

	it('counts the slips of a break habit, each with when and how', () => {
		const slip = (n: number, more: Partial<PrintLog> = {}): PrintLog => ({ ref: `slip:${n}`, date: `2026-12-0${n}`, kind: 'slip', count: 1, ...more });
		const p = partOf(habit('break'), [slip(5, { count: 3 }), slip(2, { time: '18:00', feeling: 'Stressed', notes: 'Late' })], []);
		expect(p.counts).toBe('4 slips on 2 days');
		expect(p.lists[0].items).toEqual([{ date: '2026-12-02', more: '18:00, Stressed' }, { date: '2026-12-05', more: '3 times' }]);
		expect(p.lists[1]).toEqual({ name: 'Notes', items: [{ date: '2026-12-02', more: 'Late' }] });
		expect(partOf(habit('break'), [], []).counts).toBe('No slips');
	});
});

it('the address holds what is picked, and dates only once they are', () => {
	expect(printHref({})).toBe('/print');
	expect(printHref({ habits: ['a', 'b'], notes: true })).toBe('/print?habit=a&habit=b');
	expect(printHref({ habits: ['a'], from: '2026-12-01', to: '2026-12-09', notes: false })).toBe('/print?habit=a&from=2026-12-01&to=2026-12-09&notes=off');
});
