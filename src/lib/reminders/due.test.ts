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
function source(o: { habits?: DueHabit[]; sent?: Record<string, string | null | Sent>; status?: Record<string, string>; moments?: Record<string, [string, boolean][]>; tz?: string; dayStart?: string } = {}): DueSource {
	return {
		accounts: () => [{ id: 'me', timeZone: o.tz ?? 'UTC', dayStart: o.dayStart ?? '00:00', ranges: [{ name: 'Evening', start: '18:00', end: '23:00' }] }],
		habits: () => o.habits ?? [habit()],
		sent: (h, d) => {
			if (!(`${h}@${d}` in (o.sent ?? {}))) return null;
			const v = o.sent![`${h}@${d}`];
			return typeof v === 'object' && v ? v : { againAt: v };
		},
		moments: (h, d) => o.moments?.[`${h}@${d}`]?.map(([clock, done]) => ({ clock, done })) ?? null,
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

describe('a habit done several times a day', () => {
	const pill = habit({ id: 'pill', name: 'Vitamin D', cue: { time: '08:00' }, times: ['08:00', '20:00'] });
	const day = 'pill@2026-11-22';
	it('is reminded at each of its times, and Done is about that one', () => {
		const [d] = dueBetween(source({ habits: [pill] }), ...window('2026-11-22T08:00:00Z'));
		expect(d).toMatchObject({ key: day, at: '08:00' });
		expect(d.msg).toMatchObject({ body: '08:00', actions: [{ action: 'done@08:00', title: 'Done' }, { action: 'snooze' }] });
		const later = source({ habits: [pill], sent: { [day]: { againAt: null, sentAt: '2026-11-22T08:00:03Z' } }, moments: { [day]: [['08:00', true], ['20:00', false]] } });
		expect(dueBetween(later, ...window('2026-11-22T20:00:00Z'))).toMatchObject([{ key: `${day}@20:00`, at: '20:00', msg: { body: '20:00' } }]);
	});
	it('not at a time that is logged already, or that the day does not have', () => {
		expect(keys(source({ habits: [pill], moments: { [day]: [['08:00', false], ['20:00', true]] } }), '2026-11-22T20:01:00Z')).toEqual([]);
		expect(keys(source({ habits: [pill], moments: { [day]: [['08:00', false]] } }), '2026-11-22T20:01:00Z')).toEqual([]);
	});
	it('of two times that came while the computer slept, only the later is said', () => {
		const close = habit({ id: 'pill', cue: { time: '08:00' }, times: ['08:00', '09:00'] });
		expect(dueBetween(source({ habits: [close] }), ...window('2026-11-22T09:30:00Z')).map((d) => d.at)).toEqual(['09:00']);
	});
	it('comes back after a snooze unless it was logged since', () => {
		const sent = { [day]: { againAt: '08:30', sentAt: '2026-11-22T08:00:03Z' } };
		expect(dueBetween(source({ habits: [pill], sent, moments: { [day]: [['08:00', false], ['20:00', false]] } }), ...window('2026-11-22T08:30:00Z'))).toMatchObject([{ again: true, at: '08:00' }]);
		expect(keys(source({ habits: [pill], sent, moments: { [day]: [['08:00', true], ['20:00', false]] } }), '2026-11-22T08:30:00Z')).toEqual([]);
	});
	it('with a reminder time of its own it comes once, for whatever is due then', () => {
		const own = habit({ ...pill, reminder: { time: '07:30', text: '', minimum: true, snooze: false } });
		const [d] = dueBetween(source({ habits: [own] }), ...window('2026-11-22T07:30:00Z'));
		expect(d.at).toBeUndefined();
		expect(d.msg.actions).toEqual([{ action: 'done', title: 'Done' }]);
	});
});
