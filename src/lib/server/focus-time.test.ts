// Focus time (focus-time.ts and Today's focusKeep, focusDrop, focusGive and focusUngive), against a real (in-memory)
// database: a stretch is kept once on the day it ended, given whole to a habit's time field or not at all, given back by
// its Undo, deleted and kept again under its own id, and carried by an export.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor } from './core/actor';
import { exportJson, importReplace } from './core/export';
import { dayOf, dropFocus, focusByDay, focusDays, focusLine, focusMinutes, keepFocus, readStretch, timedOn } from './focus-time';
import { focusTotal } from './focus-log';
import { addMinutes } from './progress';
import { patchSettings } from './settings-patch';
import { actions } from '../../routes/(app)/+page.server';

let me: string;
let other: string;
let today: string;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('focus-time', 'correct horse battery');
	other = await createAccount('focus-time-2', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	saveSettings(other, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

/** A daily habit of one Task with a time field (a target of `target` min, or none), or with a count field instead. */
function habit(name: string, o: { target?: number; count?: boolean } = {}) {
	const field = randomUUID();
	const taskId = saveTask(
		me,
		null,
		taskForm.parse({
			name: `${name} task`,
			restTimerEnabled: false,
			restTimerSeconds: 90,
			tags: [],
			metrics: [{ id: field, name: o.count ? 'Pages' : 'Time', type: o.count ? 'number' : 'duration', unit: o.count ? '' : 'min', repeats: false, several: false, choices: [], scores: {} }],
			parts: []
		})
	)!;
	const v = randomUUID();
	const start = addDays(today, -3);
	const habitId = saveHabit(
		me,
		null,
		habitForm.parse({
			name,
			direction: 'build',
			startDate: start,
			variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: o.target ? { [field]: o.target } : {} }] }],
			schedule: { kind: 'interval', every: 1, start, variantId: v }
		}),
		today
	)!;
	const occ = loadToday(me, today).build.find((b) => b.habitId === habitId)!.occurrence!.id;
	return { habitId, occ, status: () => db.select({ s: occurrence.status }).from(occurrence).where(eq(occurrence.id, occ)).get()!.s };
}

/** Post a form to one of Today's actions, as the app's pages do. */
async function post(name: keyof typeof actions, fields: Record<string, string | number>, account = me) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, String(v));
	const event = {
		request: new Request('http://localhost/?/' + name, { method: 'POST', body }),
		locals: { account: { id: account } },
		cookies: { get: () => undefined },
		params: {},
		url: new URL('http://localhost/')
	};
	return (await (actions[name] as (e: unknown) => unknown)(event)) as Record<string, any>;
}

const noon = (d: string) => Date.parse(`${d}T12:00:00Z`);
const stretch = (minutes: number, end = noon(today), why = 'stop') => ({ id: randomUUID(), end, minutes, why });

describe('keeping focus time', () => {
	it('reads a stretch, or says what is wrong with it', () => {
		const s = stretch(25);
		expect(readStretch({ ...s, end: String(s.end), minutes: '25' })).toEqual({ ...s, why: 'stop' });
		expect(readStretch({ ...s, id: 'x', end: String(s.end), minutes: '25' })).toBe('That focus time has no id.');
		expect(readStretch({ ...s, end: String(s.end), minutes: '0' })).toMatch(/^Minutes/);
		expect(readStretch({ ...s, end: String(s.end), minutes: '2.5' })).toMatch(/^Minutes/);
		expect(readStretch({ ...s, end: String(Date.now() + 3 * 86_400_000), minutes: '25' })).toMatch(/can’t be read/);
		expect(readStretch({ ...s, end: String(s.end), minutes: '25', why: 'nap' })).toMatch(/can’t be read/);
	});

	it('keeps it once, on the day it ended in the user’s time zone and day start', () => {
		const s = { ...stretch(25), why: 'round' as const };
		expect(keepFocus(me, s)).toMatchObject({ fresh: true, line: { date: today, minutes: 25, why: 'round' } });
		expect(keepFocus(me, s)).toMatchObject({ fresh: false });
		expect(focusByDay(me, [today]).get(today)!.filter((l) => l.id === s.id)).toHaveLength(1);
		// Before a day start of 04:00 it is still yesterday.
		saveSettings(me, { timeZone: 'UTC', dayStart: '04:00' });
		expect(dayOf(me, Date.parse(`${today}T03:00:00Z`))).toBe(addDays(today, -1));
		saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
		expect(dayOf(me, Date.parse(`${today}T03:00:00Z`))).toBe(today);
		dropFocus(me, s.id);
	});

	it('is not another account’s to keep, see or delete', () => {
		const s = { ...stretch(10), why: 'stop' as const };
		keepFocus(me, s);
		expect(keepFocus(other, s)).toBeNull();
		expect(focusLine(other, s.id)).toBeNull();
		expect(dropFocus(other, s.id)).toBeNull();
		expect(focusLine(me, s.id)).not.toBeNull();
		dropFocus(me, s.id);
	});

	it('is posted by the timer, and refused when it can’t be read', async () => {
		const s = stretch(12, noon(today), 'break');
		expect(await post('focusKeep', s)).toMatchObject({ kept: { id: s.id, date: today, minutes: 12, why: 'break' } });
		expect(await post('focusKeep', s)).toMatchObject({ kept: { id: s.id } });
		expect(focusMinutes(me, today)).toBe(12);
		expect(await post('focusKeep', { ...s, minutes: 0 })).toMatchObject({ status: 400 });
		// Deleted, then its Undo keeps it again under its own id.
		expect(await post('focusDrop', { id: s.id })).toMatchObject({ dropped: { id: s.id, minutes: 12 } });
		expect(await post('focusDrop', { id: s.id })).toEqual({ dropped: null });
		expect(await post('focusKeep', s)).toMatchObject({ kept: { id: s.id } });
		expect(focusDays(me, addDays(today, -1), today).get(today)!.map((l) => l.id)).toContain(s.id);
		dropFocus(me, s.id);
	});
});

