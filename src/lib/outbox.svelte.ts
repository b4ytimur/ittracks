// Offline logging: actions taken with no connection wait on this device and are sent
// when it comes back. Each saved action replaces the whole state it touches (a log's
// entries, a status), so sending one twice does no harm. A +1 adds instead: each tap waits
// as its own and is sent once (keyOf). What an answer means is in queue.ts.
import { untrack } from 'svelte';
import { browser } from '$app/env';
import { ask, isGone, online, subscribe } from './reachability';
import { WAITED, waitedSince } from './waited';
import { ahead, keyOf, overriding, readAnswer, sendAll, type Answer, type Queued } from './queue';

export type { Queued } from './queue';

const SHARED = 'ittracks-outbox';
/** Whose saves these are: another person signing in here never sends them as theirs. */
let KEY = SHARED;

export const outbox = $state<{ items: Queued[]; syncing: boolean }>({ items: [], syncing: false });

/** Storage is full or blocked: what waits is only in memory. */
let memoryOnly = false;

function read(): Queued[] {
	if (memoryOnly) return $state.snapshot(outbox.items) as Queued[];
	try {
		return JSON.parse(localStorage.getItem(KEY) ?? '[]');
	} catch {
		return $state.snapshot(outbox.items) as Queued[];
	}
}

function write(items: Queued[]) {
	outbox.items = items;
	try {
		localStorage.setItem(KEY, JSON.stringify(items));
		memoryOnly = false;
	} catch {
		memoryOnly = true;
	}
}

/**
 * What a tap sent and has no answer to yet, by itself: closing the app meanwhile (a phone locked right after Done) loses
 * nothing, since what is still here when the app opens next waits like the rest (openOutbox) and is sent. Sending one
 * twice does no harm, so one whose answer was on its way is fine too.
 */
const goingKey = () => `${KEY}:going`;
function readGoing(): Queued[] {
	try {
		return JSON.parse(localStorage.getItem(goingKey()) ?? '[]');
	} catch {
		return [];
	}
}
function writeGoing(items: Queued[]) {
	try {
		if (items.length) localStorage.setItem(goingKey(), JSON.stringify(items));
		else localStorage.removeItem(goingKey());
	} catch {
		// No storage: it is only in the request, as before.
	}
}
/** Keep an action from its tap to its answer. Returns what to call once it has one, or waits here instead. */
export function onItsWay(url: string, fields: [string, string][], label: string): () => void {
	const item: Queued = { id: crypto.randomUUID(), url, fields, label, at: Date.now() };
	const key = goingKey();
	writeGoing([...readGoing(), item]);
	return () => key === goingKey() && writeGoing(readGoing().filter((q) => q.id !== item.id));
}

/** The newest save of each thing that a page is sending right now. */
const sending = new Map<string, number>();
let saves = 0;

/** Queue an action. A later save of the same log replaces an earlier one, also one still on its way. */
export function enqueue(url: string, fields: [string, string][], label: string) {
	const item: Queued = { id: crypto.randomUUID(), url, fields, label, at: Date.now() };
	sending.delete(keyOf(item));
	write([...read().filter((q) => keyOf(q) !== keyOf(item)), item]);
}

