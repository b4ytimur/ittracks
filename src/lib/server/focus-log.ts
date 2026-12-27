// A round of the focus timer on a habit's log (Today's ?/focus), counted once and on the right day:
//
// - The timer can hold a log from before the day changed. The minutes go to the habit's log of the day they began on;
//   with none that day (not due, or past days can't be logged) they are kept as focus time, so none are lost.
// - Its id (`op`) is the round's, so one sent twice counts once. An Undo names the round (`undo`), so it takes it off once,
//   whichever tab or device sends it.
// - A device the clock doesn't run on logs a round nobody ended as a whole one (`guess`). The device that ran it has the
//   last word: its own minutes (0: thrown away) replace the guessed ones.
import { and, eq, gte, inArray, sql } from 'drizzle-orm';
import { db } from './db';
import { opApplied } from './db/schema';
import { answered, once, reanswer } from './ops';
import { uuidv5 } from './ids';
import { ownedOccurrence } from './owned';
import { userToday } from './today';
import { dayOf, dropFocus, focusMinutes, keepFocus, timedOn, type FocusLine, type FocusWhy } from './focus-time';
import { ActionError, type Actor } from './core/actor';
import type { focusOcc } from './core/log';
import type { Parts } from '#lib/parts.ts';

export type Owned = NonNullable<ReturnType<typeof ownedOccurrence>>;
type Added = NonNullable<ReturnType<typeof focusOcc>>;

export interface Round {
	op: string;
	/** Below 0 takes them off again. */
	minutes: number;
	split?: Parts;
	/** When they began, in ms; none from an older page, whose log is taken as it is. */
	from?: number;
	why?: FocusWhy;
	guess?: boolean;
	/** The round an Undo takes off. */
	undo?: string;
}
/** What it did: minutes on a log (`added`), or focus time (`kept`, for a habit with no log that day). */
export interface Rounded {
	minutes: number;
	split?: Parts;
	guess?: boolean;
	/** The log's id, its habit and its day; `day` when that isn't today. */
	on?: { occurrence: string; habitId: string; habit: string; date: string; day?: string };
	added?: Added;
	kept?: FocusLine;
	/** It was applied before: nothing changed now. */
	again?: boolean;
}

const turned = (split: Parts | undefined) => split && Object.fromEntries(Object.entries(split).map(([k, n]) => [k, -n]));
const undoId = (op: string) => uuidv5(`focus-undo:${op}`);

/** The habit's log of the day the minutes began on: the one the timer holds, or a later day's. Null: it has none that day. */
export function logOfDay(actor: Actor, o: Owned, from: number | undefined): Owned | null {
	if (!from) return o;
	const day = dayOf(actor.accountId, Math.min(from, Date.now()), actor.tz);
	if (day <= o.occ.date) return o;
	const hit = timedOn(actor.accountId, day, userToday(actor.accountId, actor.tz)).find((t) => t.habitId === o.habit.id);
	return hit ? ownedOccurrence(actor.accountId, hit.occurrence) : null;
}

