// The hints a person is done with, on every page: what the server keeps (settings.hints, in the app frame's data)
// and what was retired since it was read. A retire saves at once and needs no Undo: Settings › Hints brings them back.
import { getContext, onDestroy, setContext, tick, untrack } from 'svelte';
import { refreshAll } from '$app/navigation';
import { page } from '$app/state';
import { HINTS_OFF, type HintId, type TourId } from './hints';
import { pageData, pagesMoved } from './turn.svelte';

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

// ---------- one notice at a time ----------

/** A hint or tour that would stand if it could: whether its thing is on the page and it isn't done with. */
interface Asker {
	wants: () => boolean;
	/** The route it is drawn on: its page. */
	route: string | null;
}
/** The notices of the pages drawn, in the order they are drawn: on each page, the first that wants to stand is the one shown. */
class Notices {
	askers = $state.raw<Asker[]>([]);
	/** Whether the page drawn first is a reload of one whose hints a Got it had quieted (#lib/turn-cookie.ts). */
	constructor(readonly quietAtLoad = false) {}
}
const NOTICES = Symbol('notices');
/** Where no frame gave a page its list (a part drawn on its own in the browser). */
let tabNotices: Notices | null = null;

/** The page a Got it was pressed on: the next hint waits for another page (or the next visit), not the next second. */
let quietOn = $state<number | null>(null);
/** In the browser: whether the page it opened on is a reload of one a Got it had quieted. Read once, as the frame starts. */
let quietAtLoad = false;

/**
 * Whether this page's hints wait for another page: a Got it was pressed on it, or it is a reload of a page that had one
 * (`atLoad`, which the server reads from the page left and the browser from the page's data as it starts).
 */
export const quietNow = (atLoad = quietAtLoad): boolean => quietOn === pagesMoved() || (atLoad && pagesMoved() === 0);

/** The app frame gives the pages it draws their list, so the server and the browser pick the same notice. */
export function provideNotices() {
	const list = new Notices(pageData().quiet === true);
	if (typeof window !== 'undefined') quietAtLoad = list.quietAtLoad;
	return setContext(NOTICES, list);
}
/** The same list as a context entry, to draw one page on its own as the app frame would (a test), a reload quieted or not. */
export const noticesEntry = (quietAtLoad = false): [symbol, Notices] => [NOTICES, new Notices(quietAtLoad)];

/**
 * A hint or tour joins its page's list (call it as it starts). A page shows one notice at a time: the first, in the
 * order they are drawn, that wants to stand, and none after a Got it until another page opens. Returns whether this
 * one stands now. Drawn on the server outside the frame (a test of one part), each stands as it wants.
 */
export function stand(wants: () => boolean): () => boolean {
	const list = getContext<Notices | undefined>(NOTICES) ?? (typeof window === 'undefined' ? null : (tabNotices ??= new Notices()));
	if (!list) return wants;
	const me: Asker = { wants, route: untrack(routeNow) };
	list.askers = [...list.askers, me];
	onDestroy(() => (list.askers = list.askers.filter((a) => a !== me)));
	// Only its own page's: while the next page draws, the last one's are still listed (they leave as it goes), and
	// asking them would read that page's state against the next page's data.
	return () => wants() && !quietNow(list.quietAtLoad) && list.askers.find((a) => a.route === me.route && a.wants()) === me;
}

/** The route drawn now. SvelteKit draws a new page when it changes, and keeps the page while only its params do. */
function routeNow(): string | null {
	try {
		return page.route.id;
	} catch {
		return null; // drawn outside the app (a test of one part)
	}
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
 * Done with a hint or tour from its own notice: focus moves on to the control after it (before it, at the end of the
 * page), so it never falls to the page. No other hint takes its place on this page, so none appears under the finger.
 */
export async function retireFrom(id: HintId | TourId, notice: Element) {
	const next = around(notice);
	quietOn = pagesMoved();
	retireHint(id);
	await tick();
	const at = document.activeElement;
	if (at && at !== document.body && at.isConnected) return;
	next.find((x) => x.isConnected && x.getClientRects().length)?.focus();
}
