// A log that leads through itself: one thing to do in front of you at a time, and after each the next. What there is to
// step through, which step comes next and what is said of it. It knows places by what they show, not what they are, so a
// set, a round and a tick are led through alike. No Svelte here, so it can be tested.

import { effectiveUnit, TIME_BASE, type UnitTable } from '../units';
import type { Turn } from '../set-turn';
import { cap } from './run';
import { inOrder, matesOf, setRows, supersetWith, type TurnPlace, type TurnRow } from './turns';

export { matesOf, pauseBetween, straightOn } from './turns';

/** How a habit's log opens: the list with Start on top, or right at the first step. Off is no setting at all. */
export const OPENS = ['start', 'right'] as const;
/** The rests offered between two sets, in seconds; 0 is none. */
export const RESTS = [0, 15, 30, 45, 60, 90] as const;
export const MOST_REST = 3600;
/** Seconds to get into position before a held set counts. */
export const LEAD = 5;

/** A habit's setting. `rest`: the seconds after each set, for a Task without a rest of its own. */
export interface LogGuide {
	open: (typeof OPENS)[number];
	rest: number;
}

/** What a field of a row says of whether the row is held for a time. */
export interface HoldField {
	id: string;
	type: string;
	unit: string | null | undefined;
	better?: string | null;
}
const isTime = (f: HoldField, units: UnitTable) => f.type === 'duration' || (['number', 'count'].includes(f.type) && units.isTime(effectiveUnit(f)));
/** How many of a time field's unit a minute is. */
const perMinute = (f: HoldField, units: UnitTable) => units.factor(TIME_BASE, effectiveUnit(f)) ?? 1;
/**
 * The field that says how long a row is held: a time, or a plain number in a unit of time ("Seconds", in s). None where
 * less of it is better (a time to beat), nor where the row counts something too: ten reps of 5 s aren't over after 5 s.
 */
export function heldField<F extends HoldField>(fields: F[], units: UnitTable): F | undefined {
	if (fields.some((f) => f.type === 'count' && !isTime(f, units))) return undefined;
	return fields.find((f) => isTime(f, units) && f.better !== 'less');
}
/** The seconds a value of that field is, and the value that so many seconds are. */
export const secondsOf = (f: HoldField, value: unknown, units: UnitTable) => (typeof value === 'number' && value > 0 ? Math.max(1, Math.round((value / perMinute(f, units)) * 60)) : null);
export const valueOf = (f: HoldField, seconds: number, units: UnitTable) => Math.round((seconds / 60) * perMinute(f, units) * 1000) / 1000;

export interface GuideRow {
	done: boolean;
	/** What it holds, in words: "12 kg × 10". */
	text: string;
	/** What it was last time. */
	last: string;
	/** It is held for a time: how long, in seconds. */
	hold: number | null;
	/** What is written on it, as typed, and what was last time; none where it takes no note. */
	note: { text: string; last: string } | null;
	/** It hangs on the row before it, as part of the same set (a drop): how. None for a set of its own. */
	part?: Part | null;
	/** It leads up to the sets and is none of them (a warm-up): what. */
	lead?: Lead | null;
	/** It went to failure. */
	failed?: boolean;
	/** What can hang on it: going on straight from it. None where nothing can. */
	more?: Offer | null;
	/** Whose turn it is, where its set is done in turns with another Task's (a superset). */
	turn?: Turn | null;
}
export interface Part {
	/** Before it among other words: "↓". */
	mark: string;
	/** What it is after its set's number: "drop", "drop 2". */
	name: string;
	/** What one is, to skip it: "drop". */
	one: string;
	/** The seconds before it, in place of the place's rest; 0 goes straight on. */
	rest: number | null;
	/** What it is lightened to, where it is: "10 kg". */
	to: string;
}
/** `mark`: in place of a set's number, "W". `name`: "warm-up", "warm-up 2". `one`: what one is. */
export type Lead = Pick<Part, 'mark' | 'name' | 'one'>;
export interface Offer {
	/** What the button says: "Drop set", or "Drop to 10 kg" once it is there, or was last time. */
	label: string;
	/** It follows already, still to do: a press takes it away again. */
	on: boolean;
	/** What stands before it: an arrow for a drop, a plus for a few more. */
	mark: string;
}
export interface GuidePlace {
	/** The Task at its place: another one when it is swapped. */
	key: string;
	/** The place alone, which a swap keeps. */
	slot: string;
	name: string;
	/** What its rows are called; none where it is one thing to answer. */
	words: { one: string; many: string } | null;
	rows: GuideRow[];
	/** The rest after each of its rows. */
	rest: { seconds: number; name: string } | null;
	/** What is filled in once for all its rows: its name and what it holds. */
	once: { name: string; text: string } | null;
}
/** One step: a row of a place, or the whole of one that has no rows. */
export interface Step {
	key: string;
	row: number;
}

