// The reminder loop: once a minute, ask dueBetween what is due over the last two hours, claim
// each reminder so it goes out once, make sure its day exists and is still due, then hand it to
// the notifier. What is due is decided in $lib/reminders/due.ts; how it is sent, in notify.ts.
import { and, eq, isNotNull } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence, reminderSent } from './db/schema';
import { getSettings } from './settings';
import { ensureToday } from './today';
import { notifier, type Notifier } from './notify';
import { dueBetween, LATE_LIMIT_MIN, type Due, type DueHabit, type DueSource } from '$lib/reminders/due';
import { SNOOZE_MIN } from '$lib/reminder';
import { minutesOf } from '$lib/engine/day';
import type { ScheduleForm } from '$lib/forms';

type Row = DueHabit & { schedule: ScheduleForm | null };

/** The database as dueBetween reads it, for the accounts the notifier can reach. */
export function dbSource(n: Notifier): DueSource<Row> {
	return {
		accounts: () =>
			n.recipients().map((id) => {
				const s = getSettings(id);
				return { id, timeZone: s.timeZone, dayStart: s.dayStart ?? '00:00', ranges: s.ranges };
			}),
		habits: (accountId) =>
			db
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
					scoring: h.scoring
				})),
		sent: (habitId, date) => db.select({ againAt: reminderSent.againAt }).from(reminderSent).where(and(eq(reminderSent.habitId, habitId), eq(reminderSent.date, date))).get() ?? null,
		status: (habitId, date) => {
			const rows = db.select({ status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).all();
			return rows.length ? (rows.some((r) => r.status === 'due') ? 'due' : rows[0].status) : null;
		}
	};
}

/**
 * Claims a reminder: only the caller whose write changed a row sends it, so two loops (or a loop
 * and a restart) never send the same one twice.
 */
function claim(d: Due): boolean {
	const where = and(eq(reminderSent.habitId, d.habit.id), eq(reminderSent.date, d.date));
	if (d.again) return db.update(reminderSent).set({ againAt: null }).where(and(where, isNotNull(reminderSent.againAt))).run().changes === 1;
	return db.insert(reminderSent).values({ habitId: d.habit.id, date: d.date }).onConflictDoNothing().run().changes === 1;
}

/** Sends every reminder that is due now. Runs once a minute. */
export async function runReminders(n: Notifier = notifier(), at = new Date()) {
	for (const d of dueBetween(dbSource(n), new Date(at.getTime() - LATE_LIMIT_MIN * 60_000), at)) {
		if (!d.habit.schedule || !claim(d)) continue;
		const occ = ensureToday(d.accountId, d.habit.id, d.habit.schedule, d.date);
		if (!occ || occ.status !== 'due') continue;
		await n.send(d.accountId, { ...d.msg, occurrenceId: occ.id });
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