describe('giving focus time to a habit', () => {
	it('moves the stretch whole into the log’s time field, finishing it at its target, once', async () => {
		const h = habit('Reading', { target: 20 });
		const s = stretch(25);
		keepFocus(me, { ...s, why: 'stop' });
		const op = randomUUID();
		const r = await post('focusGive', { op, line: s.id, occurrence: h.occ });
		expect(r).toMatchObject({ gave: { line: { id: s.id, minutes: 25 }, habit: 'Reading', minutes: 25, value: 25, done: true } });
		expect(focusLine(me, s.id)).toBeNull();
		expect(h.status()).toBe('done');
		// The outbox sending it again gets the same answer; nothing moves twice.
		expect(await post('focusGive', { op, line: s.id, occurrence: h.occ })).toMatchObject({ gave: { value: 25 } });
		// Given already, under another tap: it is gone.
		expect(await post('focusGive', { op: randomUUID(), line: s.id, occurrence: h.occ })).toMatchObject({ status: 400, data: { error: expect.stringMatching(/gone/) } });

		// Undo: focus time again under its own id, and the minutes off the log, which reopens.
		const back = randomUUID();
		expect(await post('focusUngive', { op: back, occurrence: h.occ, ...s })).toMatchObject({ ungave: { line: { id: s.id, minutes: 25 }, minutes: -25, value: 0, done: false } });
		expect(focusLine(me, s.id)).toMatchObject({ minutes: 25, date: today });
		expect(h.status()).toBe('due');
		// Sent twice, under another op: it is back already, and nothing more comes off.
		expect(await post('focusUngive', { op: randomUUID(), occurrence: h.occ, ...s })).toMatchObject({ ungave: { minutes: 0 } });
		expect(timedOn(me, today, today).find((t) => t.habitId === h.habitId)).toMatchObject({ value: 0 });
		dropFocus(me, s.id);
	});

	it('does nothing when the habit has no time field: the stretch stays', async () => {
		const h = habit('Pages', { count: true });
		const s = stretch(15);
		keepFocus(me, { ...s, why: 'stop' });
		expect(await post('focusGive', { op: randomUUID(), line: s.id, occurrence: h.occ })).toMatchObject({ status: 400, data: { error: 'Pages has no time field to add minutes to.' } });
		expect(focusLine(me, s.id)).not.toBeNull();
		dropFocus(me, s.id);
	});

	it('offers the day’s habits whose log has a time field', () => {
		const h = habit('Writing');
		const names = timedOn(me, today, today).map((t) => t.name);
		expect(names).toContain('Writing');
		expect(names).not.toContain('Pages');
		expect(timedOn(me, today, today).find((t) => t.habitId === h.habitId)).toMatchObject({ occurrence: h.occ, date: today, target: null });
	});

	it('is another account’s habit: not found', async () => {
		const h = habit('Mine', { target: 10 });
		const s = stretch(5);
		keepFocus(other, { ...s, why: 'stop' });
		await expect(post('focusGive', { op: randomUUID(), line: s.id, occurrence: h.occ }, other)).rejects.toMatchObject({ status: 404 });
		expect(focusLine(other, s.id)).not.toBeNull();
	});
});

