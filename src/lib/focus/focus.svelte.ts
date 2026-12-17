// The focus timer in the browser: one clock per person (clock.ts), kept in this browser for the account and shared by its
// tabs, with a cookie so the server draws the tab on the bar as it is (FocusTab). The minutes a step logs are sent to
// Today's ?/focus action from whatever page is open, and the band says what was added, with Undo. Offline they wait in
// the outbox like a +1: each log has its own id, so it counts once however often it is sent.
import { browser } from '$app/env';
import { invalidateAll } from '$app/navigation';
import { untrack } from 'svelte';
import { enqueue } from '#lib/outbox.svelte.ts';
import { online } from '#lib/reachability.ts';
import { scrambleOf } from '#lib/private/scramble.ts';
import { privateNow, runAction, showError, showToast, type Replayable } from '#lib/toast.svelte.ts';
import * as C from './clock';
import { halves } from '#lib/parts.ts';

/**
 * `clock`: this tab's copy, null until it has read the kept one (`read`); until then the tab on the bar draws what the
 * server read from the cookie. `open`: the full screen. `now`: the time it was last drawn at, moving while a clock runs.
 */
export const focus = $state<{ clock: C.Clock | null; read: boolean; open: boolean; now: number }>({ clock: null, read: false, open: false, now: 0 });

/** What Today's ?/focus answers: the log's time field as it is now, and its version (logrev.ts) for a log page open on it. */
export interface Logged {
	occurrence: string;
	minutes: number;
	value: number;
	target: number | null;
	unit: string;
	done: boolean;
	added: number;
	metricId: string;
	taskId: string;
	rev: string;
	/** Its parts as they are now (clock.ts AimParts), and what this log added to each, in the field's unit. */
	parts: C.AimParts | null;
	addedParts?: Record<string, number>;
	splitBy: { metricId: string; name: string }[];
}
/** Said to the page when minutes reach a log or come off it, so a log page open on it keeps up (Log.svelte). */
export const LOGGED_EVENT = 'focus:logged';

const SHARED = 'ittracks-focus';
let KEY = SHARED;
let ACCOUNT = '';
const newId = () => crypto.randomUUID();

/** A habit's name as the timer shows it: a private one's scramble while private habits are hidden. */
export const nameOf = (aim: C.Aim | null, shown = privateNow.shown) => (!aim ? 'Just time' : aim.private && (!shown || !aim.name) ? scrambleOf(aim.habitId) : aim.name);

function write(c: C.Clock | null) {
	focus.clock = c;
	const keep = C.worthKeeping(c) ? C.kept(c) : null;
	try {
		if (keep) localStorage.setItem(KEY, JSON.stringify(keep));
		else localStorage.removeItem(KEY);
	} catch {
		/* storage blocked: it runs until the page closes */
	}
	document.cookie = keep
		? `${C.FOCUS_COOKIE}=${encodeURIComponent(JSON.stringify({ u: ACCOUNT, c: C.cookieClock(keep) }))}; path=/; max-age=2592000; samesite=lax`
		: `${C.FOCUS_COOKIE}=; path=/; max-age=0; samesite=lax`;
}

/** A clock another tab kept: a private habit's name and its parts' names, which never leave a tab, stay if it is the same habit. */
function adopt(c: C.Clock | null) {
	const mine = focus.clock?.aim;
	if (!c?.aim?.private || c.aim.name || mine?.habitId !== c.aim.habitId) return void (focus.clock = c);
	const named = (id: string) => mine.parts?.options.find((o) => o.id === id)?.name ?? '';
	const parts = c.aim.parts && { ...c.aim.parts, name: mine.parts?.name ?? '', options: c.aim.parts.options.map((o) => ({ id: o.id, name: named(o.id) })) };
	focus.clock = { ...c, aim: { ...c.aim, name: mine.name, ...(parts ? { parts } : {}) } };
}

function readKept(): C.Clock | null {
	try {
		return C.readClock(JSON.parse(localStorage.getItem(KEY) ?? 'null'));
	} catch {
		return null;
	}
}

/** Move the clock on to now: a round that ran out logs itself (clock.ts settle). */
function tick() {
	const c = focus.clock;
	focus.now = Date.now();
	if (c?.status !== 'running') return;
	const s = C.settle(c, focus.now);
	if (s.clock !== c) apply(s);
}

/**
 * Read the clock kept for this account and keep it moving, in step with this account's other tabs. Called once the
 * account is known (the app's layout); gives back what stops it. Untracked: the effect that calls it depends on the
 * account alone, not on the clock it reads and writes.
 */