/** Log a round, or take one off. `put` adds minutes to a log as a tap on Today does. Null: the habit has no time field. */
export function logRound(actor: Actor, given: Owned, r: Round, put: (o: Owned, minutes: number, split?: Parts) => Added | null): Rounded | null {
	const { accountId } = actor;
	const today = userToday(accountId, actor.tz);
	const add = (o: Owned, minutes: number, split?: Parts): Rounded | null => {
		const added = put(o, minutes, split);
		return added && { minutes: r.minutes, split: r.split, guess: r.guess, on: { occurrence: o.occ.id, habitId: o.habit.id, habit: o.habit.name, date: o.occ.date, ...(o.occ.date < today ? { day: o.occ.date } : {}) }, added };
	};
	const asFocusTime = (): Rounded | null => {
		const k = keepFocus(accountId, { id: r.op, end: r.from! + r.minutes * 60_000, minutes: r.minutes, why: r.why ?? 'stop' }, actor.tz);
		return k && { minutes: r.minutes, guess: r.guess, kept: k.line };
	};
	const log = (): Rounded | null => {
		if (r.minutes === 0) return { minutes: 0 };
		const had = r.undo ? answered<Rounded>(accountId, r.undo) : null;
		// What stands of the round comes off: the device that ran it may have put its own minutes in place of a guess since.
		if (had) return had.minutes > 0 && had.on ? add(ownedOccurrence(accountId, had.on.occurrence) ?? given, -had.minutes, turned(had.split)) : { minutes: 0 };
		const o = r.minutes > 0 ? logOfDay(actor, given, r.from) : given;
		if (!o) return asFocusTime();
		try {
			return add(o, r.minutes, r.split);
		} catch (e) {
			// A day that can't be logged any more (past days off in Settings): kept, not lost.
			if (!(e instanceof ActionError) || e.code !== 'forbidden' || r.minutes < 0 || !r.from || !r.op) throw e;
			return asFocusTime();
		}
	};
	const first = (op: string) => {
		let now = false;
		const a = once(accountId, op, () => ((now = true), log()));
		return a && (now ? a : { ...a, again: true });
	};
	return db.transaction(() => {
		if (r.undo) return first(undoId(r.undo));
		const had = r.guess ? null : answered<Rounded>(accountId, r.op);
		if (!had || (!had.guess && had.minutes > 0) || had.minutes === r.minutes) return first(r.op);
		// The device that ran the round says how it ended, after a guess or after throwing it away.
		if (had.kept) dropFocus(accountId, r.op);
		const o = had.on && ownedOccurrence(accountId, had.on.occurrence);
		if (!o) return reanswer(accountId, r.op, log());
		const before = answered(accountId, undoId(r.op)) ? { minutes: 0 } : had;
		const split = Object.fromEntries([...new Set([...Object.keys(r.split ?? {}), ...Object.keys(before.split ?? {})])].map((k) => [k, (r.split?.[k] ?? 0) - (before.split?.[k] ?? 0)]));
		const by = r.minutes - before.minutes;
		return reanswer(accountId, r.op, by ? add(o, by, split) : { ...had, guess: undefined });
	});
}

/**
 * Every minute the timer counted for a day: its focus time, and the rounds that went to a habit's log of that day, less
 * the ones taken off again (Undo). Minutes typed into a log aren't the timer's, so they don't count, and changing a log
 * later doesn't change them. `without`: habits nothing is to be seen of. From the answers kept for each round (ops.ts),
 * so for a day in the last weeks only.
 */
export function focusTotal(accountId: string, date: string, without: ReadonlySet<string> = new Set()): number {
	const rows = db
		.select({ id: opApplied.id, result: opApplied.result })
		.from(opApplied)
		.where(
			and(
				// A day begins at most a day before its date does in UTC, wherever the user is.
				gte(opApplied.appliedAt, new Date(Date.parse(date) - 86_400_000)),
				eq(opApplied.accountId, accountId),
				sql`coalesce(${opApplied.result} ->> '$.on.date', ${opApplied.result} ->> '$.gave.line.date', ${opApplied.result} ->> '$.ungave.line.date') = ${date}`
			)
		)
		.all() as { id: string; result: Partial<Rounded> & Partial<Record<'gave' | 'ungave', { minutes: number; habitId: string }>> }[];
	const rounds = rows.filter((r) => r.result.on && r.result.minutes! > 0);
	const undone = new Set<string>();
	const undos = rounds.map((r) => undoId(r.id));
	for (let i = 0; i < undos.length; i += 500)
		for (const u of db.select({ id: opApplied.id }).from(opApplied).where(and(eq(opApplied.accountId, accountId), inArray(opApplied.id, undos.slice(i, i + 500)))).all()) undone.add(u.id);
	const logged = rounds.reduce((a, r) => a + (without.has(r.result.on!.habitId) || undone.has(undoId(r.id)) ? 0 : r.result.minutes!), 0);
	// Focus time given to a habit is a habit's now; given back, it is focus time again and counts there.
	const given = rows.reduce((a, r) => {
		const g = r.result.gave ?? r.result.ungave;
		return a + (g && !without.has(g.habitId) ? g.minutes : 0);
	}, 0);
	return focusMinutes(accountId, date) + logged + given;
}
