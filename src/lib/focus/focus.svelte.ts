// The focus timer in the browser: one clock per person (clock.ts), kept in this browser for the account and shared by its
// tabs, with a cookie so the server draws the title line's timer as it is (FocusTab), and kept on the server for every device
// (server/focus-clock.ts): each change here goes there, and an open page follows the changes made on another device. The
// device that changed it last runs it: it logs each round as it ends, keeps its screen awake and chimes when a break is
// over; another device says where it runs, and logs a round only once that device has been away for a while (AWAY_MS).
// The minutes a step logs are sent to Today's ?/focus action from whatever page is open, and the band says what was
// added, with Undo. Offline they wait in the outbox like a +1: each log has its own id, so it counts once however often
// it is sent. Minutes for no habit are focus time (?/focusKeep): kept for History, with Give it to… and Undo in the band.
// Stop and log on focus time asks where the minutes go first (FocusAsk.svelte); nothing else asks.
import { browser } from '$app/env';
import { invalidateAll } from '$app/navigation';
import { getContext, setContext, untrack } from 'svelte';
import { enqueue } from '#lib/outbox.svelte.ts';
import { online } from '#lib/reachability.ts';
import { scrambleOf } from '#lib/private/scramble.ts';
import { answerHere, keptAs, privateNow, runAction, showError, showToast, undoHere, undoWith, type Replayable } from '#lib/toast.svelte.ts';
import * as C from './clock';
import { halves } from '#lib/parts.ts';

/**
 * `clock`: this tab's copy, null until it has read the kept one (`read`); until then the title line's timer draws what
 * the server read. `open`: the full screen. `now`: the time it was last drawn at, moving while a clock runs. `at`: when the
 * clock last changed, here or on another device (a newer change wins). `on`: the device it runs on.
 */
export const focus = $state<{ clock: C.Clock | null; read: boolean; open: boolean; now: number; at: number; on: { device: string; kind: C.Kind } }>({
	clock: null,
	read: false,
	open: false,
	now: 0,
	at: 0,
	on: { device: '', kind: 'computer' }
});

/** What the title line's timer starts from (FocusTab): the clock as the server read it, and whether private habits show. */
export interface Timer {
	initial: { held: C.Held | null; away: C.Kind | null; now: number } | null;
	shown: Seen;
}
/** Whether private habits show; 'quiet': they are hidden, and time for one is to look like time for none. */
export type Seen = boolean | 'quiet';
const seenNow = (): Seen => privateNow.shown || (privateNow.quiet ? 'quiet' : false);
export const TIMER = Symbol('focus timer');
/** The app's layout hands each page's title line its timer; a page opened from a link only, or drawn on its own (a test), has
 * none. */
export const setTimer = (read: () => Timer | null) => setContext(TIMER, read);
export const readTimer = () => getContext(TIMER) as (() => Timer | null) | undefined;