export function keepFocus(account: string) {
	if (!browser) return () => {};
	KEY = `${SHARED}:${account}`;
	ACCOUNT = account;
	untrack(() => {
		adopt(readKept());
		focus.read = true;
		tick();
	});
	const other = (e: StorageEvent) => {
		if (e.key === KEY) adopt(readKept());
	};
	const back = () => document.visibilityState === 'visible' && tick();
	addEventListener('storage', other);
	document.addEventListener('visibilitychange', back);
	const t = setInterval(tick, 250);
	return () => {
		removeEventListener('storage', other);
		document.removeEventListener('visibilitychange', back);
		clearInterval(t);
	};
}

function apply(s: C.Step) {
	write(s.clock);
	for (const l of s.logs) void deliver(l);
}

/** A change at this moment, from the clock as it stands now (a round that ran out meanwhile logs first). */
function step(change: (c: C.Clock, now: number) => C.Step) {
	const now = Date.now();
	focus.now = now;
	const first = C.settle(focus.clock ?? C.fresh(), now);
	const next = change(first.clock, now);
	apply({ clock: next.clock, logs: [...first.logs, ...next.logs] });
}

/** Each part's share of a log, by option id, without the time no part had. */
const partsOfLog = (l: C.Log) => Object.fromEntries(Object.entries(l.split ?? {}).filter(([k]) => k !== '_'));
/** "Anki 10½, Vocabulary 14½": each part a log went to, unless the habit is private and hidden. */
function partsSaid(l: C.Log): string {
	const p = l.aim?.parts;
	if (!p || (l.aim?.private && !privateNow.shown)) return '';
	const named = Object.entries(partsOfLog(l)).flatMap(([id, n]) => {
		const o = p.options.find((x) => x.id === id);
		return o?.name ? [`${o.name} ${halves(n)}`] : [];
	});
	return named.length ? `: ${named.join(', ')}` : '';
}
const said = (l: C.Log, name: string) => `Added ${l.minutes} min to ${name}${partsSaid(l)}.`;

/** Send minutes to their log and say so in the band, with Undo (or say why not, with Try again). */
async function deliver(l: C.Log): Promise<void> {
	if (!l.aim) return void showToast(`Timed ${l.minutes} min.`);
	const aim = l.aim;
	const name = nameOf(aim);
	const split = partsOfLog(l);
	const fields = { occurrence: aim.occurrence, minutes: String(l.minutes), op: l.op, ...(Object.keys(split).length ? { split: JSON.stringify(split) } : {}) };
	const later = () => {
		enqueue('/?/focus', Object.entries(fields), `${l.minutes} min of ${name}`);
		showToast(`${said(l, name)} It will sync when you're back online.`);
	};
	if (!online()) return later();
	const r = await runAction<{ focus?: Logged }>('/?/focus', fields);
	if (!r.ok) return r.error ? void showError(`Not added to ${name}: ${r.error}`, () => deliver(l)) : later();
	const f = r.data?.focus;
	// A private habit's answer is withheld while private habits are hidden (withhold.ts): the minutes are in, but
	// there is nothing to undo them with from here.
	if (!f) return void showToast(said(l, name));
	known(f);
	const finished = f.done && aim.target !== null && aim.value < aim.target;
	showToast(`${said(l, name)}${finished ? ` ${name} done.` : ''}`, undoOf(l, f), `focus:${aim.occurrence}`);
}

/** What the server holds now: the clock knows the habit's total, and a page open on the log is told. */
function known(f: Logged) {
	if (focus.clock) write(C.known(focus.clock, f.occurrence, f.value, f.parts ? named(f.parts) : f.parts));
	window.dispatchEvent(new CustomEvent<Logged>(LOGGED_EVENT, { detail: f }));
	if (location.pathname === '/') void invalidateAll();
}

/**
 * Undo of logged minutes: they come off the log, which reopens if that takes it below its target. The break that round
 * started says "not logged". Kept across a reload as the step alone.
 */
function undoOf(l: C.Log, f: Logged): Replayable {
	const split = Object.fromEntries(Object.entries(partsOfLog(l)).map(([k, n]) => [k, -n]));
	const fields = { occurrence: f.occurrence, minutes: String(-l.minutes), ...(Object.keys(split).length ? { split: JSON.stringify(split) } : {}) };
	const run = async () => {
		const r = await runAction<{ focus?: Logged }>('/?/focus', fields);
		if (!r.ok) return r.error ?? false;
		if (r.data?.focus) known(r.data.focus);
		const c = focus.clock;
		if (c && c.op === l.op && c.phase !== 'focus') write({ ...c, kept: false });
		return true;
	};
	return Object.assign(run, { replay: [{ action: '/?/focus' as const, fields }] });
}

