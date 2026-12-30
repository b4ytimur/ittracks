// How a log runs: which row is open, what the rows still to do become when a number changes, and
// what a row says. No Svelte here, so it can be tested.

import { inReadingOrder, joinRow } from '../rowtext';
import { bySet, KIND, kindOf, partners, seatName, seatsOf, setsIn, setTexts, withoutKind, type SetKind } from '../set-kind';
import { asPlan, noteOf, withNote } from '../row-note';
import { withFailed } from '../to-failure';
import { unitFor } from '../stats/format';

export interface RowState {
	done: boolean;
	values: Record<string, unknown>;
	/** Fields changed by hand on this row: another row never moves them. */
	own?: string[];
}
export interface RunPlace {
	key: string;
	sets: RowState[];
}
export interface Cursor {
	key: string;
	set: number;
}
export interface Field {
	id: string;
	name: string;
	type: string;
	unit: string | null;
	prefill: string;
	/** Written after a ×. */
	times?: boolean;
	choices: { id: string; name: string }[] | null;
}
/** A field as the open row draws it. */
export interface LogField extends Field {
	/** What − and + move it by. */
	step: number;
	required: boolean;
}

/** The open row: the one chosen, else the first left where you are, else the first left in the log. */
export function cursor(places: RunPlace[], at: Cursor | null, here: string | null): Cursor | null {
	if (at && places.find((p) => p.key === at.key)?.sets[at.set]) return at;
	for (const p of [...places.filter((p) => p.key === here), ...places]) {
		const set = p.sets.findIndex((s) => !s.done);
		if (set >= 0) return { key: p.key, set };
	}
	return null;
}

const valuesOf = (r: RowState) => r.values;
/** The rows that are sets of their own; what hangs on one (a drop) is part of it, and a warm-up is none. */
export const ownRows = (rows: RowState[]) => setsIn(rows, valuesOf);
/** The rows by set, each with what hangs on it. */
export const rowsBySet = (rows: RowState[]) => bySet(rows, valuesOf);
const seats = (rows: RowState[]) => seatsOf(rows.map(valuesOf));
/** "set 2", "set 2, drop". */
export const rowName = (rows: RowState[], k: number, one: string) => (rows[k] ? seatName(seats(rows)[k], one) : `${one} ${k + 1}`);
/** What stands before a row in a list: its set's number, or the mark of what it is instead. */
export const rowMark = (rows: RowState[], k: number) => {
	const s = seats(rows)[k];
	return s.part?.kind.mark ?? String(s.set);
};
const kindAt = (rows: RowState[], k: number, hangs: boolean): SetKind | null => {
	const kind = rows[k] && seats(rows)[k].part?.kind;
	return kind && kind.hangs === hangs ? kind : null;
};
/** What a row hangs on its set as; none for one that hangs on nothing. */
export const partOf = (rows: RowState[], k: number) => kindAt(rows, k, true);
/** What a row is that leads up to the sets (a warm-up); none for a set and what hangs on it. */
export const leadOf = (rows: RowState[], k: number) => kindAt(rows, k, false);
/** The first and the last row of the set a row belongs to. */
export function setAround(rows: RowState[], k: number): [number, number] {
	let [from, to] = [k, k];
	while (partOf(rows, from)) from--;
	while (partOf(rows, to + 1)) to++;
	return [from, to];
}
/** What each row of `others` (what they started as, what they were last time) is for each row: the one in its seat. */
export const besideRows = <T>(rows: RowState[], others: T[], of: (o: T) => Record<string, unknown>): (T | undefined)[] => partners(rows.map(valuesOf), others.map(of)).map((k) => others[k]);

const round = (n: number) => Math.round(n * 1000) / 1000;
/** A number that starts from last time moves the rows still to do; one that starts from its target never does. */
export const follows = (f: Field) => f.type === 'number' && f.prefill === 'last';

