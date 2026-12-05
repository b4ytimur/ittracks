// The rekey against a real (in-memory) database: two rows for one day become one under the id worked
// out from the habit and date, every fact kept, the old ids still finding the day, and a second run
// changing nothing.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { eq, sql } from 'drizzle-orm';
import { db } from './db';
import { bulkBatch, entry, event, habit, occurrence, occurrenceAlias, rekeyMerged, undoSnapshot } from './db/schema';
import { appActor } from './core/actor';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { userToday } from './today';
import { saveTask } from './repo/tasks';
import { saveHabit } from './repo/habits';
import { ownedOccurrence } from './owned';
import { occurrenceIdOf } from './ids';
import { currentOccurrenceId, rekeyOccurrences, type Rekeyed } from './rekey';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let today: string;
let habitId: string;
let taskId: string;
let date: string;
let first: Rekeyed;
const ids = { done: randomUUID(), due: randomUUID(), alone: randomUUID(), slot: randomUUID(), variant: randomUUID(), metric: randomUUID() };

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('rekey', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	date = addDays(today, -2);
	taskId = saveTask(me, null, taskForm.parse({ name: 'Read', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: ids.metric, name: 'Pages', type: 'count', repeats: false }], parts: [] }))!;
	habitId = saveHabit(
		me,
		null,
		habitForm.parse({
			name: 'Read',
			direction: 'build',
			startDate: addDays(today, -10),
			variants: [{ id: ids.variant, name: 'Main', slots: [{ id: ids.slot, taskId, fillRule: null, sets: 1, targets: {} }] }],
			schedule: { kind: 'interval', every: 1, start: addDays(today, -10), variantId: ids.variant }
		}),
		today
	)!;
	// Two rows for one day: the done one with an Entry in the Slot, the open one with a note, an Entry
	// at the same place and one at a place the done row doesn't have.
	db.insert(occurrence).values({ id: ids.done, habitId, variantId: ids.variant, date, status: 'done', level: 'stretch', finishedAt: new Date(), notes: 'felt good' }).run();
	db.insert(occurrence).values({ id: ids.due, habitId, variantId: ids.variant, date, status: 'due', notes: 'tired' }).run();
	db.insert(entry).values({ id: randomUUID(), occurrenceId: ids.done, taskId, values: { [ids.metric]: 20 }, sortOrder: 0, path: ids.slot }).run();
	db.insert(entry).values({ id: randomUUID(), occurrenceId: ids.due, taskId, values: { [ids.metric]: 5 }, sortOrder: 0, path: ids.slot }).run();
	db.insert(entry).values({ id: randomUUID(), occurrenceId: ids.due, taskId, values: { [ids.metric]: 3 }, sortOrder: 1, path: `${ids.slot}#2` }).run();
	// A day on its own with a random id: only its id changes.
	db.insert(occurrence).values({ id: ids.alone, habitId, variantId: ids.variant, date: addDays(date, -1), status: 'skipped' }).run();
	db.insert(entry).values({ id: randomUUID(), occurrenceId: ids.alone, taskId, values: { [ids.metric]: 1 }, sortOrder: 0, path: ids.slot }).run();
	// Events and undo state that name the old ids.
	db.insert(event).values({ accountId: me, at: new Date(), type: 'occurrence.logged', habitId, date, source: 'app', data: { occurrenceId: ids.due, via: ids.alone } }).run();
	db.insert(undoSnapshot).values({ id: randomUUID(), accountId: me, data: { occurrenceId: ids.done } }).run();
	db.insert(bulkBatch).values({ id: randomUUID(), accountId: me, action: 'skip', request: {}, summary: 'Skip', undo: [], createdAt: new Date() }).run();
	first = db.transaction((tx) => rekeyOccurrences(tx));
});

const id = () => occurrenceIdOf(habitId, date);

