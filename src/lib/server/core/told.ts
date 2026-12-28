// What of the event log an actor without private access is told. An event outlives what it is about, so the habits marked
// private now can't settle it alone: what is about something deleted for good isn't told either, as nothing says any more
// whether it was private. And the words of a setup change can name anything (a field in a formula, an Area as it was called
// then), so only the key that made it, which had them in its answer, reads them back.
import { and, eq, sql } from 'drizzle-orm';
import { db } from '../db';
import { event, metric, occurrence, task } from '../db/schema';
import type { Actor } from './actor';
import { hiddenTasks, knownHabits } from './private';

type Row = Pick<typeof event.$inferSelect, 'type' | 'habitId' | 'tokenId' | 'data'>;
type Data = Record<string, unknown>;

export interface Told {
	/** The habits it is told of. */
	habits: ReadonlySet<string>;
	/** An event's data as it is told, or null when the event isn't. */
	data(e: Row): Data | null;
}

const later = <T>(make: () => T) => {
	let made: { it: T } | undefined;
	return () => (made ??= { it: make() }).it;
};
const idsOf = (rows: { id: string }[]) => new Set(rows.map((r) => r.id));
const listed = (v: unknown): string[] => (Array.isArray(v) ? v.map(String) : []);

/** Null for an actor that is told everything. */
export function toldTo(actor: Actor): Told | null {
	if (actor.scopes.has('private') && !actor.hidden?.size) return null;
	const { accountId } = actor;
	const known = knownHabits(actor);
	const habits = new Set(known.keys());
	const names = later(() => new Set([...known.values()].map((n) => n.trim().toLowerCase())));
	const tasks = later(() => {
		const kept = hiddenTasks(actor);
		return idsOf(db.select({ id: task.id }).from(task).where(eq(task.accountId, accountId)).all().filter((t) => !kept.has(t.id)));
	});
	const fields = later(() => idsOf(db.select({ id: metric.id, taskId: metric.taskId }).from(metric).innerJoin(task, eq(metric.taskId, task.id)).where(eq(task.accountId, accountId)).all().filter((m) => tasks().has(m.taskId))));

	/** What a bulk change lists: habits, Tasks, fields, or days as "habitId@date" (in older ones by the habit's name, or a log's id). */
	const picked = (id: string) => {
		if (habits.has(id) || tasks().has(id) || fields().has(id)) return true;
		const day = /^(.+)@\d{4}-\d{2}-\d{2}$/.exec(id)?.[1];
		if (day) return habits.has(day) || names().has(day.trim().toLowerCase());
		const log = db.select({ habitId: occurrence.habitId }).from(occurrence).where(eq(occurrence.id, id)).get();
		return !!log && habits.has(log.habitId);
	};

	/** The change an undo took back: both hold the same `by`. */
	const takenBack = (e: Row, type: string, by: 'undo' | 'batch') =>
		db
			.select()
			.from(event)
			.where(and(eq(event.accountId, accountId), eq(event.type, type), sql`json_extract(${event.data}, ${`$.${by}`}) = ${String(e.data[by])}`))
			.get();

	const mine = (e: Row) => !!actor.tokenId && e.tokenId === actor.tokenId;
	const setupTold = (e: Row) => listed(e.data.habits).every((id) => habits.has(id)) && listed(e.data.tasks).every((id) => tasks().has(id));

	/** The events that belong to no habit. Any other type without one is about a habit that was gone when a backup was restored. */
	const ofNone: Record<string, (e: Row) => Data | null> = {
		'data.imported': (e) => e.data,
		'note.saved': (e) => (e.data.kind === 'day' ? e.data : null),
		'metric.unit_changed': (e) => (tasks().has(String(e.data.taskId)) ? e.data : null),
		'bulk.applied': (e) => (listed(e.data.ids).every(picked) ? e.data : null),
		'bulk.undone': (e) => {
			const was = takenBack(e, 'bulk.applied', 'batch');
			return was && ofNone['bulk.applied'](was) ? e.data : null;
		},
		'setup.applied': (e) => {
			if (!setupTold(e)) return null;
			// Without the undo id too: taking it back answers with the same words.
			return mine(e) ? e.data : { habits: e.data.habits, tasks: e.data.tasks };
		},
		'setup.undone': (e) => {
			const was = takenBack(e, 'setup.applied', 'undo');
			if (!was || !setupTold(was)) return null;
			return mine(e) && mine(was) ? e.data : {};
		}
	};
	return { habits, data: (e) => (e.habitId ? (habits.has(e.habitId) ? e.data : null) : (ofNone[e.type]?.(e) ?? null)) };
}
