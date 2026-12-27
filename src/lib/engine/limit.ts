// Reduce mode for break habits: a daily or weekly limit, optionally tapering down over time, and optionally only on some
// weekdays or at some hours.
import { daysBetween, addDays, weekday, weekStart, type ISODate } from './dates';
import { dayOrder } from './day';

/** A stretch of the day between two clock times, both still in it. One left out: from the day's start, or to its end. */
export interface Hours {
	from: string | null;
	to: string | null;
}
/** How many are allowed, and when any are: what a person sets. */
export interface LimitRule {
	max: number;
	period: 'day' | 'week';
	/** Lower the limit by `by` every week or month, counted from the plan's start, never below 0. */
	taper: { by: number; every: 'week' | 'month'; floor?: number } | null;
	/** The weekdays any are allowed on, 0 is Monday; none are on the others. Left out: every day. */
	days?: number[] | null;
	/** The hours any are allowed in. Left out: all day. */
	hours?: Hours | null;
}
interface Plan extends LimitRule {
	/** The day its taper counts from. */
	start: ISODate;
}
export interface Limit extends Plan {
	/** What it was before it was changed, oldest first: past days keep the limit they had. */
	earlier?: (Plan & { through: ISODate })[];
}
/** What was logged: how many on a date, and when, where that was said. */
export interface Logged {
	date: ISODate;
	count: number;
	time?: string | null;
}

/** The same number for the same days of the week or hours, whichever way "any" is written. */
const daysKey = (r: LimitRule) => (r.days && new Set(r.days).size < 7 ? [...new Set(r.days)].sort().join() : '');
const hoursKey = (r: LimitRule) => (r.hours?.from || r.hours?.to ? `${r.hours.from ?? ''}-${r.hours.to ?? ''}` : '');
const sameAmount = (a: LimitRule, b: LimitRule) =>
	a.max === b.max && a.period === b.period && a.taper?.by === b.taper?.by && a.taper?.every === b.taper?.every && (a.taper?.floor ?? 0) === (b.taper?.floor ?? 0);
const sameTimes = (a: LimitRule, b: LimitRule) => daysKey(a) === daysKey(b) && hoursKey(a) === hoursKey(b);
export const sameLimit = (a: LimitRule, b: LimitRule) => sameAmount(a, b) && sameTimes(a, b);

/** The rule alone, as it is kept: days and hours only where they leave something out. */
const ruleOf = (r: LimitRule): LimitRule => ({
	max: r.max,
	period: r.period,
	taper: r.taper,
	...(daysKey(r) ? { days: [...new Set(r.days)].sort() } : {}),
	...(hoursKey(r) ? { hours: { from: r.hours!.from || null, to: r.hours!.to || null } } : {})
});

/** The first day the limit now set goes by. Its taper can count from before that (changeLimit). */
const since = (l: Limit): ISODate => (l.earlier?.length ? addDays(l.earlier.at(-1)!.through, 1) : l.start);

/**
 * The day a changed limit starts on: today; from a limit a week to another one the week as a whole goes by one of them,
 * so a higher one counts for this week already, and a lower one starts with the next (this one, when the limit was only made today).
 * Its days and hours are looked at day by day, so when they change the days before today keep theirs.
 */
export function limitFrom(before: Limit | null | undefined, next: LimitRule, today: ISODate): ISODate {
	const now = before && planOn(before, today);
	if (now?.period !== 'week' || next.period !== 'week' || sameAmount(now, next)) return today;
	const monday = weekStart(today);
	if (next.max < limitOn(before!, today) && monday < today && now.start < today) return addDays(monday, 7);
	return sameTimes(now, next) ? monday : today;
}

/**
 * A changed limit or taper applies from today, or from the start of a week (limitFrom); the days before keep the one they
 * had. `from`: the day the habit counts from, which can be before the day its limit was made: those days were judged by
 * that limit too. A taper starts again with a new number; with only new days or hours it counts on.
 */
