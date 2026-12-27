// The event log: one row for everything that happened, whoever did it. Append-only: rows are
// never changed, and undoing something adds an event of its own. Webhooks, reminders by ntfy
// or Telegram, and feeds will read from here later. Notes and journal text never go in.
import { and, asc, desc, eq, gt, inArray, isNull, notInArray, or, sql } from 'drizzle-orm';
import { db } from '../db';
import { event } from '../db/schema';
import { timeOf, type Actor } from './actor';

/**
 * Every event type, with what its data holds. Bump the version when a type's data changes shape.
 * Any event can also carry `batch`: the bulk change it was part of.
 */
export const EVENT_TYPES = {
	'occurrence.done': {
		v: 5,
		about:
			'A habit was done for a day. data: occurrenceId, level, how, fresh (the log held nothing before, so everything in it came from this; v2), via (the routine day, by its occurrenceId, whose Done marked it; v3), filled (the places Same as last filled in a log that held something: path, taskId; entry ids in v4), log (with fresh or filled: a fingerprint of what the log held after; v5)'
	},
	'occurrence.skipped': { v: 2, about: 'A habit was skipped for a day. data: occurrenceId, via (the routine day whose Skip marked it; v2)' },
	'occurrence.reopened': { v: 1, about: 'A done or skipped day was put back to due (Undo). data: occurrenceId, cleared' },
	'occurrence.cleared': { v: 1, about: "A past day's log was taken away. data: occurrenceId" },
	'occurrence.restored': { v: 1, about: 'A day was put back as it was before a change (Undo on the Day page, log_restore). data: none' },
	'value.logged': { v: 2, about: "A value was logged for a field. A Choice's value is its option's id (describe lists the options). data: occurrenceId, taskId, metricId, value, total" },
	'sets.logged': { v: 1, about: 'Sets or values were logged for a Task. data: occurrenceId, taskId, sets, replaced' },
	'log.saved': {
		v: 2,
		about: "The full log screen saved a finished log, or one time of a habit done several times a day was logged. data: occurrenceId, entries, moment (that time, HH:MM or null for any; v2), via (the routine day whose Done logged it; v2)"
	},
	'slip.logged': { v: 1, about: 'A slip of a break habit. data: slipId, count' },
	'slip.removed': { v: 1, about: 'A slip was taken back. data: slipId' },
	'craving.resisted': { v: 1, about: 'A craving was resisted. data: cravingId' },
	'craving.removed': { v: 1, about: 'A resisted craving was taken back. data: cravingId' },
	'note.saved': { v: 1, about: 'A note was saved (the text is never in the event). data: kind, occurrenceId' },
	'plan.changed': {
		v: 1,
		about:
			"A day's plan changed without a log: what is prep (a step for tomorrow ticked: item, done), early (a resting rotation started today: occurrenceId, variantId), swap or reroll (a Slot's Task for that day: occurrenceId, slotId, taskId), raise (Target and Stretch went up) or not_yet (the count toward a raise starts again)"
	},
	'data.imported': { v: 1, about: 'A full export was restored into this account. data: counts' },
	'bulk.applied': { v: 1, about: 'A bulk change ran (src/lib/bulk/catalog.ts). Events it wrote carry the same batch. data: batch, action, count, ids' },
	'bulk.undone': { v: 1, about: 'A bulk change was undone. data: batch, action, restored, kept' },
	'setup.applied': { v: 1, about: 'Habits, Tasks or templates were created or changed through setup. data: undo, summary, habits, tasks' },
	'setup.undone': { v: 1, about: 'A setup change was undone. data: undo, summary, kept' },
	'metric.unit_changed': {
		v: 1,
		about: "A field's unit changed after it had values. Converted: its past values (and targets) were multiplied by factor; otherwise they kept their numbers. data: taskId, metricId, from, to, converted, factor"
	}
} as const;
export type EventType = keyof typeof EVENT_TYPES;

export function emit(
	actor: Actor,
	type: EventType,
	e: { habitId?: string | null; date?: string | null; data?: Record<string, unknown> } = {}
) {
	db.insert(event)
		.values({
			accountId: actor.accountId,
			at: timeOf(actor),
			type,
			v: EVENT_TYPES[type].v,
			habitId: e.habitId ?? null,
			date: e.date ?? null,
			source: actor.source,
			tokenId: actor.tokenId,
			data: actor.batch ? { ...(e.data ?? {}), batch: actor.batch } : (e.data ?? {})
		})
		.run();
}

