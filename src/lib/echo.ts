// The band's recent changes, newest first, each with its own Undo. Kept pure so it can be tested.

/**
 * One step of an Undo that still works after a reload: a form action posted with its fields, or a JSON body sent to an
 * API route. `says` is what to say for an answer by its status, such as 404 when the thing is gone for good.
 */
export type Step =
	| { action: `/${string}`; fields: Record<string, string> }
	| { api: `/api/${string}`; body: unknown; method?: 'POST' | 'PATCH'; says?: Record<number, string> };

/** An Undo made of steps, sent in order: kept with the band across a reload, unlike a function. */
export type Replay = Step[];

export interface Entry {
	id: number;
	text: string;
	/** Takes it back. False or a sentence says it couldn't. */
	undo?: () => unknown;
	/** The same Undo as steps, when it can be: the band keeps those entries across a reload (toast.svelte.ts). */
	replay?: Replay;
	/** When it was posted (ms): a kept entry goes after a day. */
	at?: number;
	/** Which habits were private then (server/private-lock.ts privateSet's mark); left out while none hides. */
	under?: string;
	/** What it is about, such as a day's log: where that stands, its own Undo leaves while this one shows. */
	subject?: string;
	/** The change shows its own way back where it is, so the band offers no Undo for it yet. */
	held?: boolean;
	/** A save that failed, and how to send it again. */
	error?: boolean;
	retry?: () => unknown;
	/** One more way to finish the change, beside its Undo, such as "Past days too" after a move. False or a sentence says it couldn't. */
	also?: { label: string; run: () => unknown; replay?: Replay };
}

/** What the band keeps of an entry across a reload: its words and steps, never a function. Entries with no steps go. */
export type Kept = Pick<Entry, 'text' | 'subject' | 'at' | 'under'> & { replay: Replay; also?: { label: string; replay: Replay } };

const CAP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The entries worth keeping, newest first: ones whose Undo is steps, not errors, held or not. */
export function keepable(entries: Entry[]): Kept[] {
	return entries
		.filter((e) => !e.error && e.replay?.length)
		.map((e) => ({
			text: e.text,
			at: e.at,
			replay: e.replay!,
			...(e.under ? { under: e.under } : {}),
			...(e.subject ? { subject: e.subject } : {}),
			...(e.also?.replay?.length ? { also: { label: e.also.label, replay: e.also.replay } } : {})
		}));
}

/** Kept entries read back: well formed and less than a day old. */
export function readKept(raw: unknown, now: number): Kept[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((k): k is Kept => !!k && typeof k === 'object' && typeof k.text === 'string' && Array.isArray(k.replay) && k.replay.length > 0)
		.filter((k) => typeof k.at === 'number' && now - k.at < DAY_MS && k.at <= now + 60_000)
		.slice(0, CAP);
}


/**
 * The band as a reload brings it back, in a cookie the server reads, so the server draws the band the browser will
 * show rather than none: whose it is (u), the newest kept line (t) and its other way (o), when each kept line was
 * posted, newest first (a), when the band was hidden (h, 0 while it shows), and which habits were private as it was
 * posted (p). Kept beside the entries (toast.svelte.ts).
 */
export interface BandFace {
	u: string;
	t: string;
	o?: string;
	a: number[];
	h: number;
	p?: string;
}
export const BAND_COOKIE = 'band';

/** The face of these entries, as keepBand will bring them back; none when no line would come back. */
export function faceOf(account: string, entries: Entry[], hidden: number): BandFace | null {
	const kept = keepable(entries);
	if (!kept.length) return null;
	return { u: account, t: kept[0].text, ...(kept[0].also ? { o: kept[0].also.label } : {}), a: kept.map((k) => k.at ?? 0), h: hidden, ...(kept[0].under ? { p: kept[0].under } : {}) };
}

/**
 * What the server draws from the cookie: this account's band, its lines as readKept keeps them, else none. None either
 * for a line from when other habits were private (`under`): it may name one that is now.
 */
export function readFace(raw: string | undefined, account: string, now: number, under?: string): { text: string; also: string | null; count: number; hidden: boolean } | null {
	let f: Partial<BandFace>;
	try {
		f = JSON.parse(raw ?? '');
	} catch {
		return null;
	}
	if (!f || f.u !== account || f.p !== under || typeof f.t !== 'string' || !Array.isArray(f.a)) return null;
	const alive = (at: unknown) => typeof at === 'number' && now - at < DAY_MS && at <= now + 60_000;
	// The newest line is the one shown: if it went, the older ones went before it.
	if (!alive(f.a[0])) return null;
	const first = f.a[0] as number;
	const h = typeof f.h === 'number' ? f.h : 0;
	return { text: f.t, also: typeof f.o === 'string' ? f.o : null, count: Math.min(f.a.filter(alive).length, CAP), hidden: h > 0 && first <= h };
}

export const pushEntry = (entries: Entry[], e: Entry): Entry[] => [e, ...entries].slice(0, CAP);
export const dropEntry = (entries: Entry[], id: number): Entry[] => entries.filter((e) => e.id !== id);
export const setHeld = (entries: Entry[], id: number, held: boolean): Entry[] => entries.map((e) => (e.id === id ? { ...e, held } : e));
/** The band's line takes this back: its newest entry is about it and offers Undo. */
export const undoShows = (entries: Entry[], subject: string): boolean => entries[0]?.subject === subject && canUndo(entries[0]);
export const canUndo = (e: Entry): boolean => !!e.undo && !e.held;

/** A line without the doubled stop a name that is a sentence leaves (an identity): 'Changed “I run.”.' reads 'Changed “I run.”'.
 *  An ellipsis stays. */
export const oneStop = (text: string): string => text.replace(/(?<!\.)([.!?])([”’"»]?)\.(?!\.)/g, '$1$2');
/** A name inside a sentence, without its own full stop: 'Moved I run. to 2 of 4.' reads 'Moved I run to 2 of 4.' */
export const inSentence = (name: string): string => name.replace(/(?<!\.)\.$/, '');
