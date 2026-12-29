// Which pages a device keeps to go on with while it can't reach this server, as data: the days it can log, and the
// pages to look things up in. A device that asks gets this list (routes/api/keep) and fetches each page as it would if
// it were opened, a day to come as rehearse.ts reads it.
import { and, asc, eq } from 'drizzle-orm';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import type { KeptPage } from '#lib/keeping.ts';
import { db } from './db';
import { whileUnchanged } from './db/unchanged';
import { habit, occurrence } from './db/schema';
import { isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { readDays } from './rehearse';
import { settleAll } from './today';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;

export const KEEP = {
	/** Days after today that have their list and their logs ready. */
	days: 3,
	/**
	 * How old a copy may get (ms) once something has changed: a page is some 10 kB of a phone's data. The days are drawn
	 * anew at once after a new plan (`plan`), and any page as it is opened.
	 */
	every: { today: 0, log: 30 * MINUTE, ahead: 3 * HOUR, rest: 12 * HOUR },
	/** Pages to look things up in. */
	pages: ['/habits', '/stats', '/history', '/library', '/identities', '/ahead', '/settings'],
	/** Of each habit. */
	ofHabit: ['', '/chain', '/stats']
} as const;

/** The logs of a day, each a page of its own. A group's day has none. */
const logsOn = (accountId: string, date: ISODate) =>
	db
		.select({ id: occurrence.id, habitId: occurrence.habitId, schedule: habit.schedule })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.where(and(eq(habit.accountId, accountId), eq(habit.archived, false), eq(occurrence.date, date)))
		.orderBy(asc(habit.sortOrder), asc(occurrence.id))
		.all()
		.filter((o) => !isGroup(o.schedule as Schedule | null))
		.map(({ id, habitId }) => ({ id, habitId }));

const plan = whileUnchanged(function plan(accountId: string, today: ISODate) {
	settleAll(accountId, today, true);
	return {
		days: readDays(accountId, today, addDays(today, KEEP.days), (date) => ({ date, logs: logsOn(accountId, date) })),
		habits: db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, accountId), eq(habit.archived, false))).orderBy(asc(habit.sortOrder), asc(habit.id)).all().map((h) => h.id)
	};
});

/** The pages, the ones needed most first. `without`: habits whose pages would only ask for the passcode. */
export function pagesToKeep(accountId: string, today: ISODate, without: ReadonlySet<string> = new Set()): KeptPage[] {
	const { days, habits } = plan(accountId, today);
	const { every } = KEEP;
	return [
		...days.flatMap(({ date, logs }): KeptPage[] => {
			const on = date === today ? {} : { on: date };
			return [
				{ address: '/', ...on, every: on.on ? every.ahead : every.today, plan: true },
				...logs.filter((l) => !without.has(l.habitId)).map((l) => ({ address: `/log/${l.id}`, ...on, every: on.on ? every.ahead : every.log, plan: true as const }))
			];
		}),
		{ address: `/?day=${addDays(today, -1)}`, every: every.rest },
		...KEEP.pages.map((address) => ({ address, every: every.rest })),
		...habits.filter((id) => !without.has(id)).flatMap((id) => KEEP.ofHabit.map((p) => ({ address: `/habits/${id}${p}`, every: every.rest })))
	];
}

/** A day a page may be drawn ahead for. */
export const mayAsk = (on: string, today: ISODate): boolean => /^\d{4}-\d\d-\d\d$/.test(on) && on > today && on <= addDays(today, KEEP.days);
