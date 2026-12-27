// The user's day: when it starts, and its named parts ("Morning 05:00 to 11:00").
import { addDays, type ISODate } from './dates';

/** A named part of the day. Ranges may wrap past midnight: 22:00 to 04:00. */
export interface DayRange {
	name: string;
	/** HH:MM */
	start: string;
	/** HH:MM, exclusive */
	end: string;
}

export const minutesOf = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The date a moment belongs to when the day starts at `dayStart`, given the calendar
 * date and clock time there. With a 04:00 start, 01:30 on the 5th still counts as the 4th.
 */
export function logicalDate(calendarDate: ISODate, clock: string, dayStart = '00:00'): ISODate {
	return minutesOf(clock) < minutesOf(dayStart) ? addDays(calendarDate, -1) : calendarDate;
}

/**
 * A clock or a calendar for each time zone asked for, kept: making one takes far longer than asking it, and Stats asks
 * for every log there is. With no zone it is this device's own, which can change while a page is open, so that isn't kept.
 */
function perZone(locale: string, how: Intl.DateTimeFormatOptions) {
	const kept = new Map<string, Intl.DateTimeFormat>();
	return (timeZone: string | undefined): Intl.DateTimeFormat => {
		const known = timeZone && kept.get(timeZone);
		if (known) return known;
		const made = new Intl.DateTimeFormat(locale, { ...how, timeZone });
		if (timeZone) kept.set(timeZone, made);
		return made;
	};
}
const clockIn = perZone('en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
const calendarIn = perZone('en-CA', {});

/** The time now in a time zone, as HH:MM. */
export function timeIn(timeZone: string | undefined, at = new Date()): string {
	try {
		return clockIn(timeZone).format(at);
	} catch {
		return at.toISOString().slice(11, 16);
	}
}

/**
 * Today's date in a time zone, as YYYY-MM-DD. Before `dayStart` (HH:MM) it is still yesterday,
 * so a late log counts for the day it belongs to.
 */
export function todayIn(timeZone: string | undefined, dayStart = '00:00', at = new Date()): string {
	let date: string;
	try {
		date = calendarIn(timeZone).format(at);
	} catch {
		date = at.toISOString().slice(0, 10);
	}
	return logicalDate(date, timeIn(timeZone, at), dayStart);
}

/** Is a clock time inside a range? */
export function inRange(r: DayRange, clock: string): boolean {
	const t = minutesOf(clock);
	const a = minutesOf(r.start);
	const b = minutesOf(r.end);
	return a <= b ? t >= a && t < b : t >= a || t < b;
}

/** The first range a clock time falls in, or null. */
export function rangeAt(ranges: DayRange[], clock: string): DayRange | null {
	return ranges.find((r) => inRange(r, clock)) ?? null;
}

/**
 * Minutes from the start of the user's day, so habits sort in the order the day is lived:
 * with a 04:00 start, 23:00 comes before 01:00.
 */
export function dayOrder(clock: string, dayStart = '00:00'): number {
	return (minutesOf(clock) - minutesOf(dayStart) + 1440) % 1440;
}

/** When a cue puts a habit in the day: its clock time, else the start of its part of the day, else null. */
export function cueClock(cue: { time?: string | null; range?: string | null } | null | undefined, ranges: DayRange[]): string | null {
	if (cue?.time) return cue.time;
	return (cue?.range && ranges.find((r) => r.name === cue.range)?.start) || null;
}

/** A habit that asks before it is logged long before its time: that time (the start of a part of the day, by its name) and the hours. */
export interface AsksEarly {
	at: string;
	part: string | null;
	hours: number;
	dayStart: string;
}
type Timed = { cue: { time: string | null; range?: string | null; askEarly?: number | null } | null; parentId?: string | null };

/** What a habit asks by: its own time, or without one that of the routine or group it is in. Null when that one doesn't ask. */
export function asksEarly(h: Timed, above: (id: string) => Timed | null | undefined, ranges: DayRange[], dayStart = '00:00'): AsksEarly | null {
	for (let x: Timed | null | undefined = h; x; x = x.parentId ? above(x.parentId) : null) {
		const at = cueClock(x.cue, ranges);
		if (at) return x.cue!.askEarly ? { at, part: x.cue!.time ? null : x.cue!.range!, hours: x.cue!.askEarly, dayStart } : null;
	}
	return null;
}

/** Logging it now, today, is one to ask about: longer before its time than it allows. */
export const isEarly = (asks: AsksEarly | null | undefined, now: string): asks is AsksEarly =>
	!!asks && dayOrder(asks.at, asks.dayStart) - dayOrder(now, asks.dayStart) > asks.hours * 60;

/** A clock time still to come today, `now` being the time now and the day starting at `dayStart`. */
export const stillAhead = (clock: string, now: string, dayStart = '00:00') => dayOrder(clock, dayStart) > dayOrder(now, dayStart);

/** Suggested ranges, offered during setup. */
export const DEFAULT_RANGES: DayRange[] = [
	{ name: 'Morning', start: '05:00', end: '11:00' },
	{ name: 'Afternoon', start: '11:00', end: '17:00' },
	{ name: 'Evening', start: '17:00', end: '22:00' },
	{ name: 'Night', start: '22:00', end: '05:00' }
];

/** The parts of the day times are read in (Stats, slip times): the user's own, or the suggested ones while they have none. */
export const dayParts = (ranges: readonly DayRange[]): readonly DayRange[] => (ranges.length ? ranges : DEFAULT_RANGES);

const HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;

/**
 * A part of the day named twice in a form (case doesn't count), or null. Saving would keep
 * only the first and move the other's habits to it, so the form is refused instead.
 */
export function duplicateRange(f: FormData): string | null {
	const seen = new Set<string>();
	for (const raw of f.getAll('rangeName').map(String)) {
		const n = raw.trim().slice(0, 40).toLowerCase();
		if (!n) continue;
		if (seen.has(n)) return raw.trim();
		seen.add(n);
	}
	return null;
}

/** Ranges posted as rangeName/rangeStart/rangeEnd fields; incomplete rows and repeated names are dropped. */
export function readRanges(f: FormData): DayRange[] {
	const names = f.getAll('rangeName').map(String);
	const starts = f.getAll('rangeStart').map(String);
	const ends = f.getAll('rangeEnd').map(String);
	return names
		.map((n, i) => ({ name: n.trim().slice(0, 40), start: starts[i] ?? '', end: ends[i] ?? '' }))
		.filter((r) => r.name && HHMM.test(r.start) && HHMM.test(r.end) && r.start !== r.end)
		.filter((r, i, all) => all.findIndex((x) => x.name.toLowerCase() === r.name.toLowerCase()) === i)
		.slice(0, 12);
}
