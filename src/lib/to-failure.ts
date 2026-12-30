// That a row of a log (a set) went to failure: nothing was left for one more. It says how the row went, as its note does
// (row-note.ts), not what the row is (set-kind.ts): a set or a drop that went to failure counts as any other, and what
// copies a row leaves it out. Kept with the row's values under a key no field has. No Svelte, no database.

type Values = Record<string, unknown>;

export const FAILURE = '_failure';
export const failedOf = (values: Values | undefined): boolean => values?.[FAILURE] === true;
/** The row saying so, or not. */
export function withFailure(values: Values, on: boolean): Values {
	const { [FAILURE]: _, ...rest } = values;
	return on ? { ...rest, [FAILURE]: true } : rest;
}
/** Whether a row's values are ones a server takes. */
export const fitsFailure = (values: Values): boolean => !(FAILURE in values) || values[FAILURE] === true;
/** After a row's values: "12 kg × 10 to failure"; nothing for one that didn't. */
export const withFailed = (text: string, values: Values | undefined): string => (failedOf(values) ? `${text} to failure`.trim() : text);