describe('rekey', () => {
	it('makes one row per day under the id from its habit and date', () => {
		expect(first).toEqual({ days: 2, merged: 1 });
		const rows = db.select().from(occurrence).where(eq(occurrence.habitId, habitId)).all();
		expect(rows.map((r) => r.id).sort()).toEqual([id(), occurrenceIdOf(habitId, addDays(date, -1))].sort());
	});

	it('keeps the strongest fact and every note', () => {
		const day = db.select().from(occurrence).where(eq(occurrence.id, id())).get()!;
		expect(day.status).toBe('done');
		expect(day.level).toBe('stretch');
		expect(day.finishedAt).not.toBeNull();
		expect(day.notes).toBe('felt good\n\ntired');
	});

	it('unites the Entries by place, and keeps the one in a place taken with the merged row', () => {
		const entries = db.select().from(entry).where(eq(entry.occurrenceId, id())).all();
		expect(entries.map((e) => [e.path, e.values[ids.metric], e.sortOrder])).toEqual([
			[ids.slot, 20, 0],
			[`${ids.slot}#2`, 3, 1]
		]);
		const merged = db.select().from(rekeyMerged).all();
		expect(merged).toHaveLength(1);
		expect(merged[0]).toMatchObject({ oldId: ids.due, newId: id(), habitId, date });
		expect(merged[0].row).toMatchObject({ id: ids.due, status: 'due', notes: 'tired' });
		expect(merged[0].entries.map((e) => (e.values as Record<string, unknown>)[ids.metric])).toEqual([5]);
		// The day on its own keeps its Entry.
		expect(db.select().from(entry).where(eq(entry.occurrenceId, occurrenceIdOf(habitId, addDays(date, -1)))).all()).toHaveLength(1);
	});

	it('finds the day by an old id', () => {
		expect(currentOccurrenceId(ids.done)).toBe(id());
		expect(currentOccurrenceId(ids.due)).toBe(id());
		expect(currentOccurrenceId(id())).toBe(id());
		expect(ownedOccurrence(me, ids.due)?.occ.id).toBe(id());
		expect(db.select().from(occurrenceAlias).all()).toHaveLength(3);
	});

	it('rewrites the events that name old ids and drops undo state', () => {
		const e = db.select().from(event).where(eq(event.accountId, me)).all();
		expect(e.map((x) => x.data)).toContainEqual({ occurrenceId: id(), via: occurrenceIdOf(habitId, addDays(date, -1)) });
		expect(db.select().from(undoSnapshot).all()).toHaveLength(0);
		expect(db.select().from(bulkBatch).all()).toHaveLength(0);
	});

	it('refuses a second row for a day from now on', () => {
		expect(() => db.insert(occurrence).values({ id: randomUUID(), habitId, date, status: 'due' }).run()).toThrow(/UNIQUE/);
	});

	it('changes nothing when run again', () => {
		const before = db.all(sql`select id, status, notes from occurrence order by id`);
		expect(db.transaction((tx) => rekeyOccurrences(tx))).toEqual({ days: 0, merged: 0 });
		expect(db.all(sql`select id, status, notes from occurrence order by id`)).toEqual(before);
	});
});

describe('import', () => {
	it('brings each day in under the id from its habit and date, two rows for one day merged', async () => {
		const { exportJson, importReplace } = await import('./core/export');
		const file = JSON.parse(JSON.stringify(exportJson(appActor(me))));
		// A second row for a day, as an export from before or another copy could have it.
		const extra = randomUUID();
		const day = file.tables.occurrence.find((o: { id: string }) => o.id === id());
		file.tables.occurrence.push({ ...day, id: extra, status: 'due', level: null, finishedAt: null, notes: 'from the copy' });
		file.tables.entry.push({ id: randomUUID(), occurrenceId: extra, taskId, values: { [ids.metric]: 7 }, sortOrder: 0, path: `${ids.slot}#3` });

		const other = await createAccount('rekey-import', 'another long password');
		expect(importReplace(appActor(other), file).renumbered).toBe(true);
		const theirs = db.select().from(habit).where(eq(habit.accountId, other)).get()!;
		const rows = db.select().from(occurrence).where(eq(occurrence.habitId, theirs.id)).all();
		expect(rows).toHaveLength(2);
		for (const r of rows) expect(r.id).toBe(occurrenceIdOf(theirs.id, r.date));
		const merged = rows.find((r) => r.date === date)!;
		expect(merged).toMatchObject({ status: 'done', level: 'stretch', notes: 'felt good\n\ntired\n\nfrom the copy' });
		const entries = db.select().from(entry).where(eq(entry.occurrenceId, merged.id)).all();
		// Field ids are new in the other account, so the values are read by position.
		expect(entries.map((e) => Object.values(e.values)[0]).sort()).toEqual([20, 3, 7].sort());
		expect(db.select().from(rekeyMerged).where(eq(rekeyMerged.newId, merged.id)).all()).toHaveLength(1);
		const logged = db.select().from(event).where(eq(event.accountId, other)).all().find((e) => e.type === 'occurrence.logged');
		expect(logged?.data.occurrenceId).toBe(merged.id);
	});
});