/** What Today's ?/focus answers: the log's time field as it is now, and its version (logrev.ts) for a log page open on it. */
export interface Logged {
	occurrence: string;
	/** Whose log it is, and its day; `day` only when that isn't today: the round began before the day changed. */
	habitId?: string;
	date?: string;
	day?: string;
	/** Applied before (sent twice, or an Undo pressed in two tabs): nothing changed now. */
	again?: boolean;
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

/** A stretch of focus time as the server keeps it (server/focus-time.ts): its id is its round's. */
export interface FocusLine {
	id: string;
	/** The day it ended on ('' until the server has said). */
	date: string;
	end: number;
	minutes: number;
	why: C.Log['why'];
}
/**
 * What the sheet asks (FocusAsk.svelte): where a stopped round of focus time goes ("stop": a habit, focus time, or not
 * kept; it is kept as focus time meanwhile, `kept` says how that went), or which habit a stretch of it goes to ("give";
 * `back`: what closing it without an answer puts back).
 */
export type Asked = { kind: 'stop'; line: FocusLine; thrown: C.Thrown | null; kept: Promise<Sent> } | { kind: 'give'; line: FocusLine; back?: () => void };
/** How a change went: on the server, waiting in the outbox for a connection, or refused. */
type Sent = 'yes' | 'waits' | 'no';
export const asked = $state<{ now: Asked | null }>({ now: null });

/**
 * What the timer counted today over every habit and focus time, in minutes, for the full screen's line; null until the
 * server has said (server/focus-log.ts focusTotal). Minutes on their way there count at once.
 */
export const counted = $state<{ minutes: number | null }>({ minutes: null });
let sending = 0;
async function counting<T>(minutes: number, sent: Promise<T>): Promise<T> {
	if (counted.minutes !== null) counted.minutes += minutes;
	sending++;
	try {
		return await sent;
	} finally {
		sending--;
		recount();
	}
}
/** Minutes came or went (an Undo): the open full screen's line reads them again. */
const recount = () => void (focus.open && renewFocus());

const SHARED = 'ittracks-focus';
let KEY = SHARED;
let ACCOUNT = '';
const newId = () => crypto.randomUUID();
/** This browser, as the server knows it (DEVICE_COOKIE), and what kind of device it is. */
let DEVICE = '';
let KIND: C.Kind = 'computer';
const API = '/api/focus/clock';

/** This browser's id for the timer, made once and kept in the cookie the server reads. */
function deviceId(): string {
	const m = document.cookie.match(new RegExp(`(?:^|; )${C.DEVICE_COOKIE}=([\\w-]{8,64})(?:;|$)`));
	const id = m?.[1] ?? newId();
	document.cookie = `${C.DEVICE_COOKIE}=${id}; path=/; max-age=34560000; samesite=lax`;
	return id;
}
/** A phone or a tablet by its touch screen's size; anything with a mouse is a computer. */
function kindOf(): C.Kind {
	if (!matchMedia('(pointer: coarse)').matches) return 'computer';
	return Math.min(screen.width, screen.height) < 600 ? 'phone' : 'tablet';
}
/** What kind of device this is. */
export const myKind = () => KIND;
/** The clock runs on this device (or nothing has run anywhere yet). */
const here = () => !focus.on.device || focus.on.device === DEVICE;
/** The kind of device the clock runs on while it is under way there and not here: "On your phone". */
export const awayKind = (): C.Kind | null => (!here() && C.busy(focus.clock) ? focus.on.kind : null);

/** A habit's name as the timer shows it: a private one's scramble while private habits are hidden, or none. */
export function nameOf(aim: C.Aim | null, shown: Seen = seenNow()): string {
	if (!aim || (aim.private && shown === 'quiet')) return 'Focus time';
	return aim.private && (!shown || !aim.name) ? scrambleOf(aim.habitId) : aim.name;
}

/**
 * A change to the clock, kept here and sent to every device. `own`: a press here, so the clock runs here from now on;
 * a round that logs itself or what a log came back with leaves it where it runs.
 */
function write(c: C.Clock | null, own = true) {
	focus.clock = c;
	// Newer than anything this tab has seen, whatever this device's clock says.
	focus.at = Math.max(Date.now(), focus.at + 1);
	if (own) focus.on = { device: DEVICE, kind: KIND };
	const h = heldNow();
	store(h);
	void push(h);
}

/** The clock as it may leave this tab (a private habit's names stay behind), where it runs and when it changed. */
const heldNow = (): C.Held => ({ clock: C.worthKeeping(focus.clock) ? C.kept(focus.clock) : null, device: focus.on.device || DEVICE, kind: focus.on.kind, at: focus.at });

/** Kept in this browser for its other tabs, and in the cookie so a reload draws it from the first paint. */
function store(h: C.Held) {
	try {
		localStorage.setItem(KEY, JSON.stringify(h));
	} catch {
		/* storage blocked: it runs until the page closes */
	}
	document.cookie = `${C.FOCUS_COOKIE}=${encodeURIComponent(JSON.stringify({ u: ACCOUNT, c: h.clock && C.cookieClock(h.clock), t: h.at }))}; path=/; max-age=2592000; samesite=lax`;
}

/** Send a change to the server for every device. One older than the server's is turned away with the server's. */
async function push(h: C.Held) {
	if (!ACCOUNT) return;
	try {
		const r = await fetch(API, { method: 'PUT', headers: { 'content-type': 'application/json' }, body: JSON.stringify(h), keepalive: true });
		if (r.status === 409) take(((await r.json()) as { held?: unknown }).held);
	} catch {
		/* offline: sent again when this page next looks at the server's (pull) */
	}
}

/** Look at the server's clock: a newer one is taken; an older one gets this one (a change made offline). */
async function pull(): Promise<void> {
	if (!ACCOUNT) return;
	try {
		const r = await fetch(API);
		if (!r.ok) return;
		const raw = ((await r.json()) as { held?: unknown }).held;
		const h = raw ? C.readHeld(raw) : null;
		if (h && h.at > focus.at) take(h);
		else if (focus.at > 0 && (!h || h.at < focus.at)) void push(heldNow());
	} catch {
		/* offline: as it was */
	}
}

/**
 * A clock another device changed, newer than this tab's: it is the clock now, in every tab of this browser. Minutes
 * that device logged show on Today.
 */
function take(raw: unknown) {
	const h = C.readHeld(raw);
	if (!h || h.at <= focus.at) return;
	const before = focus.clock?.aim;
	hold(h);
	store(heldNow());
	const after = focus.clock?.aim;
	if (after && (before?.occurrence !== after.occurrence || before.value !== after.value) && location.pathname === '/') void invalidateAll();
}

/** A kept clock as this tab's: from this browser's store, the layout or the server. */
function hold(h: C.Held) {
	adopt(h.clock);
	focus.at = h.at;
	const device = h.device || DEVICE;
	focus.on = { device, kind: device === DEVICE ? KIND : h.kind };
}

/** The layout's clock (read on the server) once more, after it loads again: taken if it is newer. */
export const offerFocus = (h: C.Held | null) => void (h && focus.read && take(h));

/** A clock another tab kept: a private habit's name and its parts' names, which never leave a tab, stay if it is the same habit. */
function adopt(c: C.Clock | null) {
	const mine = focus.clock?.aim;
	if (!c?.aim?.private || c.aim.name || mine?.habitId !== c.aim.habitId) return void (focus.clock = c);
	const named = (id: string) => mine.parts?.options.find((o) => o.id === id)?.name ?? '';
	const parts = c.aim.parts && { ...c.aim.parts, name: mine.parts?.name ?? '', options: c.aim.parts.options.map((o) => ({ id: o.id, name: named(o.id) })) };
	focus.clock = { ...c, aim: { ...c.aim, name: mine.name, ...(parts ? { parts } : {}) } };
}

/** The clock this browser keeps for the account (one kept before there was a server's reads as changed long ago). */
function readKept(): C.Held | null {
	try {
		const raw: unknown = JSON.parse(localStorage.getItem(KEY) ?? 'null');
		const h = C.readHeld(raw);
		if (h) return h;
		const clock = C.readClock(raw);
		return clock ? { clock, device: DEVICE, kind: KIND, at: 0 } : null;
	} catch {
		return null;
	}
}

/**
 * The end of a phase this tab has asked the server about before it goes on: another device may have paused the round or
 * thrown it away since this tab last looked (a hidden tab doesn't look), and that must not log.
 */
let checked = 0;
/** The server's clock, for as long as a page waits for it before it goes on with its own. */
const pullSoon = (ms: number) => Promise.race([pull(), new Promise((r) => setTimeout(r, ms))]);

/** Back on the page: nothing logs until it has looked at the server's clock, which another device may have moved on. */
let waiting = false;
/** The end of a phase this tab has already looked again at the server for. */
let lookedFor = 0;

/** The clock moved on (clock.ts settle). A round that ran out on another device is that device's to correct (Log guess). */
function settled(c: C.Clock, now: number): C.Step {
	const s = C.settle(c, now);
	return here() ? s : { ...s, logs: s.logs.map((l) => ({ ...l, guess: true })) };
}

/**
 * Move the clock on to now: a round that ran out logs itself (clock.ts settle), on the device it runs on. Another device
 * looks at the server's once the phase has ended, and logs the round itself only once AWAY_MS has gone by.
 */
function tick() {
	const c = focus.clock;
	focus.now = Date.now();
	title();
	if (c?.status !== 'running' || waiting) return;
	const end = C.endOf(c);
	if (!here()) {
		if (focus.now >= end + 3000 && lookedFor !== end) {
			lookedFor = end;
			void pull();
		}
		if (focus.now < end + C.AWAY_MS) return;
	} else if (focus.now >= end && checked !== end && online()) {
		checked = end;
		waiting = true;
		void pullSoon(3000).then(() => {
			waiting = false;
			tick();
		});
		return;
	}
	const s = settled(c, focus.now);
	if (s.clock === c) return;
	// A break that ran out just now, on the device the clock runs on, with a page open: a soft chime.
	const over = c.phase !== 'focus' && s.clock.status === 'ready' && here() && focus.now - end < 90_000;
	apply(s, false);
	if (over) chime();
}

// ----- The page's title while a round or a break runs: "18:42 · History · ittracks", never the timer's habit -----

let ownTitle = '';
let ourTitle = '';
function title() {
	const words = C.faceWords(focus.clock, focus.now);
	const now = document.title;
	if (now !== ourTitle) ownTitle = now;
	ourTitle = words ? `${words} · ${ownTitle || 'ittracks'}` : ownTitle;
	if (now !== ourTitle) document.title = ourTitle;
}

// ----- The chime: a soft two notes, once the browser lets the page play sound (after a press) -----

let audio: AudioContext | null = null;
function hearing() {
	try {
		audio ??= new AudioContext();
		if (audio.state === 'suspended') void audio.resume();
	} catch {
		/* no sound here */
	}
}
function chime() {
	const a = audio;
	if (!a || a.state !== 'running') return;
	const t = a.currentTime;
	[659.25, 880].forEach((f, i) => {
		const o = a.createOscillator();
		const g = a.createGain();
		const from = t + i * 0.22;
		o.type = 'sine';
		o.frequency.value = f;
		g.gain.setValueAtTime(0, from);
		g.gain.linearRampToValueAtTime(0.1, from + 0.03);
		g.gain.exponentialRampToValueAtTime(0.0001, from + 1.4);
		o.connect(g).connect(a.destination);
		o.start(from);
		o.stop(from + 1.5);
	});
}

/**
 * Read the clock kept for this account and keep it moving, in step with this account's other tabs. Called once the
 * account is known (the app's layout); gives back what stops it. Untracked: the effect that calls it depends on the
 * account alone, not on the clock it reads and writes.
 */
export function keepFocus(account: string, server: C.Held | null = null) {
	if (!browser) return () => {};
	KEY = `${SHARED}:${account}`;
	ACCOUNT = account;
	DEVICE = deviceId();
	KIND = kindOf();
	untrack(() => {
		// The newer of this browser's and the one the layout read on the server.
		const mine = readKept();
		const first = server && (!mine || server.at > mine.at) ? server : mine;
		focus.on = { device: DEVICE, kind: KIND };
		if (first) hold(first);
		if (first && first === server) store(heldNow());
		focus.read = true;
		tick();
	});
	const other = (e: StorageEvent) => {
		const h = e.key === KEY && readKept();
		if (h) hold(h);
	};
	const back = async () => {
		if (document.visibilityState !== 'visible') return;
		waiting = true;
		await pullSoon(1500);
		waiting = false;
		tick();
		if (focus.open || pastDay()) void renewFocus();
	};
	const look = () => {
		if (document.visibilityState !== 'visible') return;
		void pull();
		// The timer is on screen: its habit's minutes may have changed on another device, or a guess been corrected.
		if (focus.open) void renewFocus();
	};
	// A press readies the chime while a clock is under way (a browser plays sound only after one).
	const press = () => C.busy(focus.clock) && hearing();
	addEventListener('storage', other);
	document.addEventListener('visibilitychange', back);
	addEventListener('online', look);
	addEventListener('pointerdown', press, true);
	addEventListener('keydown', press, true);
	const told = (e: MessageEvent<Logged>) => heard(e.data);
	tabs?.addEventListener('message', told);
	if (untrack(pastDay)) void renewFocus();
	const t = setInterval(tick, 250);
	const p = setInterval(look, 15_000);
	return () => {
		removeEventListener('storage', other);
		document.removeEventListener('visibilitychange', back);
		removeEventListener('online', look);
		removeEventListener('pointerdown', press, true);
		removeEventListener('keydown', press, true);
		tabs?.removeEventListener('message', told);
		clearInterval(t);
		clearInterval(p);
		if (ourTitle && document.title === ourTitle) document.title = ownTitle;
		ourTitle = '';
	};
}

function apply(s: C.Step, own: boolean) {
	write(s.clock, own);
	for (const l of s.logs) void counting(l.minutes, deliver(l));
}

/**
 * A press at this moment, from the clock as it stands now (a round that ran out meanwhile logs first). The clock runs
 * on this device from now on.
 */
function step(change: (c: C.Clock, now: number) => C.Step) {
	const now = Date.now();
	focus.now = now;
	hearing();
	const first = settled(focus.clock ?? C.fresh(), now);
	const next = change(first.clock, now);
	apply({ clock: next.clock, logs: [...first.logs, ...next.logs] }, true);
	if (pastDay()) void renewFocus();
}

/** The habit's log is of another day than this device's date: the day may be over (the server knows when it starts). */
const pastDay = () => {
	const d = new Date();
	const date = focus.clock?.aim?.date;
	return !!date && date !== `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};
/**
 * What the timer says of its habit, read again: its minutes and target as they are now, and today's log once the day it
 * was picked on is over (clock.ts renew). With the full screen open, all it counted today too (`counted`).
 */
export async function renewFocus() {
	const c = untrack(() => focus.clock);
	if (!(c?.aim || focus.open) || !online()) return;
	const now = Date.now();
	const got = await aimsOn([], '', c?.aim && C.underway(c, now) ? Math.round((c.pausedAt ?? now) - C.elapsed(c, now) * 1000) : 0);
	if (got && !sending) counted.minutes = got.total;
	const was = focus.clock;
	if (!got || !c?.aim || !was?.aim) return;
	// Minutes reached the log while this was on its way: what it says is older than what the clock knows.
	if (was.aim.occurrence === c.aim.occurrence && was.aim.value !== c.aim.value) return;
	const next = C.renew(was, got, Date.now());
	// Only another log is a change to the clock, sent to every device; the numbers are this page's to draw.
	if (next.aim?.occurrence !== was.aim.occurrence) write(next, false);
	else focus.clock = next;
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
/** A round that ran out while no page was open: the band says so first. */
const away = (l: C.Log) => (l.end !== undefined && Date.now() - l.end > C.AWAY_SAID ? 'A round ended while you were away. ' : '');
/** ", for Friday": the log it went to, when that isn't today's. */
const forDay = (day?: string) => {
	if (!day) return '';
	const d = new Date(`${day}T12:00:00`);
	return `, for ${d.toLocaleDateString(undefined, Date.now() - d.getTime() < 6 * 86_400_000 ? { weekday: 'long' } : { day: 'numeric', month: 'long' })}`;
};
const said = (l: C.Log, name: string, day?: string) => `${away(l)}Added ${l.minutes} min to ${name}${partsSaid(l)}${forDay(day)}.`;

/** Send minutes to their log and say so in the band, with Undo (or say why not, with Try again). */
async function deliver(l: C.Log): Promise<void> {
	if (!l.aim) return void (await keepTime(l));
	const aim = l.aim;
	const name = nameOf(aim);
	const split = partsOfLog(l);
	const fields = { ...logFields(l), ...(Object.keys(split).length ? { split: JSON.stringify(split) } : {}) };
	const later = () => {
		enqueue('/?/focus', Object.entries(fields), `${l.minutes} min of ${name}`);
		showToast(`${said(l, name)} It will sync when you're back online.`);
	};
	if (!online()) return later();
	const r = await runAction<{ focus?: Logged; kept?: FocusLine | null }>('/?/focus', fields);
	if (!r.ok) return r.error ? void showError(`Not added to ${name}: ${r.error}`, () => deliver(l)) : later();
	const f = r.data?.focus;
	// The habit has no log that day: the minutes are kept as focus time.
	if (r.data?.kept) {
		void renewFocus();
		keptSaid(r.data.kept, `${away(l)}${name} has nothing to log that day. `);
		return;
	}
	// The device that ran the round had said already how it ended.
	if (l.guess && f?.again) return void known(f);
	// Logged already, by another tab or device: nothing was added now, and what it added has its Undo there.
	if (f?.again) {
		await renewFocus();
		if (location.pathname === '/') void invalidateAll();
		return;
	}
	// A private habit's answer is withheld while private habits are hidden (withhold.ts): the minutes are in, but
	// there is nothing to undo them with from here.
	if (!f) return void showToast(said(l, name));
	known(f);
	const finished = f.done && f.target !== null && f.value - f.added < f.target;
	showToast(`${said(l, name, f.day)}${finished ? ` ${name} done.` : ''}`, undoOf(l, f), `focus:${f.occurrence}`);
}

