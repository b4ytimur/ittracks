// A note on one row of a log (a set): "left heel came up". It is kept with the row's values under a key no field has, as
// a log's once-only values are marked, so it moves, syncs and is backed up with the row it is about. It says how that
// row went: what copies a row (the next set, Same as last time) leaves it out, and what reads rows for someone who may
// not read notes does too. No Svelte and no database here.

import { partners } from './set-kind';
import { withFailure } from './to-failure';

type Values = Record<string, unknown>;

export const NOTE = '_note';
/** The most a note holds: a line or two, not a journal entry. */
export const NOTE_MOST = 500;

/** What is written on a row, or nothing. */
export const noteOf = (values: Values | undefined): string => (typeof values?.[NOTE] === 'string' ? values[NOTE].trim() : '');

/** The row without its note, for whoever may not read one. */
export function withoutNote(values: Values): Values {
	const { [NOTE]: _, ...rest } = values;
	return rest;
}

/** The row without how it went: what another row takes from it. */
export const asPlan = (values: Values): Values => withFailure(withoutNote(values), false);

/** The row with this note in place of its own; an empty one takes it away. */
export function withNote(values: Values, text: string): Values {
	const note = text.trim().slice(0, NOTE_MOST);
	return { ...withoutNote(values), ...(note ? { [NOTE]: note } : {}) };
}

/** Whether a row's values are ones a server takes: its note, where it has one, is text of a size a note has. */
export const fitsNote = (values: Values): boolean => !(NOTE in values) || (typeof values[NOTE] === 'string' && values[NOTE].length <= NOTE_MOST);

/**
 * Last time's note for each row: that of the row in the same seat, and of those after it that have none here now (a
 * drop not done yet, a set fewer).
 */
export function lastNotes(previous: Values[], rows: Values[]): string[] {
	const at = partners(rows, previous);
	return at.map((k) => {
		if (k < 0) return '';
		const next = previous.findIndex((_, j) => j > k && at.includes(j));
		return previous.slice(k, next < 0 ? undefined : next).map(noteOf).filter(Boolean).join(' · ');
	});
}

/** As it is shown among other words. */
export const quoted = (note: string) => (note ? `“${note}”` : '');
