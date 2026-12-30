// Days to come, drawn before they begin: what a device keeps to go on with while it can't reach the server
// (server/keeping.ts). The app goes on day by day as it does by itself each morning (the day before judged, the new one
// planned), a page is read, and everything written on the way is taken back or thrown away. So a day ahead is made by the
// same code as today, and its logs have the ids they will have (ids.ts).
import { and, eq, inArray } from 'drizzle-orm';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { at } from './clock';
import { connection, copyInMemory, db, onConnection, type Conn } from './db';
import { habit, occurrence } from './db/schema';
import { dataStands, takenBack } from './db/unchanged';
import { getSettings } from './settings';
import { settleAll } from './today';
import { unmarked } from './worked-out';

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

/** A copy of the data that has gone on to a day to come. */
interface Ahead {
	/** What it was made from: the connection, and whose days from when, as the data stood. */
	from: Conn;
	of: string;
	date: ISODate;
	conn: Conn;
}
/**
 * The one used last. A device asks for some ten pages of each day, one day after the other, and going on to that day takes
 * longer than reading a page of it: so the days are gone through once for all of them, on a copy.
 */
let ahead: Ahead | null = null;
let rest: NodeJS.Timeout | undefined;
/** How long it stays (ms) once nobody asks: it holds all the data in memory. */
const REST_MS = 30_000;
function letGo() {
	clearTimeout(rest);
	ahead?.conn.close();
	ahead = null;
}

/** The copy, gone on to `date`. Made anew once the data has changed, or for a day it is past. */
function goneOnTo(accountId: string, today: ISODate, date: ISODate, dayStart: string): Conn {
	const from = connection();
	const of = `${accountId} ${today} ${dataStands()}`;
	if (ahead?.from !== from || ahead.of !== of || ahead.date > date) {
		letGo();
		const conn = copyInMemory(from);
		ahead = { from, of, date: today, conn };
		onConnection(conn, () => at(today, dayStart, () => settleAll(accountId, today, true)));
	}
	const mine = ahead;
	onConnection(mine.conn, () => {
		while (mine.date < date) {
			at(mine.date, dayStart, () => finishDay(accountId, mine.date));
			mine.date = addDays(mine.date, 1);
			at(mine.date, dayStart, () => settleAll(accountId, mine.date, true));
		}
	});
	clearTimeout(rest);
	rest = setTimeout(letGo, REST_MS).unref();
	return mine.conn;
}

/** Reads something as it will be on a day to come, if what is due until then gets done. What it writes on the way is thrown away. */
export function asOn<T>(accountId: string, today: ISODate, date: ISODate, read: () => T): T {
	const dayStart = getSettings(accountId).dayStart ?? '00:00';
	return unmarked(() => {
		try {
			const out = onConnection(goneOnTo(accountId, today, date, dayStart), () => at(date, dayStart, read));
			// What it waits for would be read from the data as it is now.
			if (out instanceof Promise) throw new Error('A day to come can only be read at once.');
			return out;
		} catch (e) {
			// Cut off halfway, it may not be what that day will be.
			letGo();
			throw e;
		}
	});
}
