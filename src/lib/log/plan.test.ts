import { describe, expect, it } from 'vitest';
import { KIND } from '../set-kind';
import { clockText, inOrder, numberIn, planNumberIn, secondsIn, toCount, withoutSlot, withSlot, withTask, type Plan } from './plan';

const slot = (id: string) => ({ id, taskId: null, fillRule: null, sets: 3, targets: {}, minTargets: {}, stretchTargets: {} });
const plan: Plan = [
	{ id: 'a', name: 'A', slots: [slot('1'), slot('2'), slot('3')] },
	{ id: 'b', name: 'B', slots: [slot('4')] }
];
const ids = (p: Plan) => p.map((v) => v.slots.map((s) => s.id).join('')).join(' ');

describe('editing the plan on a log', () => {
	it('puts Tasks in order and leaves the rest where it is', () => {
		expect(ids(inOrder(plan, ['3', '1', '2']))).toBe('312 4');
		// A log that shows only some of them.
		expect(ids(inOrder(plan, ['3', '1']))).toBe('321 4');
		expect(ids(plan)).toBe('123 4');
	});
	it('changes one Slot', () => {
		expect(withSlot(plan, '2', { sets: 5 })[0].slots.map((s) => s.sets)).toEqual([3, 5, 3]);
	});
	it('adds a Task to one Variant and takes one out', () => {
		expect(ids(withTask(plan, 'b', '9', 't'))).toBe('123 49');
		expect(withTask(plan, 'b', '9', 't')[1].slots[1]).toMatchObject({ taskId: 't', sets: null });
		expect(ids(withoutSlot(plan, '2'))).toBe('13 4');
	});
	it('reads a number out of what was typed', () => {
		expect([numberIn('4 sets'), numberIn('62,5 kg'), numberIn('8'), numberIn('some')]).toEqual([4, 62.5, 8, null]);
	});
	it('keeps the sign of a number that can go below 0, and no minus inside a word', () => {
		expect([numberIn('-3 °C'), numberIn('−2,5'), numberIn('balance -40'), numberIn('Day-2 sets')]).toEqual([-3, -2.5, -40, 2]);
	});
	it('reads a time with its unit: a rest of "2 min" is 120 seconds, never 2', () => {
		expect(['90 s', '2 min', '1 min 30 s', '1:30', '1.5 min', 'rest 45', '2m30s', '1 h'].map((t) => secondsIn(t))).toEqual([90, 120, 90, 90, 90, 45, 150, 3600]);
		expect([secondsIn('no rest'), secondsIn('off'), secondsIn('0 s'), secondsIn('rest')]).toEqual([0, 0, 0, null]);
		// A time target in minutes: a bare number is minutes there.
		expect([planNumberIn('25', 'minutes'), planNumberIn('1:30', 'minutes'), planNumberIn('90 s', 'minutes'), planNumberIn('1 h 30', 'minutes')]).toEqual([25, 1.5, 1.5, 90]);
		expect([planNumberIn('-4 sets', 'count'), planNumberIn('-4', 'number'), planNumberIn('2 min', 'seconds'), planNumberIn('none here', 'number')]).toEqual([4, -4, 120, null]);
	});
	it('says a clock one way in the plan and its editor', () => {
		expect([clockText(90), clockText(120), clockText(45)]).toEqual(['90 s', '2 min', '45 s']);
	});
	it('never drops a row that is done', () => {
		const rows = [true, true, false].map((done) => ({ done, values: { w: 60 } }));
		expect(toCount(rows, 1).map((r) => r.done)).toEqual([true, true]);
		expect(toCount(rows, 4).at(-1)).toEqual({ done: false, values: { w: 60 } });
	});
	it('counts sets, not the drops on them', () => {
		const [set, drop] = [{ done: false, values: { w: 60 } }, { done: false, values: { w: 45, [KIND]: 'drop' } }];
		expect(toCount([set, set, drop], 1)).toEqual([set]);
		expect(toCount([set, drop], 2)).toEqual([set, drop, set]);
		const warm = { ...drop, values: { ...drop.values, [KIND]: 'warmup' } };
		expect(toCount([warm, set, set], 1)).toEqual([warm, set]);
		expect(toCount([warm, set], 2)).toEqual([warm, set, set]);
		expect(toCount([set, set, { ...drop, done: true }], 1)).toHaveLength(3);
	});
});