/** A log as Today's ?/focus takes it: `from`, when its minutes began, says which day's log they go to. */
const logFields = (l: C.Log) => ({ occurrence: l.aim!.occurrence, minutes: String(l.minutes), op: l.op, from: String(Math.round(l.from)), why: l.why, ...(l.guess ? { guess: '1' } : {}) });
/**
 * Offline, the other devices still see the round run and one of them may log it whole: that none of it counts goes to
 * the server too, once there is a connection.
 */
function noneCounts(t: C.Thrown) {
	if (online() || !t.aim) return;
	const l: C.Log = { aim: t.aim, minutes: 0, op: t.op, why: 'stop', from: t.to - t.seconds * 1000 };
	enqueue('/?/focus', Object.entries(logFields(l)), `A round of ${nameOf(t.aim)} thrown away`);
}

/** What the server holds now: the clock knows the habit's total, and a page open on the log is told. */
function known(f: Logged) {
	if (focus.clock) write(C.known(focus.clock, { ...f, parts: f.parts ? named(f.parts) : f.parts }), false);
	heard(f);
	tabs?.postMessage($state.snapshot(f));
}
/** The page shown here takes the minutes: an open log adds them, Today reads its rows again. */
function heard(f: Logged) {
	window.dispatchEvent(new CustomEvent<Logged>(LOGGED_EVENT, { detail: f }));
	if (location.pathname === '/') void invalidateAll();
}
/** This sign-in's other tabs: whichever logs a round tells the rest. None where the browser has no channels. */
const tabs = !browser || typeof BroadcastChannel === 'undefined' ? null : new BroadcastChannel('ittracks:focus-logged');

