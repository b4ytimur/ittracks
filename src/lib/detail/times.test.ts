import { describe, expect, it } from 'vitest';
import { habitForm, type HabitForm } from '#lib/forms.ts';
import { listTimes, moreTimes, movedTime, offerTime, withoutTime, withTime } from './times';

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
let next = 100;
const newId = () => id(next++);
type Slot = HabitForm['variants'][number]['slots'][number];
const slot = (n: number, more: Partial<Slot> = {}): Slot => ({ id: id(n), taskId: id(1000 + n), fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {}, minSets: null, stretchSets: null, fromLevel: null, time: null, ...more });
const variants = (...slots: Slot[][]) => slots.map((s, i) => ({ id: id(50 + i), name: `V${i + 1}`, slots: s }));
const tick = () => slot(99);
const seen = (v: HabitForm['variants']) => v.map((x) => x.slots.map((s) => [s.taskId!.slice(-4), s.time]));

describe('another time', () => {
	it('copies the Slots of the first time, their targets too', () => {
		const v = withTime(variants([slot(1, { targets: { a: 2 } }), slot(2)]), '20:00', '08:00', newId, tick);
		expect(seen(v)).toEqual([[['1001', null], ['1002', null], ['1001', '20:00'], ['1002', '20:00']]]);
		expect(v[0].slots[2].targets).toEqual({ a: 2 });
		expect(new Set(v[0].slots.map((s) => s.id)).size).toBe(4);
		// A third time copies the first one again, not both.
		expect(withTime(v, '14:00', '08:00', newId, tick)[0].slots.map((s) => s.time)).toEqual([null, null, '14:00', '14:00', '20:00', '20:00']);
	});
	it('gives a habit with nothing to fill in a Slot for each', () => {
		expect(seen(withTime(variants([]), '20:00', '08:00', newId, tick))).toEqual([[['1099', null], ['1099', '20:00']]]);
	});
	it('goes on every Variant', () => {
		expect(withTime(variants([slot(1)], [slot(2)]), '20:00', null, newId, tick).map((v) => v.slots.length)).toEqual([2, 2]);
	});
	it('is a form that saves', () => {
		const v = withTime(variants([slot(1)]), '20:00', '08:00', newId, tick);
		expect(habitForm.shape.variants.parse(v)[0].slots[1].time).toBe('20:00');
	});
});

it('lists the times besides its own, in the day’s order', () => {
	const v = variants([slot(1), slot(2, { time: '01:00' }), slot(3, { time: '20:00' })], [slot(4, { time: '20:00' }), slot(5, { time: '08:00' })]);
	expect(moreTimes(v, '08:00', '04:00')).toEqual(['20:00', '01:00']);
});

it('moves one, and takes one away with its Slots', () => {
	const v = variants([slot(1), slot(2, { time: '20:00' })], [slot(3, { time: '20:00' })]);
	expect(seen(movedTime(v, '20:00', '21:30', '08:00'))).toEqual([[['1001', null], ['1002', '21:30']], [['1003', '21:30']]]);
	expect(seen(movedTime(v, '20:00', '06:00', '08:00'))[0]).toEqual([['1002', '06:00'], ['1001', null]]);
	expect(seen(withoutTime(v, '20:00'))).toEqual([[['1001', null]], [['1003', null]]]);
});

it('offers the next one', () => {
	expect(offerTime(['08:00'])).toBe('20:00');
	expect(offerTime(['08:00', '20:00'])).toBe('14:00');
	expect(offerTime(['08:00', '14:00', '20:00'])).toBe('11:00');
	expect(offerTime(['22:00'], '04:00')).toBe('10:00');
	expect(offerTime(['22:00', '01:00'], '04:00')).toBe('23:30');
});

it('says them', () => {
	expect(listTimes(['08:00', '14:00', '20:00'])).toBe('08:00, 14:00 and 20:00');
	expect(listTimes(['08:00'])).toBe('08:00');
});
