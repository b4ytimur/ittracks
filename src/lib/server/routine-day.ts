// A routine's day: the habits inside it that are due, in order, each logged on its own (its values
// land in its own log) and the routine judged from them. Done, Skip and Undo work per habit or for
// the whole routine at once.
import { eq } from 'drizzle-orm';
import { progressText } from '#lib/engine/progress.ts';
import { rollupDay, rollupText } from '#lib/engine/rollup.ts';
import { rollupRuleOf, type Schedule } from '#lib/engine/schedule.ts';
import { scheduleOn } from '#lib/engine/unlogged.ts';
import { db } from './db';
import { slot } from './db/schema';
import { ownedOccurrence } from './owned';
import { progressForIds } from './progress';
import { isRoutine, kidsOn, markedBy } from './rollup';
import { restoreUnchanged, snapshot } from './backfill';
import type { Actor } from './core/actor';
import { emit } from './core/events';
import { earlyOf, syncTree, userToday } from './today';

/** The routine's day and the habits inside it due that day, or null when it isn't one. */
export function routineDay(accountId: string, occurrenceId: string) {
	const o = ownedOccurrence(accountId, occurrenceId);
	if (!o || !isRoutine(o.habit.id, o.occ.date)) return null;
	const kids = kidsOn(o.habit.id, o.occ.date).filter((k) => !k.occ.extra);
	return kids.length ? { o, kids } : null;
}

export type RoutineDay = NonNullable<ReturnType<typeof routineSteps>>;
/** That day as its log shows it; `without`: habits inside it nothing is to be seen of, so it counts only the others. */
export function routineSteps(accountId: string, occurrenceId: string, without?: ReadonlySet<string>) {
	const day = routineDay(accountId, occurrenceId);
	if (!day) return null;
	const { o } = day;
	const kids = day.kids.filter((k) => !without?.has(k.habit.id));
	const rule = rollupRuleOf(scheduleOn(o.habit.schedule as Schedule, o.habit.earlierSchedules, o.occ.date));
	const now = kids.length < day.kids.length ? rollupDay(kids.map((k) => k.occ), rule, { past: o.occ.date < userToday(accountId) }) : o.occ.rollup && { ...o.occ.rollup, status: o.occ.status, level: o.occ.level };
	const progress = progressForIds(kids.map((k) => k.occ.id));
	return {
		occurrenceId: o.occ.id,
		name: o.habit.name,
		date: o.occ.date,
		status: now?.status ?? o.occ.status,
		level: now ? now.level : o.occ.level,
		/** Asks before a log hours ahead of its time (engine/day.ts), as each habit inside does. */
		early: earlyOf(accountId, o.habit.id),
		count: now && now.status !== 'skipped' ? rollupText(now) : null,
		/** Its own Done or Skip marked habits inside it, so opening it again has something to take back. */
		undoable: markedBy(accountId, o.occ).some((k) => !without?.has(k.habit.id)),
		steps: kids.map((k) => {
			const p = progress.get(k.occ.id);
			return {
				occurrenceId: k.occ.id,
				name: k.habit.name,
				status: k.occ.status,
				level: k.occ.level,
				progress: p ? progressText(p) : null,
				early: earlyOf(accountId, k.habit.id),
				/** A habit with Tasks is a whole log of its own; one without is done here. */
				hasTasks: !!(k.occ.variantId && db.select({ id: slot.id }).from(slot).where(eq(slot.variantId, k.occ.variantId)).get()),
				log: `/log/${k.occ.id}?back=${encodeURIComponent(`/log/${o.occ.id}`)}`
			};
		})
	};
}

/** Mark or skip a routine, with what it takes to put back exactly the habits it marked. Nothing to add for any other habit. */
export function withRoutineUndo<T>(occ: { habitId: string; date: string }, run: () => T): { result: T; undo?: string } {
	if (!isRoutine(occ.habitId, occ.date)) return { result: run() };
	const before = snapshot(occ.habitId, occ.date);
	const result = run();
	return { result, undo: JSON.stringify({ before, after: snapshot(occ.habitId, occ.date) }) };
}

export function undoRoutine(actor: Actor, occ: { habitId: string; date: string }, raw: string): boolean {
	let u: { before?: { habitId?: string; date?: string }; after?: unknown };
	try {
		u = JSON.parse(raw);
	} catch {
		return false;
	}
	if (u?.before?.habitId !== occ.habitId || u.before.date !== occ.date || !restoreUnchanged(actor.accountId, u.before, u.after)) return false;
	syncTree(actor.accountId, userToday(actor.accountId, actor.tz));
	emit(actor, 'occurrence.restored', { habitId: occ.habitId, date: occ.date });
	return true;
}
