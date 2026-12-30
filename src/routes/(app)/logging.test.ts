// Logging from Today without an assistant: a slip's note, changing and removing a slip with Undo, a craving resisted
// earlier, a habit logged on a day it isn't due (Done, or another Variant), and Clear the log with Undo. Against a real
// (in-memory) database, through Today's own form actions.
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { craving, entry, habit, occurrence, slip } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { addTemplate } from '#lib/server/repo/templates.ts';
import { galleryItem } from '#lib/gallery/index.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { runAction } from '#lib/server/core/actions.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

/** Post one of Today's form actions; a redirect answers with where it goes. */
async function post(name: string, fields: Record<string, string>) {
	const { actions } = await import('./+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	try {
		return (await (actions[name] as (e: unknown) => unknown)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, cookies: { get: () => undefined } })) as Record<string, unknown> | undefined;
	} catch (e) {
		if (e && typeof e === 'object' && 'location' in e) return { location: e.location };
		throw e;
	}
}

/** Today's data for a day, as the page loads it. */
async function load(day = today) {
	const { load } = await import('./+page.server');
	const cookies = { get: () => undefined, set: () => {}, delete: () => {}, getAll: () => [] };
	return (await (load as (e: unknown) => unknown)({ locals: { account: { id: me } }, cookies, setHeaders: () => {}, url: new URL(`http://x/${day === today ? '' : `?day=${day}`}`), request: new Request('http://x/') })) as Record<string, unknown>;
}

