// Reduce mode for break habits: a daily or weekly limit, optionally tapering down over time.
import { daysBetween, addDays, weekStart, type ISODate } from './dates';

interface Plan {
	max: number;
	period: 'day' | 'week';
	/** Lower the limit by `by` every week or month, counted from `start`, never below 0. */
	taper: { by: number; every: 'week' | 'month'; floor?: number } | null;
	start: ISODate;
}
export interface Limit extends Plan {
	/** What it was before it was changed, oldest first: past days keep the limit they had. */
	earlier?: (Plan & { through: ISODate })[];
}

const sameLimit = (a: Pick<Plan, 'max' | 'period' | 'taper'>, b: Pick<Plan, 'max' | 'period' | 'taper'>) =>
	a.max === b.max && a.period === b.period && a.taper?.by === b.taper?.by && a.taper?.every === b.taper?.every && (a.taper?.floor ?? 0) === (b.taper?.floor ?? 0);

/**
 * The day a changed limit starts on: today; from a limit a week to another one the week as a whole goes by one of them,
 * so a higher one counts for this week already, and a lower one starts with the next (this one, when the limit was only made today).
 */
export function limitFrom(before: Limit | null | undefined, next: Pick<Plan, 'max' | 'period' | 'taper'>, today: ISODate): ISODate {
	const now = before && planOn(before, today);
	if (now?.period !== 'week' || next.period !== 'week') return today;
	const monday = weekStart(today);
	return next.max < limitOn(before!, today) && monday < today && now.start < today ? addDays(monday, 7) : monday;
}

/**
 * A changed limit or taper applies from today, or from the start of a week (limitFrom); the days before keep the one they
 * had. `since`: the day the habit counts from, which can be before the day its limit was made: those days were judged by
 * that limit too.
 */
export function changeLimit(before: Limit | null | undefined, next: Pick<Plan, 'max' | 'period' | 'taper'>, today: ISODate, since: ISODate = today): Limit {
	const { max, period, taper } = next;
	if (!before) return { max, period, taper, start: today };
	if (sameLimit(before, next)) return before;
	const earlier = before.earlier ?? [];
	const back = () => {
		const { through: _, ...was } = earlier.at(-1)!;
		return { ...was, ...(earlier.length > 1 ? { earlier: earlier.slice(0, -1) } : {}) };
	};
	// One that was to start next week never did: the change is from the one in force.
	if (before.start > today && earlier.length) return changeLimit(back(), next, today, since);
	if (before.start < today || (!earlier.length && since < today)) {
		const from = limitFrom(before, next, today);
		// It began this week, so the week goes by the new one from its start.
		if (before.start >= from && !(!earlier.length && since < from)) return { max, period, taper, start: before.start, ...(earlier.length ? { earlier } : {}) };
		const { earlier: _, ...was } = before;
		return { max, period, taper, start: from, earlier: [...earlier, { ...was, through: addDays(from, -1) }] };
	}
	// Changed again the same day, perhaps back to what it was yesterday.
	const last = earlier.at(-1);
	if (last && sameLimit(last, next)) return back();
	return { max, period, taper, start: before.start, ...(earlier.length ? { earlier } : {}) };
}

/** The limit a date goes by: today's, or the one it had then. */
export const planOn = (l: Limit, date: ISODate): Plan => l.earlier?.find((e) => date <= e.through) ?? l;

/** The limit that applies on a date. A week has one limit all week: a lower one starts with the next week. */
export function limitOn(l: Limit, date: ISODate): number {
	const p = planOn(l, date);
	return maxOn(p, periodStart(p, date));
}

function maxOn(l: Plan, date: ISODate): number {
	if (!l.taper || date < l.start) return l.max;
	const steps =
		l.taper.every === 'week'
			? Math.floor(daysBetween(l.start, date) / 7)
			: (Number(date.slice(0, 4)) - Number(l.start.slice(0, 4))) * 12 +
				Number(date.slice(5, 7)) -
				Number(l.start.slice(5, 7)) -
				(Number(date.slice(8, 10)) < Number(l.start.slice(8, 10)) ? 1 : 0);
	return Math.max(Math.min(l.taper.floor ?? 0, l.max), l.max - steps * l.taper.by);
}

/** The next date the limit drops, by its taper or by a lower one that starts then, and to what, within the next ~2 months. */
export function nextDrop(l: Limit, today: ISODate): { date: ISODate; max: number } | null {
	if (!l.taper && planOn(l, today) === l) return null;
	const now = limitOn(l, today);
	for (let i = 1; i <= 62; i++) {
		const d = addDays(today, i);
		const m = limitOn(l, d);
		if (m < now) return { date: d, max: m };
	}
	return null;
}

const periodStart = (l: Plan, d: ISODate) => (l.period === 'week' ? weekStart(d) : d);

/** Slips counted in the period that contains `date`, by the limit it had. */
export function usedIn(l: Limit, slips: { date: ISODate; count: number }[], date: ISODate): number {
	const p = planOn(l, date);
	const from = periodStart(p, date);
	const to = p.period === 'week' ? addDays(from, 6) : from;
	return slips.filter((s) => s.date >= from && s.date <= to).reduce((n, s) => n + s.count, 0);
}

/**
 * Did the slips logged on `date` stay within the limit? For a weekly limit this counts the
 * week's slips up to and including that day: days before the week goes over are within
 * the limit, and the day that goes over (and any later day with slips that week) is not.
 */
export function withinOn(l: Limit, slips: { date: ISODate; count: number }[], date: ISODate): boolean {
	const p = planOn(l, date);
	const from = periodStart(p, date);
	const used = slips.filter((s) => s.date >= from && s.date <= date).reduce((n, s) => n + s.count, 0);
	return used <= maxOn(p, from);
}

/** Whether a date's limit counts days or weeks: one changed from the one to the other keeps the days before it as they were. */
export const periodOn = (l: Limit, date: ISODate): Plan['period'] => planOn(l, date).period;

/** Was every day of the day or week that starts on `from` within the limit it had? */
export const periodWithin = (l: Limit, slips: { date: ISODate; count: number }[], from: ISODate, period: Plan['period'] = l.period): boolean =>
	Array.from({ length: period === 'week' ? 7 : 1 }, (_, i) => addDays(from, i)).every((d) => withinOn(l, slips, d));

/**
 * Whole periods in a row within the limit, counted back from the last finished one.
 * The current period counts too while it is still within the limit.
 */
export function withinStreak(
	l: Limit,
	slips: { date: ISODate; count: number }[],
	start: ISODate,
	today: ISODate
): number {
	const now = planOn(l, today);
	const step = now.period === 'week' ? 7 : 1;
	let n = 0;
	let d = periodStart(now, today);
	const first = periodStart(now, start);
	while (d >= first) {
		if (!periodWithin(l, slips, d, now.period)) break;
		n++;
		d = addDays(d, -step);
	}
	return n;
}
