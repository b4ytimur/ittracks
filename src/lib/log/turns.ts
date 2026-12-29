// The order the sets of a log are done in: a place after the other, and where some are done in turns (a superset,
// set-turn.ts) a set of each, round by round. It knows places by their rows alone, so the list and the slide show go by
// the same order. No Svelte here.

import { freeGroup, TURNS_MOST, type Turn } from '../set-turn';

export interface TurnRow {
	done: boolean;
	/** It hangs on the row before it, as part of the same set (a drop). */
	part?: { rest: number | null } | null;
	/** It leads up to the sets and is none of them (a warm-up). */
	lead?: object | null;
	/** Whose turn it is, where its set is one of a superset. */
	turn?: Turn | null;
}
export interface TurnPlace {
	key: string;
	rows: TurnRow[];
	/** The rest after each of its sets. */
	rest: { seconds: number; name: string } | null;
}
/** A set in that order, or what leads up to them: its rows, and the round it is done in with the others of its superset ("A2"). */
export interface OrderedSet {
	key: string;
	rows: number[];
	/** The superset its place is in. */
	group: string | null;
	round: string | null;
}

/** A place's rows by set, each with what hangs on it, and what leads up to them by itself: their numbers in the place. */
export function setRows(rows: TurnRow[]): number[][] {
	const out: number[][] = [];
	rows.forEach((r, k) => (r.part && out.length ? out.at(-1)!.push(k) : out.push([k])));
	return out;
}
/** Whose turn a place is, all in all: what its last set says. */
const turnAt = (p: TurnPlace) => {
	const last = setRows(p.rows).findLast(([k]) => !p.rows[k].lead);
	return last ? (p.rows[last[0]].turn ?? null) : null;
};
/** The places a place takes turns with, itself among them, in their order; none where it is alone. */
export function matesOf<P extends TurnPlace>(places: P[], key: string): P[] {
	const mine = places.find((p) => p.key === key);
	const group = mine && turnAt(mine)?.group;
	const mates = group ? places.filter((p) => turnAt(p)?.group === group).sort((a, b) => turnAt(a)!.nth - turnAt(b)!.nth) : [];
	return mates.length > 1 ? mates : [];
}
/** The places with those that take turns next to each other, where the first of them stands. */
export function pulled<P extends TurnPlace>(places: P[]): P[] {
	const out = new Set<P>();
	for (const p of places) if (!out.has(p)) for (const x of [...matesOf(places, p.key), p]) out.add(x);
	return [...out];
}
/** Every set, in the order it is done. */
export function inOrder(places: TurnPlace[]): OrderedSet[] {
	const seen = new Set<string>();
	return pulled(places).flatMap((p) => {
		if (seen.has(p.key)) return [];
		const mates = matesOf(places, p.key);
		for (const x of mates) seen.add(x.key);
		if (!mates.length) return setRows(p.rows).map((rows) => ({ key: p.key, rows, group: null, round: null }));
		const { group } = turnAt(p)!;
		const all = mates.map((x) => ({ key: x.key, sets: setRows(x.rows).map((rows) => ({ rows, turn: x.rows[rows[0]].turn?.group === group })) }));
		// Warm-ups and the sets done before it was made up, then a set of each, round by round.
		const alone = all.flatMap(({ key, sets }) => sets.filter((s) => !s.turn).map(({ rows }): OrderedSet => ({ key, rows, group, round: null })));
		const turns = all.map(({ key, sets }) => sets.filter((s) => s.turn).map(({ rows }) => ({ key, rows })));
		const rounds = Array.from({ length: Math.max(...turns.map((t) => t.length)) }, (_, n) => turns.flatMap((t) => (t[n] ? [{ ...t[n], group, round: `${group}${n + 1}` }] : [])));
		return [...alone, ...rounds.flat()];
	});
}
/** "Superset with One-arm row and Curl"; nothing where it is alone. */
export const supersetWith = (names: string[]) => (names.length ? `Superset with ${listed(names)}` : '');
export const listed = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''));

/** Whose turn each place is, by its key. */
export type Turns = Record<string, Turn | null>;
const withMates = (turns: Turns, key: string) => {
	const group = turns[key]?.group;
	return group ? Object.keys(turns).filter((k) => turns[k]?.group === group).sort((a, b) => turns[a]!.nth - turns[b]!.nth) : [];
};
/** These take turns in this order under a letter; whoever is left alone by it takes none. */
function retied(turns: Turns, keys: string[], group: string): Turns {
	const next: Turns = { ...turns };
	for (const k of Object.keys(next)) if (next[k]?.group === group) next[k] = null;
	keys.slice(0, TURNS_MOST).forEach((k, n) => (next[k] = { group, nth: n + 1 }));
	return Object.fromEntries(Object.entries(next).map(([k, t]) => [k, withMates(next, k).length > 1 ? t : null]));
}
/** The places in turns with one more pair: `others` join the superset `key` is in, or make a new one with it, after it. `taken`: letters sets done before have. */
export function tie(turns: Turns, key: string, others: string[], taken: Iterable<string> = []): Turns {
	const mates = withMates(turns, key);
	const keys = mates.length > 1 ? mates : [key];
	const group = mates.length > 1 ? turns[key]!.group : freeGroup([...taken, ...Object.values(turns).flatMap((t) => (t ? [t.group] : []))]);
	return retied(turns, [...keys, ...others.filter((k) => !keys.includes(k))], group);
}
/** The places in turns without this one; of two, neither takes turns any more. */
export const untie = (turns: Turns, key: string): Turns => (turns[key] ? retied(turns, withMates(turns, key).filter((k) => k !== key), turns[key]!.group) : turns);

/** Whether a set comes straight on from the one before it: that is done, and in the same round. */
export function straightOn(places: TurnPlace[], at: { key: string; row: number }): boolean {
	const sets = inOrder(places);
	const k = sets.findIndex((s) => s.key === at.key && s.rows[0] === at.row);
	const was = sets[k - 1];
	return !!was?.round && was.round === sets[k].round && !!places.find((p) => p.key === was.key)?.rows[was.rows[0]].done;
}
/**
 * The pause between a row that is done and the one that comes then: a drop's own when that hangs on this one, none within
 * a round, and after it the longest rest of those in it; else the rest of its place. None goes straight on.
 */
export function pauseBetween(places: TurnPlace[], from: { key: string; row: number }, to: { key: string; row: number } | null): { seconds: number; name: string } | null {
	const p = places.find((x) => x.key === from.key);
	if (!p || !to) return null;
	const part = to.key === from.key && to.row === from.row + 1 ? p.rows[to.row]?.part : null;
	if (part) return part.rest ? { seconds: part.rest, name: 'Short pause' } : null;
	const sets = inOrder(places);
	const at = (s: { key: string; row: number }) => sets.findIndex((x) => x.key === s.key && x.rows.includes(s.row));
	const [a, b] = [at(from), at(to)];
	const round = sets[a]?.round;
	if (!round) return p.rest;
	if (b > a && sets[b].round === round) return null;
	const rests = sets.flatMap((s) => (s.round === round ? (places.find((x) => x.key === s.key)?.rest ?? []) : []));
	return rests.reduce<{ seconds: number; name: string } | null>((most, r) => (most && most.seconds >= r.seconds ? most : r), null);
}