/** Every step, in the order it is done: in a superset a set of each, round by round. */
export function stepsOf(places: TurnPlace[]) {
	const rows = new Map(places.map((p) => [p.key, p.rows]));
	return inOrder(places).flatMap((s) => s.rows.map((row) => ({ key: s.key, row, done: rows.get(s.key)![row].done, round: s.round })));
}
export const sameStep = (a: Step | null, b: Step | null) => a?.key === b?.key && a?.row === b?.row;
const at = (steps: readonly Step[], s: Step | null) => (s ? steps.findIndex((x) => sameStep(x, s)) : -1);
const step = (s: Step | undefined): Step | null => (s ? { key: s.key, row: s.row } : null);

/** The next one to do after `from`, then the ones left out before it; none once all are done. `from` itself comes last. */
export function nextOpen(places: TurnPlace[], from: Step | null): Step | null {
	const steps = stepsOf(places);
	const i = at(steps, from);
	return step([...steps.slice(i + 1), ...steps.slice(0, i + 1)].find((s) => !s.done));
}
/** Where to take a log up again: after what was done last in it, so a clock that rests before that one still does. */
export const goOn = (places: GuidePlace[]) => nextOpen(places, step(stepsOf(places).findLast((s) => s.done)));
/** Left out for now: the next one to do further on, or none, which is the end. */
export function skipped(places: TurnPlace[], from: Step): Step | null {
	const steps = stepsOf(places);
	return step(steps.slice(at(steps, from) + 1).find((s) => !s.done));
}
/** The same for all a place has left. */
export function skippedPlace(places: TurnPlace[], from: Step): Step | null {
	const steps = stepsOf(places);
	return step(steps.slice(at(steps, from) + 1).find((s) => !s.done && s.key !== from.key));
}
/** The one before, done or not; from the end (`null`) the last. */
export function before(places: TurnPlace[], from: Step | null): Step | null {
	const steps = stepsOf(places);
	return step(from ? steps[at(steps, from) - 1] : steps.at(-1));
}
/**
 * Where a step is now that the places may have changed: there still, or at the Task that came to its place (a swap), at
 * the last row when it has fewer. None when its place is gone.
 */
export function stillAt(places: GuidePlace[], s: Step & { slot: string }): Step | null {
	const p = places.find((x) => x.key === s.key) ?? places.find((x) => x.slot === s.slot);
	return p?.rows.length ? { key: p.key, row: Math.min(s.row, p.rows.length - 1) } : null;
}

