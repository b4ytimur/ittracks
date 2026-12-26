// Private habits in the browser: the passcode asked over the page (PrivateLock, from TitleLine), sent to /private's actions, and
// hidden again after ten minutes with nothing done (the app's layout). The server holds what is shown, so this only asks
// and reloads; see src/lib/server/private-lock.ts.
import { getContext, setContext } from 'svelte';
import type { Way } from '#lib/ui/MenuButton.svelte';
import { deserialize } from '$app/forms';
import { invalidateAll } from '$app/navigation';
import { hushBand, privateNow, showToast } from '#lib/toast.svelte.ts';

/** Shown private habits hide again after this long with nothing done (as the server, SHOWN_IDLE_MS). */
export const SHOWN_IDLE_MS = 10 * 60_000;

/** What every page says of private habits, from the app's layout data (+layout.server.ts privacyFor). */
export interface PagePrivacy {
	passcode: boolean;
	shown: boolean;
	hidden: number;
	ids: string[];
	/** Which habits are private, as a mark that changes when they do (server/private-lock.ts privateSet); none while none hides. */
	set?: string;
	canPassword: boolean;
}
const KEY = Symbol('privacy');
/** The app's layout hands every page what it says of private habits; a page drawn on its own (a test) has none. */
export const setPrivacy = (read: () => PagePrivacy) => setContext(KEY, read);
export const readPrivacy = () => getContext(KEY) as (() => PagePrivacy) | undefined;

/** The passcode asked over the page shown (PrivateLock): open from a hidden row's name or ⋯, a page's ⋯, or the band after
 * they hid (askPasscode). */
export const ask = $state({ open: false });
let askedFrom: HTMLElement | null = null;
/** Ask for the passcode, keeping what asked, so focus goes back there if it is left unanswered (askedBy). */
export function askPasscode() {
	askedFrom = document.activeElement instanceof HTMLElement ? document.activeElement : null;
	ask.open = true;
}
/** What asked for the passcode last, while it is still on the page. */
export const askedBy = () => (askedFrom?.isConnected ? askedFrom : null);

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

/** What a page's ⋯ holds for private habits while any are hidden (option C: the line says nothing of them). */
export const privateWays = (privacy: PagePrivacy | undefined): Way[] => (privacy?.hidden ? [{ label: 'Show private habits', onselect: askPasscode }] : []);

export type Sent = { ok: true; data: Record<string, unknown> } | { ok: false; problem: string };

/** Send one of /private's actions, and say what came of it. */
export async function sendPrivate(action: 'show' | 'hide' | 'make' | 'change' | 'reset', fields: Record<string, string>): Promise<Sent> {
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
 * None where the browser has no channels.
 */
const others = typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('ittracks:private');
type Told = 'hidden' | 'used';
const tell = (what: Told) => others?.postMessage(what);
/** How often a tab in use says so to the others. */
const TELL_MS = 5_000;

/**
 * Hide them now: Hide them, or ten minutes with nothing done (`idle`). The page loads afresh, so nothing drawn while they
 * showed stays behind in it (the first page's data, a row's last words, the band); after the idle ten minutes the band
 * says so, with Show them (sayHidden).
 */
export async function hidePrivate(idle = false) {
	const sent = await sendPrivate('hide', {});
	if (!sent.ok) return sent;
	tell('hidden');
	hushed();
	try {
		if (idle) sessionStorage.setItem(HID, '1');
	} catch {
		// No session storage: it hides all the same, without the band saying so.
	}
	location.reload();
	return sent;
}

/** After the idle ten minutes hid them and the page loaded afresh: the band says so, with Show them. */
export function sayHidden() {
	try {
		if (!sessionStorage.getItem(HID)) return;
		sessionStorage.removeItem(HID);
	} catch {
		return;
	}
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

/** Keep the band in step with what is private and shown now: hushed while shown, cleared of it once hidden (a reload, another
 * tab), and of what it said while other habits were private. */
export function bandFollows({ shown, set }: Pick<PagePrivacy, 'shown' | 'set'>) {
	privateNow.shown = shown;
	privateNow.set = set;
	hushBand();
}
