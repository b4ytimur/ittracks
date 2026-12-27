// The reminder loop: once a minute, ask dueBetween what is due over the last two hours, claim
// each reminder so it goes out once (and records when), make sure its day exists and is still
// due, then hand it to the notifier. What is due is decided in #lib/reminders/due.ts; how it is sent, in notify.ts.
import { and, eq, isNull, type SQL } from 'drizzle-orm';
import type { SQLiteColumn } from 'drizzle-orm/sqlite-core';
import { db } from './db';
import { habit, occurrence, reminderSent } from './db/schema';
import { getSettings, getViews } from './settings';
import { ensureToday } from './today';
import { clocksOn, timesPlanned } from './moments';
import { claimReminder, loadTodos } from './todos';
import { isHidden } from '#lib/views.ts';
import { notifier, type Notifier } from './notify';
import { hasPasscode } from './private-lock';
import { privateHabitIds } from './core/private';
import { dueBetween, LATE_LIMIT_MIN, type Due, type DueHabit, type DueSource } from '#lib/reminders/due.ts';
import { SNOOZE_MIN } from '#lib/reminder.ts';
import { dayOrder, minutesOf, timeIn, todayIn } from '#lib/engine/day.ts';
import type { ScheduleForm } from '#lib/forms.ts';

type Row = DueHabit & { schedule: ScheduleForm | null };

/** The database as dueBetween reads it, for the accounts the notifier can reach. */
export function dbSource(n: Notifier): DueSource<Row> {
	return {
		accounts: () =>
			n.recipients().map((id) => {
				const s = getSettings(id);
				return { id, timeZone: s.timeZone, dayStart: s.dayStart ?? '00:00', ranges: s.ranges };
			}),
		habits: (accountId) => {
			// Private habits behind a passcode are due as "a private habit": a lock screen is anyone's to read.
			const hidden = hasPasscode(accountId) ? privateHabitIds(accountId) : new Set<string>();
			const asPrivate = getSettings(accountId).privateQuiet ? 'quiet' : true;
			return db
				.select()
				.from(habit)
				.where(and(eq(habit.accountId, accountId), eq(habit.remind, true), eq(habit.archived, false)))
				.all()
				.map((h) => ({
					id: h.id,
					name: h.name,
					direction: h.direction,
					scheduled: !!h.schedule,
					schedule: (h.schedule as ScheduleForm | null) ?? null,
					cue: h.cue,
					reminder: h.reminder,
					levels: h.levels,
					scoring: h.scoring,
					times: timesPlanned(accountId, h.id),
					private: hidden.has(h.id) && asPrivate
				}));
		},
		sent: (habitId, date) =>
			db
				.select({ againAt: reminderSent.againAt, sentAt: reminderSent.sentAt })
				.from(reminderSent)
				.where(and(eq(reminderSent.habitId, habitId), eq(reminderSent.date, date)))
				.get() ?? null,
		moments: (habitId, date) => {
			const o = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();
			const accountId = o && db.select({ a: habit.accountId }).from(habit).where(eq(habit.id, habitId)).get()?.a;
			return accountId ? clocksOn(accountId, o) : null;
		},
		status: (habitId, date) => {
			const rows = db.select({ status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).all();
			return rows.length ? (rows.some((r) => r.status === 'due') ? 'due' : rows[0].status) : null;
		}
	};
}

const same = (col: SQLiteColumn, v: string | null | undefined): SQL => (v == null ? isNull(col) : eq(col, v));

/**
 * Claims a reminder by changing the day's row from what dueBetween read to sent-at-`at`: only the
 * caller whose write changed it sends, so two loops (or a loop and a restart) never send the same
 * one twice. A snooze's return and a moved time are the same compare-and-set.
 */
function claim(d: Due, at: Date): boolean {
	const sentAt = at.toISOString();
	if (!d.prev) return db.insert(reminderSent).values({ habitId: d.habit.id, date: d.date, sentAt }).onConflictDoNothing().run().changes === 1;
	const where = and(eq(reminderSent.habitId, d.habit.id), eq(reminderSent.date, d.date), same(reminderSent.againAt, d.prev.againAt), same(reminderSent.sentAt, d.prev.sentAt));
	return db.update(reminderSent).set({ againAt: null, sentAt }).where(where).run().changes === 1;
}

/** Sends every reminder that is due now. Runs once a minute. */
export async function runReminders(n: Notifier = notifier(), at = new Date()) {
	for (const d of dueBetween(dbSource(n), new Date(at.getTime() - LATE_LIMIT_MIN * 60_000), at)) {
		if (!d.habit.schedule || !claim(d, at)) continue;
		const occ = ensureToday(d.accountId, d.habit.id, d.habit.schedule, d.date);
		if (!occ || occ.status !== 'due') continue;
		// The day's Variant may not have this time, which only shows once the day is there.
		if (d.at && !clocksOn(d.accountId, occ).some((m) => m.clock === d.at && !m.done)) continue;
		await n.send(d.accountId, { ...d.msg, occurrenceId: occ.id });
	}
	for (const accountId of n.recipients()) await remindTodos(n, accountId, at);
}

/** To-dos with a time: each says its own words once, when its time comes. One this late is dropped, as a habit's is. */
async function remindTodos(n: Notifier, accountId: string, at: Date) {
	if (isHidden(getViews(accountId), 'todos')) return;
	const s = getSettings(accountId);
	const start = s.dayStart ?? '00:00';
	const today = todayIn(s.timeZone, start, at);
	const now = dayOrder(timeIn(s.timeZone, at), start);
	for (const t of loadTodos(accountId, today)) {
		if (t.doneOn || !t.time || t.date !== today) continue;
		const late = now - dayOrder(t.time, start);
		if (late < 0 || late > LATE_LIMIT_MIN || !claimReminder(t)) continue;
		await n.send(accountId, { title: t.text, body: t.time, url: '/', tag: `todo-${t.id}` });
	}
}

const clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** Ask for the reminder again in 30 minutes. */
export function snooze(habitId: string, date: string, now: string) {
	const againAt = clock(Math.min(minutesOf(now) + SNOOZE_MIN, 23 * 60 + 59));
	db.insert(reminderSent)
		.values({ habitId, date, againAt })
		.onConflictDoUpdate({ target: [reminderSent.habitId, reminderSent.date], set: { againAt } })
		.run();
}

/** Starts the once-a-minute loop with this notifier. Returns its stop function. */
export function startReminders(n: Notifier = notifier()): () => void {
	n.start();
	const timer = setInterval(() => {
		runReminders(n).catch((e) => console.error('Reminders failed', e));
	}, 60_000);
	timer.unref?.();
	return () => clearInterval(timer);
}
