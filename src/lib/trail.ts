// The trail: where you came from, page by page, in this browser tab. TitleLine's ‹ goes back along it and › forward
// again. Each step is a page as the browser's history holds it, numbered as SvelteKit numbers its entries, so a press
// moves through the real history (the page comes back as you left it, scrolled where you were) and the browser's own
// Back and Forward stay in step with it. It is smart in what it passes over:
//   - the same place again: a page that only changed its query (Today after a log, ?did=), Today's day kept apart;
//   - a page you finished: one whose own Done or Delete took you back to the place before it (a log, a habit you
//     deleted). Leaving by a link to that place counts as going somewhere, so it stays;
//   - a step that drew no title line: sign-in, a state the page pushed on its own;
//   - anything before this tab's first page in the app: the arrows never leave it.
// Nothing here touches the browser; trail.svelte.ts reads and moves it.

/** `hush`: named while private habits showed, so what is kept across a reload doesn't say the name (hushed). */
export type Step = { href: string; title: string; done?: boolean; hush?: boolean };
export type Trail = { at: number; first: number; steps: Record<number, Step> };
/** How a page was reached, as SvelteKit's afterNavigate says. */
export type Way = 'enter' | 'form' | 'leave' | 'link' | 'goto' | 'popstate';

/** The most steps kept, counting back from where you are. */
export const KEEP = 100;

/** Where a page is, to tell one place from another: its path, and on Today the day it shows. */
export function place(href: string): string {
	const url = new URL(href, 'http://here');
	const day = url.pathname === '/' ? url.searchParams.get('day') : null;
	return day ? `/?day=${day}` : url.pathname;
}

/**
 * The trail once a page has been reached at history entry `index`. A new page (a link, a goto, a form) cuts the steps
 * ahead of where you were, as the browser does; Back and Forward (popstate) and a reload cut nothing. A page that a
 * goto or form left for the place before it is marked done. `title` is the page's own, if it already said it.
 */
export function arrive(t: Trail | null, index: number, href: string, way: Way, title = ''): Trail {
	// A page loaded afresh at an entry the trail never had (a new tab, or back from another site into a new entry)
	// starts a new trail: the history between is not this app's, so no press may cross it.
	if (!t || (way === 'enter' && index !== t.at && !t.steps[index])) return { at: index, first: index, steps: { [index]: { href, title } } };
	const steps: Record<number, Step> = { ...t.steps };
	const ahead = way !== 'popstate' && way !== 'enter' && index > t.at;
	if (ahead) {
		const before = steps[t.at - 1];
		if ((way === 'goto' || way === 'form') && steps[t.at] && before && place(before.href) === place(href)) steps[t.at] = { ...steps[t.at], done: true };
		for (const k of Object.keys(steps).map(Number)) if (k > t.at) delete steps[k];
	}
	const was = steps[index];
	steps[index] = was && place(was.href) === place(href) ? { ...was, href, title: title || was.title } : { href, title };
	let first = Math.min(t.first, index);
	for (const k of Object.keys(steps).map(Number))
		if (k < index - KEEP) {
			delete steps[k];
			first = Math.max(first, k + 1);
		}
	return { at: index, first, steps };
}

/** The trail with the page at `index` named, when that step is still the page at `href`. */
export function name(t: Trail, index: number, href: string, title: string, hush = false): Trail {
	const s = t.steps[index];
	if (!s || place(s.href) !== place(href) || (s.title === title && !!s.hush === hush)) return t;
	const { hush: _, ...rest } = s;
	return { ...t, steps: { ...t.steps, [index]: { ...rest, title, ...(hush ? { hush } : {}) } } };
}

/** What a step named while private habits showed is called once they hide. */
export const UNNAMED = 'the page before';
/** The trail as it is kept in the browser: the names said while private habits showed are not. */
export const hushed = (t: Trail): Trail => ({ ...t, steps: Object.fromEntries(Object.entries(t.steps).map(([k, s]) => [k, s.hush && s.title ? { ...s, title: UNNAMED } : s])) });

/** Every step named again without its title: a habit named in one was made private since, while they are hidden. */
export const unnamed = (t: Trail): Trail => ({ ...t, steps: Object.fromEntries(Object.entries(t.steps).map(([k, s]) => [k, s.title ? { ...s, title: UNNAMED } : s])) });

/** The step ‹ (dir -1) or › (dir 1) goes to, or null when there is none. */
export function towards(t: Trail | null, dir: -1 | 1): { index: number; title: string } | null {
	const here = t?.steps[t.at];
	if (!t || !here) return null;
	const at = place(here.href);
	// The kept steps in the way of travel, nearest first (indexes can jump: a state a page pushed is no step).
	const keys = Object.keys(t.steps)
		.map(Number)
		.filter((k) => (dir < 0 ? k < t.at && k >= t.first : k > t.at))
		.sort((a, b) => (a - b) * dir);
	for (const k of keys) {
		const s = t.steps[k];
		if (!s.title || s.done || place(s.href) === at) continue;
		return { index: k, title: s.title };
	}
	return null;
}

/** A trail as kept in sessionStorage, or null when it isn't one. */
export function readTrail(raw: unknown): Trail | null {
	if (!raw || typeof raw !== 'object') return null;
	const t = raw as Partial<Trail>;
	if (!Number.isFinite(t.at) || !Number.isFinite(t.first) || !t.steps || typeof t.steps !== 'object') return null;
	const steps: Record<number, Step> = {};
	for (const [k, s] of Object.entries(t.steps as Record<string, Partial<Step>>)) {
		if (!Number.isFinite(Number(k)) || typeof s?.href !== 'string' || !s.href.startsWith('/') || s.href.startsWith('//')) continue;
		steps[Number(k)] = { href: s.href, title: typeof s.title === 'string' ? s.title : '', ...(s.done ? { done: true } : {}) };
	}
	return { at: t.at as number, first: t.first as number, steps };
}
