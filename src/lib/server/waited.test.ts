// A tap that waited on a phone without a connection and arrives hours later, against a real (in-memory) database and
// the pages' own actions: what was said last stands, not what arrived last, and it counts from when it was tapped.
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { event, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, settleAll } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { getDayNote } from './journal';
import { contentOf } from './stale';
import { habitForm, taskForm } from '#lib/forms.ts';
import { revOf } from '#lib/logrev.ts';
import { occurrenceIdOf } from './ids';
import { madeAt, waitedSince } from '#lib/waited.ts';
import { actions as todayActions } from '../../routes/(app)/+page.server';
import { actions as logActions } from '../../routes/(app)/log/[id]/+page.server';
import { actions as journalActions } from '../../routes/(app)/journal/+page.server';

const DAY = '2026-12-03';
/** A time of the day the tests are on. */
const at = (time: string, day = DAY) => new Date(`${day}T${time}:00Z`);
const clock = (time: string, day = DAY) => vi.setSystemTime(at(time, day));

let me: string;
const rowOn = (habitId: string, date = DAY) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;
const said = (habitId: string) => db.select({ type: event.type, at: event.at }).from(event).where(eq(event.habitId, habitId)).orderBy(asc(event.seq)).all().map((e) => `${e.type} ${e.at.toISOString().slice(11, 16)}`);

type Answer = { status?: number; data?: { error?: string; stale?: unknown } } | undefined;
/** Send a page's action. `tapped`: when it was tapped, for one that waited until now. */
async function post(actions: object, name: string, fields: Record<string, string>, tapped?: Date, id = ''): Promise<Answer> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const locals = { account: { id: me }, madeAt: madeAt(tapped ? waitedSince(tapped.getTime()) : null) };
	try {
		return await (actions as Record<string, (e: unknown) => Promise<Answer>>)[name]({ request: new Request('http://x/', { method: 'POST', body }), locals, params: { id }, cookies: { get: () => undefined } });
	} catch (e) {
		// Sent on to another page: it was saved.
		if ((e as { status?: number }).status === 303) return undefined;
		throw e;
	}
}
const tap = (name: string, habitId: string, tapped?: Date, extra: Record<string, string> = {}) => post(todayActions, name, { occurrence: rowOn(habitId).id, ...extra }, tapped);
const REFUSED = { status: 409, data: { error: 'Changed on another device after you did this.', stale: true } };

/** A habit due every day, with these Slots, and its day today. */
function daily(name: string, extra: Record<string, unknown> = {}, slots: unknown[] = []): string {
	const v = randomUUID();
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: DAY, variants: [{ id: v, name: 'Main', slots }], schedule: { kind: 'interval', every: 1, start: DAY, variantId: v }, ...extra }), DAY)!;
	loadToday(me, DAY);
	return id;
}
const inside = (name: string, parentId: string) => {
	const v = randomUUID();
	return daily(name, { variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'follow', variantId: v, on: null }, parentId });
};
/** A Task with one count, and a Slot for it. */
function pages(name: string, target: number) {
	const m = randomUUID();
	const taskId = saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Pages', type: 'count', repeats: false }], parts: [] }))!;
	return { taskId, m, slot: { id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: target } } };
}

