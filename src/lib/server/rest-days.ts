// On which days nothing is due of a habit: its pauses, the vacations, and the days it was in the archive.
import { and, eq, isNotNull, isNull, notExists, or, sql, type SQL } from 'drizzle-orm';
import { alias } from 'drizzle-orm/sqlite-core';
import { awayAsPauses, pauseOn, type Pause } from '#lib/engine/pause.ts';
import { db } from './db';
import { habit, occurrence, pause } from './db/schema';
import { lastEventOn, type EventType } from './core/events';
import { worksOut } from './worked-out';

/** Every pause of an account: vacations, those of one habit, and the days habits were in the archive. */
export function pausesOf(accountId: string): Pause[] {
	return [
		...db.select({ habitId: pause.habitId, start: pause.start, end: pause.end }).from(pause).where(eq(pause.accountId, accountId)).all(),
		...awayDays(eq(habit.accountId, accountId))
	];
}

export function pausesForHabit(accountId: string, habitId: string): Pause[] {
	return [
		...db
			.select({ habitId: pause.habitId, start: pause.start, end: pause.end })
			.from(pause)
			.where(and(eq(pause.accountId, accountId), or(isNull(pause.habitId), eq(pause.habitId, habitId))))
			.all(),
		...awayDays(eq(habit.id, habitId))
	];
}

/** The days habits were in the archive. Not a routine's that others still follow: its days go on for them. */
function awayDays(which: SQL): Pause[] {
	const kid = alias(habit, 'kid');
	const followed = db.select({ id: kid.id }).from(kid).where(and(eq(kid.parentId, habit.id), sql`json_extract(${kid.schedule}, '$.kind') = 'follow'`));
	return db
		.select({ id: habit.id, away: habit.away })
		.from(habit)
		.where(and(which, isNotNull(habit.away), notExists(followed)))
		.all()
		.flatMap((h) => awayAsPauses(h.id, h.away));
}

/** A day that is over and whose log falls short: a miss, or in a pause, where nothing was due, it counts neither way. */
export function endShort(day: { id: string; habitId: string; date: string }): 'missed' | 'skipped' {
	db.update(occurrence).set({ status: 'missed', finishedAt: null }).where(eq(occurrence.id, day.id)).run();
	const { accountId } = db.select({ accountId: habit.accountId }).from(habit).where(eq(habit.id, day.habitId)).get()!;
	if (!pauseOn(pausesForHabit(accountId, day.habitId), day.habitId, day.date)) return 'missed';
	rest(day.id);
	return 'skipped';
}
/** On its own: the pause makes it so, nobody skipped it (see restsOnly). */
const rest = worksOut(function rest(id: string) {
	db.update(occurrence).set({ status: 'skipped' }).where(eq(occurrence.id, id)).run();
});

const SAID: EventType[] = ['occurrence.done', 'occurrence.skipped', 'occurrence.reopened', 'occurrence.cleared'];
/** Skipped for the pause it is in, not by somebody: it is judged again once more is logged on it, or the pause goes. */
export const restsOnly = (accountId: string, day: { habitId: string; date: string; status: string }): boolean =>
	day.status === 'skipped' && lastEventOn(accountId, day.habitId, day.date, SAID)?.type !== 'occurrence.skipped';
