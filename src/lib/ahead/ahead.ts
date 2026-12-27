// Look ahead in words: where a day still to come is looked at, what every day has alike, and what each line says.
import { addDays, daysBetween, type ISODate } from '#lib/engine/dates.ts';
import { listTimes } from '#lib/detail/times.ts';
import type { AheadDay, AheadPage, AheadRow } from '#lib/server/ahead.ts';

/** How many days the page lists. */
export const AHEAD_DAYS = 14;
/** How far ahead a day can be looked at, as far as "due next" looks. */
export const AHEAD_MAX = 62;

/** Where a day still to come is looked at; null past the days it goes. */
export const aheadHref = (d: ISODate, today: ISODate): string | null => (d > today && daysBetween(today, d) <= AHEAD_MAX ? `/ahead?day=${d}` : null);

/** What a row says beside its name: when, which Variant, what is due inside it. */
export const rowSays = (r: AheadRow): string => [listTimes(r.times), r.variant, r.inside.join(', ')].filter(Boolean).join(' · ');
const same = (r: AheadRow) => `${r.habitId}|${rowSays(r)}`;

/** The rows every one of these days has alike, so a list of days says them once; none with fewer than two days. */
export function everyDay(days: AheadDay[]): AheadRow[] {
	if (days.length < 2) return [];
	return days[0].rows.filter((r) => days.every((d) => d.rows.some((x) => same(x) === same(r))));
}
/** A day's own rows, without those. */
export const ownRows = (day: AheadDay, daily: AheadRow[]): AheadRow[] => {
	const not = new Set(daily.map(same));
	return day.rows.filter((r) => !not.has(same(r)));
};

/** "3 times a week, 1 more this week" */
export const anyDaySays = (a: AheadPage['anyDay'][number]): string =>
	`${a.times === 1 ? 'once' : a.times === 2 ? 'twice' : `${a.times} times`} a ${a.period}, ${a.left ? `${a.left} more this ${a.period}` : `done for this ${a.period}`}`;

/** The day before and after one that is looked at: today itself is Today's, and it stops where it goes no further. */
export function beside(day: ISODate, today: ISODate): { before: { date: ISODate; href: string }; after: { date: ISODate; href: string } | null } {
	const before = addDays(day, -1), after = addDays(day, 1), on = aheadHref(after, today);
	return { before: { date: before, href: aheadHref(before, today) ?? '/' }, after: on ? { date: after, href: on } : null };
}