/**
 * Undo of logged minutes: they come off the log, which reopens if that takes it below its target. The break that round
 * started says "not logged". Kept across a reload as the step alone.
 */
function undoOf(l: C.Log, f: Logged): Replayable {
	const split = Object.fromEntries(Object.entries(partsOfLog(l)).map(([k, n]) => [k, -n]));
	// It names the round, so it comes off once, whichever tab or device sends it.
	const fields = { occurrence: f.occurrence, minutes: String(-l.minutes), undo: l.op, ...(Object.keys(split).length ? { split: JSON.stringify(split) } : {}) };
	const run = async () => {
		const r = await runAction<{ focus?: Logged }>('/?/focus', fields);
		if (!r.ok) return r.error ?? false;
		if (r.data?.focus?.again) {
			await renewFocus();
			if (location.pathname === '/') void invalidateAll();
		} else if (r.data?.focus) known(r.data.focus);
		const c = focus.clock;
		if (c && c.op === l.op && c.phase !== 'focus') write({ ...c, kept: false }, false);
		recount();
		return true;
	};
	return Object.assign(run, { replay: [{ action: '/?/focus' as const, fields }] });
}

// ----- Focus time: minutes for no habit, kept for History, given to a habit or deleted there -----

const ID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
/** A log for no habit as a stretch: under its round's id, so sending it twice keeps one. */
const stretchOf = (l: C.Log): FocusLine => ({ id: ID.test(l.op) ? l.op : newId(), date: '', end: l.end ?? Date.now(), minutes: l.minutes, why: l.why });
const lineFields = (s: FocusLine) => ({ id: s.id, end: String(s.end), minutes: String(s.minutes), why: s.why });

