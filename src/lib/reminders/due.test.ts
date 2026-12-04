import { describe, expect, it } from 'vitest';
import { dueBetween, type DueHabit, type DueSource, type Sent } from './due';

const habit = (o: Partial<DueHabit> = {}): DueHabit => ({
	id: 'run',
	name: 'Run',
	direction: 'build',
	scheduled: true,
	cue: { time: '07:00', range: null, place: 'the park' },
	reminder: null,
	levels: null,
	...o
});

/** A source over plain data: sent rows (a snooze time, or the whole row) and statuses keyed `habit@date`. */
function source(o: { habits?: DueHabit[]; sent?: Record<string, string | null | Sent>; status?: Record<string, string>; tz?: string; dayStart?: string } = {}): DueSource {
	return {
		accounts: () => [{ id: 'me', timeZone: o.tz ?? 'UTC', dayStart: o.dayStart ?? '00:00', ranges: [{ name: 'Evening', start: '18:00', end: '23:00' }] }],
		habits: () => o.habits ?? [habit()],
		sent: (h, d) => {
			if (!(`${h}@${d}` in (o.sent ?? {}))) return null;
			const v = o.sent![`${h}@${d}`];
			return typeof v === 'object' && v ? v : { againAt: v };
		},
		status: (h, d) => o.status?.[`${h}@${d}`] ?? null
	};
}
const at = (iso: string) => new Date(iso);
const window = (to: string, min = 120) => [new Date(at(to).getTime() - min * 60_000), at(to)] as const;
const keys = (src: DueSource, to: string, min?: number) => dueBetween(src, ...window(to, min)).map((d) => d.key);

