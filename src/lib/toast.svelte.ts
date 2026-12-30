// The band above the tab bar: every recent change keeps its Undo, with no timer, and nothing
// covers the end of a list. Quick actions happen at once and offer Undo, instead of asking first.
import type { Snippet } from 'svelte';
import { deserialize } from '$app/forms';
import { ask } from './reachability';
import { BAND_COOKIE, dropEntry, faceOf, followed, keepable, oneStop, pushEntry, readKept, setHeld, type Entry, type Kept, type Replay, type Step } from './echo';

let next = 1;

/**
 * An entry, with what had focus when it was posted: its Undo goes with it, and focus goes back there (Band). `hush`: posted
 * while private habits were shown, or while others were private, so it may name one: never kept (not in this browser's
 * storage, not in the cookie) and gone from the band once they hide (hushBand).
 */
export type Posted = Entry & { from?: Element | null; hush?: boolean };

/** Private habits are shown on this sign-in (the app's layout says so): what the band says now is hushed. `set`: which habits
 * are private, as a mark (Entry `under`). */
export const privateNow: { shown: boolean; quiet?: boolean; set?: string } = { shown: false };

/**
 * `select` is what a page's select mode shows in the band instead. `note` is said without a line of its own. `hidden`:
 * when the band was hidden, as the newest entry's time (`at`), or 0 while it shows; a newer change shows it again.
 * `kept`: whether this tab has read the band it keeps (keepBand); until then Band draws the face the server drew.
 */
export const band = $state<{ entries: Posted[]; select: Snippet | null; note: { text: string; n: number } | null; hidden: number; kept: boolean }>({
	entries: [],
	select: null,
	note: null,
	hidden: 0,
	kept: false
});

/** Whether the band is hidden: Hide was pressed and nothing has changed since. Select and a rest clock show it all the same (Band). */
export const bandHidden = () => band.hidden > 0 && !!band.entries[0] && (band.entries[0].at ?? 0) <= band.hidden;

/** Say something to a screen reader through the band, with no line or Undo: an Undo pressed in a row says it is done. */
export const announce = (text: string) => {
	band.note = { text, n: (band.note?.n ?? 0) + 1 };
};

/** An Undo that can be kept: a function that also carries its steps. */
export type Replayable = (() => Promise<unknown>) & { replay: Replay };

/** Where this tab keeps the band for the account signed in (keepBand); none until then, and on the server. */
let storeKey: string | null = null;
/** The account signed in, once keepBand knows it. */
let storeAccount: string | null = null;

/** The entries that may be kept: none posted while private habits were shown. */
const kept = () => band.entries.filter((e) => !e.hush);

function store() {
	if (!storeKey) return;
	try {
		localStorage.setItem(storeKey, JSON.stringify(keepable(kept())));
	} catch {
		// Private mode or a full store: the band still works, it just isn't kept.
	}
	storeFace();
}

