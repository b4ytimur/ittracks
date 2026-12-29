// A log that leads through itself: one thing to do in front of you at a time, and after each the next. What there is to
// step through, which step comes next and what is said of it. It knows places by what they show, not what they are, so a
// set, a round and a tick are led through alike. No Svelte here, so it can be tested.

import { effectiveUnit, TIME_BASE, type UnitTable } from '../units';
import { cap } from './run';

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
	/** What can hang on it: going on straight from it. None where nothing can. */
	more?: Offer | null;
}
export interface Part {
	/** Before it among other words: "↓". */
	mark: string;
	/** What it is after its set's number: "drop", "drop 2". */
	name: string;
	/** What one is, to skip it: "drop". */
	one: string;
	/** The seconds before it, in place of the place's rest; 0 goes straight on. */
	rest: number;
	/** What it is lightened to, where it is: "10 kg". */
	to: string;
}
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

export const stepsOf = (places: GuidePlace[]) => places.flatMap((p) => p.rows.map((r, row) => ({ key: p.key, row, done: r.done })));
export const sameStep = (a: Step | null, b: Step | null) => a?.key === b?.key && a?.row === b?.row;
const at = (steps: Step[], s: Step | null) => (s ? steps.findIndex((x) => sameStep(x, s)) : -1);
const step = (s: Step | undefined): Step | null => (s ? { key: s.key, row: s.row } : null);

/** The next one to do after `from`, then the ones left out before it; none once all are done. `from` itself comes last. */
export function nextOpen(places: GuidePlace[], from: Step | null): Step | null {
	const steps = stepsOf(places);
	const i = at(steps, from);
	return step([...steps.slice(i + 1), ...steps.slice(0, i + 1)].find((s) => !s.done));
}
/** Where to take a log up again: after what was done last in it, so a clock that rests before that one still does. */
export const goOn = (places: GuidePlace[]) => nextOpen(places, step(stepsOf(places).findLast((s) => s.done)));
/** Left out for now: the next one to do further on, or none, which is the end. */
export function skipped(places: GuidePlace[], from: Step): Step | null {
	const steps = stepsOf(places);
	return step(steps.slice(at(steps, from) + 1).find((s) => !s.done));
}
/** The same for all a place has left. */
export function skippedPlace(places: GuidePlace[], from: Step): Step | null {
	return step(stepsOf(places.slice(places.findIndex((p) => p.key === from.key) + 1)).find((s) => !s.done));
}
/** The one before, done or not; from the end (`null`) the last. */
export function before(places: GuidePlace[], from: Step | null): Step | null {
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
export function setsOf(p: GuidePlace): { row: GuideRow; k: number }[][] {
	const out: { row: GuideRow; k: number }[][] = [];
	p.rows.forEach((row, k) => (row.part && out.length ? out.at(-1)!.push({ row, k }) : out.push([{ row, k }])));
	return out;
}
/** Which of its place's sets a row belongs to, from 1. */
const setNumber = (p: GuidePlace, row: number) => setsOf(p).findIndex((s) => s.some((x) => x.k === row)) + 1;
/** How many sets there are and are done, and how many steps are left: a drop still to do is one, though its set is done. */
export function countOf(places: GuidePlace[]) {
	const sets = places.flatMap(setsOf);
	return { all: sets.length, done: sets.filter((s) => s[0].row.done).length, left: stepsOf(places).filter((s) => !s.done).length };
}
/** Which one of all sets it is, from 1. */
export function numberOf(places: GuidePlace[], s: Step): number {
	const i = places.findIndex((p) => p.key === s.key);
	return i < 0 ? 0 : places.slice(0, i).reduce((n, p) => n + setsOf(p).length, 0) + setNumber(places[i], s.row);
}
/**
 * The pause between a step that is done and the one that comes then: a drop's own when that hangs on this one, else
 * the rest of its place. None goes straight on.
 */
export function pauseBetween(places: GuidePlace[], from: Step, to: Step | null): { seconds: number; name: string } | null {
	const p = places.find((x) => x.key === from.key);
	if (!p || !to) return null;
	const part = to.key === from.key && to.row === from.row + 1 ? p.rows[to.row]?.part : null;
	return part ? (part.rest ? { seconds: part.rest, name: 'Short pause' } : null) : p.rest;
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
/** "Set 1 of 2", "Set 2, drop", or nothing for a place that is one thing. */
export function rowText(p: GuidePlace, row: number): string {
	if (!p.words) return '';
	const all = setsOf(p).length;
	const part = partName(p, row);
	return `${cap(p.words.one)} ${setNumber(p, row)}${part || (all > 1 ? ` of ${all}` : '')}`;
}
/** "Push-up, set 2", "Push-up, set 2, drop". */
export const stepText = (p: GuidePlace, row: number) => `${p.name}${p.words && (setsOf(p).length > 1 || p.rows[row]?.part) ? `, ${p.words.one} ${setNumber(p, row)}${partName(p, row)}` : ''}`;
