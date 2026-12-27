// What waits to be sent, and what the server's answer to a save means. No runes and no browser
// here, so it can be tested; outbox.svelte.ts keeps it on this device and watches the connection.
import { deserialize } from '$app/forms';

export interface Queued {
	id: string;
	/** Form action URL, such as /log/<id>?/save */
	url: string;
	fields: [string, string][];
	label: string;
	at: number;
	/** Why the server said no. It stays here until someone tries again or discards it. */
	refused?: string;
	/** Refused because what it saves changed elsewhere: it can be kept over that. */
	stale?: boolean;
}

/** Saved (with what the action said), refused (sending it again won't help), or not answered yet (it will be sent again). */
export type Answer = { kind: 'saved'; data?: Record<string, unknown> } | { kind: 'refused'; why: string; to?: string; stale?: unknown } | { kind: 'later' };

/** Answers that stay the same however often it is sent. */
const FINAL = [400, 404, 405, 410, 413, 422];

/**
 * Read a form action's answer. The status alone says little: a refused action answers with
 * the refusal inside, and a proxy or a hotel's sign-in page answers 200 with a page of its own.
 */
export async function readAnswer(res: Response): Promise<Answer> {
	let r: ReturnType<typeof deserialize>;
	try {
		r = deserialize(await res.text());
	} catch {
		return { kind: 'later' };
	}
	if (r.type === 'success') return { kind: 'saved', ...(r.data ? { data: r.data as Record<string, unknown> } : {}) };
	if (r.type === 'redirect') {
		// Signed out: it is sent again after signing in.
		if (/^\/(login|setup)(\?|$)/.test(r.location)) return { kind: 'later' };
		// Sent on to the log because a required field is empty: nothing was logged.
		if (r.location.startsWith('/log/')) return { kind: 'refused', why: 'It needs something filled in first.', to: r.location };
		return { kind: 'saved' };
	}
	if (r.type === 'failure')
		return { kind: 'refused', why: String(r.data?.error ?? 'The server did not accept it.'), ...(r.data?.stale ? { stale: r.data.stale } : {}) };
	if (r.type === 'error' && FINAL.includes(res.status))
		return { kind: 'refused', why: res.status === 404 ? 'It is no longer there.' : 'The server did not accept it.' };
	return { kind: 'later' };
}

const field = (fields: [string, string][], k: string) => fields.find(([f]) => f === k)?.[1];

/** Actions that add to what is there instead of setting it: +1 toward a target, a resisted craving, a focus round's minutes. Every tap counts. */
const ADDS = ['plus', 'craving', 'focus'];
/** Does this action add to what is there (see ADDS)? */
export const adds = (url: string) => ADDS.includes(url.split('?/')[1] ?? '');

/**
 * Two actions with the same key replace each other: the same action on the same log, or on the
 * same habit and day for actions that name a habit (a day's log opened by its habit and date, so
 * one day's Done never replaces another day's), or on the same date for the day note.
 * An action that names a Slot (a swap, Pick another) replaces only itself on that Slot, so a swap
 * of another Slot in the same log is kept.
 * An action that adds (a +1) never replaces another nor is replaced: given its id, its key is its own,
 * so two taps made offline both count once they are sent.
 */
export const keyOf = (q: Pick<Queued, 'url' | 'fields'> & { id?: string }) => {
	// A tap whose effect adds up (a +1) carries its own id (op) and replaces nothing: each one counts.
	const op = field(q.fields, 'op');
	if (op) return `${q.url}|op:${op}`;
	const slot = field(q.fields, 'slot');
	const habit = field(q.fields, 'habit');
	const date = field(q.fields, 'date');
	const what = field(q.fields, 'occurrence') ?? (habit !== undefined && date ? `${habit}|${date}` : habit) ?? date ?? '';
	const key = q.url + '|' + what + (slot === undefined ? '' : `|${slot}`);
	return q.id && adds(q.url) ? `${key}#${q.id}` : key;
};

/**
 * What waits from earlier on the same page, apart from older copies of this one: it is sent first,
 * so the server gets them in the order they were made (a swap before the log's save that follows).
 * What was refused waits for someone to look at it, and holds nothing up.
 */
