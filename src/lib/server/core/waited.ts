// A tap that waited on a device without a connection arrives after whatever was done meanwhile. What was said last stands,
// not what arrived last: such a tap is refused when it would write over something said since, and the person chooses
// (the layout's band: Keep mine, Use the other one). Taps that add up (a +1) write over nothing, so they aren't asked.
import { and, eq, inArray } from 'drizzle-orm';
import { fail } from '@sveltejs/kit';
import { db } from '../db';
import { event, occurrence } from '../db/schema';
import { progressForIds } from '../progress';
import { momentsOn } from '../moments';
import { isRoutine, kidsOn } from '../rollup';
import { ActionError, type Actor } from './actor';
import type { EventType } from './events';

/** Two devices don't agree on the moment closer than a request takes. */
const SLACK_MS = 10_000;

/** What says how a day stands: a Done, a Skip, and what took one back. */
const SAID: EventType[] = ['occurrence.done', 'occurrence.skipped', 'occurrence.reopened', 'occurrence.cleared', 'occurrence.restored', 'log.saved'];

/** Was something at this moment (ms) after the tap? Never for one that comes straight from its page. */
export const since = (actor: Pick<Actor, 'madeAt'>, at: number) => actor.madeAt !== undefined && at > actor.madeAt + SLACK_MS;

export const overtaken = () => new ActionError('stale', 'Changed on another device after you did this.');

/** Was a day of a habit changed after the tap, by an event of these types? One that waited too happened when it was tapped. */
export function changedSince(actor: Actor, day: { habitId: string; date: string }, types: EventType[], about: (e: { type: string; data: Record<string, unknown> }) => boolean = () => true): boolean {
	if (actor.madeAt === undefined) return false;
	return db
		.select({ at: event.at, type: event.type, data: event.data })
		.from(event)
		.where(and(eq(event.accountId, actor.accountId), eq(event.habitId, day.habitId), eq(event.date, day.date), inArray(event.type, types)))
		.all()
		.some((e) => since(actor, e.at.getTime()) && about(e));
}

/**
 * Before a Done or a Skip: true when the day was said to be just that since, so there is nothing left to do. Refused when
 * something else was said since, of the day itself or, for a routine, of a habit inside it that is still open.
 */
export function saidSince(actor: Actor, day: { habitId: string; date: string }, to: 'done' | 'skipped'): boolean {
	if (actor.madeAt === undefined) return false;
	const status = db.select({ status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, day.habitId), eq(occurrence.date, day.date))).get()?.status;
	if (changedSince(actor, day, SAID)) {
		if (status === to) return true;
		throw overtaken();
	}
	if (isRoutine(day.habitId, day.date)) for (const k of kidsOn(day.habitId, day.date)) if (k.occ.status !== 'done' && k.occ.status !== 'skipped') saidSince(actor, k.occ, to);
	return false;
}

/**
 * The same before one time of a habit done several times a day is logged: true when it was logged since. Another of its
 * times logged since takes nothing from it, so only what was said of the whole day refuses it.
 */
export function momentSince(actor: Actor, day: Pick<typeof occurrence.$inferSelect, 'id' | 'habitId' | 'date'>, clock: string | null): boolean {
	if (!changedSince(actor, day, SAID)) return false;
	const now = db.select().from(occurrence).where(eq(occurrence.id, day.id)).get();
	if (now?.status === 'done' || (now && momentsOn(actor.accountId, now).find((m) => m.clock === clock)?.done)) return true;
	if (changedSince(actor, day, SAID, (e) => !(e.type === 'log.saved' && 'moment' in e.data))) throw overtaken();
	return false;
}

/** The same before a habit's one number is put at `to`: true when it came to just that since, refused when it came to something else. */
export function countedSince(actor: Actor, occ: Pick<typeof occurrence.$inferSelect, 'id' | 'habitId' | 'date'>, to: number): boolean {
	if (!changedSince(actor, occ, ['value.logged', ...SAID])) return false;
	const now = progressForIds([occ.id]).get(occ.id);
	if (now?.kind === 'amount' && now.value === to) return true;
	throw overtaken();
}

/** An action's refusal as a form's answer. `stale`: it can be kept over what changed. */
export const refusal = (e: ActionError) => (e.code === 'stale' ? fail(409, { error: e.message, stale: true }) : fail(400, { error: e.message }));
