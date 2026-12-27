import { describe, expect, it } from 'vitest';
import { momentNow, momentsOf, momentsText } from './moments';

const slots = (...times: (string | null)[]) => times.map((time, i) => ({ slotId: `s${i + 1}`, time }));
const on = (...m: [string | null, boolean][]) => m.map(([clock, done]) => ({ clock, done }));

describe('the moments of a day', () => {
	it('are none while every Slot is done at one time', () => {
		expect(momentsOf(slots(null, null), '08:00')).toEqual([]);
		expect(momentsOf(slots(null, '08:00'), '08:00')).toEqual([]);
		expect(momentsOf(slots('20:00'), '08:00')).toEqual([]);
		expect(momentsOf([], null)).toEqual([]);
	});
	it('hold the Slots of one time together, those without one at the habit’s', () => {
		expect(momentsOf(slots(null, '20:00', null, '20:00'), '08:00')).toEqual([
			{ clock: '08:00', slotIds: ['s1', 's3'] },
			{ clock: '20:00', slotIds: ['s2', 's4'] }
		]);
	});
	it('stand in the order the day is lived, any time last', () => {
		expect(momentsOf(slots(null, '01:00', '20:00'), null, '04:00').map((m) => m.clock)).toEqual(['20:00', '01:00', null]);
		expect(momentsOf(slots(null, '01:00', '20:00'), null).map((m) => m.clock)).toEqual(['01:00', '20:00', null]);
	});
});

describe('the moment a Done is about', () => {
	const day = on(['08:00', false], ['14:00', false], ['20:00', false]);
	it('is the last one it is time for', () => {
		expect(momentNow(day, '08:00')?.clock).toBe('08:00');
		expect(momentNow(day, '11:30')?.clock).toBe('08:00');
		expect(momentNow(day, '12:00')?.clock).toBe('14:00');
		expect(momentNow(day, '15:30')?.clock).toBe('14:00');
		expect(momentNow(day, '23:00')?.clock).toBe('20:00');
	});
	it('is the first one from the start of the day', () => {
		expect(momentNow(day, '04:00')?.clock).toBe('08:00');
	});
	it('is none while the next is still to come, so a second tap logs nothing', () => {
		const morning = on(['08:00', true], ['20:00', false]);
		expect(momentNow(morning, '08:05')).toBeNull();
		expect(momentNow(morning, '17:59')).toBeNull();
		expect(momentNow(morning, '18:00')?.clock).toBe('20:00');
	});
	it('waits until halfway when two stand close together', () => {
		const close = on(['08:00', true], ['09:00', false]);
		expect(momentNow(close, '08:10')).toBeNull();
		expect(momentNow(close, '08:30')?.clock).toBe('09:00');
	});
	it('goes back to one left open earlier when the later ones are done', () => {
		expect(momentNow(on(['08:00', false], ['20:00', true]), '21:00')?.clock).toBe('08:00');
	});
	it('takes one for any time before one still to come', () => {
		const loose = on(['20:00', false], [null, false]);
		expect(momentNow(loose, '10:00')?.clock).toBeNull();
		expect(momentNow(loose, '20:10')?.clock).toBe('20:00');
		expect(momentNow(on(['20:00', false], [null, true]), '10:00')?.clock).toBe('20:00');
	});
	it('reads the clock by the day’s start', () => {
		expect(momentNow(on(['22:00', true], ['01:00', false]), '23:45', '04:00')?.clock).toBe('01:00');
		expect(momentNow(on(['22:00', false], ['01:00', false]), '02:00', '04:00')?.clock).toBe('01:00');
	});
	it('is the first one open on a day that is over, and none when all are done', () => {
		expect(momentNow(on(['08:00', true], ['20:00', false]), null)?.clock).toBe('20:00');
		expect(momentNow(on(['08:00', true], ['20:00', true]), '21:00')).toBeNull();
	});
});

describe('in words', () => {
	it('say which is next and how many are done', () => {
		const day = on(['08:00', true], ['20:00', false]);
		expect(momentsText(day, day[1])).toBe('20:00, 1 of 2 done');
		expect(momentsText(on(['20:00', true], [null, false]), { clock: null, done: false })).toBe('any time, 1 of 2 done');
		expect(momentsText(day, null)).toBe('1 of 2 done, next 20:00');
		expect(momentsText(on(['08:00', true], ['20:00', true]), null)).toBe('2 of 2 done');
	});
});