/**
 * The rows still to do after row `from` was changed by hand: they move by as much as it did from
 * where it started, and take its value when there is nothing to start from. Rows done, and fields
 * changed by hand on their own row, stay. A drop or a warm-up neither moves the sets after it nor is moved with them.
 */
export function follow(sets: RowState[], base: RowState[], from: number, fields: Field[]): RowState[] {
	const src = sets[from];
	const part = seats(sets).map((s) => !!s.part);
	if (part[from]) return sets;
	const started = besideRows(sets, base, valuesOf);
	const ids = fields.filter((f) => follows(f) && src.own?.includes(f.id) && typeof src.values[f.id] === 'number').map((f) => f.id);
	return sets.map((s, k) => {
		if (k <= from || s.done || part[k] || !ids.length) return s;
		const values = { ...s.values };
		for (const id of ids) {
			if (s.own?.includes(id)) continue;
			const v = src.values[id] as number;
			const was = started[from]?.values[id];
			const start = started[k]?.values[id];
			// Help from a band or a machine is a weight under zero; one that isn't never goes under it by itself.
			values[id] = typeof was === 'number' && typeof start === 'number' ? Math.max(Math.min(0, start, v), round(start + v - was)) : v;
		}
		return { ...s, values };
	});
}

/**
 * The rows still to do as they start, then moved by those done, as if the log had been told from the start what each row
 * is: once a set turns out to have been a warm-up, its light weight is not where the sets after it go on from.
 */
export function restarted(sets: RowState[], base: RowState[], fields: Field[]): RowState[] {
	const started = besideRows(sets, base, valuesOf);
	const at = seats(sets);
	const fresh = sets.map((s, k) => {
		if (s.done || at[k].part) return s;
		const back = fields.filter((f) => follows(f) && !s.own?.includes(f.id) && typeof started[k]?.values[f.id] === 'number');
		return { ...s, values: { ...s.values, ...Object.fromEntries(back.map((f) => [f.id, started[k]!.values[f.id]])) } };
	});
	return fresh.reduce((rows, s, k) => (s.done ? follow(rows, base, k, fields) : rows), fresh);
}

/** A weight this share of another, in steps of its own; less of it, or more help under zero. Nothing lighter than none. */
export function lighter(v: number, share: number, step: number): number {
	if (!v) return v;
	const to = round(Math.round((v - Math.abs(v) * (1 - share)) / step) * step);
	const less = share < 1 && to >= v ? round(v - step) : to;
	return v > 0 ? Math.max(0, less) : less;
}

/** The weight a share of the way from the one like it before (none: from nothing) up to a set's, in steps of its own, and under it. */
function onTheWay(v: number, from: number | null, share: number, step: number): number {
	if (from === null || from >= v) return lighter(v, share, step);
	return Math.min(round(v - step), round(Math.round((from + (v - from) * share) / step) * step));
}

/**
 * What a row that is no set of its own starts from. Its weight: what it was last time in the same seat, else at an
 * earlier set today, else at any last time, as long as that is lighter than the set it belongs to: the row before it
 * where it hangs on that, the set after it where it leads up to one. Without one, the kind's share of that row's. A kind
 * that keeps the weight keeps the row's. What else it counts comes from the same row, else is the kind's share too.
 * `load` is the field that holds the weight; a Task without one has nothing to make lighter.
 */