describe('which reminders are due', () => {
	it('one whose time falls in the window, with its words and buttons', () => {
		const [d] = dueBetween(source(), ...window('2026-11-22T07:00:00Z'));
		expect(d).toMatchObject({ accountId: 'me', date: '2026-11-22', again: false, key: 'run@2026-11-22' });
		expect(d.msg).toEqual({ title: 'Run', body: '07:00 the park', url: '/', tag: 'habit-run', actions: [{ action: 'done', title: 'Done' }, { action: 'snooze', title: 'Snooze 30 min' }] });
	});
	it('up to two hours late, not before its time and not later', () => {
		expect(keys(source(), '2026-11-22T06:59:00Z')).toEqual([]);
		expect(keys(source(), '2026-11-22T08:59:00Z')).toEqual(['run@2026-11-22']);
		expect(keys(source(), '2026-11-22T09:01:00Z')).toEqual([]);
	});
	it('once a day: not again once it was sent', () => {
		expect(keys(source({ sent: { 'run@2026-11-22': null } }), '2026-11-22T07:30:00Z')).toEqual([]);
	});
	it('again once, at the new time, when its time was moved later than when it went out', () => {
		const sentAt = '2026-11-22T06:56:03.120Z';
		const moved = source({ sent: { 'run@2026-11-22': { againAt: null, sentAt } } });
		const [d] = dueBetween(moved, ...window('2026-11-22T07:00:00Z'));
		expect(d).toMatchObject({ date: '2026-11-22', again: false, key: 'run@2026-11-22@07:00', prev: { againAt: null, sentAt } });
		expect(keys(moved, '2026-11-22T06:59:00Z')).toEqual([]);
	});
	it('not again when its time was moved earlier, when it went out late, or in a row from before the send time was kept', () => {
		expect(keys(source({ habits: [habit({ cue: { time: '06:30' } })], sent: { 'run@2026-11-22': { againAt: null, sentAt: '2026-11-22T06:56:03Z' } } }), '2026-11-22T07:00:00Z')).toEqual([]);
		expect(keys(source({ sent: { 'run@2026-11-22': { againAt: null, sentAt: '2026-11-22T08:30:00Z' } } }), '2026-11-22T08:31:00Z')).toEqual([]);
		expect(keys(source({ sent: { 'run@2026-11-22': { againAt: null, sentAt: null } } }), '2026-11-22T07:30:00Z')).toEqual([]);
	});
	it('a reminder sent in its own minute counts, whatever the seconds of the next check', () => {
		const onTime = source({ sent: { 'run@2026-11-22': { againAt: null, sentAt: '2026-11-22T07:00:03.200Z' } } });
		expect(keys(onTime, '2026-11-22T07:01:03.900Z')).toEqual([]);
		expect(keys(onTime, '2026-11-22T07:00:59.999Z')).toEqual([]);
	});
	it('not on a day already done or skipped', () => {
		expect(keys(source({ status: { 'run@2026-11-22': 'done' } }), '2026-11-22T07:30:00Z')).toEqual([]);
		expect(keys(source({ status: { 'run@2026-11-22': 'due' } }), '2026-11-22T07:30:00Z')).toEqual(['run@2026-11-22']);
	});
	it('a late-evening reminder belongs to its own day, not to the next one after midnight', () => {
		const late = source({ habits: [habit({ cue: { time: '23:30' } })], sent: { 'run@2026-11-22': null } });
		expect(keys(late, '2026-11-23T00:10:00Z')).toEqual([]);
		expect(keys(source({ habits: [habit({ cue: { time: '23:30' } })] }), '2026-11-23T00:10:00Z')).toEqual(['run@2026-11-22']);
	});
	it('the day it belongs to follows the day start', () => {
		const night = source({ habits: [habit({ cue: { time: '01:00' } })], dayStart: '04:00' });
		expect(keys(night, '2026-11-23T01:00:00Z')).toEqual(['run@2026-11-22']);
	});
	it('in the account’s time zone', () => {
		expect(keys(source({ tz: 'Europe/Berlin' }), '2026-11-22T06:00:00Z')).toEqual(['run@2026-11-22']);
		expect(keys(source({ tz: 'Europe/Berlin' }), '2026-11-22T07:00:00Z')).toEqual(['run@2026-11-22']);
		expect(keys(source({ tz: 'Europe/Berlin' }), '2026-11-22T05:59:00Z')).toEqual([]);
	});
	it('its own time first, then the cue’s, then when its part of the day starts', () => {
		expect(keys(source({ habits: [habit({ reminder: { time: '17:45', text: '', minimum: true, snooze: true } })] }), '2026-11-22T17:45:00Z')).toEqual(['run@2026-11-22']);
		expect(keys(source({ habits: [habit({ cue: { range: 'Evening' } })] }), '2026-11-22T18:00:00Z')).toEqual(['run@2026-11-22']);
		expect(keys(source({ habits: [habit({ cue: null })] }), '2026-11-22T07:00:00Z')).toEqual([]);
	});
	it('only for habits to build, with a schedule', () => {
		expect(keys(source({ habits: [habit({ direction: 'break' })] }), '2026-11-22T07:00:00Z')).toEqual([]);
		expect(keys(source({ habits: [habit({ scheduled: false })] }), '2026-11-22T07:00:00Z')).toEqual([]);
	});
	it('a snoozed one comes back once its time comes, once per snooze', () => {
		const snoozed = source({ sent: { 'run@2026-11-22': '07:30' } });
		expect(keys(snoozed, '2026-11-22T07:29:00Z')).toEqual([]);
		const [d] = dueBetween(snoozed, ...window('2026-11-22T07:31:00Z'));
		expect(d).toMatchObject({ again: true, date: '2026-11-22', key: 'run@2026-11-22+07:30', prev: { againAt: '07:30' } });
		expect(keys(source({ sent: { 'run@2026-11-22': '07:30' }, status: { 'run@2026-11-22': 'done' } }), '2026-11-22T07:31:00Z')).toEqual([]);
	});
	it('an empty or backwards window has nothing in it', () => {
		expect(dueBetween(source(), at('2026-11-22T07:00:00Z'), at('2026-11-22T07:00:00Z'))).toEqual([]);
		expect(dueBetween(source(), at('2026-11-22T08:00:00Z'), at('2026-11-22T07:00:00Z'))).toEqual([]);
	});
});