/** Keep minutes for no habit as focus time; the band says so, with Give it to… and Undo (or why not, with Try again). */
async function keepTime(l: C.Log, s = stretchOf(l)): Promise<Sent> {
	const fields = lineFields(s);
	const later = () => {
		enqueue('/?/focusKeep', Object.entries(fields), `${l.minutes} min of focus time`);
		showToast(`${away(l)}Kept ${l.minutes} min of focus time. It will sync when you're back online.`, undefined, `focus-time:${s.id}`);
		return 'waits' as const;
	};
	if (!online()) return later();
	const r = await runAction<{ kept?: FocusLine }>('/?/focusKeep', fields);
	if (!r.ok) {
		if (!r.error) return later();
		showError(`Focus time not kept: ${r.error}`, () => void keepTime(l, s));
		return 'no';
	}
	keptSaid(r.data?.kept ?? s, away(l));
	if (location.pathname === '/history') void invalidateAll();
	return 'yes';
}

/**
 * "Kept 25 min of focus time.", with Give it to… (FocusAsk; closed without an answer, this comes back) and Undo, which
 * deletes it: the break its round started then says "not kept".
 */
function keptSaid(line: FocusLine, first = '') {
	const drop = { action: '/?/focusDrop' as const, fields: { id: line.id } };
	const undo = keptAs(async () => {
		const r = await undoWith(drop.action, drop.fields)();
		const c = focus.clock;
		if (r === true && c && c.op === line.id && c.phase !== 'focus') write({ ...c, kept: false }, false);
		recount();
		return r;
	}, drop);
	showToast(`${first}Kept ${line.minutes} min of focus time.`, undo, `focus-time:${line.id}`, { label: 'Give it to…', run: () => void giveAsk(line, () => keptSaid(line)) });
}

