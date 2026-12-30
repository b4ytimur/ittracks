// Change the plan, on a log: the plan's numbers and order, changed where they stand.
import type { HabitForm } from '#lib/forms.ts';
import { readNumber } from '../number-text';
import { oneMore, ownRows, rowsBySet, type RowState } from './run';

export type Plan = HabitForm['variants'];
type Slot = Plan[number]['slots'][number];

export const slotIn = (plan: Plan, id: string): Slot | undefined => plan.flatMap((v) => v.slots).find((s) => s.id === id);

/** The plan with these Slots in this order; any other keeps its place. */
export const inOrder = (plan: Plan, order: string[]): Plan =>
	plan.map((v) => {
		const mine = order.flatMap((id) => v.slots.filter((s) => s.id === id));
		let i = 0;
		return { ...v, slots: v.slots.map((s) => (order.includes(s.id) ? mine[i++] : s)) };
	});

export const withSlot = (plan: Plan, id: string, set: Partial<Slot>): Plan => plan.map((v) => ({ ...v, slots: v.slots.map((s) => (s.id === id ? { ...s, ...set } : s)) }));

export const withoutSlot = (plan: Plan, id: string): Plan => plan.map((v) => ({ ...v, slots: v.slots.filter((s) => s.id !== id) }));
/** A Task at the end of one Variant. */
export const withTask = (plan: Plan, variant: string, id: string, taskId: string): Plan =>
	plan.map((v) => (v.id === variant ? { ...v, slots: [...v.slots, { id, taskId, fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {} }] } : v));

/** The number in "4 sets", "62,5 kg" or "−3 °C", its sign kept; null when there is none. */
export function numberIn(text: string): number | null {
	const m = /(?<![\p{L}\d])-?\d+(?:[.,]\d+)*/u.exec(text.replace(/[−–]/g, '-'));
	const n = m ? readNumber(m[0]) : NaN;
	return Number.isFinite(n) ? n : null;
}

const UNIT_SECONDS: [RegExp, number][] = [
	[/^(?:h|hr|hrs|hours?)$/, 3600],
	[/^(?:m|min|mins|minutes?)$/, 60],
	[/^(?:s|sec|secs|seconds?)$/, 1]
];

/**
 * A time as typed, in seconds: "90 s", "2 min", "1 min 30 s", "1.5 min", "1:30" (minutes and seconds) or "1:02:30".
 * A bare number is in `bare` units. "No", "off", "none" and 0 are 0, a clock turned off. Null when there is no time.
 */
export function secondsIn(text: string, bare: 's' | 'min' = 's'): number | null {
	const t = text.trim().toLowerCase().replace(/(\d),(\d)/g, '$1.$2');
	if (/\b(?:no|off|none)\b/.test(t)) return 0;
	const clock = /(\d+):([0-5]\d)(?::([0-5]\d))?/.exec(t);
	if (clock) return clock[3] ? Number(clock[1]) * 3600 + Number(clock[2]) * 60 + Number(clock[3]) : Number(clock[1]) * 60 + Number(clock[2]);
	let total = 0;
	let any = false;
	let last = Infinity;
	for (const m of t.matchAll(/(\d+(?:\.\d+)?)\s*([a-z]+)?/g)) {
		const unit = m[2] ? UNIT_SECONDS.find(([re]) => re.test(m[2]))?.[1] : undefined;
		// A bare number after a bigger unit is the next one down ("1 min 30"); alone, it is in `bare` units.
		const each = unit ?? (last === 3600 ? 60 : last === 60 ? 1 : bare === 'min' ? 60 : 1);
		total += Number(m[1]) * each;
		last = each;
		any = true;
	}
	return any ? Math.round(total * 1000) / 1000 : null;
}

/** A clock between rows, said one way everywhere: "90 s", "2 min". */
export const clockText = (seconds: number) => (seconds % 60 ? `${seconds} s` : `${seconds / 60} min`);

/** What a plan number is: a count of rows, a target, a clock in seconds, or a time target in minutes. */
export type PlanKind = 'count' | 'number' | 'seconds' | 'minutes';

/** A plan number as typed, read for its kind; null when it holds none. */
export function planNumberIn(text: string, kind: PlanKind): number | null {
	if (kind === 'seconds') return secondsIn(text, 's');
	if (kind === 'minutes') {
		const s = secondsIn(text, 'min');
		return s === null ? null : Math.round((s / 60) * 1000) / 1000;
	}
	const n = numberIn(text);
	if (n === null) return null;
	return kind === 'count' ? Math.abs(n) : n;
}

/** A log's rows brought to a new count: only rows that aren't done come or go, from the end. */
export function toCount(rows: RowState[], n: number): RowState[] {
	const sets = rowsBySet(rows);
	const count = () => ownRows(sets.flat()).length;
	// A set with a row done, or a number typed into one, stays: a count never takes away what was put in.
	while (count() > n && sets.at(-1)!.every((r) => !r.done && !r.own?.length)) sets.pop();
	const out = sets.flat();
	for (let k = count(); k < n; k++) out.push(oneMore(out));
	return out;
}