// ----- What the full screen, the tab and Today's rows do -----

export const startFocus = () => step((c, now) => C.start(c, now, newId));
export const pauseFocus = () => step((c, now) => C.pause(c, now));
export const stopFocus = () => step((c, now) => C.stop(c, now));
export const breakNow = (kind?: 'break' | 'long') => step((c, now) => C.toBreak(c, now, kind));
export const skipBreak = () => step((c, now) => C.skipBreak(c, now, newId));
export const switchMode = () => step((c, now) => C.switchMode(c, now));
export const pickAim = (aim: C.Aim | null) => step((c, now) => C.pick(c, aim, now, newId));
/** A part's tile (clock.ts pickPart). */
export const pickPart = (id: string) => step((c, now) => C.pickPart(c, id, now, newId));

/**
 * Parts a server answer names: a private habit's answer comes without names while private habits are hidden (withheld
 * before it gets here, so this keeps the ones this tab knows).
 */
function named(p: C.AimParts): C.AimParts {
	const mine = focus.clock?.aim?.parts;
	return mine ? { ...p, options: p.options.map((o) => ({ ...o, name: o.name || mine.options.find((x) => x.id === o.id)?.name || '' })) } : p;
}

/**
 * Split the time by a Choice of one option (one of the aim's splitBy): it picks several from now on (Today's ?/parts),
 * and its options show as parts to time. Said in the band; the Task's page turns it off again.
 */
export async function splitTime(metricId: string): Promise<boolean> {
	const aim = focus.clock?.aim;
	const by = aim?.splitBy?.find((x) => x.metricId === metricId);
	if (!aim || !by) return false;
	const r = await runAction<{ parts?: Omit<Logged, 'rev' | 'minutes' | 'added' | 'occurrence'> & { occurrence: string } }>('/?/parts', { occurrence: aim.occurrence, metric: by.metricId });
	if (!r.ok) {
		showError(`${by.name} can’t take several parts: ${r.error ?? 'no connection'}`);
		return false;
	}
	const p = r.data?.parts;
	const c = focus.clock;
	if (!p || !c?.aim || c.aim.occurrence !== p.occurrence) return false;
	write({ ...c, aim: { ...c.aim, parts: p.parts, splitBy: p.splitBy } });
	showToast(`${by.name} can take several parts now. Tap the one you are on.`);
	return true;
}

/** The tab's words for what the time is for: the habit, and the part on now ("Spanish · Anki"). */
export function aimWords(c: C.Clock | null, shown = privateNow.shown): string {
	const name = nameOf(c?.aim ?? null, shown);
	const part = c?.aim?.private && !shown ? null : C.partName(c);
	return part ? `${name} · ${part}` : name;
}

/** Throw away this round: nothing logs. The band's Undo puts the time back (clock.ts unthrow). */
export function throwAway() {
	let thrown: C.Thrown | null = null;
	step((c, now) => {
		const t = C.throwAway(c, now);
		thrown = t.thrown;
		return { clock: t.clock, logs: [] };
	});
	const t = thrown as C.Thrown | null;
	if (!t) return;
	showToast(`Threw away ${C.minutesOf(t.seconds)} min${t.aim ? ` of ${nameOf(t.aim)}` : ''}.`, () => {
		step((c, now) => C.unthrow(c, t, now));
		return true;
	});
}

/**
 * Focus on a habit (a row's ⋯, a log page): it is picked, and the full screen opens. Already on it, the clock goes on
 * and only takes what the habit holds now.
 */
export function focusOn(aim: C.Aim) {
	const c = focus.clock;
	if (c?.aim?.occurrence === aim.occurrence) write({ ...c, aim: { ...c.aim, ...aim } });
	else pickAim(aim);
	focus.open = true;
}
export const openFocus = () => void (focus.open = true);
export const closeFocus = () => void (focus.open = false);

/** The lengths of a focus round, a break and a long break, and the rounds before a long one; kept with the clock. */
export const setLengths = (lengths: C.Lengths) => write({ ...(focus.clock ?? C.fresh()), lengths });

/** Today's habits that take minutes, for the picker (/api/focus). Private ones are known by `privateIds` while shown. */
export async function aimsToday(privateIds: string[]): Promise<(C.Aim & { done: boolean })[] | null> {
	try {
		const r = await fetch('/api/focus');
		if (!r.ok) return null;
		const { habits } = (await r.json()) as { habits: (Omit<C.Aim, 'private'> & { done: boolean })[] };
		return habits.map((h) => ({ ...h, private: privateIds.includes(h.habitId) }));
	} catch {
		return null;
	}
}
