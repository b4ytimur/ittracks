// Private habits in the browser: the passcode asked over the page (PrivateLock, from TitleLine), sent to /private's actions, and
// hidden again after ten minutes with nothing done (the app's layout). The server holds what is shown, so this only asks
// and reloads; see src/lib/server/private-lock.ts.
import { getContext, setContext, untrack } from 'svelte';
import type { Way } from '#lib/ui/MenuButton.svelte';
import { browser } from '$app/env';
import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { announce, claimBand, hushBand, privateNow, showToast } from '#lib/toast.svelte.ts';
import { forgetNames } from '#lib/trail.svelte.ts';
import { rowOf } from '#lib/ui/focus.ts';

/** Shown private habits hide again after this long with nothing done (as the server, SHOWN_IDLE_MS). */
export const SHOWN_IDLE_MS = 10 * 60_000;

/** What every page says of private habits, from the app's layout data (+layout.server.ts privacyFor). */
export interface PagePrivacy {
	passcode: boolean;
	shown: boolean;
	hidden: number;
	/** While they are hidden, no page gives a sign of them: no row, no way in its ⋯, no name for the timer. Settings shows them. */
	quiet?: boolean;
	ids: string[];
	/** Which habits are private, as a mark that changes when they do (server/private-lock.ts privateSet); none while none hides. */
	set?: string;
	canPassword: boolean;
}
const KEY = Symbol('privacy');
/** The app's layout hands every page what it says of private habits; a page drawn on its own (a test) has none. */
export const setPrivacy = (read: () => PagePrivacy) => setContext(KEY, read);
export const readPrivacy = () => getContext(KEY) as (() => PagePrivacy) | undefined;
/** Runs once private habits show on the page that is open: its data has just loaded again, now with them. Hiding loads the page afresh. */
export function whenShown(run: () => void) {
	const privacy = readPrivacy();
	let shown = untrack(() => privacy?.().shown);
	$effect(() => {
		const now = privacy?.().shown;
		if (now && !shown) untrack(run);
		shown = now;
	});
}

/** The passcode asked over the page shown (PrivateLock): open from a hidden row's name or ⋯, a page's ⋯, or the band after
 * they hid (askPasscode). */
export const ask = $state({ open: false });
let askedFrom: HTMLElement | null = null;
/** The row it was asked from: its name is drawn anew once they show. */
let askedRow: string | undefined;
let then: (() => void) | null = null;
/** Ask for the passcode, keeping what asked, so focus goes back there if it is left unanswered (askedBy). */
export function askPasscode() {
	askedFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	askedRow = askedFrom?.closest<HTMLElement>('li[data-key]')?.dataset.key;
	then = null;
	ask.open = true;
}
/** Ask for it on the way to something a hidden habit keeps behind it (its slip form), which opens once they show. */
export function askPasscodeFor(open: () => void) {
	askPasscode();
	then = open;
}
/** What asked for the passcode last, while it is still on the page. */
export const askedBy = () => (askedFrom?.isConnected ? askedFrom : null);
/** The passcode was right and they show: goes on to what it was asked for, or says so, with focus on the name it was asked
 * from. Whether focus has a place; if not, it goes where the caller has one. */
export function nowShown(): boolean {
	const go = then;
	then = null;
	if (go) return (go(), true);
	announce('Private habits show now.');
	const name = askedRow && document.querySelector<HTMLElement>(`${rowOf(askedRow)} :is(a, button).name`);
	if (name) name.focus();
	return !!name;
}

/** A download that holds the private habits too: the server refuses it while they are hidden (withhold.ts gateDownload), and a browser says nothing of that. */
const HOLDS_THEM = /^\/(api\/v1\/export|journal\/export|stats\/export|settings\/copies\/)/;
/** While any are hidden, pressing such a download asks for the passcode instead. Returns the stop, for an effect. */
export function askForDownloads(): () => void {
	const pressed = (e: MouseEvent) => {
		const a = e.target instanceof Element ? e.target.closest('a[href]') : null;
		if (!a || !HOLDS_THEM.test(a.getAttribute('href')!)) return;
		e.preventDefault();
		askPasscode();
	};
	addEventListener('click', pressed, { capture: true });
	return () => removeEventListener('click', pressed, { capture: true });
}

/** What a page's ⋯ holds for private habits while any are hidden (the line says nothing of them); nothing where no sign of them is given. */
export const privateWays = (privacy: PagePrivacy | undefined): Way[] => (privacy?.hidden && !privacy.quiet ? [{ label: 'Show private habits', onselect: askPasscode }] : []);

export type Sent = { ok: true; data: Record<string, unknown> } | { ok: false; problem: string };

