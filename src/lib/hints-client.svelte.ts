// The hints a person is done with, on every page: what the server keeps (settings.hints, in the app frame's data)
// and what was retired since it was read. A retire saves at once and needs no Undo: Settings › Hints brings them back.
import { HINTS_OFF, type HintId, type TourId } from './hints';
import { pageData } from './turn.svelte';

/** Retired in this tab and not yet in the page's data. Only the browser changes it. */
let mine = $state<string[]>([]);

const saved = (): string[] => (pageData().hints ?? []).slice();

/** Every hint retired now, the switch included. */
export const seenHints = (): string[] => [...new Set([...saved(), ...mine])];

/** Whether every hint is off (Settings › Hints). */
export const hintsOff = (): boolean => seenHints().includes(HINTS_OFF);

/** What the server holds, as far as this tab knows: retires go one at a time, each from the one before. */
let known: string[] | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** Done with this hint, for good. Two at once both reach the server: each waits for the one before. */
export function retireHint(id: HintId | TourId) {
	if (seenHints().includes(id)) return;
	mine = [...mine, id];
	queue = queue.then(async () => {
		const was = known ?? saved();
		if (was.includes(id)) return;
		const next = [...was, id];
		const r = await fetch('/api/settings', {
			method: 'PATCH',
			headers: { 'content-type': 'application/json' },
			body: JSON.stringify({ set: { hints: next }, was: { hints: was } })
		}).catch(() => null);
		if (r?.ok) known = next;
	});
}

/** Forget what this tab retired: Settings brought the hints back, or turned them off, and the data says so now. */
export function forgetRetired() {
	mine = [];
	known = null;
}