beforeAll(async () => {
	vi.useFakeTimers({ toFake: ['Date'] });
	clock('06:00');
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('waited', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00', dayNote: true });
});
afterAll(() => void vi.useRealTimers());

describe('a Done tapped at 08:00 that arrives at 18:00', () => {
	it('is refused after a Skip at 12:00, and goes over it with Keep mine', async () => {
		const h = daily('Read');
		clock('12:00');
		await tap('skip', h);
		clock('18:00');
		expect(await tap('done', h, at('08:00'))).toMatchObject(REFUSED);
		expect(rowOn(h).status).toBe('skipped');
		// Keep mine sends it as made now.
		await tap('done', h, at('18:00'));
		expect(rowOn(h).status).toBe('done');
	});
	it.each(['quick', 'same', 'skip'])('so is a %s', async (name) => {
		const h = daily(`Read on ${name}`, {}, [pages(`Pages on ${name}`, 5).slot]);
		clock('12:00');
		await tap(name === 'skip' ? 'quick' : 'skip', h);
		const before = [rowOn(h), said(h)];
		clock('18:00');
		expect(await tap(name, h, at('08:00'))).toMatchObject(REFUSED);
		expect([rowOn(h), said(h)]).toEqual(before);
	});
	it('counts at 08:00 where nothing was said since', async () => {
		const h = daily('Walk');
		clock('07:00');
		await tap('skip', h);
		await tap('undo', h);
		clock('18:00');
		await tap('done', h, at('08:00'));
		expect(rowOn(h)).toMatchObject({ status: 'done', finishedAt: at('08:00') });
		expect(said(h).at(-1)).toBe('occurrence.done 08:00');
	});
	it('logs its own time of several, whatever was logged at another since', async () => {
		const [a, b] = [pages('Tablets', 2).slot, pages('Tablets again', 1).slot];
		const h = daily('Tablets', { cue: { time: '08:00' } }, [a, { ...b, time: '17:00' }]);
		clock('17:00');
		await tap('quick', h, undefined, { at: '17:00' });
		expect(rowOn(h).status).toBe('due');
		clock('18:00');
		await tap('quick', h, at('08:00'), { at: '08:00' });
		expect(rowOn(h).status).toBe('done');
		// Sent again, it changes nothing.
		expect(await tap('quick', h, at('08:00'), { at: '08:00' })).toBeUndefined();
	});
	it('is refused at one time of several when the day was skipped since', async () => {
		const [a, b] = [pages('Drops', 2).slot, pages('Drops again', 1).slot];
		const h = daily('Drops', { cue: { time: '08:00' } }, [a, { ...b, time: '17:00' }]);
		clock('12:00');
		await tap('skip', h);
		clock('18:00');
		expect(await tap('quick', h, at('08:00'), { at: '08:00' })).toMatchObject(REFUSED);
		expect(rowOn(h).status).toBe('skipped');
	});
	it('changes nothing where the day was done since', async () => {
		const h = daily('Stretch', { levels: { enabled: true, minimum: '', target: '', stretch: '' } });
		clock('12:00');
		await tap('done', h, undefined, { level: 'minimum' });
		const before = [rowOn(h), said(h)];
		clock('18:00');
		expect(await tap('done', h, at('08:00'))).toBeUndefined();
		expect([rowOn(h), said(h)]).toEqual(before);
	});
	it('is refused where the day was done and opened again since', async () => {
		const h = daily('Floss');
		clock('12:00');
		await tap('done', h);
		await tap('undo', h);
		clock('18:00');
		expect(await tap('done', h, at('08:00'))).toMatchObject(REFUSED);
		expect(rowOn(h).status).toBe('due');
	});
	it('counts for its day the next morning, though the day was missed at midnight', async () => {
		const h = daily('Write');
		clock('07:00', '2026-12-04');
		settleAll(me, '2026-12-04');
		expect(rowOn(h).status).toBe('missed');
		await tap('done', h, at('21:00'));
		expect(rowOn(h)).toMatchObject({ status: 'done', finishedAt: at('21:00') });
		clock('18:00');
	});
});

describe('taps of one phone, and of two', () => {
	it('of one: each goes after the one before, whenever they arrive', async () => {
		const h = daily('Tidy');
		clock('18:00');
		await tap('done', h, at('08:00'));
		expect(await tap('skip', h, at('08:05'))).not.toMatchObject({ status: 409 });
		expect(rowOn(h).status).toBe('skipped');
	});
	it('of two: the later tap stands, whichever arrives first', async () => {
		const [a, b] = [daily('Water plants'), daily('Post')];
		clock('18:00');
		await tap('done', a, at('08:00'));
		await tap('skip', b, at('09:00'));
		clock('19:00');
		expect(await tap('skip', a, at('09:00'))).not.toMatchObject({ status: 409 });
		expect(await tap('done', b, at('08:00'))).toMatchObject(REFUSED);
		expect([rowOn(a).status, rowOn(b).status]).toEqual(['skipped', 'skipped']);
	});
	it('a number put at a total goes over nothing said since, unless it says the same', async () => {
		const p = pages('Novel', 5);
		const h = daily('Read a novel', {}, [p.slot]);
		clock('12:00');
		await tap('amount', h, undefined, { value: '3' });
		clock('18:00');
		expect(await tap('amount', h, at('08:00'), { value: '4' })).toMatchObject(REFUSED);
		expect(await tap('amount', h, at('08:00'), { value: '3' })).toBeUndefined();
		await tap('amount', h, at('13:00'), { value: '4' });
		expect(said(h).filter((e) => e.startsWith('value.logged'))).toEqual(['value.logged 12:00', 'value.logged 13:00']);
	});
	it('a +1 always counts', async () => {
		const p = pages('Book', 5);
		const h = daily('Novel', {}, [p.slot]);
		clock('12:00');
		await tap('plus', h);
		await tap('plus', h, undefined, { by: '-1' });
		clock('18:00');
		for (let i = 0; i < 5; i++) await tap('plus', h, at('08:00'), { op: randomUUID() });
		expect(contentOf(rowOn(h)).entries.map((e) => e.values[p.m])).toEqual([5]);
		expect(rowOn(h)).toMatchObject({ status: 'done', finishedAt: at('08:00') });
	});
});

it('a routine is refused whole when a habit inside it was opened again since: nothing of it is marked', async () => {
	clock('06:00');
	const r = daily('Morning');
	const [teeth, bed] = [inside('Teeth', r), inside('Make the bed', r)];
	clock('12:00');
	await tap('done', bed);
	await tap('undo', bed);
	clock('18:00');
	expect(await tap('done', r, at('08:00'))).toMatchObject(REFUSED);
	expect([r, teeth, bed].map((h) => rowOn(h).status)).toEqual(['due', 'due', 'due']);
	await tap('done', r, at('12:30'));
	expect([r, teeth, bed].map((h) => rowOn(h).status)).toEqual(['done', 'done', 'done']);
	expect(rowOn(teeth).finishedAt).toEqual(at('12:30'));
});

it('a day with no log yet: its Done is refused when the day was said and cleared since, and leaves no empty log', async () => {
	clock('06:00');
	const v = randomUUID();
	const h = saveHabit(me, null, habitForm.parse({ name: 'Sauna', direction: 'build', startDate: DAY, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'weekly', days: { 1: v } } }), DAY)!;
	clock('12:00');
	await post(todayActions, 'open', { habit: h, date: DAY, done: '1' });
	await post(todayActions, 'undo', { occurrence: rowOn(h).id });
	expect(rowOn(h)).toBeUndefined();
	clock('18:00');
	expect(await post(todayActions, 'open', { habit: h, date: DAY, done: '1' }, at('08:00'))).toMatchObject(REFUSED);
	expect(rowOn(h)).toBeUndefined();
	await post(todayActions, 'open', { habit: h, date: DAY, done: '1' }, at('13:00'));
	expect(rowOn(h)).toMatchObject({ status: 'done', finishedAt: at('13:00') });
});