describe('a round on a habit’s log', () => {
	const min = 60_000;
	const value = (h: { habitId: string }, date = today) => timedOn(me, date, today).find((t) => t.habitId === h.habitId)?.value;
	const round = (h: { occ: string }, minutes: number, more: Record<string, string | number> = {}) => ({ occurrence: h.occ, minutes, op: randomUUID(), from: Date.now() - minutes * min, why: 'round', ...more });
	/** The habit's log of yesterday, as a timer picked then still holds it. */
	function yesterdays(h: { habitId: string }) {
		const y = addDays(today, -1);
		loadToday(me, y, today);
		return db.select({ id: occurrence.id }).from(occurrence).where(and(eq(occurrence.habitId, h.habitId), eq(occurrence.date, y))).get()!.id;
	}

	it('goes to the log of the day it began on, whatever day the timer was picked on', async () => {
		const h = habit('Spanish', { target: 25 });
		const old = yesterdays(h);
		const r = await post('focus', { ...round(h, 10), occurrence: old });
		expect(r).toMatchObject({ focus: { occurrence: h.occ, habitId: h.habitId, date: today, value: 10, target: 25 } });
		expect(r.focus.day).toBeUndefined();
		// Begun before the day changed: the day before's, and the answer says so.
		const before = noon(addDays(today, -1));
		expect(await post('focus', { ...round(h, 5), occurrence: old, from: before })).toMatchObject({ focus: { occurrence: old, day: addDays(today, -1), value: 5 } });
		expect(value(h)).toBe(10);
		// An older page says no `from`: the log it names.
		expect(await post('focus', { occurrence: old, minutes: 5, op: randomUUID() })).toMatchObject({ focus: { occurrence: old, value: 10 } });
	});

	it('is kept as focus time when the habit has no log that day', async () => {
		const h = habit('Rarely', { target: 25 });
		const old = yesterdays(h);
		db.update(occurrence).set({ status: 'skipped' }).where(eq(occurrence.id, h.occ)).run();
		const f = { ...round(h, 12), occurrence: old };
		const r = await post('focus', f);
		expect(r).toMatchObject({ kept: { id: f.op, date: today, minutes: 12 } });
		expect(focusLine(me, f.op)).toMatchObject({ minutes: 12 });
		dropFocus(me, f.op);
	});

	it('comes off once, however many tabs press its Undo', async () => {
		const h = habit('Physics');
		await post('focus', round(h, 3));
		const f = round(h, 25);
		await post('focus', f);
		const undo = { occurrence: h.occ, minutes: -25, undo: f.op };
		expect(await post('focus', undo)).toMatchObject({ focus: { value: 3 } });
		expect(await post('focus', undo)).toMatchObject({ focus: { again: true } });
		expect(value(h)).toBe(3);
	});

	it('counts as the device that ran it says, though another one logged it whole meanwhile', async () => {
		const h = habit('Chemistry');
		const f = round(h, 25);
		await post('focus', { ...f, guess: 1 });
		expect(value(h)).toBe(25);
		// Stopped after 5 minutes with no connection, sent now; and sent again.
		expect(await post('focus', { ...f, minutes: 5, why: 'stop' })).toMatchObject({ focus: { value: 5, minutes: 5 } });
		await post('focus', { ...f, minutes: 5, why: 'stop' });
		expect(value(h)).toBe(5);
		// The other way round: the guess comes after the word of the device that ran it.
		const g = round(h, 7);
		await post('focus', g);
		expect(await post('focus', { ...g, minutes: 25, guess: 1 })).toMatchObject({ focus: { minutes: 7, again: true } });
		expect(value(h)).toBe(12);
	});

	it('undone from the device that guessed it, takes off what stands of it now, not the guess', async () => {
		const h = habit('Physics');
		await post('focus', round(h, 6));
		const f = round(h, 25);
		await post('focus', { ...f, guess: 1 });
		await post('focus', { ...f, minutes: 5, why: 'stop' });
		expect(value(h)).toBe(11);
		await post('focus', { occurrence: h.occ, minutes: -25, undo: f.op });
		expect(value(h)).toBe(6);
	});

	it('thrown away with no connection, it takes back what another device logged, and its Undo counts again', async () => {
		const h = habit('CS');
		await post('focus', round(h, 4));
		const f = round(h, 25);
		await post('focus', { ...f, guess: 1 });
		await post('focus', { ...f, minutes: 0 });
		expect(value(h)).toBe(4);
		// Undo of Throw away put it back on the clock, and it was stopped at 9.
		await post('focus', { ...f, minutes: 9 });
		expect(value(h)).toBe(13);
		// Before any guess: the guess finds it settled.
		const g = round(h, 25);
		await post('focus', { ...g, minutes: 0 });
		expect(await post('focus', { ...g, guess: 1 })).toMatchObject({ kept: null, again: true });
		expect(value(h)).toBe(13);
	});

	it('of focus time cut short takes the place of the whole one another device kept', async () => {
		const s = stretch(25, noon(today), 'round');
		await post('focusKeep', s);
		await post('focusKeep', { ...s, minutes: 5, why: 'stop' });
		expect(focusLine(me, s.id)).toMatchObject({ minutes: 5, why: 'stop' });
		await post('focusKeep', s);
		expect(focusLine(me, s.id)).toMatchObject({ minutes: 5 });
		dropFocus(me, s.id);
	});
});