export function partStart(rows: RowState[], k: number, previous: Record<string, unknown>[], fields: LogField[], load: string | undefined): Record<string, unknown> {
	const kind = kindOf(rows[k].values)!;
	const at = seats(rows);
	const beside = kind.hangs ? rows[k - 1] : (rows.find((_, j) => j > k && !at[j].part) ?? ownRows(rows).at(-1));
	const values = beside?.values ?? {};
	const number = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : null);
	const nth = at[k].part?.nth;
	const like = (xs: Record<string, unknown>[]) => seatsOf(xs).flatMap((s, j) => (s.part?.kind.id === kind.id && s.part.nth === nth ? [xs[j]] : []));
	const here = partners(rows.map(valuesOf), previous)[k];
	const tried = [...(here < 0 ? [] : [previous[here]]), ...like(rows.slice(0, k).map(valuesOf)).reverse(), ...like(previous).reverse()];
	const from = tried.find((v) => load === undefined || kind.load === 1 || (number(v[load]) !== null && number(values[load]) !== null && number(v[load])! < number(values[load])!));
	const before = rows.findLast((r, j) => j < k && at[j].part?.kind.id === kind.id);
	const start = (v: number, f: LogField) => (kind.hangs ? lighter(v, kind.load, f.step) : onTheWay(v, number(before?.values[f.id]), kind.load, f.step));
	const out: Record<string, unknown> = { [KIND]: kind.id };
	for (const f of fields) {
		const was = number(values[f.id]);
		if (f.id === load) {
			const v = kind.load === 1 ? was : (number(from?.[f.id]) ?? (was === null ? null : start(was, f)));
			if (v !== null) out[f.id] = v;
		} else if (f.prefill === 'blank') continue;
		else if (f.type === 'choice') {
			const picked = from?.[f.id] ?? values[f.id];
			if (picked) out[f.id] = picked;
		} else if (isNumber(f)) {
			const v = number(from?.[f.id]) ?? (was === null ? null : kind.count === 1 ? was : Math.max(f.step, round(Math.round((was * kind.count) / f.step) * f.step)));
			if (v !== null) out[f.id] = v;
		}
	}
	return out;
}
/** The rows with those that are no sets of their own and still to do started anew, as after a weight changed; a field changed by hand on them stays, and what is written on them. */
export const partsStarted = (rows: RowState[], previous: Record<string, unknown>[], fields: LogField[], load: string | undefined): RowState[] =>
	rows.reduce<RowState[]>((out, r, k) => {
		if (!r.done && seats(rows)[k].part) {
			const own = Object.fromEntries((r.own ?? []).map((id) => [id, r.values[id]]));
			const start = partStart([...out, ...rows.slice(k)], k, previous, fields, load);
			return [...out, { ...r, values: withNote({ ...start, ...own }, noteOf(r.values)) }];
		}
		return [...out, r];
	}, []);

/** A row like the last set, to do: what one more starts as. */
export const oneMore = (rows: RowState[]): RowState => ({ done: false, values: withoutKind(asPlan(ownRows(rows).at(-1)?.values ?? {})) });

/** "+2.5 kg", "−1", or nothing when there is no difference to tell. */
export function difference(v: unknown, from: unknown, unit: string | null): string {
	if (typeof v !== 'number' || typeof from !== 'number' || v === from) return '';
	return `${v > from ? '+' : '−'}${round(Math.abs(v - from))}${unit ? ` ${unit}` : ''}`;
}

const isNumber = (f: Field) => f.type === 'number' || f.type === 'count' || f.type === 'duration';
export const unitOf = (f: Field) => f.unit || (f.type === 'duration' ? 'min' : '');

/** One field's value in words, or nothing when it is empty. */
export function valueText(f: Field, v: unknown): string {
	if (v === null || v === undefined || v === '' || v === false) return '';
	if (f.type === 'checkbox') return f.name;
	if (f.type === 'choice') return f.choices?.find((c) => c.id === v)?.name ?? '';
	return isNumber(f) ? `${v}${unitOf(f) ? ` ${unitOf(f)}` : ''}` : String(v);
}