describe('the log screen', () => {
	it('a Finish is refused when the day was skipped since, though the log is as it was', async () => {
		clock('06:00');
		const p = pages('Chapter', 10);
		const h = daily('Study', {}, [p.slot]);
		const body = JSON.stringify({ finish: true, stay: false, notes: '', level: 'target', bases: [revOf(contentOf(rowOn(h)))], entries: [{ taskId: p.taskId, path: p.slot.id, values: { [p.m]: 12 } }] });
		clock('12:00');
		await tap('skip', h);
		clock('18:00');
		expect(await post(logActions, 'save', { payload: body }, at('08:00'), rowOn(h).id)).toMatchObject(REFUSED);
		expect([rowOn(h).status, contentOf(rowOn(h)).entries]).toEqual(['skipped', []]);
		await post(logActions, 'save', { payload: body }, at('12:30'), rowOn(h).id);
		expect(rowOn(h)).toMatchObject({ status: 'done', finishedAt: at('12:30') });
	});
	it('a swap is refused when that Slot was swapped since, not when another was', async () => {
		clock('06:00');
		const [a, b, c, e] = ['Squat', 'Bench', 'Lunge', 'Row'].map((n) => pages(n, 10));
		const h = daily('Gym', {}, [a.slot, b.slot]);
		const id = rowOn(h).id;
		const swap = (slot: string, task: string, tapped?: Date) => post(logActions, 'swap', { slot, task }, tapped, id);
		clock('12:00');
		await swap(a.slot.id, c.taskId);
		clock('18:00');
		expect(await swap(a.slot.id, e.taskId, at('08:00'))).toMatchObject(REFUSED);
		expect(await swap(a.slot.id, c.taskId, at('08:00'))).not.toMatchObject({ status: 409 });
		expect(await swap(b.slot.id, e.taskId, at('08:00'))).not.toMatchObject({ status: 409 });
		expect(rowOn(h).picks).toEqual({ [a.slot.id]: c.taskId, [b.slot.id]: e.taskId });
	});
	it('a note is refused when the note was changed since', async () => {
		clock('06:00');
		const h = daily('Swim');
		const note = (text: string, tapped?: Date) => post(logActions, 'note', { text }, tapped, rowOn(h).id);
		clock('12:00');
		await tap('skip', h);
		await note('Pool closed');
		clock('18:00');
		expect(await note('Too tired', at('08:00'))).toMatchObject(REFUSED);
		expect(await note('Pool closed', at('08:00'))).not.toMatchObject({ status: 409 });
		expect(await note('Pool closed until Monday', at('12:30'))).not.toMatchObject({ status: 409 });
		expect(rowOn(h)).toMatchObject({ status: 'skipped', notes: 'Pool closed until Monday' });
	});
});