export function changeLimit(before: Limit | null | undefined, next: LimitRule, today: ISODate, from: ISODate = today): Limit {
	const rule = ruleOf(next);
	if (!before) return { ...rule, start: today };
	if (sameLimit(before, next)) return before;
	const earlier = before.earlier ?? [];
	const last = earlier.at(-1);
	const back = (): Limit => {
		const { through: _, ...was } = last!;
		return { ...was, ...(earlier.length > 1 ? { earlier: earlier.slice(0, -1) } : {}) };
	};
	const began = since(before);
	// One that was to start next week never did: the change is from the one in force.
	if (began > today && last) return changeLimit(back(), next, today, from);
	const start = (fresh: ISODate) => (sameAmount(before, next) ? before.start : last && sameAmount(last, next) ? last.start : fresh);
	const instead = (): Limit => ({ ...rule, start: start(began), ...(last ? { earlier } : {}) });
	if (began < today || (!last && from < today)) {
		const first = limitFrom(before, next, today);
		// It began this week, so the week goes by the new one from its start.
		if (began >= first && !(!last && from < first)) return instead();
		const { earlier: _, ...was } = before;
		return { ...rule, start: sameAmount(before, next) ? before.start : first, earlier: [...earlier, { ...was, through: addDays(first, -1) }] };
	}
	// Changed again the same day, perhaps back to what it was yesterday.
	return last && sameLimit(last, next) ? back() : instead();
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

/** Whether any are allowed on a date: it is one of the limit's days. */
export function openOn(l: Limit, date: ISODate): boolean {
	const { days } = planOn(l, date);
	return !days || days.includes(weekday(date));
}
/** The hours any are allowed in on a date, null: all day. */
export const hoursOn = (l: Limit, date: ISODate): Hours | null => planOn(l, date).hours ?? null;
/** How many the day or week of a date has room for: none on a day a daily limit leaves out. */
export const roomOn = (l: Limit, date: ISODate): number => (periodOn(l, date) === 'day' && !openOn(l, date) ? 0 : limitOn(l, date));

/** Whether a clock time is in the hours, by the order of a day that starts at `dayStart`: 00:30 is late, not early, when it starts at 4. */
function inHours({ from, to }: Hours, time: string, dayStart: string): boolean {
	const at = (clock: string) => dayOrder(clock, dayStart);
	const [t, a, b] = [at(time), from ? at(from) : 0, to ? at(to) : 1439];
	// 20:00 to 02:00 goes on past the end of a day.
	return a <= b ? t >= a && t <= b : t >= a || t <= b;
}

/** Slips counted in the period that contains `date`, by the limit it had. */
export function usedIn(l: Limit, slips: Logged[], date: ISODate): number {
	const p = planOn(l, date);
	const from = periodStart(p, date);
	const to = p.period === 'week' ? addDays(from, 6) : from;
	return slips.filter((s) => s.date >= from && s.date <= to).reduce((n, s) => n + s.count, 0);
}

/** What of a limit wasn't kept: how many, on which days, or in which hours. */
export type Broken = 'max' | 'days' | 'hours';

/**
 * What the slips logged on `date` broke, or null. For a weekly limit the number counts the week's slips up to and
 * including that day: days before the week goes over are within the limit, and the day that goes over (and any later day
 * with slips that week) is not. A slip on a day that isn't one of the limit's, or outside its hours, breaks it on that
 * day alone; one with no time counts as inside them.
 */
export function brokenOn(l: Limit, slips: Logged[], date: ISODate, dayStart = '00:00'): Broken | null {
	const p = planOn(l, date);
	const from = periodStart(p, date);
	const used = slips.filter((s) => s.date >= from && s.date <= date).reduce((n, s) => n + s.count, 0);
	const own = slips.filter((s) => s.date === date);
	if (own.length && !openOn(l, date)) return 'days';
	if (used > maxOn(p, from)) return 'max';
	return p.hours && own.some((s) => s.time && !inHours(p.hours!, s.time, dayStart)) ? 'hours' : null;
}

/** Did the slips logged on `date` stay within the limit? */
export const withinOn = (l: Limit, slips: Logged[], date: ISODate, dayStart?: string): boolean => !brokenOn(l, slips, date, dayStart);

/** What the day or week of a date broke up to that date, the number first: a week once broken stays so. */
export function brokenIn(l: Limit, slips: Logged[], date: ISODate, dayStart?: string): Broken | null {
	const found: (Broken | null)[] = [];
	for (let d = periodStart(planOn(l, date), date); d <= date; d = addDays(d, 1)) found.push(brokenOn(l, slips, d, dayStart));
	return found.includes('max') ? 'max' : (found.find((b) => b) ?? null);
}

/** Whether a date's limit counts days or weeks: one changed from the one to the other keeps the days before it as they were. */
export const periodOn = (l: Limit, date: ISODate): Plan['period'] => planOn(l, date).period;

/** Was every day of the day or week that starts on `from` within the limit it had? */
export const periodWithin = (l: Limit, slips: Logged[], from: ISODate, period: Plan['period'] = l.period, dayStart?: string): boolean =>
	Array.from({ length: period === 'week' ? 7 : 1 }, (_, i) => addDays(from, i)).every((d) => withinOn(l, slips, d, dayStart));

/**
 * Whole periods in a row within the limit, counted back from the last finished one.
 * The current period counts too while it is still within the limit.
 */
export function withinStreak(l: Limit, slips: Logged[], start: ISODate, today: ISODate, dayStart?: string): number {
	const now = planOn(l, today);
	const step = now.period === 'week' ? 7 : 1;
	let n = 0;
	let d = periodStart(now, today);
	const first = periodStart(now, start);
	while (d >= first) {
		if (!periodWithin(l, slips, d, now.period, dayStart)) break;
		n++;
		d = addDays(d, -step);
	}
	return n;
}