/** Ask which habit a stretch of focus time goes to (FocusAsk.svelte). */
export const giveAsk = (line: FocusLine, back?: () => void) => void (asked.now = { kind: 'give', line, back });

/**
 * The answer to "Where do these N minutes go?" (Stop and log on focus time). They are focus time already, so a page
 * closed on the question loses nothing: a habit of the day takes them from there, or they are deleted, with an Undo that
 * puts them back on the timer, paused (kept as focus time if it is busy).
 */
export async function answerStop(a: Extract<Asked, { kind: 'stop' }>, to: C.Aim | 'focus' | 'none') {
	asked.now = null;
	if (to === 'focus') return;
	const { line } = a;
	const kept = await a.kept;
	if (to !== 'none') {
		if (kept === 'yes') return void giveTo(line, to);
		if (kept === 'no') return void deliver({ aim: to, minutes: line.minutes, op: line.id, why: line.why, from: line.end - line.minutes * 60_000 });
		enqueue('/?/focusGive', Object.entries({ op: newId(), line: line.id, occurrence: to.occurrence }), `${line.minutes} min to ${nameOf(to)}`);
		return void showToast(`Added ${line.minutes} min to ${nameOf(to)}. It will sync when you're back online.`, undefined, `focus-time:${line.id}`);
	}
	if (kept === 'waits') enqueue('/?/focusDrop', [['id', line.id]], `${line.minutes} min not kept`);
	else if (kept === 'yes') await runAction('/?/focusDrop', { id: line.id });
	recount();
	if (location.pathname === '/history') void invalidateAll();
	const t = a.thrown;
	showToast(
		`${line.minutes} min not kept.`,
		t
			? () => {
					step((c, now) => {
						const s = C.unthrow(c, t, now);
						return { clock: s.clock, logs: s.logs.map((l) => ({ ...l, end: line.end })) };
					});
					return true;
				}
			: undefined,
		`focus-time:${line.id}`
	);
}