export const ahead = (items: Queued[], q: Pick<Queued, 'url' | 'fields'>) =>
	items.filter((x) => !x.refused && x.url.split('?')[0] === q.url.split('?')[0] && keyOf(x) !== keyOf(q)).map((x) => x.id);

/**
 * What waits for each log, by its occurrence: finished (a Done, a Skip, a log's save that finishes it), its number put at
 * a total (`set`, a past day filled in), or taps toward it (each +1 one more, a take-back one less; those made after a
 * total go on from it). Neither finishes a log by itself: Today shows the number they come to, and the row is done only
 * once it reaches the target.
 * One time of a habit done several times a day (`times`) doesn't finish it either, unless it is the last one open.
 * A refused one waits for someone to look at it, so the row shows what the server has.
 */
export function waitingOn(items: Queued[]): { finished: Set<string>; skipped: Set<string>; taps: Map<string, number>; set: Map<string, number>; times: Map<string, Set<string>> } {
	const finished = new Set<string>();
	const skipped = new Set<string>();
	const taps = new Map<string, number>();
	const set = new Map<string, number>();
	const times = new Map<string, Set<string>>();
	for (const q of items) {
		if (q.refused) continue;
		const occ = field(q.fields, 'occurrence');
		const at = q.url.endsWith('?/quick') ? field(q.fields, 'at') : undefined;
		if (occ && at && at !== 'all') times.set(occ, new Set([...(times.get(occ) ?? []), at]));
		else if (occ && q.url.endsWith('?/amount')) {
			set.set(occ, Number(field(q.fields, 'value')));
			taps.delete(occ);
		} else if (occ && adds(q.url)) taps.set(occ, (taps.get(occ) ?? 0) + (field(q.fields, 'by') === '-1' ? -1 : 1));
		else if (occ && !q.url.includes('undo')) {
			finished.add(occ);
			if (q.url.includes('skip')) skipped.add(occ);
		}
		else {
			const m = q.url.match(/^\/log\/([^/?]+)/);
			if (m && field(q.fields, 'payload')?.includes('"finish":true')) finished.add(m[1]);
		}
	}
	return { finished, skipped, taps, set, times };
}

/**
 * The swaps of a log (its `?/swap` url) that wait to be sent, by Slot: the Task each Slot shows until they sync.
 * A refused one waits for someone to look at it, so the Slot shows what the server has.
 */
export const waitingSwaps = (items: Queued[], url: string): Record<string, string> =>
	Object.fromEntries(items.filter((q) => q.url === url && !q.refused).flatMap((q) => [[field(q.fields, 'slot'), field(q.fields, 'task')]]).filter((p): p is [string, string] => !!p[0] && !!p[1]));

/** The same save, not held back by what changed elsewhere since: the payload without the versions it grew from. */
export function overriding(fields: [string, string][]): [string, string][] {
	return fields.map(([k, v]) => {
		if (k !== 'payload') return [k, v];
		const { bases: _, ...rest } = JSON.parse(v);
		return [k, JSON.stringify(rest)];
	});
}

export interface Store {
	read(): Queued[];
	write(items: Queued[]): void;
}

/**
 * Send what is waiting and say how many went. Only a saved one leaves: one that is refused stays
 * with the reason, one that got no answer stays for the next time. Stops where there is no
 * connection. `skip` leaves out what a page is saving itself right now.
 */
export async function sendAll(store: Store, post: (q: Queued) => Promise<Response>, skip: (q: Queued) => boolean = () => false): Promise<number> {
	let sent = 0;
	for (const q of store.read()) {
		// Replaced or sent by a page since this round began.
		if (q.refused || skip(q) || !store.read().some((x) => x.id === q.id)) continue;
		let a: Answer;
		try {
			a = await readAnswer(await post(q));
		} catch {
			break;
		}
		if (a.kind === 'later') continue;
		const no = a.kind === 'refused' ? { refused: a.why, ...(a.stale ? { stale: true } : {}) } : null;
		store.write(no ? store.read().map((x) => (x.id === q.id ? { ...x, ...no } : x)) : store.read().filter((x) => x.id !== q.id));
		if (!no) sent++;
	}
	return sent;
}
