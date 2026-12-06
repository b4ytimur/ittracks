// The hints a person is done with, on every page: what the server keeps (settings.hints, in the app frame's data)
// and what was retired since it was read. A retire saves at once and needs no Undo: Settings › Hints brings them back.
import { tick } from 'svelte';
import { refreshAll } from '$app/navigation';
import { HINTS_OFF, type HintId, type TourId } from './hints';
import { pageData } from './turn.svelte';

/** Retired in this tab and not yet in the page's data. Only the browser changes it. */
let mine = $state<string[]>([]);

const saved = (): string[] => (pageData().hints ?? []).slice();

/** Every hint retired now, the switch included. */
export const seenHints = (): string[] => [...new Set([...saved(), ...mine])];

/** Whether every hint is off (Settings › Hints). */
export const hintsOff = (): boolean => seenHints().includes(HINTS_OFF);

/** Retired here and not yet saved: each save carries all of them, so one that found no answer goes with the next. */
let pending: string[] = [];
/** What the server holds after this tab's last save, and the page data it was read beside: data read again since is newer. */
let known: { hints: string[]; beside: unknown } | null = null;
let queue: Promise<unknown> = Promise.resolve();

/** What the server holds, as far as this tab knows. */
function held(): string[] {
	return known && known.beside === pageData().hints ? known.hints.slice() : saved();
}

/** Save what waits over `was`, the list the server is thought to hold. */
async function send(was: string[]): Promise<'saved' | 'moved' | 'failed'> {
	const next = [...new Set([...was, ...pending])];
	if (next.length === was.length) return 'saved';
	const r = await fetch('/api/settings', {
		method: 'PATCH',
		headers: { 'content-type': 'application/json' },
		body: JSON.stringify({ set: { hints: next }, was: { hints: was } })
	}).catch(() => null);
	if (!r?.ok) return r?.status === 409 ? 'moved' : 'failed';
	known = { hints: next, beside: pageData().hints };
	pending = pending.filter((x) => !next.includes(x));
	return 'saved';
}

/** Done with this hint, for good. Two at once both reach the server: each waits for the one before. */
export function retireHint(id: HintId | TourId) {
	if (seenHints().includes(id)) return;
	mine = [...mine, id];
	pending = [...pending, id];
	const run = async () => {
		if ((await send(held())) !== 'moved') return;
		// Another tab or device changed the list since this one read it: read it as it is there now, and send once more.
		known = null;
		await refreshAll().catch(() => {});
		await send(held());
	};
	queue = queue.then(run, run);
}

/** What the server holds, once the retires under way are done: the list Settings › Hints saves over. */
export async function hintsHeld(): Promise<string[]> {
	await queue.catch(() => {});
	return held();
}

/** Forget what this tab retired: Settings brought the hints back, or turned them off, and the data says so now. */
export function forgetRetired() {
	mine = [];
	pending = [];
	known = null;
}

const CONTROLS = 'a[href], button, input, select, textarea, summary, [tabindex]';

/** The controls after `el` in the page, nearest first, then those before it, nearest first. */
function around(el: Element): HTMLElement[] {
	const all = [...document.querySelectorAll<HTMLElement>(CONTROLS)].filter((x) => !el.contains(x) && x.tabIndex >= 0 && !x.closest('[inert], [hidden]') && !(x as HTMLButtonElement).disabled);
	const after = all.filter((x) => el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_FOLLOWING);
	const before = all.filter((x) => el.compareDocumentPosition(x) & Node.DOCUMENT_POSITION_PRECEDING).reverse();
	return [...after, ...before];
}

/**
 * Done with a hint or tour from its own notice. When the notice goes with it, focus moves on to the control after it
 * (before it, at the end of the page), so it never falls to the page. When another hint takes its place, focus stays.
 */
export async function retireFrom(id: HintId | TourId, notice: Element) {
	const next = around(notice);
	retireHint(id);
	await tick();
	const at = document.activeElement;
	if (at && at !== document.body && at.isConnected) return;
	next.find((x) => x.isConnected && x.getClientRects().length)?.focus();
}