/**
 * Give a stretch of focus time to a habit, whole (Today's ?/focusGive): the band says so, and its Undo makes it focus
 * time again under its own id, with the minutes off the habit's log.
 */
export async function giveTo(line: FocusLine, aim: C.Aim): Promise<boolean> {
	asked.now = null;
	const name = nameOf(aim);
	const r = await runAction<{ gave?: Logged }>('/?/focusGive', { op: newId(), line: line.id, occurrence: aim.occurrence });
	if (!r.ok) {
		showError(`Not given to ${name}: ${r.error ?? 'no connection'}`, () => giveTo(line, aim));
		return false;
	}
	const f = r.data?.gave;
	// Today learns of it through known(); History's line goes, wherever it was given from.
	if (f) known(f);
	if (!f || location.pathname !== '/') void invalidateAll();
	const finished = !!f?.done && aim.target !== null && aim.value < aim.target;
	const back = { action: '/?/focusUngive' as const, fields: { occurrence: aim.occurrence, ...lineFields(line) } };
	const undo = keptAs(async () => {
		const u = await runAction<{ ungave?: Partial<Logged> }>(back.action, back.fields);
		if (!u.ok) return u.error ?? false;
		const g = u.data?.ungave;
		if (g?.metricId) known(g as Logged);
		return true;
	}, back);
	showToast(`Gave ${line.minutes} min of focus time to ${name}.${finished ? ` ${name} done.` : ''}`, undo, `focus-time:${line.id}`);
	return true;
}

/** Delete a stretch of focus time (History's ⋯): the band says so, and its Undo keeps it again under its own id. */
export async function dropLine(line: FocusLine): Promise<boolean> {
	const r = await runAction('/?/focusDrop', { id: line.id });
	if (!r.ok) {
		showError(`Not deleted: ${r.error ?? 'no connection'}`, () => dropLine(line));
		return false;
	}
	showToast(`Deleted ${line.minutes} min of focus time.`, undoWith('/?/focusKeep', lineFields(line)), `focus-time:${line.id}`);
	void invalidateAll();
	return true;
}

// ----- What the full screen, the tab and Today's rows do -----

export const startFocus = () => step((c, now) => C.start(c, now, newId));
export const pauseFocus = () => step((c, now) => C.pause(c, now));
/**
 * Stop: what the round timed logs to its habit. On focus time it asks where the minutes go (FocusAsk.svelte): they are
 * kept as focus time at once, and what Throw away would leave behind is there for "Don't keep them"'s Undo.
 */
