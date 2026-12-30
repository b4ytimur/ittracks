// Whose turn a set of a log is, where two Tasks or more are done in turns (a superset): a set of each, straight on, and
// the rest after all of them. It is made up in a log and kept with each of its sets, as "A1": the superset, then the
// place in it. So it needs no list of its own, lasts as long as the sets do, and the next log can offer it again. A set
// done in turns counts as any other. Kept under a key no field has, as a row's note and kind are. No Svelte, no database.

import { setsIn } from './set-kind';

type Values = Record<string, unknown>;

export const TURN = '_turn';
/** The most that take turns. */
export const TURNS_MOST = 9;
const SHAPE = /^([A-Z])([1-9])$/;

export interface Turn {
	/** The superset: a letter. */
	group: string;
	/** Its place in it, from 1. */
	nth: number;
}
/** Whose turn a row is; none for a row done by itself. */
export function turnOf(values: Values | undefined): Turn | null {
	const [, group, nth] = (typeof values?.[TURN] === 'string' && values[TURN].match(SHAPE)) || [];
	return group ? { group, nth: Number(nth) } : null;
}
/** The row's turn and nothing else of it, to put on a row built anew. */
export const turnIn = (values: Values): Values => (turnOf(values) ? { [TURN]: values[TURN] } : {});
/** The row with this turn in place of its own; none takes it away. */
export function withTurn(values: Values, turn: Turn | null): Values {
	const { [TURN]: _, ...rest } = values;
	return turn ? { ...rest, [TURN]: `${turn.group}${turn.nth}` } : rest;
}
/** Whether a row's values are ones a server takes. */
export const fitsTurn = (values: Values): boolean => !(TURN in values) || !!turnOf(values);

/** Whose turn a place's rows are, all in all: what its last set says, as a superset is made and undone for the sets still to do. */
export const turnHere = (rows: readonly Values[]): Turn | null => turnOf(setsIn(rows).at(-1));
/** A letter none of these has. */
export const freeGroup = (taken: Iterable<string>): string => {
	const has = new Set(taken);
	return [...'ABCDEFGHIJKLMNOPQRSTUVWXYZ'].find((x) => !has.has(x)) ?? 'A';
};
