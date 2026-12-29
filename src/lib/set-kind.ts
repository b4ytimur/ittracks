// What a row of a log (a set) is, where it isn't just the next one: a drop done straight on from a set, or a few more
// after a short pause. Such a row hangs on the set before it. It is one more part of that set, not a set of its own: it
// is never counted as one, never the best, and next time it is matched with the same set's, not with the next set. What
// it adds up to (kilos, reps) counts. Each kind is a line of the table; what reads rows asks here and knows no kind by
// name. Kept with the row's values under a key no field has, as its note is (row-note.ts). No Svelte, no database.

type Values = Record<string, unknown>;

export const KIND = '_kind';
/** The most a kind's name holds, for what comes from elsewhere. */
export const KIND_MOST = 20;

export interface SetKind {
	id: string;
	/** Stands before it: "12 kg × 10 ↓ 10 kg × 8". */
	mark: string;
	/** What it is, after its set's number: "Set 2, drop". */
	name: string;
	/** What one of them is, where it is skipped or removed: "Skip this drop". */
	one: string;
	/** What adds the first one to a set, and one more after it. */
	add: string;
	again: string;
	/** What stands there while one is still to follow. */
	next: string;
	/** The rest before it, in seconds; 0 goes straight on. */
	rest: number;
	/** What it starts at, as a share of the row before it: its weight, and what else it counts (reps). */
	load: number;
	count: number;
}
export const SET_KINDS = [
	{ id: 'drop', mark: '↓', name: 'drop', one: 'drop', add: 'Drop set', again: 'Drop again', next: 'Drop set', rest: 0, load: 0.8, count: 1 },
	{ id: 'pause', mark: '+', name: 'after a short pause', one: 'part', add: 'Short pause, then more', again: 'Short pause, then more', next: 'Short pause', rest: 15, load: 1, count: 0.4 }
] as const satisfies SetKind[];
export type KindId = (typeof SET_KINDS)[number]['id'];
export const kindNamed = (id: string): SetKind | undefined => SET_KINDS.find((k) => k.id === id);

/** What a row hangs on its set as; none for a set of its own, also for a kind this version doesn't know. */
export const kindOf = (values: Values | undefined): SetKind | null => (typeof values?.[KIND] === 'string' ? (kindNamed(values[KIND]) ?? null) : null);
/** The row's kind and nothing else of it, to put on a row built anew. */
export const kindIn = (values: Values): Values => (typeof values[KIND] === 'string' ? { [KIND]: values[KIND] } : {});
export function withoutKind(values: Values): Values {
	const { [KIND]: _, ...rest } = values;
	return rest;
}
/** Whether a row's values are ones a server takes. */
export const fitsKind = (values: Values): boolean => !(KIND in values) || (typeof values[KIND] === 'string' && values[KIND].length <= KIND_MOST);

/** Where a row stands: in which set (from 1), and as what of it: null is the set itself, else its kind and which of them (from 1). */
export interface Seat {
	set: number;
	part: { kind: SetKind; nth: number } | null;
}
/** Seats the rows of one place as they come, in order. The first one has no set to hang on, so it is one, whatever it says. */
export function seating(): (row: Values) => Seat {
	let set = 0;
	let nth: Record<string, number> = {};
	return (row) => {
		const kind = set ? kindOf(row) : null;
		if (kind) return { set, part: { kind, nth: (nth[kind.id] = (nth[kind.id] ?? 0) + 1) } };
		nth = {};
		return { set: ++set, part: null };
	};
}
export const seatsOf = (rows: readonly Values[]): Seat[] => rows.map(seating());
/** "drop", "drop 2"; nothing for a set. */
export const partName = (s: Seat) => (s.part ? `${s.part.kind.name}${s.part.nth > 1 ? ` ${s.part.nth}` : ''}` : '');
/** "set 2", "set 2, drop", "set 2, drop 2". */
export const seatName = (s: Seat, one: string) => `${one} ${s.set}${s.part ? `, ${partName(s)}` : ''}`;

const same = <T>(r: T) => r as Values;
/** The rows that are sets of their own: what a count of sets counts, and what a best is picked from. */
export function setsIn<T = Values>(rows: readonly T[], valuesOf: (r: T) => Values = same): T[] {
	const seats = seatsOf(rows.map(valuesOf));
	return rows.filter((_, k) => !seats[k].part);
}
/** The rows by set: each one with what hangs on it. */
export function bySet<T = Values>(rows: readonly T[], valuesOf: (r: T) => Values = same): T[][] {
	const out: T[][] = [];
	const seats = seatsOf(rows.map(valuesOf));
	rows.forEach((r, k) => (seats[k].part ? out.at(-1)!.push(r) : out.push([r])));
	return out;
}
/** For each row, the one in the same seat of `others` (last time's, or what each started as): its index, or −1. */
export function partners(rows: readonly Values[], others: readonly Values[]): number[] {
	const key = (s: Seat) => `${s.set}|${s.part ? `${s.part.kind.id}|${s.part.nth}` : ''}`;
	const at = new Map(seatsOf(others).map((s, k) => [key(s), k]));
	return seatsOf(rows).map((s) => at.get(key(s)) ?? -1);
}
