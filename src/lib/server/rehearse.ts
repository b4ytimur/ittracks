// Days to come, drawn before they begin: what a device keeps to go on with while it can't reach the server
// (server/keeping.ts). The app goes on day by day as it does by itself each morning (the day before judged, the new one
// planned), a page is read, and everything written on the way is taken back. So a day ahead is made by the same code as
// today, and its logs have the ids they will have (ids.ts).
import { and, eq, inArray } from 'drizzle-orm';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { at } from './clock';
import { db } from './db';
import { habit, occurrence } from './db/schema';
import { takenBack } from './db/unchanged';
import { getSettings } from './settings';
import { settleAll } from './today';

/**
 * What a day still has open counts as done, as Look ahead says it: nobody knows yet, and a list that said "missed" for
 * the evening ahead would be wrong more often.
 */
function finishDay(accountId: string, date: ISODate) {
	const mine = db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, accountId));
	db.update(occurrence)
		.set({ status: 'done', finishedAt: new Date(`${date}T12:00:00Z`) })
		.where(and(eq(occurrence.date, date), eq(occurrence.status, 'due'), inArray(occurrence.habitId, mine)))
		.run();
	// Settled as it is now, so a log that stands half done isn't judged a miss.
	db.update(habit).set({ settledThrough: date }).where(and(eq(habit.accountId, accountId), eq(habit.settledThrough, addDays(date, -1)))).run();
}

/** Goes on from `today` to `last`, reads each of those days (today too) with `read`, and leaves everything as it was. */
export function readDays<T>(accountId: string, today: ISODate, last: ISODate, read: (date: ISODate) => T): T[] {
	const dayStart = getSettings(accountId).dayStart ?? '00:00';
	return takenBack(() => {
		const out: T[] = [];
		for (let date = today; date <= last; date = addDays(date, 1)) {
			at(date, dayStart, () => {
				settleAll(accountId, date, true);
				out.push(read(date));
				if (date < last) finishDay(accountId, date);
			});
		}
		return out;
	});
}

/** Reads something as it will be on a day to come, if what is due until then gets done. */
export function asOn<T>(accountId: string, today: ISODate, date: ISODate, read: () => T): T {
	const out = readDays(accountId, today, date, (d) => (d === date ? read() : null)).at(-1) as T;
	// What it waits for would be read once the day is taken back.
	if (out instanceof Promise) throw new Error('A day to come can only be read at once.');
	return out;
}
