// The band's recent changes, newest first, each with its own Undo. Kept pure so it can be tested.

/**
 * One step of an Undo that still works after a reload: a form action posted with its fields, or a JSON body sent to an
 * API route. `says` is what to say for an answer by its status, such as 404 when the thing is gone for good. `here` is a
 * step for something this browser holds itself, such as the focus timer's clock: its name, for whoever answers to it, and
 * `none`, what to say while nobody does, such as when the log it is about isn't open, or true when that is as well.
 */
export type Step =
	| { action: `/${string}`; fields: Record<string, string> }
	| { api: `/api/${string}`; body: unknown; method?: 'POST' | 'PATCH'; says?: Record<number, string> }
	| { here: string; fields: Record<string, string>; none?: string | true };

/** An Undo made of steps, sent in order: kept with the band across a reload, unlike a function. */
export type Replay = Step[];

/** What one thing somebody said did: each part of it, and their words, which stay in this tab (they may name what is private). */
export interface Whole {
	said?: string;
	parts: string[];
}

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
	/** The band's line unfolds to this. */
	whole?: Whole;
}

/**
 * What the band keeps of an entry across a reload: its words and steps, never a function. A change whose Undo can't be
 * steps keeps its line with none, so an older change's Undo never stands in its place.
 */
export type Kept = Pick<Entry, 'text' | 'subject' | 'at' | 'under' | 'whole'> & { replay: Replay; also?: { label: string; replay: Replay } };

const CAP = 10;
const DAY_MS = 24 * 60 * 60 * 1000;

/** The entries worth keeping, newest first: changes, not errors or plain words, held or not. Lines past the last Undo go. */
export function keepable(entries: Entry[]): Kept[] {
	const last = entries.findLastIndex((e) => !e.error && !!e.replay?.length);
	return entries
		.slice(0, last + 1)
		.filter((e) => !e.error && (e.replay?.length || e.undo || e.replay))
		.map((e) => ({
			text: e.text,
			at: e.at,
			replay: e.replay ?? [],
			...(e.under ? { under: e.under } : {}),
			...(e.subject ? { subject: e.subject } : {}),
			...(e.whole ? { whole: { parts: e.whole.parts } } : {}),
			...(e.also?.replay?.length ? { also: { label: e.also.label, replay: e.also.replay } } : {})
		}));
}

/** Kept entries read back: well formed and less than a day old. */
export function readKept(raw: unknown, now: number): Kept[] {
	if (!Array.isArray(raw)) return [];
	return raw
		.filter((k): k is Kept => !!k && typeof k === 'object' && typeof k.text === 'string' && Array.isArray(k.replay))
		.filter((k) => typeof k.at === 'number' && now - k.at < DAY_MS && k.at <= now + 60_000)
		.map(({ whole, ...k }) => (Array.isArray(whole?.parts) ? { ...k, whole: { parts: whole.parts.map(String) } } : k))
		.slice(0, CAP);
}

/**
 * The band after another tab of this browser changed what is kept, from `was` to `now`: what it posted is here too, in its
 * place by time, and what it took back is gone, so no tab offers an older change's Undo as the newest. A line both have
 * stays as this tab has it (its Undo may do more here), and so does one that is never kept (an error).
 */
export function followed<E extends Entry>(mine: E[], was: Kept[], now: Kept[], make: (k: Kept) => E): E[] {
	const key = (e: Pick<Entry, 'at' | 'text'>) => `${e.at}|${e.text}`;
	const [had, has, here] = [was, now, mine].map((l) => new Set(l.map(key)));
	const left = mine.filter((e) => has.has(key(e)) || !had.has(key(e)));
	const came = now.filter((k) => !had.has(key(k)) && !here.has(key(k))).map(make);
	return came.length ? [...came, ...left].sort((a, b) => (b.at ?? 0) - (a.at ?? 0)).slice(0, CAP) : left;
}

/**
 * The band as a reload brings it back, in a cookie the server reads, so the server draws the band the browser will
 * show rather than none: whose it is (u), the newest kept line (t), its other way (o) and whether it lost its Undo (n),
 * when each kept line was posted, newest first (a), when the band was hidden (h, 0 while it shows), and which habits were private as it was
 * posted (p). Kept beside the entries (toast.svelte.ts).
 */
export interface BandFace {
	u: string;
	t: string;
	o?: string;
	n?: 1;
	a: number[];
	h: number;
	p?: string;
}
export const BAND_COOKIE = 'band';

/** The face of these entries, as keepBand will bring them back; none when no line would come back. */
export function faceOf(account: string, entries: Entry[], hidden: number): BandFace | null {
	const kept = keepable(entries);
	if (!kept.length) return null;
	return { u: account, t: kept[0].text, ...(kept[0].also ? { o: kept[0].also.label } : {}), ...(kept[0].replay.length ? {} : { n: 1 as const }), a: kept.map((k) => k.at ?? 0), h: hidden, ...(kept[0].under ? { p: kept[0].under } : {}) };
}

/**
 * What the server draws from the cookie: this account's band, its lines as readKept keeps them, else none. None either
 * for a line from when other habits were private (`under`): it may name one that is now.
 */
export function readFace(raw: string | undefined, account: string, now: number, under?: string): { text: string; also: string | null; undo: boolean; count: number; hidden: boolean } | null {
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
	return { text: f.t, also: typeof f.o === 'string' ? f.o : null, undo: f.n !== 1, count: Math.min(f.a.filter(alive).length, CAP), hidden: h > 0 && first <= h };
}

export const pushEntry = (entries: Entry[], e: Entry): Entry[] => [e, ...entries].slice(0, CAP);
export const dropEntry = (entries: Entry[], id: number): Entry[] => entries.filter((e) => e.id !== id);
export const setHeld = (entries: Entry[], id: number, held: boolean): Entry[] => entries.map((e) => (e.id === id ? { ...e, held } : e));
/** The band's line takes this back: it shows, and its newest entry is about it and offers Undo. */
export const undoShows = (entries: Entry[], subject: string, hidden = false): boolean => !hidden && entries[0]?.subject === subject && canUndo(entries[0]);
export const canUndo = (e: Entry): boolean => !!e.undo && !e.held;

/** A line without the doubled stop a name that is a sentence leaves (an identity): 'Changed “I run.”.' reads 'Changed “I run.”'.
 *  An ellipsis stays. */
export const oneStop = (text: string): string => text.replace(/(?<!\.)([.!?])([”’"»]?)\.(?!\.)/g, '$1$2');
/** A name inside a sentence, without its own full stop: 'Moved I run. to 2 of 4.' reads 'Moved I run to 2 of 4.' */
export const inSentence = (name: string): string => name.replace(/(?<!\.)\.$/, '');