/** Send one of /private's actions, and say what came of it. */
export async function sendPrivate(action: 'show' | 'hide' | 'quiet' | 'make' | 'change' | 'reset', fields: Record<string, string>): Promise<Sent> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	try {
		const res = await fetch(`/private?/${action}`, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
		const r = deserialize(await res.text());
		if (r.type === 'success') return { ok: true, data: (r.data ?? {}) as Record<string, unknown> };
		if (r.type === 'failure') return { ok: false, problem: String((r.data as { problem?: string } | undefined)?.problem ?? 'Not done.') };
		return { ok: false, problem: 'Not done. Try again.' };
	} catch {
		return { ok: false, problem: 'ittracks can’t be reached, so nothing changed. Try again.' };
	}
}

/** What the band said while they showed goes as they hide, so nothing left on screen names one. */
function hushed() {
	privateNow.shown = false;
	hushBand();
}

const HID = 'ittracks:private-hid';

/**
 * The app's other tabs and windows on this sign-in: hiding in one hides in all, and using one keeps them shown in all.
 * None where the browser has no channels, nor on the server, where an open one would keep it from ever stopping.
 */
const others = !browser || typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('ittracks:private');
type Told = 'hidden' | 'used';
const tell = (what: Told) => others?.postMessage(what);
/** How often a tab in use says so to the others. */
const TELL_MS = 5_000;

/**
 * Hide them now: Hide them, or ten minutes with nothing done (`idle`). The page loads afresh, so nothing drawn while they
 * showed stays behind in it (the first page's data, a row's last words, the band); a screen reader hears that they hid,
 * and after the idle ten minutes the band says so too, with Show them (sayHidden).
 */
export async function hidePrivate(idle = false) {
	const sent = await sendPrivate('hide', {});
	if (!sent.ok) return sent;
	tell('hidden');
	hushed();
	try {
		sessionStorage.setItem(HID, idle ? 'idle' : 'asked');
	} catch {
		// No session storage: it hides all the same, without the band saying so.
	}
	location.reload();
	return sent;
}

/** They hid and the page loaded afresh: a screen reader hears so; after the idle ten minutes the band says it, with Show them, unless no sign of them is given. */
export function sayHidden(quiet = false) {
	let hid: string | null;
	try {
		hid = sessionStorage.getItem(HID);
		sessionStorage.removeItem(HID);
	} catch {
		return;
	}
	if (!hid) return;
	if (hid === 'asked') return announce('Private habits hidden.');
	if (quiet) return;
	showToast('Private habits hidden again.', undefined, 'private', { label: 'Show them', run: askPasscode });
}

/** Show them, given the passcode: every page reloads its data, now with them. `right` hears as soon as the server
 * takes it, before the page loads them in. */
export async function showPrivate(passcode: string, right?: () => void): Promise<Sent> {
	const sent = await sendPrivate('show', { passcode });
	if (sent.ok) {
		right?.();
		await invalidateAll();
	}
	return sent;
}

/**
 * While they show: a press, a key or a scroll anywhere, in this tab or another, starts the ten minutes again; when they
 * pass, they hide. Hidden in another tab, this one loads afresh too. Returns the stop, for an effect.
 */
export function watchIdle(): () => void {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let told = 0;
	const wait = () => {
		clearTimeout(timer);
		timer = setTimeout(() => void hidePrivate(true), SHOWN_IDLE_MS);
	};
	const again = () => {
		wait();
		if (Date.now() - told < TELL_MS) return;
		told = Date.now();
		tell('used');
	};
	const heard = (e: MessageEvent<Told>) => {
		if (e.data === 'used') return wait();
		hushed();
		location.reload();
	};
	others?.addEventListener('message', heard);
	const kinds = ['pointerdown', 'keydown', 'wheel', 'touchstart'] as const;
	for (const k of kinds) addEventListener(k, again, { passive: true, capture: true });
	again();
	return () => {
		clearTimeout(timer);
		others?.removeEventListener('message', heard);
		for (const k of kinds) removeEventListener(k, again, { capture: true });
	};
}

/** Whether bandFollows has run on this page yet. */
let following = false;
/** Keep the band in step with what is private and shown now: hushed while shown, cleared of it once hidden (a reload, another
 * tab), and of what it said while other habits were private. The names of the steps ‹ goes back to go then too. */
export function bandFollows({ shown, set, quiet }: Pick<PagePrivacy, 'shown' | 'set' | 'quiet'>) {
	if (!shown && privateNow.set !== undefined && set !== privateNow.set) forgetNames();
	privateNow.shown = shown;
	privateNow.quiet = quiet;
	privateNow.set = set;
	if (!following) claimBand();
	following = true;
	hushBand();
}
