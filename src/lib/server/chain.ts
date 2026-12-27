// A habit's days as its chain shows them, over whole weeks up to this one, and the two figures that sum them up. The
// chain's own page draws them all; a habit's page on a phone draws the last five weeks.
import { asc, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence, slip } from './db/schema';
import type { ownedHabit } from './owned';
import { getSettings } from './settings';
import { pausesOf, settle } from './today';
import { missedDaysOver } from '#lib/engine/unlogged.ts';
import { pauseOn } from '#lib/engine/pause.ts';
import type { Schedule } from '#lib/engine/schedule.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { addDays, weekStart } from '#lib/engine/dates.ts';
import { chainCells } from '#lib/engine/chain.ts';
import { withinOn } from '#lib/engine/limit.ts';
import { describeStreak, streak, type StreakRule } from '#lib/engine/streak.ts';
import { habitStats } from '#lib/engine/stats.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import { breakDays, breakFigures, chainDays, doneFigures, trackedFigures, type ChainDay, type Figure } from '#lib/detail/chain-days.ts';

export interface Chain {
	/** Each day of the weeks, Monday first. */
	days: ChainDay[];
	figures: Figure[];
	/** The streak in a few words, '' where there is none to say. */
	summary: string;
}

export function chainOf(accountId: string, h: NonNullable<ReturnType<typeof ownedHabit>>, weeks: number, today: string): Chain {
	const from = addDays(weekStart(today), -7 * (weeks - 1));
	const to = addDays(weekStart(today), 6);

	if (h.direction === 'break') {
		const slips = db.select({ date: slip.date, count: slip.count, time: slip.time }).from(slip).where(eq(slip.habitId, h.id)).all();
		const { dayStart } = getSettings(accountId);
		// A day with slips is within the limit while the day's (or the week's, so far) total stays under it.
		return {
			days: breakDays(slips, from, to, today, h.startDate, (d) => !!h.limit && withinOn(h.limit, slips, d, dayStart)),
			figures: breakFigures(slips, h.startDate, today, h.limit, dayStart),
			summary: ''
		};
	}

	const schedule = h.schedule as ScheduleForm | null;
	// Days nobody logged become misses first, as Today would do.
	if (schedule) settle(accountId, h.id, schedule, today);
	const marks = db
		.select({ date: occurrence.date, status: occurrence.status, level: occurrence.level, variantId: occurrence.variantId, extra: occurrence.extra })
		.from(occurrence)
		.where(eq(occurrence.habitId, h.id))
		.orderBy(asc(occurrence.date))
		.all();
	const rule = h.streakRule as StreakRule;
	// A habit that ignores unlogged days still shows them, as "not logged" rather than "not due".
	const pauses = pausesOf(accountId);
	const unlogged =
		h.unlogged === 'ignore' && schedule
			? new Set(missedDaysOver(schedule as Schedule, h.earlierSchedules, marks, h.startDate, from, addDays(today, -1), (d) => !!pauseOn(pauses, h.id, d)).map((m) => m.date))
			: undefined;
	const days = chainDays(chainCells(marks, rule, from, to, today, { start: h.startDate, unlogged }));
	const stats = habitStats(marks, today);
	// A tracker's days are logged or not: no streak to sum them up.
	if (isTracker(h)) return { days, figures: trackedFigures(stats), summary: '' };
	const now = streak(marks, rule, { minimumCounts: h.minimumCounts, today });
	return { days, figures: doneFigures(now, rule, stats), summary: describeStreak(now, rule) };
}
