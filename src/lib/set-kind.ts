// What a row of a log (a set) is, where it isn't just the next one. Some hang on the set before them: a drop done straight
// on from it, or a few more after a short pause. Such a row is one more part of that set, not a set of its own: it is
// never counted as one, never the best, and next time it is matched with the same set's, not with the next set. What it
// adds up to (kilos, reps) counts. Others stand by themselves and lead up to the sets: a warm-up. It is no set either,
// and nothing of it counts. Each kind is a line of the table; what reads rows asks here and knows no kind by name. Kept
// with the row's values under a key no field has, as its note is (row-note.ts). No Svelte, no database.

type Values = Record<string, unknown>;

export const KIND = '_kind';
/** The most a kind's name holds, for what comes from elsewhere. */
export const KIND_MOST = 20;

export interface SetKind {
	id: string;
	/** It hangs on the set before it, as a part of it; else it stands by itself, before the sets. */
	hangs: boolean;
	/** What it holds is added up with what the sets do. */
	adds: boolean;
	/** Stands before it: "12 kg × 10 ↓ 10 kg × 8", or in place of a set's number. */
	mark: string;
	/** What it is, after its set's number: "Set 2, drop"; by itself where it hangs on none: "Warm-up". */
	name: string;
	/** What one of them is, where it is skipped or removed: "Skip this drop". */
	one: string;
	/** What adds the first one to a set, and one more after it. */
	add: string;
	again: string;
	/** What stands there while one is still to follow. */
	next: string;
	/** The rest between it and what it hangs on, in seconds; 0 goes straight on. None of its own: it is the Task's. */
	rest: number | null;
	/**
	 * What it starts at, as a share of the row before it: its weight, and what else it counts (reps). Where it stands by
	 * itself, how far it goes from the one like it before (or nothing) up to the set after it.
	 */
	load: number;
	count: number;
}
export const SET_KINDS = [
	{ id: 'drop', hangs: true, adds: true, mark: '↓', name: 'drop', one: 'drop', add: 'Drop set', again: 'Drop again', next: 'Drop set', rest: 0, load: 0.8, count: 1 },
	{ id: 'pause', hangs: true, adds: true, mark: '+', name: 'after a short pause', one: 'part', add: 'Short pause, then more', again: 'Short pause, then more', next: 'Short pause', rest: 15, load: 1, count: 0.4 },
	{ id: 'warmup', hangs: false, adds: false, mark: 'W', name: 'warm-up', one: 'warm-up', add: 'Warm-up first', again: 'Another warm-up first', next: 'Warm-up', rest: null, load: 0.5, count: 1 }
] as const satisfies SetKind[];
export type KindId = (typeof SET_KINDS)[number]['id'];
export const kindNamed = (id: string): SetKind | undefined => SET_KINDS.find((k) => k.id === id);

/** What a row is; none for a set of its own, also for a kind this version doesn't know. */
export const kindOf = (values: Values | undefined): SetKind | null => (typeof values?.[KIND] === 'string' ? (kindNamed(values[KIND]) ?? null) : null);
/** The row's kind and nothing else of it, to put on a row built anew. */
export const kindIn = (values: Values): Values => (typeof values[KIND] === 'string' ? { [KIND]: values[KIND] } : {});
export function withoutKind(values: Values): Values {
	const { [KIND]: _, ...rest } = values;
	return rest;
}
/** Whether a row's values are ones a server takes. */
export const fitsKind = (values: Values): boolean => !(KIND in values) || (typeof values[KIND] === 'string' && values[KIND].length <= KIND_MOST);

/** Where a row stands: in which set (from 1; for one that leads up to the sets, the next one), and as what: null is the set itself, else its kind and which of them (from 1). */
export interface Seat {
	set: number;
	part: { kind: SetKind; nth: number } | null;
}
/** Seats the rows of one place as they come, in order. One that hangs with no set right before it to hang on (the first row, or after a warm-up) is a set, whatever it says. */
export function seating(): (row: Values) => Seat {
	let set = 0;
	/** A set is there to hang on. */
	let open = false;
	let hung: Record<string, number> = {};
	const led: Record<string, number> = {};
	const next = (of: Record<string, number>, kind: SetKind) => ({ kind, nth: (of[kind.id] = (of[kind.id] ?? 0) + 1) });
	return (row) => {
		const kind = kindOf(row);
		if (kind && !kind.hangs) {
			open = false;
			return { set: set + 1, part: next(led, kind) };
		}
		if (kind && open) return { set, part: next(hung, kind) };
		hung = {};
		open = true;
		return { set: ++set, part: null };
	};
}
export const seatsOf = (rows: readonly Values[]): Seat[] => rows.map(seating());
/** "drop", "drop 2", "warm-up"; nothing for a set. */
export const partName = (s: Seat) => (s.part ? `${s.part.kind.name}${s.part.nth > 1 ? ` ${s.part.nth}` : ''}` : '');
/** "set 2", "set 2, drop", "set 2, drop 2", "warm-up". */
export const seatName = (s: Seat, one: string) => (s.part && !s.part.kind.hangs ? partName(s) : `${one} ${s.set}${s.part ? `, ${partName(s)}` : ''}`);

const same = <T>(r: T) => r as Values;
/** The rows that are sets of their own: what a count of sets counts, and what a best is picked from. */
export function setsIn<T = Values>(rows: readonly T[], valuesOf: (r: T) => Values = same): T[] {
	const seats = seatsOf(rows.map(valuesOf));
	return rows.filter((_, k) => !seats[k].part);
}
/** The rows that are added up: the sets and what hangs on them. */
export function addsIn<T = Values>(rows: readonly T[], valuesOf: (r: T) => Values = same): T[] {
	return rows.filter((r) => kindOf(valuesOf(r))?.adds ?? true);
}
/** The rows by set: each one with what hangs on it; what leads up to them is by itself. */
export function bySet<T = Values>(rows: readonly T[], valuesOf: (r: T) => Values = same): T[][] {
	const out: T[][] = [];
	const seats = seatsOf(rows.map(valuesOf));
	rows.forEach((r, k) => (seats[k].part?.kind.hangs ? out.at(-1)!.push(r) : out.push([r])));
	return out;
}
/** Rows in words, a set at a time with what hangs on it: "warm-up 6 kg × 10", "12 kg × 10 ↓ 10 kg × 8". */
export const setTexts = <T = Values>(rows: readonly T[], textOf: (r: T) => string, valuesOf: (r: T) => Values = same): string[] => {
	const seats = new Map(seatsOf(rows.map(valuesOf)).map((s, k) => [rows[k], s]));
	return bySet(rows, valuesOf).map((s) =>
		s.map((r) => {
			const kind = seats.get(r)!.part?.kind;
			return `${kind ? (kind.hangs ? ` ${kind.mark} ` : `${kind.name} `) : ''}${textOf(r)}`;
		}).join('')
	);
};
/** For each row, the one in the same seat of `others` (last time's, or what each started as): its index, or −1. */
export function partners(rows: readonly Values[], others: readonly Values[]): number[] {
	const key = (s: Seat) => `${s.part && !s.part.kind.hangs ? '' : s.set}|${s.part ? `${s.part.kind.id}|${s.part.nth}` : ''}`;
	const at = new Map(seatsOf(others).map((s, k) => [key(s), k]));
	return seatsOf(rows).map((s) => at.get(key(s)) ?? -1);
}
