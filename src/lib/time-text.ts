// A time typed into a number field kept in a time unit: "36:45", "1:02:30", "40 min 15 s", or a plain
// number already in the field's unit. Pure: the unit's worth comes from the account's table.
import { secondsIn } from './log/plan';
import { readNumber } from './number-text';
import type { UnitTable } from './units';

const PLAIN = /^-?\d+(?:[.,]\d+)*$/;
const TIME = /^(?:\d+:[0-5]\d(?::[0-5]\d)?|(?:\d+(?:[.,]\d+)?\s*(?:h|hrs?|hours?|m|mins?|minutes?|s|secs?|seconds?)\s*)+\d*)$/i;

/**
 * A time as typed, in a unit worth `per` minutes; null when it isn't one. A plain number is already in that unit.
 * "a:bb" is hours and minutes in a unit of an hour or more, minutes and seconds in any other; "a:bb:cc" is always
 * hours, minutes and seconds.
 */
export function timeIn(text: string, per: number): number | null {
	const t = text.trim().replace(/[−–]/g, '-');
	if (PLAIN.test(t)) return Number.isFinite(readNumber(t)) ? readNumber(t) : null;
	if (!TIME.test(t)) return null;
	const hm = per >= 60 ? /^(\d+):([0-5]\d)$/.exec(t) : null;
	const seconds = hm ? Number(hm[1]) * 3600 + Number(hm[2]) * 60 : secondsIn(t, 's');
	return seconds === null ? null : Math.round((seconds / 60 / per) * 1000) / 1000;
}

/** How a number field in this unit reads what is typed: a time reader for a time unit, none for any other. */
export function readerFor(unit: string, table: UnitTable): ((text: string) => number | null) | undefined {
	const u = table.isTime(unit) ? table.find(unit) : null;
	return u ? (text) => timeIn(text, u.per) : undefined;
}