/** The band's face in a cookie, so the server draws the band a reload brings back (echo.ts BandFace). */
function storeFace() {
	if (!storeAccount || !globalThis.document) return;
	const face = faceOf(storeAccount, kept(), band.hidden);
	document.cookie = face ? `${BAND_COOKIE}=${encodeURIComponent(JSON.stringify(face))}; path=/; max-age=86400; samesite=lax` : `${BAND_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

function set(entries: Posted[]) {
	band.entries = entries;
	store();
}

/** Keep the band's hidden state with its entries, so a reload doesn't bring back a band that was hidden. */
function storeHidden() {
	if (!storeKey) return;
	try {
		if (band.hidden) localStorage.setItem(`${storeKey}:hidden`, String(band.hidden));
		else localStorage.removeItem(`${storeKey}:hidden`);
	} catch {
		// As store: it just isn't kept.
	}
	storeFace();
}

/** Hide the band until the next change: it folds behind the tab bar, leaving a tab with the count (Band). */
export function hideBand() {
	const newest = band.entries[0];
	if (!newest) return;
	band.hidden = Math.max(newest.at ?? 0, 1);
	storeHidden();
}
/** Show the band again. */
export function showBand() {
	if (!band.hidden) return;
	band.hidden = 0;
	storeHidden();
}

const post = (e: Omit<Entry, 'id'>) => {
	const id = next++;
	const doc = globalThis.document;
	const replay = e.replay ?? (e.undo as Partial<Replayable> | undefined)?.replay;
	const also = e.also && !e.also.replay && (e.also.run as Partial<Replayable>).replay ? { ...e.also, replay: (e.also.run as Replayable).replay } : e.also;
	const entry: Posted = { id, ...e, also, replay, at: Date.now(), text: oneStop(e.text), from: doc?.activeElement === doc?.body ? null : doc.activeElement, under: privateNow.set, ...(privateNow.shown ? { hush: true } : {}) };
	set(pushEntry(band.entries, entry));
	return id;
};

/** Say what changed, with how to take it back. Returns the entry, for `hold` and `release`. */
export const showToast = (text: string, undo?: Entry['undo'], subject?: string, also?: Entry['also'], whole?: Entry['whole']) => post({ text, undo, subject, also, ...(whole ? { whole } : {}) });
/** A save that failed, and how to send it again. */
export const showError = (text: string, retry?: Entry['retry']) => post({ text, error: true, retry });
/** Hushed as privateNow has it: an entry from while other habits were private too, and none left while they are hidden. */
const hushed = (entries: Posted[]) =>
	entries.map((e) => (e.hush || e.under === privateNow.set ? e : { ...e, hush: true })).filter((e) => !e.hush || privateNow.shown);
/** What a page said as it opened, before the layout could say which habits are private (its effects run after the page's):
 * it was drawn with what is private now, so it goes with that. */
export function claimBand() {
	if (band.entries.some((e) => e.under === undefined)) set(band.entries.map((e) => (e.under === undefined ? { ...e, under: privateNow.set, ...(privateNow.shown ? { hush: true } : {}) } : e)));
}
/** Private habits hid again, or others are private now: what the band said that may name one goes, or goes once they hide. */
export function hushBand() {
	const next = hushed(band.entries);
	// What was read out of a line that goes is no longer there to be read.
	if (next.length < band.entries.length) announce('');
	if (next.length !== band.entries.length || next.some((e, i) => e.hush !== band.entries[i].hush)) set(next);
}
/** What these are about was taken back elsewhere, such as on its row. */
export const dismissAbout = (subject: string) => set(band.entries.filter((e) => e.subject !== subject));
export const dismiss = (id: number) => set(dropEntry(band.entries, id));
/** The row shows its own way back for now, so the band doesn't. */
export const hold = (id: number) => set(setHeld(band.entries, id, true));
export const release = (id: number) => set(setHeld(band.entries, id, false));

/**
 * Keep the band across reloads for this account: entries whose Undo is steps (undoWith, undoApi, undoSteps) come back
 * with a working Undo after a reload or when the app is opened again, for a day. Called once the account is known.
 */
export function keepBand(account: string) {
	const key = `ittracks:band:${account}`;
	if (storeKey === key) return;
	storeKey = key;
	storeAccount = account;
	let kept: Kept[] = [];
	try {
		kept = parsed(localStorage.getItem(key));
	} catch {
		kept = [];
	}
	// Ones posted in this tab before the account was known come first; kept ones follow, oldest last.
	set(hushed([...band.entries, ...kept.map(comeBack)]).slice(0, 10));
	try {
		band.hidden = Number(localStorage.getItem(`${key}:hidden`)) || 0;
	} catch {
		band.hidden = 0;
	}
	band.kept = true;
	storeFace();
	if (!following) globalThis.addEventListener?.('storage', follow);
	following = true;
}

/** What the store holds, read back; none when it isn't what was written. */
const parsed = (raw: string | null): Kept[] => {
	try {
		return readKept(JSON.parse(raw ?? '[]'), Date.now());
	} catch {
		return [];
	}
};
/** A kept line as an entry of this tab, its Undo made of its steps. */
const comeBack = (k: Kept): Posted => ({
	id: next++,
	text: k.text,
	at: k.at,
	subject: k.subject,
	under: k.under,
	replay: k.replay,
	...(k.whole ? { whole: k.whole } : {}),
	...(k.replay.length ? { undo: replayUndo(k.replay) } : {}),
	...(k.also ? { also: { label: k.also.label, run: replayUndo(k.also.replay), replay: k.also.replay } } : {}),
	from: null
});

let following = false;
/** Another tab of this browser said something, took it back or hid the band: this one follows. Nothing is stored for it; that tab did. */
function follow(e: StorageEvent) {
	if (!storeKey || !e.key) return;
	if (e.key === storeKey) band.entries = hushed(followed(band.entries, parsed(e.oldValue), parsed(e.newValue), comeBack));
	else if (e.key === `${storeKey}:hidden`) band.hidden = Number(e.newValue) || 0;
}

/** What answers to each step this browser takes itself (Step here). */
type Answer = (fields: Record<string, string>) => boolean | string | Promise<boolean | string>;
const here = new Map<string, Answer>();
export function answerHere(name: string, run: Answer): () => void {
	here.set(name, run);
	// A page answers only while it is open; the next one may have the name already.
	return () => void (here.get(name) === run && here.delete(name));
}

/** Send one step: whether it worked, or a sentence that says why not. */
async function send(step: Step): Promise<boolean | string> {
	if ('here' in step) return here.get(step.here)?.(step.fields) ?? step.none ?? false;
	if ('action' in step) return (await runAction(step.action, step.fields)).ok;
	const r = await ask(step.api, { method: step.method ?? 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(step.body) }).catch(() => null);
	if (r?.ok) return true;
	return (r && step.says?.[r.status]) || false;
}

/** An Undo of steps, sent in order; the first that fails stops it. */
export function replayUndo(steps: Replay): Replayable {
	const run = async () => {
		for (const s of steps) {
			const r = await send(s);
			if (r !== true) return r;
		}
		return true;
	};
	return Object.assign(run, { replay: steps });
}

/** An Undo that sends a JSON body to an API route, kept across reloads like undoWith. */
export const undoApi = (api: `/api/${string}`, body: unknown, o: { method?: 'POST' | 'PATCH'; says?: Record<number, string> } = {}) => replayUndo([{ api, body, ...o }]);

/**
 * An Undo that does more on this page than its steps (puts this page's own copy back, says more), with the steps that do
 * the same on the server: this page runs `run`; after a reload the band sends the steps.
 */
export const keptAs = (run: () => unknown, ...steps: Replay): Replayable => Object.assign(async () => run(), { replay: steps });

/** A view change sent to /api/views, as a step. */
export const viewStep = (body: Record<string, unknown>): Step => ({ api: '/api/views', body });

/** Several Undos as one, in order: each must be steps (undoWith, undoApi). */
export const undoSteps = (...undos: Replayable[]) => replayUndo(undos.flatMap((u) => u.replay));

/** Post a form action from code, as SvelteKit's enhance would. */
export async function postAction(action: string, fields: Record<string, string> | [string, string][]) {
	const body = new FormData();
	// As pairs, a name can come several times (several boxes ticked).
	for (const [k, v] of Array.isArray(fields) ? fields : Object.entries(fields)) body.append(k, v);
	return ask(action, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
}

/** Post a form action from code and say whether it worked, with what it returned. Offline counts as not. */
export async function runAction<T = Record<string, unknown>>(
	action: string,
	fields: Record<string, string> | [string, string][]
): Promise<{ ok: boolean; data?: T; error?: string }> {
	try {
		const r = await postAction(action, fields);
		const result = deserialize(await r.text());
		if (result.type === 'success') return { ok: true, data: result.data as T };
		const data = result.type === 'failure' ? (result.data as { error?: string } | undefined) : undefined;
		return { ok: false, error: data?.error };
	} catch {
		return { ok: false };
	}
}

/** An Undo that posts a form action. The address is whole, since the band outlives the page it came from (and a reload). */
export const undoWith = (action: `/${string}`, fields: Record<string, string>) => replayUndo([{ action, fields }]);

/** An Undo this browser does itself, by the name `answerHere` gave it. `none`: what to say while nobody answers to it. */
export const undoHere = (name: string, fields: Record<string, string>, none?: string) => replayUndo([{ here: name, fields, ...(none ? { none } : {}) }]);

/** An Undo that does `then` after its steps worked, such as putting this page's own copy back. Kept across a reload as its steps alone. */
export const undoThen = (u: Replayable, then: () => unknown): Replayable =>
	Object.assign(
		async () => {
			const r = await u();
			if (r === true) await then();
			return r;
		},
		{ replay: u.replay }
	);