function breakHabit(name: string) {
	const v = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'break', startDate: d(-10), variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'weekly', days: Object.fromEntries([0, 1, 2, 3, 4, 5, 6].map((x) => [String(x), v])) } }), today)!;
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('logging', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('slips and cravings', () => {
	it('keeps a slip’s note, and a change replaces it with an Undo that puts the old one back', async () => {
		const h = breakHabit('Late scrolling');
		const first = await post('slip', { habit: h, date: today, count: '1', time: '21:10', place: 'In bed', notes: 'Could not sleep.' });
		const id = (first!.slipped as { id: string }).id;
		expect(db.select().from(slip).where(eq(slip.id, id)).get()).toMatchObject({ notes: 'Could not sleep.', place: 'In bed', time: '21:10' });

		const changed = await post('slip', { habit: h, date: today, count: '2', time: '22:00', place: 'In bed', notes: 'Two this time.', replaces: id });
		const now = (changed!.slipped as { id: string }).id;
		expect(db.select().from(slip).where(eq(slip.habitId, h)).all().map((s) => [s.count, s.notes])).toEqual([[2, 'Two this time.']]);
		expect(changed!.replaced).toMatchObject({ count: 1, time: '21:10', notes: 'Could not sleep.' });

		// Undo of the change: the old one again, the new one gone.
		await post('reslip', { slip: JSON.stringify(changed!.replaced), drop: now });
		expect(db.select().from(slip).where(eq(slip.habitId, h)).all().map((s) => [s.count, s.time, s.notes])).toEqual([[1, '21:10', 'Could not sleep.']]);
	});

	it('removes a slip with an Undo that puts it back as it was', async () => {
		const h = breakHabit('Impulse buys');
		const id = ((await post('slip', { habit: h, date: d(-1), count: '3', time: '12:30', withWhom: 'friends' }))!.slipped as { id: string }).id;
		const gone = await post('unslip', { id });
		expect(db.select().from(slip).where(eq(slip.habitId, h)).all()).toEqual([]);
		await post('reslip', { slip: JSON.stringify(gone!.unslipped) });
		expect(db.select().from(slip).where(eq(slip.habitId, h)).get()).toMatchObject({ date: d(-1), count: 3, time: '12:30', withWhom: 'friends' });
	});

	it('counts a craving resisted earlier at the time given, and lists the day’s slips and cravings', async () => {
		const h = breakHabit('Snooze');
		const r = await post('craving', { habit: h, date: today, time: '07:15' });
		expect(db.select().from(craving).where(eq(craving.id, String(r!.cravingId))).get()).toMatchObject({ date: today, time: '07:15' });
		await post('slip', { habit: h, date: today, count: '1', time: '06:50', withWhom: 'alone' });
		const seen = await load();
		const day = (seen.breakDays as Record<string, { slips: { time: string }[]; cravings: { time: string }[] }>)[h];
		expect(day.slips.map((s) => s.time)).toEqual(['06:50']);
		expect(day.cravings.map((c) => c.time)).toEqual(['07:15']);
		expect((seen.breaking as { habitId: string; with: string[] }[]).find((b) => b.habitId === h)!.with).toEqual(['alone']);
	});

	it('counts a slip once when it is sent again, and a change of one too', async () => {
		const h = breakHabit('Biting nails');
		const kept = () => db.select().from(slip).where(eq(slip.habitId, h)).all().map((s) => [s.count, s.time]);
		// The app sends it again when no answer came: with the id its form made.
		const once = { habit: h, date: today, count: '1', time: '08:00', op: randomUUID() };
		const first = await post('slip', once);
		expect(await post('slip', once)).toEqual(first);
		expect(kept()).toEqual([[1, '08:00']]);
		// Another one at the same time is another one.
		await post('slip', { ...once, op: randomUUID() });
		expect(kept()).toHaveLength(2);
		const { id } = first!.slipped as { id: string };
		const change = { habit: h, date: today, count: '3', time: '09:00', replaces: id, op: id };
		expect(await post('slip', change)).toEqual(await post('slip', change));
		expect(kept()).toEqual([[1, '08:00'], [3, '09:00']]);
	});
});

describe('a habit on a day it has no log', () => {
	/** A tick-off habit due every `every` days from `ago` days back, with these Variants. */
	function habitEvery(name: string, every: number, ago: number, variants = ['Main']) {
		const ids = variants.map(() => randomUUID());
		return {
			id: saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-ago), variants: variants.map((n, i) => ({ id: ids[i], name: n, slots: [] })), schedule: { kind: 'interval', every, start: d(-ago), variantId: ids[0] } }), today)!,
			variants: ids
		};
	}

	it('Done logs one that isn’t due today, and its Undo takes the extra day away again', async () => {
		const { id } = habitEvery('Tidy a shelf', 2, 1); // due yesterday and tomorrow
		expect(rowOn(id, today)).toBeUndefined();
		const r = await post('open', { habit: id, date: today, done: '1' });
		const row = rowOn(id, today)!;
		expect(row).toMatchObject({ status: 'done', extra: true });
		expect(r!.did).toMatchObject({ occurrence: row.id, habit: 'Tidy a shelf' });
		await post('undo', { occurrence: row.id });
		expect(rowOn(id, today)).toBeUndefined();
	});

	it('Log opened and left empty changes nothing: the habit stays under Not due today, and Log opens the same log again', async () => {
		const { id } = habitEvery('Water the plants', 3, 1); // due two days back and in two days
		const listed = async () => {
			const day = await load();
			const ids = (k: string) => (day[k] as { habitId: string }[]).map((b) => b.habitId);
			return { build: ids('build').includes(id), resting: ids('resting').includes(id) };
		};
		expect(await listed()).toEqual({ build: false, resting: true });
		const first = await post('open', { habit: id, date: today });
		const row = rowOn(id, today)!;
		expect(first).toEqual({ location: `/log/${row.id}` });
		expect(await listed()).toEqual({ build: false, resting: true });
		expect(await post('open', { habit: id, date: today })).toEqual({ location: `/log/${row.id}` });
		// Logged after all: the extra day is on Today, done.
		await post('open', { habit: id, date: today, done: '1' });
		expect(rowOn(id, today)).toMatchObject({ id: row.id, status: 'done', extra: true });
		expect(await listed()).toEqual({ build: true, resting: false });
	});

	it('Log opens the full log, and a past day can be logged as another Variant', async () => {
		const { id, variants } = habitEvery('Practise', 1, 4, ['Scales', 'Pieces']);
		expect(await post('open', { habit: id, date: today })).toEqual({ location: `/log/${rowOn(id, today)!.id}` });
		const day = await load(d(-2)); // the day is settled: missed, as Scales
		expect((day.variants as Record<string, { name: string; slotted: boolean }[]>)[id]).toEqual([expect.objectContaining({ name: 'Scales', slotted: false }), expect.objectContaining({ name: 'Pieces', slotted: false })]);
		expect(day.logged).toEqual([]);
		await post('open', { habit: id, date: d(-2), variant: variants[1], done: '1' });
		expect(rowOn(id, d(-2))).toMatchObject({ status: 'done', variantId: variants[1] });
	});

	it('a missed day that holds a log keeps its Variant: no other is offered for it', async () => {
		const { id } = habitEvery('Stretch', 1, 4, ['Short', 'Long']);
		await load(d(-2));
		const missed = rowOn(id, d(-2))!;
		expect(missed.status).toBe('missed');
		// Something logged in it, short of done: the row stays missed, and its log is kept.
		const task = saveTask(me, null, taskForm.parse({ name: 'Hamstrings', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [] }))!;
		db.insert(entry).values({ id: randomUUID(), occurrenceId: missed.id, taskId: task, path: null, values: {}, sortOrder: 0 }).run();
		expect((await load(d(-2))).logged).toEqual([missed.id]);
	});
});