/** One value of a row in a box of its own. */
export interface Cell {
	id: string;
	/** What the box shows: the value with its unit, or the field's name while it is empty. */
	text: string;
	/** The same for a screen reader, always with the field's name. */
	said: string;
	blank: boolean;
}
/** A row's values, a box each: "62.5 kg", "8 reps"; a field with no unit says its name after the number. */
export const cellsOf = (fields: Field[], values: Record<string, unknown>): Cell[] =>
	fields.map((f) => {
		const v = valueText(f, values[f.id]);
		const text = v && isNumber(f) && !unitOf(f) ? `${v} ${unitFor(Number(values[f.id]), f.name.toLowerCase())}` : v;
		return { id: f.id, text: text || f.name, said: v ? `${f.name}, ${v}` : `${f.name}, empty`, blank: !v };
	});

/** A row's values in words: "62.5 kg × 8 · Overhand", "62.5 kg × 8 to failure". */
export function rowText(fields: Field[], values: Record<string, unknown>): string {
	const numbers = joinRow(fields.filter(isNumber).map((f) => ({ text: valueText(f, values[f.id]), times: f.times })));
	const rest = fields.filter((f) => !isNumber(f)).map((f) => valueText(f, values[f.id])).filter(Boolean);
	return withFailed([numbers, ...rest].filter(Boolean).join(' · '), values);
}

/** Several rows in words: "62.5 kg × 8, 8, 7" while only the last number differs, else each row. */
export function rowsText(fields: Field[], rows: RowState[]): string {
	if (seats(rows).some((s) => s.part)) return setTexts(rows, (r) => rowText(fields, r.values), valuesOf).join(', ');
	if (rows.length < 2) return rows.map((r) => rowText(fields, r.values)).join('');
	const numbers = inReadingOrder(fields.filter(isNumber));
	const last = numbers.at(-1);
	const texts = rows.map((r) => rowText(fields, r.values));
	if (new Set(texts).size === 1) return `${rows.length} × ${texts[0]}`;
	if (last && (last.times || numbers.length === 1)) {
		const head = (r: RowState) => rowText(fields, { ...r.values, [last.id]: null });
		if (new Set(rows.map(head)).size === 1 && rows.every((r) => r.values[last.id] != null)) {
			const before = numbers.slice(0, -1).map((f) => ({ text: valueText(f, rows[0].values[f.id]), times: f.times }));
			const list = rows.map((r) => valueText({ ...last, unit: null, type: 'count' }, r.values[last.id])).join(', ');
			return joinRow([...before, { text: list + (unitOf(last) ? ` ${unitOf(last)}` : ''), times: last.times }]);
		}
	}
	return texts.join(', ');
}

/** What a row was last time, in words: a set with all that hung on it. */
export function lastText(fields: Field[], rows: RowState[], k: number, previous: Record<string, unknown>[]): string {
	const at = rows[k] ? partners(rows.map(valuesOf), previous)[k] : -1;
	if (at < 0) return '';
	if (seats(rows)[k].part) return rowText(fields, previous[at]);
	return rowsText(fields, (bySet(previous).find((s) => s[0] === previous[at]) ?? []).map((values) => ({ done: true, values })));
}

/** Which of the rows above were done: "Set 1", "Sets 1–2", "Sets 1, 3 · set 2 not done". */
export function rowsName(all: RowState[], one: string, many: string): string {
	const rows = ownRows(all);
	const done = rows.flatMap((r, i) => (r.done ? [i + 1] : []));
	if (!done.length) return '';
	const last = done.at(-1)!;
	const skipped = rows.slice(0, last).flatMap((r, i) => (r.done ? [] : [i + 1]));
	const name = done.length === 1 ? `${cap(one)} ${last}` : !skipped.length ? `${cap(many)} 1–${last}` : `${cap(many)} ${done.join(', ')}`;
	return name;
}
export const skippedName = (all: RowState[], one: string): string => {
	const rows = ownRows(all);
	const last = rows.reduce((n, r, i) => (r.done ? i : n), -1);
	const skipped = rows.slice(0, Math.max(0, last)).flatMap((r, i) => (r.done ? [] : [i + 1]));
	return skipped.length ? `${one} ${skipped.join(', ')} not done` : '';
};
export const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