describe('a day this server slept through, logged on a device that went on without it', () => {
	const [NEXT, AFTER] = ['2026-12-04', '2026-12-05'];
	const sent = (name: string, habitId: string, tapped: Date | undefined, extra: Record<string, string> = {}, date = NEXT) => post(todayActions, name, { occurrence: occurrenceIdOf(habitId, date), ...extra }, tapped);
	afterAll(() => clock('18:00'));

	it('takes the first tap of a day never opened here, on that day and the day after', async () => {
		clock('06:00');
		const [a, b] = [daily('Vitamins'), daily('Stairs')];
		clock('18:00', NEXT);
		expect(rowOn(a, NEXT)).toBeUndefined();
		await sent('done', a, at('08:00', NEXT));
		expect(rowOn(a, NEXT)).toMatchObject({ status: 'done', finishedAt: at('08:00', NEXT) });
		clock('09:00', AFTER);
		await sent('skip', b, at('21:00', NEXT));
		expect(rowOn(b, NEXT)).toMatchObject({ status: 'skipped' });
		// The day before it had its Done to give and got none: judged as opening the app would have.
		expect(rowOn(b).status).toBe('missed');
	});

	it('counts a log for the day it was made on, also with past days off', async () => {
		saveSettings(me, { pastDays: 0 });
		clock('06:00');
		const p = pages('Essay', 10);
		const [h, late] = [daily('Write an essay', {}, [p.slot]), daily('Late')];
		clock('09:00', AFTER);
		const body = JSON.stringify({ finish: true, stay: false, notes: 'On the train', level: 'target', bases: [revOf({ entries: [], notes: '', level: 'target' })], entries: [{ taskId: p.taskId, path: p.slot.id, values: { [p.m]: 12 } }] });
		await post(logActions, 'save', { payload: body }, at('21:00', NEXT), occurrenceIdOf(h, NEXT));
		expect(rowOn(h, NEXT)).toMatchObject({ status: 'done', notes: 'On the train', finishedAt: at('21:00', NEXT) });
		// Made on a later day, it is a past day like any other.
		await sent('done', late, at('08:00', AFTER));
		expect(rowOn(late, NEXT).status).toBe('missed');
		saveSettings(me, { pastDays: null });
	});

	it('keeps the Variant it was logged as, where the plan went on otherwise meanwhile', async () => {
		clock('06:00', AFTER);
		const [upper, lower] = [randomUUID(), randomUUID()];
		const [up, low] = [pages('Bench press', 10), pages('Squats', 10)];
		const variants = [{ id: upper, name: 'Upper', slots: [up.slot] }, { id: lower, name: 'Lower', slots: [low.slot] }];
		const h = saveHabit(me, null, habitForm.parse({ name: 'Lift', direction: 'build', startDate: AFTER, variants, schedule: { kind: 'interval', every: 1, start: AFTER, variantId: upper } }), AFTER)!;
		loadToday(me, AFTER);
		clock('18:00', AFTER);
		expect(rowOn(h, AFTER).variantId).toBe(upper);
		const body = JSON.stringify({ finish: true, stay: false, notes: '', level: 'target', variant: lower, bases: [revOf(contentOf(rowOn(h, AFTER)))], entries: [{ taskId: low.taskId, path: low.slot.id, values: { [low.m]: 12 } }] });
		await post(logActions, 'save', { payload: body }, at('12:00', AFTER), rowOn(h, AFTER).id);
		expect(rowOn(h, AFTER)).toMatchObject({ status: 'done', variantId: lower });
	});

	it('makes no log for a day still to come, nor for a habit that is gone', async () => {
		clock('06:00');
		const h = daily('Garden');
		clock('18:00');
		await expect(sent('done', h, at('08:00'))).rejects.toMatchObject({ status: 404 });
		await expect(sent('done', randomUUID(), at('08:00'), {}, DAY)).rejects.toMatchObject({ status: 404 });
		expect(rowOn(h, NEXT)).toBeUndefined();
	});
});

