// Focus time: the focus timer's stretches that went to no habit (lib/focus/clock.ts, an aim of null). Kept per account
// and day, shown in History under that day and never on Today; each can be given to one of the day's timed habits, whole,
// or deleted. Every change here can be taken back: a stretch comes back under its own id.
import { and, asc, eq, gte, inArray, isNull, lte } from 'drizzle-orm';
import { db } from './db';
import { focusTime, habit, occurrence } from './db/schema';
import { getSettings } from './settings';
import { loadToday } from './today';
import { timedFor, type Timed } from './progress';
import { todayIn } from '#lib/engine/day.ts';

export type FocusWhy = (typeof focusTime.$inferSelect)['why'];
export const FOCUS_WHYS: readonly FocusWhy[] = ['round', 'stop', 'break', 'mode', 'switch'];

export interface FocusLine {
	id: string;
	date: string;
	/** When it ended, in ms; it ran for `minutes` before that. */
	end: number;
	minutes: number;
	why: FocusWhy;
}

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const LINE = { id: focusTime.id, date: focusTime.date, end: focusTime.end, minutes: focusTime.minutes, why: focusTime.why };

/** A stretch as a form sends it (id, end, minutes, why), or what is wrong with it. */
export function readStretch(f: { id: string; end: string; minutes: string; why: string }, now = Date.now()): Omit<FocusLine, 'date'> | string {
	const minutes = Number(f.minutes);
	const end = Number(f.end);
	if (!ID.test(f.id)) return 'That focus time has no id.';
	if (!Number.isInteger(minutes) || minutes < 1 || minutes > 24 * 60) return 'Minutes: a whole number from 1, at most a day.';
	// A device's clock can be a little ahead; a stretch can't end days from now.
	if (!Number.isInteger(end) || end <= 0 || end > now + 86_400_000) return 'When it ended can’t be read.';
	if (!FOCUS_WHYS.includes(f.why as FocusWhy)) return 'How it ended can’t be read.';
	return { id: f.id, end, minutes, why: f.why as FocusWhy };
}

/** The user's day a moment falls on (their time zone and day start). */
export function dayOf(accountId: string, at: number, tz?: string): string {
	const s = getSettings(accountId);
	return todayIn(tz || s.timeZone, s.dayStart ?? '00:00', new Date(at));
}

export function focusLine(accountId: string, id: string): FocusLine | null {
	return db.select(LINE).from(focusTime).where(and(eq(focusTime.id, id), eq(focusTime.accountId, accountId))).get() ?? null;
}

/**
 * Keep a stretch, on the day it ended. Its id is the round's, so one sent twice is kept once; `fresh` says whether this
 * call added it. A round cut short on the device that ran it takes the place of the whole one another device kept for it
 * meanwhile. Null when the id is another account's.
 */
export function keepFocus(accountId: string, s: Omit<FocusLine, 'date'>, tz?: string): { line: FocusLine; fresh: boolean } | null {
	const date = dayOf(accountId, s.end, tz);
	const r = db.insert(focusTime).values({ id: s.id, accountId, date, end: s.end, minutes: s.minutes, why: s.why }).onConflictDoNothing().run();
	const line = focusLine(accountId, s.id);
	if (line && !r.changes && line.why === 'round' && s.why !== 'round') {
		db.update(focusTime).set({ date, end: s.end, minutes: s.minutes, why: s.why }).where(eq(focusTime.id, s.id)).run();
		return { line: { ...s, date }, fresh: false };
	}
	return line ? { line, fresh: r.changes > 0 } : null;
}

/** Delete a stretch; what it was, so an Undo can keep it again, or null when it is gone already. */
export function dropFocus(accountId: string, id: string): FocusLine | null {
	const line = focusLine(accountId, id);
	if (!line) return null;
	db.delete(focusTime).where(and(eq(focusTime.id, id), eq(focusTime.accountId, accountId))).run();
	return line;
}

/** Each day's stretches, earliest first. */
export function focusByDay(accountId: string, dates: readonly string[]): Map<string, FocusLine[]> {
	const out = new Map<string, FocusLine[]>();
	for (let i = 0; i < dates.length; i += 500)
		for (const l of db
			.select(LINE)
			.from(focusTime)
			.where(and(eq(focusTime.accountId, accountId), inArray(focusTime.date, dates.slice(i, i + 500))))
			.orderBy(asc(focusTime.end))
			.all())
			out.set(l.date, [...(out.get(l.date) ?? []), l]);
	return out;
}

/** Every day with focus time between two dates (inclusive). */
export function focusDays(accountId: string, from: string, to: string): Map<string, FocusLine[]> {
	const out = new Map<string, FocusLine[]>();
	for (const l of db
		.select(LINE)
		.from(focusTime)
		.where(and(eq(focusTime.accountId, accountId), gte(focusTime.date, from), lte(focusTime.date, to)))
		.orderBy(asc(focusTime.end))
		.all())
		out.set(l.date, [...(out.get(l.date) ?? []), l]);
	return out;
}

/** Minutes of focus time on a day: what the timer's picker says beside Focus time. */
export function focusMinutes(accountId: string, date: string): number {
	return (focusByDay(accountId, [date]).get(date) ?? []).reduce((a, l) => a + l.minutes, 0);
}

/** A habit focus time can be given to: one whose log that day has a time field, with what it holds so far. */
export type TimedHabit = { habitId: string; name: string; occurrence: string; date: string } & Timed;

/**
 * The habits whose log on a day has a time field (progress.ts timedFor): today's as the timer's picker offers them (due
 * or done, in Today's order), an earlier day's that are done, missed or still due.
 */
export function timedOn(accountId: string, date: string, today: string): TimedHabit[] {
	if (date === today)
		return loadToday(accountId, today)
			.build.filter((b) => b.timed && b.occurrence && (b.occurrence.status === 'due' || b.occurrence.status === 'done'))
			.map((b) => ({ habitId: b.habitId, name: b.name, occurrence: b.occurrence!.id, date, ...b.timed! }));
	const rows = db
		.select({ o: occurrence, name: habit.name })
		.from(occurrence)
		.innerJoin(habit, eq(occurrence.habitId, habit.id))
		.where(
			and(
				eq(habit.accountId, accountId),
				eq(occurrence.date, date),
				inArray(occurrence.status, ['due', 'done', 'missed']),
				eq(habit.archived, false),
				isNull(habit.deleteAfter)
			)
		)
		.orderBy(asc(habit.sortOrder), asc(habit.name))
		.all();
	const timed = timedFor(
		rows.map((r) => r.o),
		accountId
	);
	return rows.flatMap((r) => {
		const t = timed.get(r.o.id);
		return t ? [{ habitId: r.o.habitId, name: r.name, occurrence: r.o.id, date, ...t }] : [];
	});
}