describe('an export', () => {
	it('carries focus time, and an import puts it back', () => {
		const s = { ...stretch(30, noon(addDays(today, -1))), why: 'round' as const };
		keepFocus(me, s);
		const file = exportJson(appActor(me));
		expect(file.tables.focusTime).toEqual(expect.arrayContaining([expect.objectContaining({ id: s.id, minutes: 30, date: addDays(today, -1) })]));
		dropFocus(me, s.id);
		importReplace(appActor(me), JSON.parse(JSON.stringify(file)));
		expect(focusLine(me, s.id)).toMatchObject({ minutes: 30, why: 'round', date: addDays(today, -1) });
	});
});

describe('all the timer counted on a day', () => {
	const round = (occurrence: string, minutes: number, o: object = {}) => post('focus', { op: randomUUID(), occurrence, minutes, from: Date.now() - minutes * 60_000, why: 'round', ...o });

	it('adds up every habit’s rounds and focus time, and nothing typed into a log', async () => {
		const [start, before, theirs] = [focusTotal(me, today), focusTotal(me, addDays(today, -1)), focusTotal(other, today)];
		const [a, b] = [habit('Algebra'), habit('Biology')];
		const op = randomUUID();
		await round(a.occ, 25, { op });
		await round(b.occ, 40);
		const s = { ...stretch(15), why: 'stop' as const };
		keepFocus(me, s);
		expect(focusTotal(me, today) - start).toBe(80);
		// Sent twice, it counts once.
		await round(a.occ, 25, { op });
		// Minutes put into the log by hand are the log's, not the timer's.
		addMinutes(b.occ, 30, today);
		expect(focusTotal(me, today) - start).toBe(80);
		// Without a habit nothing is to be seen of.
		expect(focusTotal(me, today, new Set([b.habitId])) - start).toBe(40);
		expect(focusTotal(me, addDays(today, -1))).toBe(before);
		expect(focusTotal(other, today)).toBe(theirs);

		// Undo takes a round off, once.
		await post('focus', { occurrence: a.occ, minutes: -25, undo: op });
		await post('focus', { occurrence: a.occ, minutes: -25, undo: op });
		expect(focusTotal(me, today) - start).toBe(55);

		// Given to a habit it is still counted, and so it is once that is undone, or deleted after.
		await post('focusGive', { op: randomUUID(), line: s.id, occurrence: a.occ });
		expect(focusTotal(me, today) - start).toBe(55);
		await post('focusUngive', { occurrence: a.occ, ...s });
		expect(focusTotal(me, today) - start).toBe(55);
		dropFocus(me, s.id);
		expect(focusTotal(me, today) - start).toBe(40);
	});

	it('takes the minutes of the device that ran a round in place of the guessed ones', async () => {
		const start = focusTotal(me, today);
		const h = habit('Chemistry');
		const op = randomUUID();
		await round(h.occ, 25, { op, guess: '1' });
		expect(focusTotal(me, today) - start).toBe(25);
		await round(h.occ, 10, { op });
		expect(focusTotal(me, today) - start).toBe(10);
	});

	it('has a goal, a time within a day, or none', () => {
		const set = (focusGoal: unknown, was: unknown) => patchSettings(me, { set: { focusGoal }, was: { focusGoal: was } });
		expect(set(240, null)).toMatchObject({ now: { focusGoal: 240 } });
		expect(set(1500, 240)).toEqual({ error: 'A day has 24 hours.' });
		expect(set(120, null)).toEqual({ moved: ['focusGoal'] });
		expect(set(null, 240)).toMatchObject({ was: { focusGoal: 240 }, now: { focusGoal: null } });
	});
});