export interface EventRow {
	seq: number;
	at: string;
	type: string;
	v: number;
	habitId: string | null;
	date: string | null;
	source: string;
	data: Record<string, unknown>;
}

/**
 * What a key without private access doesn't see: events about a habit kept from it, and setup or
 * bulk changes that touched one (their data lists the habits; a setup change's summary names them,
 * and so does its undo's).
 */
function hiddenOut(ids: string[]) {
	const list = sql.join(
		ids.map((id) => sql`${id}`),
		sql`, `
	);
	const touched = (data: unknown) => sql`exists (select 1 from json_each(${data}, '$.habits') where value in (${list})) or exists (select 1 from json_each(${data}, '$.ids') where value in (${list}))`;
	return and(
		or(isNull(event.habitId), notInArray(event.habitId, ids)),
		sql`not (${touched(event.data)})`,
		sql`not (${event.type} = 'setup.undone' and exists (select 1 from event e2 where e2.account_id = ${event.accountId} and e2.type = 'setup.applied' and json_extract(e2.data, '$.undo') = json_extract(${event.data}, '$.undo') and (${touched(sql`e2.data`)})))`
	);
}

/** Events after a sequence number, oldest first. A key limited to some habits sees only theirs; private ones are kept from a key without private access. */
export function listEvents(actor: Actor, opts: { after?: number; limit?: number; types?: string[] } = {}): EventRow[] {
	const limit = Math.min(Math.max(opts.limit ?? 100, 1), 500);
	const rows = db
		.select()
		.from(event)
		.where(
			and(
				eq(event.accountId, actor.accountId),
				gt(event.seq, opts.after ?? 0),
				opts.types?.length ? inArray(event.type, opts.types) : undefined,
				// Filtered in the query, so paging by seq never skips a limited key's events.
				actor.habitIds ? inArray(event.habitId, actor.habitIds.size ? [...actor.habitIds] : ['']) : undefined,
				actor.hidden?.size ? hiddenOut([...actor.hidden]) : undefined
			)
		)
		.orderBy(asc(event.seq))
		.limit(limit)
		.all();
	return rows
		.map((r) => ({ seq: r.seq, at: r.at.toISOString(), type: r.type, v: r.v, habitId: r.habitId, date: r.date, source: r.source, data: r.data }));
}

/** The routine day (by its occurrenceId) whose Done or Skip left this day as it is, or null when something else did. */
export function markedVia(accountId: string, habitId: string, date: string): string | null {
	const e = lastEventOn(accountId, habitId, date, ['occurrence.done', 'occurrence.skipped', 'occurrence.reopened', 'occurrence.cleared']);
	return e && e.type !== 'occurrence.reopened' && e.type !== 'occurrence.cleared' && typeof e.data.via === 'string' ? e.data.via : null;
}

/**
 * Newest first, across devices: by the clock each event was sent with. One of this device's own that wasn't sent yet
 * came after everything it has seen, and where nothing syncs no event has a clock.
 */
const NEWEST = [sql`${event.hlc} is null desc`, desc(event.hlc), desc(event.seq)];

/** Started early today (Start early) and not taken back since (Not today). */
export function startedEarlyOn(accountId: string, habitId: string, date: string): boolean {
	const rows = db
		.select({ data: event.data })
		.from(event)
		.where(and(eq(event.accountId, accountId), eq(event.habitId, habitId), eq(event.date, date), eq(event.type, 'plan.changed')))
		.orderBy(...NEWEST)
		.all();
	const last = rows.find((r) => r.data?.what === 'early' || r.data?.what === 'unearly');
	return last?.data?.what === 'early';
}

/** The newest event of some types about one day of a habit. */
export function lastEventOn(accountId: string, habitId: string, date: string, types: EventType[]): EventRow | undefined {
	const r = db
		.select()
		.from(event)
		.where(and(eq(event.accountId, accountId), eq(event.habitId, habitId), eq(event.date, date), inArray(event.type, types)))
		.orderBy(...NEWEST)
		.limit(1)
		.get();
	return r && { seq: r.seq, at: r.at.toISOString(), type: r.type, v: r.v, habitId: r.habitId, date: r.date, source: r.source, data: r.data };
}