/** Send it. One that waited here has when it was made (`at`), and says how long ago that was. */
function post(q: Pick<Queued, 'url' | 'fields'> & { at?: number }) {
	const body = new FormData();
	for (const [k, v] of q.fields) body.append(k, v);
	return ask(q.url, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true', ...(q.at === undefined ? {} : { [WAITED]: waitedSince(q.at) }) } });
}

/**
 * Save now and say what became of it. What gets no answer waits here and is sent again. A save
 * holds everything an earlier one of the same thing did, so once it is saved that one goes.
 */
export async function save(url: string, fields: [string, string][], label: string): Promise<Answer> {
	const mine = ++saves;
	// A +1 is its own save (keyOf): a newer tap never makes this one not matter, and once saved it takes no other tap with it.
	const key = keyOf({ url, fields, id: `save-${mine}` });
	sending.set(key, mine);
	let a: Answer;
	// Behind what still waits on this page: it waits too, so they arrive in the order they were made.
	// Checked here first, so that with nothing ahead it is sent at once, as before.
	// A server that is gone isn't asked: it waits at once, and goes when the server is back.
	if (isGone() || (ahead(read(), { url, fields }).length && !(await sendAhead(url, fields)))) a = { kind: 'later' };
	else
		try {
			a = await readAnswer(await post({ url, fields }));
		} catch {
			a = { kind: 'later' };
		}
	// A newer save of the same thing has started since: what happened to this one no longer matters.
	if (sending.get(key) !== mine) return a;
	sending.delete(key);
	if (a.kind === 'later') enqueue(url, fields, label);
	else if (a.kind === 'saved' && read().some((q) => keyOf(q) === key)) write(read().filter((q) => keyOf(q) !== key));
	return a;
}

/**
 * Send what waits ahead of this action on its page (see `ahead` in queue.ts), such as a swap made
 * offline before a save of the same log. False while some of it still waits: this one waits behind it.
 */
export async function sendAhead(url: string, fields: [string, string][]): Promise<boolean> {
	const first = ahead(read(), { url, fields });
	if (!first.length) return true;
	await sendAll({ read, write }, post, (q) => !first.includes(q.id));
	return !read().some((q) => first.includes(q.id) && !q.refused);
}

/** Send what is waiting. Stops at the first network failure and tries again later. */
export async function flush(): Promise<number> {
	if (!browser || outbox.syncing || !online() || !read().length) return 0;
	outbox.syncing = true;
	try {
		return await sendAll({ read, write }, post, (q) => sending.has(keyOf(q)));
	} finally {
		outbox.syncing = false;
	}
}

/**
 * Send a refused action again, for instance after changing what it was refused for. One refused
 * because it changed elsewhere is kept over that, as if it were made now: asking again would be refused again.
 */
export function retry(id: string) {
	write(read().map((x) => {
		if (x.id !== id) return x;
		const { refused: _, stale, ...q } = x;
		return stale ? { ...q, at: Date.now(), fields: overriding(q.fields) } : q;
	}));
	return flush();
}

/** Give up on an action, and how to take that back. */
export function discard(id: string): () => void {
	const q = read().find((x) => x.id === id);
	write(read().filter((x) => x.id !== id));
	return () => {
		if (q) write([...read().filter((x) => keyOf(x) !== keyOf(q)), q]);
	};
}

/** What waits from now on is this account's. What was kept before there was one per account is taken over. */
export function openOutbox(accountId: string) {
	const key = `${SHARED}:${accountId}`;
	if (KEY !== SHARED && KEY !== key) {
		memoryOnly = false;
		outbox.items = [];
	}
	KEY = key;
	try {
		const before: Queued[] = JSON.parse(localStorage.getItem(SHARED) ?? '[]');
		localStorage.removeItem(SHARED);
		if (before.length) write([...before.filter((b) => !read().some((q) => keyOf(q) === keyOf(b))), ...read()]);
	} catch {
		// No storage here: what waits is in memory.
	}
	// Sent, but the app closed before an answer came: each waits now, in the place of an older one of the same thing.
	const cut = readGoing();
	writeGoing([]);
	if (cut.length) write(cut.reduce((all, q) => [...all.filter((x) => keyOf(x) !== keyOf(q)), q], read()));
	outbox.items = read();
}

/**
 * Start watching the connection. Call once from the app layout. `onSent` hears how many went, also when none did and
 * one was refused since what it saves changed elsewhere: the page then shows what it is now, beside the choice.
 */
export function startOutbox(accountId: string, onSent: (n: number) => void) {
	const overtaken = () => outbox.items.filter((q) => q.stale).length;
	// Untracked: an effect that calls this would otherwise run again after every round, and with
	// something still waiting that is a round without pause.
	const go = () =>
		untrack(() => {
			const before = overtaken();
			return flush().then((n) => (n || overtaken() > before) && onSent(n));
		});
	untrack(() => openOutbox(accountId));
	const unsubscribe = subscribe((up) => up && go());
	const t = setInterval(go, 30_000);
	go();
	return () => {
		unsubscribe();
		clearInterval(t);
	};
}

/** No answer: offline, a fetch that failed, or an error the page's hook marked as one that got no answer. */
export const isOffline = (e: unknown) => !online() || e instanceof TypeError || (!!e && typeof e === 'object' && (e as App.Error).unanswered === true);