describe('Clear the log', () => {
	it('takes a finished log away, values too, and its Undo puts it back', async () => {
		const r = addTemplate(me, galleryItem('drink-water')!.template, { today, answers: { glasses: 8 } });
		if ('error' in r) throw new Error(r.error);
		db.update(habit).set({ startDate: d(-3), settledThrough: null }).where(eq(habit.id, r.habitId)).run();
		runAction(appActor(me), 'log_value', { habit: r.habitId, value: 8 });
		const done = rowOn(r.habitId, today)!;
		expect(done.status).toBe('done');
		const cleared = await post('clear', { occurrence: done.id });
		expect(rowOn(r.habitId, today)?.status).toBe('due');
		expect(db.select().from(entry).where(eq(entry.occurrenceId, done.id)).all()).toEqual([]);
		const { copy } = cleared!.cleared as { copy: string };
		await post('restore', { copy });
		const back = rowOn(r.habitId, today)!;
		expect(back.status).toBe('done');
		expect(db.select().from(entry).where(eq(entry.occurrenceId, back.id)).all().length).toBeGreaterThan(0);
	});

	it('leaves what was logged since the clear: its Undo then says the log changed', async () => {
		const r = addTemplate(me, galleryItem('drink-water')!.template, { today, answers: { glasses: 8 } });
		if ('error' in r) throw new Error(r.error);
		db.update(habit).set({ startDate: d(-3), settledThrough: null }).where(eq(habit.id, r.habitId)).run();
		runAction(appActor(me), 'log_value', { habit: r.habitId, value: 8 });
		const cleared = await post('clear', { occurrence: rowOn(r.habitId, today)!.id });
		await load(); // Today shows the cleared row again: nothing changes by that
		runAction(appActor(me), 'log_value', { habit: r.habitId, value: 5 });
		const { copy } = cleared!.cleared as { copy: string };
		const values = () => db.select().from(entry).where(eq(entry.occurrenceId, rowOn(r.habitId, today)!.id)).all().map((e) => Object.values(e.values as Record<string, unknown>));
		const now = values();
		expect(await post('restore', { copy })).toMatchObject({ status: 400, data: { error: 'Not put back: the log changed since it was cleared.' } });
		expect(values()).toEqual(now);
	});
});
