// The last bulk change applied in this tab, for "Undo the last change" on the Select bar, which stands in the band in
// place of the change's line while Select is on. The server undoes only the latest bulk change not undone yet
// (bulk_undo), so one is kept, whatever it changed.

export const last = $state<{ batch: string | null; summary: string }>({ batch: null, summary: '' });

export function keepLast(batch: string, summary: string) {
	last.batch = batch;
	last.summary = summary;
}

/** Undone, or no longer undoable: the link goes. */
export function forgetLast(batch?: string) {
	if (batch && last.batch !== batch) return;
	last.batch = null;
	last.summary = '';
}