export function stopFocus() {
	let ask: { log: C.Log; thrown: C.Thrown | null } | null = null;
	step((c, now) => {
		const s = C.stop(c, now);
		const l = s.logs[0];
		const thrown = C.throwAway(c, now).thrown;
		if (!l && thrown) noneCounts(thrown);
		if (c.aim || !l) return s;
		ask = { log: l, thrown };
		return { clock: s.clock, logs: [] };
	});
	const a = ask as { log: C.Log; thrown: C.Thrown | null } | null;
	if (!a) return;
	const line = { ...stretchOf(a.log), end: a.thrown?.to ?? Date.now() };
	asked.now = { kind: 'stop', line, thrown: a.thrown, kept: counting(line.minutes, keepTime(a.log, line)) };
}
export const breakNow = (kind?: 'break' | 'long') => step((c, now) => C.toBreak(c, now, kind));
export const skipBreak = () => step((c, now) => C.skipBreak(c, now, newId));
export const switchMode = () => step((c, now) => C.switchMode(c, now));
export const pickAim = (aim: C.Aim | null) => step((c, now) => C.pick(c, aim, now, newId));
/** A part's tile (clock.ts pickPart). */
export const pickPart = (id: string) => step((c, now) => C.pickPart(c, id, now, newId));
/** The count up's question (clock.ts stillThere): yes, still here; or stop where it asked. */
export const stillHere = () => step((c, now) => C.stillHere(c, now));
export const stopAtAsk = () => step((c, now) => C.stopAtAsk(c, now));
/** Run the clock on this device: it logs the rounds here from now on. */
export const moveHere = () => focus.clock && write(focus.clock, true);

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
	write({ ...c, aim: { ...c.aim, parts: p.parts, splitBy: p.splitBy } }, false);
	showToast(`${by.name} can take several parts now. Tap the one you are on.`);
	return true;
}

/** The tab's words for what the time is for: the habit, and the part on now ("Spanish · Anki"). */
export function aimWords(c: C.Clock | null, shown: Seen = seenNow()): string {
	const name = nameOf(c?.aim ?? null, shown);
	const part = c?.aim?.private && shown !== true ? null : C.partName(c);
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
	noneCounts(t);
	const minutes = C.minutesOf(t.seconds);
	showToast(`Threw away ${minutes ? `${minutes} min` : 'less than a minute'}${t.aim ? ` of ${nameOf(t.aim)}` : ''}.`, undoHere(UNTHROW, { thrown: JSON.stringify(t) }));
}
/** The Undo of Throw away, as a step the band keeps through a reload: the time is in this browser's clock, not on the server. */
const UNTHROW = 'focus:unthrow';
answerHere(UNTHROW, ({ thrown }) => {
	const t = JSON.parse(thrown) as C.Thrown;
	step((c, now) => C.unthrow(c, t, now));
	return true;
});

/**
 * Focus on a habit (a row's ⋯, a log page): it is picked, and the full screen opens. Already on it, the clock goes on
 * and only takes what the habit holds now.
 */
export function focusOn(aim: C.Aim) {
	const c = focus.clock;
	if (c?.aim?.occurrence === aim.occurrence) write({ ...c, aim: { ...c.aim, ...aim } }, false);
	else pickAim(aim);
	openFocus();
}
export const openFocus = () => {
	focus.open = true;
	void renewFocus();
};
export const closeFocus = () => void (focus.open = false);

/** The lengths of a focus round, a break and a long break, and the rounds before a long one; kept with the clock. */
export const setLengths = (lengths: C.Lengths) => write(C.withLengths(focus.clock ?? C.fresh(), lengths, Date.now()), false);

/**
 * A day's habits that take minutes (/api/focus), today's unless `date` says, for the picker and Give it to…, with the
 * day's focus time and all the timer counted that day (`total`) in minutes, and the day the moment `from` falls on
 * (`began`). Private ones are known by `privateIds` while shown.
 */
export async function aimsOn(privateIds: string[], date = '', from = 0): Promise<{ date: string; began?: string; aims: (C.Aim & { done: boolean })[]; focus: number; total: number } | null> {
	try {
		const r = await fetch(`/api/focus?${new URLSearchParams({ ...(date ? { date } : {}), ...(from ? { from: String(from) } : {}) })}`);
		if (!r.ok) return null;
		const got = (await r.json()) as { date: string; began?: string; habits: (Omit<C.Aim, 'private'> & { done: boolean })[]; focus: number; total: number };
		return { date: got.date, began: got.began, aims: got.habits.map((h) => ({ ...h, private: privateIds.includes(h.habitId) })), focus: got.focus, total: got.total };
	} catch {
		return null;
	}
}