it('a day note is refused when it was changed since; two that waited count in the order they were written', async () => {
	const note = (text: string, tapped?: Date) => post(journalActions, 'dayNote', { date: DAY, text }, tapped);
	clock('12:00');
	await note('Slept badly');
	clock('18:00');
	expect(await note('Up early', at('08:00'))).toMatchObject(REFUSED);
	expect(getDayNote(me, DAY)).toBe('Slept badly');
	await note('Slept badly, up early', at('13:00'));
	expect(await note('Slept badly, up early. Rain.', at('14:00'))).toEqual({ saved: true });
	expect(getDayNote(me, DAY)).toBe('Slept badly, up early. Rain.');
});

it('how long it waited is counted back from the server’s clock, whatever the phone’s says', () => {
	const phone = at('09:00').getTime();
	const server = at('18:00').getTime();
	// The phone's clock is an hour behind: tapped at 08:00 by it, sent an hour later.
	expect(madeAt(waitedSince(at('08:00').getTime(), phone), server)).toBe(at('17:00').getTime());
	// A clock set back meanwhile, and nothing or nonsense sent.
	expect(madeAt(waitedSince(phone, at('08:00').getTime()), server)).toBe(server);
	expect([madeAt(null), madeAt(''), madeAt('-5'), madeAt('soon')]).toEqual([undefined, undefined, undefined, undefined]);
});