/** A place's rows by set, each with what hangs on it, and their numbers in the place. */
export function setsOf<R extends TurnRow>(p: { rows: R[] }): { row: R; k: number }[][] {
	return setRows(p.rows).map((s) => s.map((k) => ({ row: p.rows[k], k })));
}
/** A place's sets alone, without what leads up to them. */
const ownSets = <R extends TurnRow>(p: { rows: R[] }) => setsOf(p).filter(([x]) => !x.row.lead);
/** Which of its place's sets a row belongs to, from 1. */
const setNumber = (p: GuidePlace, row: number) => ownSets(p).findIndex((s) => s.some((x) => x.k === row)) + 1;
/** How many sets there are and are done, and how many steps are left: a drop or a warm-up still to do is one too. */
export function countOf(places: TurnPlace[]) {
	const sets = places.flatMap((p) => ownSets(p));
	return { all: sets.length, done: sets.filter((s) => s[0].row.done).length, left: stepsOf(places).filter((s) => !s.done).length };
}
/** Which one of all sets it is, from 1, in the order they are done; for what leads up to them, the one after it. */
export function numberOf(places: TurnPlace[], s: Step): number {
	const all = inOrder(places);
	const rows = new Map(places.map((p) => [p.key, p.rows]));
	const own = (x: (typeof all)[number]) => !rows.get(x.key)![x.rows[0]].lead;
	const at = all.findIndex((x) => x.key === s.key && x.rows.includes(s.row));
	return Math.min(all.filter(own).length, all.slice(0, at).filter(own).length + 1);
}
/** The bars over a step: for each place its sets, with what hangs on them in the same bar; a superset's rounds stand as one place's. */
export function barsOf(places: GuidePlace[]): { key: string; bars: (Step & { done: boolean })[][] }[] {
	const rows = new Map(places.map((p) => [p.key, p.rows]));
	const out: { key: string; group: string | null; round: string | null; bars: (Step & { done: boolean })[][] }[] = [];
	for (const s of inOrder(places)) {
		const steps = s.rows.map((row) => ({ key: s.key, row, done: rows.get(s.key)![row].done }));
		const last = out.at(-1);
		if (!last || (s.group ? last.group !== s.group : last.key !== s.key)) out.push({ key: s.key, group: s.group, round: s.round, bars: [steps] });
		else if (s.round && last.round === s.round) last.bars.at(-1)!.push(...steps);
		else {
			last.bars.push(steps);
			last.round = s.round;
		}
	}
	return out;
}
/** What the steps are called together: the Tasks' own word when every one is a row and they share it. */
export function wordOf(places: GuidePlace[], many = true): string {
	const words = new Set(places.map((p) => (p.words ? (many ? p.words.many : p.words.one) : '')));
	return words.size === 1 ? [...words][0] : '';
}

/** "3 of 9 sets", "3 of 9 done". */
export function countText(places: GuidePlace[]): string {
	const { all, done } = countOf(places);
	return `${done} of ${all} ${wordOf(places) || 'done'}`;
}
/** The button over the list: what it says and, under it, where it goes. None with nothing left to do. */
export function startText(places: GuidePlace[]): { label: string; line: string } | null {
	const { all, done } = countOf(places);
	const next = goOn(places);
	if (!next) return null;
	if (!done) return { label: 'Start', line: `${all} ${wordOf(places) || 'things'}, one at a time` };
	return { label: 'Go on', line: `With ${wordOf(places, false) || 'number'} ${numberOf(places, next)} of ${all}` };
}
const partName = (p: GuidePlace, row: number) => (p.rows[row]?.part ? `, ${p.rows[row].part!.name}` : '');
/** "Set 1 of 2", "Set 2, drop", "Warm-up", or nothing for a place that is one thing. */
export function rowText(p: GuidePlace, row: number): string {
	if (!p.words) return '';
	const lead = p.rows[row]?.lead;
	if (lead) return cap(lead.name);
	const all = ownSets(p).length;
	const part = partName(p, row);
	return `${cap(p.words.one)} ${setNumber(p, row)}${part || (all > 1 ? ` of ${all}` : '')}`;
}
/** "Superset with One-arm row": the others a place takes turns with; at a set, those with one in its round. */
export function turnsText(places: GuidePlace[], key: string, at?: Step): string {
	const sets = inOrder(places);
	const round = at && sets.find((s) => s.key === at.key && s.rows.includes(at.row))?.round;
	const others = matesOf(places, key).filter((p) => p.key !== key && (!at || (round && sets.some((s) => s.key === p.key && s.round === round))));
	return supersetWith(others.map((p) => p.name));
}
/** "Push-up, set 2", "Push-up, set 2, drop", "Push-up, warm-up". */
export function stepText(p: GuidePlace, row: number): string {
	const lead = p.rows[row]?.lead;
	if (lead) return `${p.name}, ${lead.name}`;
	return `${p.name}${p.words && (ownSets(p).length > 1 || p.rows[row]?.part) ? `, ${p.words.one} ${setNumber(p, row)}${partName(p, row)}` : ''}`;
}
