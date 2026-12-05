// Every habit's day under the id worked out from its habit and date (ids.ts), one row per day.
// Runs at every boot, right after migrating, and does nothing once the days are keyed: a day made
// with an older id, or a second row for a day, is put right. Two rows for one day become one that
// keeps every fact (src/lib/rekey.ts); the row merged away goes to rekey_merged with the Entries the
// kept day had its own of. The old ids go to occurrence_alias, so links, queued saves and
// notification buttons that carry them still find the day, and the events that name them are
// rewritten. Undo state from before is dropped, since it names the old ids.
import { inArray, sql } from 'drizzle-orm';
import { planRekey } from '#lib/rekey.ts';
import { db as current, type Drizzle } from './db';
import { bulkBatch, entry, occurrence, occurrenceAlias, rekeyMerged, undoSnapshot } from './db/schema';
import { occurrenceIdOf } from './ids';

type Tx = Pick<Drizzle, 'select' | 'insert' | 'delete' | 'update' | 'run' | 'all'>;
type Day = typeof occurrence.$inferSelect;
type Entry = typeof entry.$inferSelect;

/** Ids per IN (...) list, and rows per insert: well under SQLite's limit on bound values. */
const CHUNK = 500;
const ROWS = 100;
const chunks = <T>(xs: T[], size = CHUNK) => Array.from({ length: Math.ceil(xs.length / size) }, (_, i) => xs.slice(i * size, (i + 1) * size));

export interface Rekeyed {
	/** Days whose rows changed: a new id, or rows merged. */
	days: number;
	/** Rows merged into another row for the same day. */
	merged: number;
}

/** Rekeys the days in the database; call inside a transaction. */
export function rekeyOccurrences(tx: Tx = current, now = new Date()): Rekeyed {
	const days = tx.select().from(occurrence).all();
	const light = tx.select({ id: entry.id, occurrenceId: entry.occurrenceId, taskId: entry.taskId, path: entry.path, sortOrder: entry.sortOrder }).from(entry).all();
	const plan = planRekey(days, light, occurrenceIdOf);
	if (plan.touched.size) {
		const old = days.filter((d) => plan.touched.has(`${d.habitId}|${d.date}`)).map((d) => d.id);
		const full = new Map<string, Entry>();
		for (const ids of chunks(old)) for (const e of tx.select().from(entry).where(inArray(entry.occurrenceId, ids)).all()) full.set(e.id, e);
		// Their Entries go with them (on delete cascade) and come back below, pointing at the day's id.
		for (const ids of chunks(old)) tx.delete(occurrence).where(inArray(occurrence.id, ids)).run();
		const newIds = new Set(plan.days.filter((d) => plan.touched.has(`${d.habitId}|${d.date}`)).map((d) => d.id));
		for (const rows of chunks(plan.days.filter((d) => newIds.has(d.id)), ROWS)) tx.insert(occurrence).values(rows as Day[]).run();
		const moved = plan.entries.filter((e) => newIds.has(e.occurrenceId)).map((e) => ({ ...full.get(e.id)!, occurrenceId: e.occurrenceId, sortOrder: e.sortOrder }));
		for (const rows of chunks(moved, ROWS)) tx.insert(entry).values(rows).run();
		for (const m of plan.merged)
			tx.insert(rekeyMerged)
				.values({ oldId: m.from, newId: m.into, habitId: m.day.habitId, date: m.day.date, row: JSON.parse(JSON.stringify(m.day)), entries: m.entries.map((e) => JSON.parse(JSON.stringify(full.get(e.id) ?? e))), mergedAt: now })
				.onConflictDoNothing()
				.run();
		for (const rows of chunks([...plan.alias].map(([oldId, newId]) => ({ oldId, newId })), ROWS))
			tx.insert(occurrenceAlias).values(rows).onConflictDoUpdate({ target: occurrenceAlias.oldId, set: { newId: sql`excluded.new_id` } }).run();
		// An alias that pointed at an id that is itself old now points at the day.
		tx.run(sql`update occurrence_alias set new_id = (select a.new_id from occurrence_alias a where a.old_id = occurrence_alias.new_id) where new_id in (select old_id from occurrence_alias)`);
		for (const key of ['$.occurrenceId', '$.via'])
			tx.run(
				sql`update event set data = json_set(data, ${key}, (select a.new_id from occurrence_alias a where a.old_id = json_extract(event.data, ${key}))) where json_extract(data, ${key}) in (select old_id from occurrence_alias)`
			);
		tx.delete(undoSnapshot).run();
		tx.delete(bulkBatch).run();
	}
	tx.run(sql`create unique index if not exists occurrence_habit_date on occurrence (habit_id, date)`);
	return { days: plan.touched.size, merged: plan.merged.length };
}

/** The id a day has now, for an id that may be one it had before. */
export function currentOccurrenceId(id: string, tx: Pick<Drizzle, 'select'> = current): string {
	return tx.select({ newId: occurrenceAlias.newId }).from(occurrenceAlias).where(sql`${occurrenceAlias.oldId} = ${id}`).get()?.newId ?? id;
}

/** The ids a day had before, so what a browser kept under them can follow it. */
export function formerOccurrenceIds(id: string, tx: Pick<Drizzle, 'select'> = current): string[] {
	return tx.select({ oldId: occurrenceAlias.oldId }).from(occurrenceAlias).where(sql`${occurrenceAlias.newId} = ${id}`).all().map((r) => r.oldId);
}
