// The trail in the browser: which history entry this is, the steps kept for this tab, and the press that moves along
// them (TitleLine's ‹ and ›). The rules of what a press passes over are trail.ts's.
// The entry's number is the one SvelteKit gives each history entry (history.state's metadata): one more for each new
// page, the same for a replaced one, kept through a reload. Without it (another SvelteKit, a browser without history
// state) the trail stays empty, and ‹ is the page's link to its parent as it was before the trail.
import { afterNavigate } from '$app/navigation';
import { privateNow } from './toast.svelte.ts';
import { arrive, hushed, name, place, readTrail, towards, unnamed, type Trail } from './trail';

const KEY = 'ittracks:trail';

export const trail = $state<{ t: Trail | null }>({ t: null });

/** This history entry's number, or null when SvelteKit didn't say. */
function entry(): number | null {
	const s = history.state as Record<string, unknown> | null;
	const meta = s?.['sveltekit:metadata'] as { historyIndex?: unknown } | undefined;
	const i = meta?.historyIndex ?? s?.['sveltekit:history'];
	return typeof i === 'number' && Number.isFinite(i) ? i : null;
}
const here = () => location.pathname + location.search;

function keep(t: Trail) {
	trail.t = t;
	try {
		sessionStorage.setItem(KEY, JSON.stringify(hushed(t)));
	} catch {
		/* private mode or full: the trail lasts as long as the page */
	}
}
function kept(): Trail | null {
	if (trail.t) return trail.t;
	try {
		return readTrail(JSON.parse(sessionStorage.getItem(KEY) ?? 'null'));
	} catch {
		return null;
	}
}

// The page's title, said before its navigation finished (a title line mounts before afterNavigate runs): arrive takes it.
let said: { index: number; href: string; title: string } | null = null;

/** Follow the trail: the app's layout calls this once, as it starts. */
export function followTrail() {
	afterNavigate((nav) => {
		const index = entry();
		if (index === null) return;
		const href = here();
		const title = said && said.index === index && place(said.href) === place(href) ? said.title : '';
		const t = arrive(kept(), index, href, nav.type, title);
		keep(title ? name(t, index, href, title, privateNow.shown) : t);
	});
}

/** The page's own name for its step: its title line's title. */
export function nameStep(title: string) {
	const index = entry();
	if (index === null) return;
	said = { index, href: here(), title };
	const t = trail.t;
	if (t) {
		const next = name(t, index, said.href, title, privateNow.shown);
		if (next !== t) keep(next);
	}
}

/** What the steps were called goes: which habits are private changed while they are hidden. */
export function forgetNames() {
	const t = kept();
	if (t) keep(unnamed(t));
}

/** Where ‹ (-1) or › (1) goes from here, read from the trail as it stands. */
export const stepTo = (dir: -1 | 1) => towards(trail.t, dir);

/** Go back (-1) or forward (1) along the trail; false when it has nowhere to go. */
export function step(dir: -1 | 1): boolean {
	const t = trail.t;
	const to = towards(t, dir);
	if (!t || !to) return false;
	history.go(to.index - t.at);
	return true;
}
