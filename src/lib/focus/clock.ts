// The focus timer's clock: rounds of focus with breaks between them, or one count up, for one habit's log or for
// no habit (Focus time). It keeps when its phase started and when it was paused, never a ticking count, so it reads
// right after a reload, a locked phone or another page. Each change is a step from one clock to the next, with the
// minutes it logs: a round logs itself as it ends, and Stop, a skip to the break, another habit or a switch to counting
// up log the time so far. Nothing here posts or draws; focus.svelte.ts does (and FocusTab, FocusScreen).
//
// A habit whose time has parts (lib/parts.ts: a Choice that picks several) has a part on now. Each second of a round goes
// to the part on at the time; a round's minutes are shared out by those seconds as it logs. Time with no part on is not
// split, except the first minute of a round: the part picked then takes it too.
import { shares } from '#lib/parts.ts';

export type Mode = 'rounds' | 'up';
export type Phase = 'focus' | 'break' | 'long';
/** idle: nothing started; ready: a break ended and the next round waits for Start. */
export type Status = 'idle' | 'running' | 'paused' | 'ready';

/** What the time is for: one habit's log for one day. Its name is kept only while it isn't private. */
export interface Aim {
	habitId: string;
	occurrence: string;
	date: string;
	name: string;
	private: boolean;
	/** What its time field holds, as of the last log, in the field's own unit, and what it counts toward. */
	value: number;
	target: number | null;
	unit: string;
	/** Its parts (server/progress.ts Timed): the Choice that picks several, its options, and each one's time so far. */
	parts?: AimParts | null;
	/** Else the Choices of one option its time could be split by. */
	splitBy?: { metricId: string; name: string }[];
}
export interface AimParts {
	metricId: string;
	name: string;
	options: { id: string; name: string }[];
	/** In the field's own unit, by option id. */
	split: Record<string, number>;
}

/** In minutes; `rounds`: the rounds before a long break. */
export interface Lengths {
	focus: number;
	break: number;
	long: number;
	rounds: number;
}
export const USUAL: Lengths = { focus: 25, break: 5, long: 15, rounds: 4 };

export interface Clock {
	/** Null is Focus time: the clock runs for no habit, and what it times is kept as focus time (History, not Today). */
	aim: Aim | null;
	mode: Mode;
	phase: Phase;
	status: Status;
	/** When the phase started, in ms, moved on by every pause. */
	start: number;
	pausedAt: number | null;
	/** Rounds finished this session. */
	done: number;
	/** Seconds of this round already logged (to the habit it was for before another was picked). */
	logged: number;
	/** The round's id: its log counts once, however many tabs or retries send it. */
	op: string;
	/** The round before this break was logged (an Undo of it says "not logged"). */
	kept: boolean;
	lengths: Lengths;
	/** The part on now (an option id of the habit's parts), or next during a break; null: none. */
	part: string | null;
	/** Seconds of the round not logged yet that each part had before the one on now ("_": no part). */
	split: Record<string, number>;
	/** Seconds into the round when the part on now started. */
	partFrom: number;
	/** Counting up: seconds into it when the person last said they were still there (stillThere). */
	still: number;
	/** Minutes the phase on now keeps for itself: it had run past the length it was given meanwhile (withLengths). */
	own?: number;
}

/** Minutes for a habit's log (`aim`), or timed for nothing (null). `why` is what logged them. */
export interface Log {
	aim: Aim | null;
	minutes: number;
	op: string;
	why: 'round' | 'stop' | 'switch' | 'break' | 'mode';
	/** Each part's share of the minutes, in halves of a minute ("_": not split); none when the habit has no parts. */
	split?: Record<string, number>;
	/** A round that ran out: when it ended (ms), so one that ended while no page was open says so. */
	end?: number;
	/** When these minutes began (ms): they go to the habit's log of that day (server/focus-time.ts logFor). */
	from: number;
	/** Logged by a device the clock doesn't run on, which can't know how the round ended there: that device's own answer wins. */
	guess?: boolean;
}
export interface Step {
	clock: Clock;
	logs: Log[];
}

export const fresh = (lengths: Lengths = USUAL, aim: Aim | null = null): Clock => ({
	aim,
	mode: 'rounds',
	phase: 'focus',
	status: 'idle',
	start: 0,
	pausedAt: null,
	done: 0,
	logged: 0,
	op: '',
	kept: true,
	lengths,
	part: null,
	split: {},
	partFrom: 0,
	still: 0
});

/** Seconds into the phase. */
export const elapsed = (c: Clock, now: number) => (c.status === 'running' || c.status === 'paused' ? Math.max(0, ((c.pausedAt ?? now) - c.start) / 1000) : 0);
/** The phase's length in seconds; a count up has none. */
export const lengthOf = (c: Pick<Clock, 'mode' | 'phase' | 'lengths' | 'own'>) => (c.phase === 'focus' && c.mode === 'up' ? Infinity : (c.own ?? c.lengths[c.phase]) * 60);
export const left = (c: Clock, now: number) => lengthOf(c) - elapsed(c, now);
/** The round on now or next, counted from 1 up to the rounds before a long break. */
export const roundNo = (c: Pick<Clock, 'done' | 'lengths'>) => (c.done % c.lengths.rounds) + 1;
/** Seconds of this round not logged yet. */
export const unlogged = (c: Clock, now: number) => (c.phase === 'focus' ? Math.max(0, elapsed(c, now) - c.logged) : 0);
/** Whole minutes, as a log takes them: under half a minute is nothing. */
export const minutesOf = (seconds: number) => Math.round(seconds / 60);
/** Something of a round is on the clock: Stop and log, a skip or Throw away have something to do. */
export const underway = (c: Clock, now: number) => c.phase === 'focus' && (c.status === 'running' || c.status === 'paused') && elapsed(c, now) > 0;

/** Seconds of the round not logged yet, by part, up to `at` seconds into it. */
export function partSeconds(c: Pick<Clock, 'part' | 'split' | 'partFrom'>, at: number): Record<string, number> {
	const k = c.part ?? '_';
	return { ...c.split, [k]: (c.split[k] ?? 0) + Math.max(0, at - c.partFrom) };
}
/** The `seconds` that ran up to `to` (ms), as a log. */
const logOf = (c: Clock, seconds: number, to: number, why: Log['why'], parts?: Record<string, number>): Log[] => {
	const minutes = minutesOf(seconds);
	if (minutes <= 0) return [];
	const split = c.aim?.parts && parts ? shares(parts, minutes) : undefined;
	return [{ aim: c.aim, minutes, op: c.op, why, from: to - seconds * 1000, ...(split && Object.keys(split).some((k) => k !== '_') ? { split } : {}) }];
};
/** The time so far of a round, logged as `why`, with the clock as it stands. */
const soFar = (c: Clock, now: number, why: Log['why']) => logOf(c, unlogged(c, now), c.pausedAt ?? now, why, c.phase === 'focus' ? partSeconds(c, elapsed(c, now)) : undefined);
/** Nothing of the round left to share out: the part on now goes on from `at`. */
const shared = (at: number) => ({ split: {}, partFrom: at });
/** A round that starts: from now, with an id of its own. */
const round = (c: Clock, now: number, id: () => string): Clock => ({ ...c, phase: 'focus', status: 'running', start: now, pausedAt: null, logged: 0, op: id(), still: 0, own: undefined, ...shared(0) });
/** When the phase on now runs out (ms), if it is running and has a length. */
export const endOf = (c: Clock) => (c.status === 'running' ? c.start + lengthOf(c) * 1000 : Infinity);

/**
 * The clock at `now`: a round that ran out logs itself and its break starts from the moment it ended; a break that ran
 * out waits on the next round (ready). So a round that ended while the page was closed logs when one opens, and only
 * one can: its break then waits.
 */
export function settle(c: Clock, now: number): Step {
	if (c.status !== 'running') return { clock: c, logs: [] };
	const len = lengthOf(c);
	if (elapsed(c, now) < len) return { clock: c, logs: [] };
	const end = c.start + len * 1000;
	if (c.phase === 'focus') {
		const logs = logOf(c, len - c.logged, end, 'round', partSeconds(c, len)).map((l) => ({ ...l, end }));
		const done = c.done + 1;
		const next: Clock = { ...c, phase: done % c.lengths.rounds === 0 ? 'long' : 'break', start: end, done, logged: 0, kept: logs.length > 0, own: undefined, ...shared(0) };
		const after = settle(next, now);
		return { clock: after.clock, logs: [...logs, ...after.logs] };
	}
	return { clock: { ...c, phase: 'focus', status: 'ready', start: 0, pausedAt: null, logged: 0, own: undefined, ...shared(0) }, logs: [] };
}

/** Start: a round from idle or once a break is over; Resume after a pause; in a break, Start skips the rest of it. */
export function start(c: Clock, now: number, id: () => string): Step {
	if (c.status === 'paused') return { clock: { ...c, status: 'running', start: c.start + (now - (c.pausedAt ?? now)), pausedAt: null }, logs: [] };
	if (c.status === 'running') return { clock: c, logs: [] };
	return { clock: round(c, now, id), logs: [] };
}
export const pause = (c: Clock, now: number): Step => ({ clock: c.status === 'running' ? { ...c, status: 'paused', pausedAt: now } : c, logs: [] });

/** Stop and log, and End session: what the round timed logs, and the next session starts at round 1. */
export function stop(c: Clock, now: number): Step {
	return { clock: { ...fresh(c.lengths, c.aim), mode: c.mode, part: c.part }, logs: soFar(c, now, 'stop') };
}

/** Skip to a break (or pick one on the track): what the round timed logs as a round, and the break starts now. */
export function toBreak(c: Clock, now: number, kind?: 'break' | 'long'): Step {
	if (c.phase !== 'focus') return { clock: { ...c, phase: kind ?? c.phase, status: 'running', start: now, pausedAt: null, own: undefined }, logs: [] };
	const logs = soFar(c, now, 'break');
	const done = elapsed(c, now) > 0 ? c.done + 1 : c.done;
	const phase = kind ?? (done > 0 && done % c.lengths.rounds === 0 ? 'long' : 'break');
	return { clock: { ...c, phase, status: 'running', start: now, pausedAt: null, done, logged: 0, kept: logs.length > 0, own: undefined, ...shared(0) }, logs };
}

/** Skip the break: the next round starts now. */
export const skipBreak = (c: Clock, now: number, id: () => string): Step => ({ clock: round(c, now, id), logs: [] });

/** What Throw away this round left behind, for its Undo. */
export interface Thrown {
	aim: Aim | null;
	/** The round's seconds, and those of them not logged. */
	elapsed: number;
	seconds: number;
	/** When it stopped (ms). */
	to: number;
	/** The length it kept for itself (Clock own). */
	own?: number;
	op: string;
	/** Who had them (Clock part, split, partFrom). */
	part: string | null;
	split: Record<string, number>;
	partFrom: number;
}
/** Throw away this round: nothing logs, and the clock stops. */
export function throwAway(c: Clock, now: number): { clock: Clock; thrown: Thrown | null } {
	if (!underway(c, now)) return { clock: c, thrown: null };
	return {
		clock: { ...c, status: 'idle', start: 0, pausedAt: null, logged: 0, own: undefined, ...shared(0) },
		thrown: { aim: c.aim, elapsed: elapsed(c, now), seconds: unlogged(c, now), to: c.pausedAt ?? now, own: c.own, op: c.op, part: c.part, split: c.split, partFrom: c.partFrom }
	};
}
/**
 * Undo of Throw away: the time back in the clock, paused, if nothing started since and it is for the same habit;
 * otherwise onto that habit's log. Nothing when the clock has that round back already (its Undo pressed in another tab).
 */
export function unthrow(c: Clock, t: Thrown, now: number): Step {
	if (c.op === t.op && c.status !== 'idle') return { clock: c, logs: [] };
	if (c.status === 'idle' && c.phase === 'focus' && c.aim?.occurrence === t.aim?.occurrence)
		return { clock: { ...c, status: 'paused', start: now - t.elapsed * 1000, pausedAt: now, logged: t.elapsed - t.seconds, own: t.own, op: t.op, part: t.part, split: t.split, partFrom: t.partFrom }, logs: [] };
	return { clock: c, logs: logOf({ ...c, aim: t.aim, op: t.op }, t.seconds, t.to, 'stop', partSeconds(t, t.elapsed)) };
}

/** Count up instead (or back to rounds): the time so far logs, and the clock waits in the other mode. */
export function switchMode(c: Clock, now: number): Step {
	return { clock: { ...fresh(c.lengths, c.aim), mode: c.mode === 'rounds' ? 'up' : 'rounds', part: c.part }, logs: soFar(c, now, 'mode') };
}

/**
 * Another habit (or Focus time): the time so far logs to the one it was for, and the round goes on for the new one. From
 * Focus time the whole round goes to the habit picked: it was for no habit yet. The same habit again changes nothing but
 * what is known of its log.
 */
export function pick(c: Clock, aim: Aim | null, now: number, id: () => string): Step {
	if (c.aim && c.aim.occurrence === aim?.occurrence) return { clock: { ...c, aim }, logs: [] };
	// Another habit: the round goes on with no part on (its parts are another habit's options).
	if (!c.aim) return { clock: { ...c, aim, part: null, split: {}, partFrom: c.phase === 'focus' ? c.partFrom : 0 }, logs: [] };
	const logs = soFar(c, now, 'switch');
	const at = c.phase === 'focus' ? elapsed(c, now) : 0;
	// What is left of the round logs under an id of its own: the one it had went with the time so far.
	return { clock: { ...c, aim, logged: at, op: logs.length ? id() : c.op, part: null, ...shared(at) }, logs };
}

/**
 * Other lengths: they count from now on. A phase that has run past its new length already keeps the one it had, so none
 * of its minutes are lost and nothing ends the moment a number is typed; the next one takes the new length.
 */
export function withLengths(c: Clock, lengths: Lengths, now: number): Clock {
	const was = lengthOf(c) / 60;
	const past = (c.status === 'running' || c.status === 'paused') && Number.isFinite(was) && elapsed(c, now) >= lengths[c.phase] * 60;
	return { ...c, lengths, own: past ? was : undefined };
}

/** What the server says of a day (/api/focus): its habits that log time, and the day the round under way began on. */
export interface DayAims {
	date: string;
	aims: Aim[];
	began?: string;
}
/**
 * The clock with what the server says of today: the habit's log as it is now (its minutes, its target, its parts); and
 * once the day it was picked on is over, today's log of the same habit, or no habit when it has none today. A round that
 * began on the day before stays on that day's log until it ends. A private habit the list leaves out stays as it is.
 */
export function renew(c: Clock, today: DayAims, now: number): Clock {
	const a = c.aim;
	if (!a) return c;
	const parts = (p: AimParts | null | undefined) => p && { ...p, options: p.options.map((o) => ({ ...o, name: o.name || a.parts?.options.find((x) => x.id === o.id)?.name || '' })) };
	const as = (x: Aim): Aim => ({ ...x, name: x.name || a.name, private: a.private || x.private, parts: parts(x.parts) });
	const same = today.aims.find((x) => x.occurrence === a.occurrence);
	if (same) return { ...c, aim: as(same) };
	if ((underway(c, now) ? (today.began ?? a.date) : today.date) <= a.date) return c;
	const next = today.aims.find((x) => x.habitId === a.habitId);
	if (!next && a.private) return c;
	const part = next?.parts?.options.some((o) => o.id === c.part) ? c.part : null;
	return { ...c, aim: next ? as(next) : null, part, ...(part === c.part ? {} : { split: {}, partFrom: c.logged }) };
}

/** A count up asks whether you are still there after this many seconds, and again as long after each yes. */
export const STILL = 3 * 3600;
/** Counting up, and as long as STILL since the start or the last yes: the timer asks whether you are still there. */
export const stillThere = (c: Clock | null, now: number) => !!c && c.mode === 'up' && c.phase === 'focus' && c.status === 'running' && elapsed(c, now) - c.still >= STILL;
/** Yes, still here: it counts on and asks again in as long. */
export const stillHere = (c: Clock, now: number): Step => ({ clock: stillThere(c, now) ? { ...c, still: elapsed(c, now) } : c, logs: [] });
/** No: the count stops where the question came and logs up to there (the time since is nobody's). */
export function stopAtAsk(c: Clock, now: number): Step {
	if (!stillThere(c, now)) return { clock: c, logs: [] };
	return stop(c, c.start + (c.still + STILL) * 1000);
}

/** Within this many seconds of a round's start, the part picked takes the time no part had. */
export const GRACE = 60;

/**
 * A part's tile pressed (`id`, one of the habit's parts). In a round: another part takes the time from now on and the
 * clock keeps going (within the first minute it takes the time no part had too); the part on now pauses the round, and
 * pressed again resumes it. Before a round, the part starts it. In a break it is the next one: the next round starts on
 * it; pressed again it is none.
 */
export function pickPart(c: Clock, id: string, now: number, makeId: () => string): Step {
	if (!c.aim?.parts?.options.some((o) => o.id === id)) return { clock: c, logs: [] };
	if (c.phase !== 'focus') return { clock: { ...c, part: c.part === id ? null : id }, logs: [] };
	if (c.status === 'idle' || c.status === 'ready') return { clock: { ...round(c, now, makeId), part: id }, logs: [] };
	if (c.part === id) return c.status === 'running' ? pause(c, now) : start(c, now, makeId);
	const at = elapsed(c, now);
	const had = partSeconds(c, at);
	if (!c.part && at <= GRACE && c.logged === 0) {
		had[id] = (had[id] ?? 0) + (had._ ?? 0);
		delete had._;
	}
	const moved: Clock = { ...c, part: id, split: had, partFrom: at };
	return c.status === 'paused' ? start(moved, now, makeId) : { clock: moved, logs: [] };
}

/** Each part's time today in minutes, with the round's not logged yet (by option id): what a part's tile shows. */
export function partMinutes(c: Clock, now: number, perMinute: number): Record<string, number> {
	const p = c.aim?.parts;
	if (!p) return {};
	const out: Record<string, number> = Object.fromEntries(Object.entries(p.split).map(([k, v]) => [k, v / perMinute]));
	if (c.phase !== 'focus' || (c.status !== 'running' && c.status !== 'paused')) return out;
	for (const [k, v] of Object.entries(partSeconds(c, elapsed(c, now)))) if (k !== '_') out[k] = (out[k] ?? 0) + v / 60;
	return out;
}
/** Seconds of the round not logged yet that no part had. */
export const notSplit = (c: Clock, now: number) =>
	c.phase === 'focus' && (c.status === 'running' || c.status === 'paused') ? (partSeconds(c, elapsed(c, now))._ ?? 0) : 0;

/** What came back from the server for a habit's log. `habitId` and `date`: whose it is. */
export type Known = Pick<Aim, 'occurrence' | 'value' | 'parts'> & Partial<Pick<Aim, 'habitId' | 'date' | 'target' | 'unit'>>;
/**
 * A log came back from the server: what the habit's field holds now, and its parts. The minutes went to a later day's
 * log of the same habit (its day had ended): the clock is on that one from now on.
 */
export function known(c: Clock, f: Known): Clock {
	const a = c.aim;
	if (!a) return c;
	const later = !!f.date && f.habitId === a.habitId && f.date > a.date;
	if (a.occurrence !== f.occurrence && !later) return c;
	const parts = f.parts !== undefined ? { parts: f.parts } : {};
	return { ...c, aim: { ...a, value: f.value, ...parts, ...(later ? { occurrence: f.occurrence, date: f.date!, target: f.target ?? null, unit: f.unit ?? a.unit } : {}) } };
}

/** "25:00", "1:02:03": a clock face, rounded up so it reads 0:00 only at the end. */
export function face(seconds: number): string {
	const t = Math.max(0, Math.ceil(seconds - 1e-6));
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	const s = t % 60;
	return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
}

/**
 * The clock in words, as the tab on a wide screen and the page's title say it: "18:42", "Paused 18:42", "Break 4:30",
 * "Long break 12:00"; counting up, the time so far. Empty while nothing runs or is paused.
 */
export function faceWords(c: Clock | null, now: number): string {
	if (!c || (c.status !== 'running' && c.status !== 'paused')) return '';
	const up = c.mode === 'up' && c.phase === 'focus';
	const time = face(up ? elapsed(c, now) : lengthOf(c) - elapsed(c, now));
	return `${c.status === 'paused' ? 'Paused ' : ''}${c.phase === 'long' ? 'Long break ' : c.phase === 'break' ? 'Break ' : ''}${time}`;
}

/** A clock as kept (localStorage, the cookie), or null when it isn't one. */
export function readClock(raw: unknown): Clock | null {
	if (!raw || typeof raw !== 'object') return null;
	const c = raw as Partial<Clock>;
	const num = (v: unknown, least = 0) => typeof v === 'number' && Number.isFinite(v) && v >= least;
	if (!['rounds', 'up'].includes(c.mode as string) || !['focus', 'break', 'long'].includes(c.phase as string) || !['idle', 'running', 'paused', 'ready'].includes(c.status as string)) return null;
	if (!num(c.start) || !num(c.done) || !num(c.logged) || (c.pausedAt !== null && !num(c.pausedAt)) || typeof c.op !== 'string') return null;
	const l = c.lengths;
	const lengths = l && num(l.focus, 1) && num(l.break, 1) && num(l.long, 1) && num(l.rounds, 1) ? { focus: l.focus, break: l.break, long: l.long, rounds: Math.round(l.rounds) } : USUAL;
	const a = c.aim;
	const aim =
		a && typeof a.habitId === 'string' && typeof a.occurrence === 'string' && typeof a.date === 'string'
			? {
					habitId: a.habitId,
					occurrence: a.occurrence,
					date: a.date,
					name: typeof a.name === 'string' ? a.name : '',
					private: !!a.private,
					value: num(a.value) ? a.value : 0,
					target: num(a.target) ? a.target : null,
					unit: typeof a.unit === 'string' ? a.unit : 'min',
					...readParts(a.parts),
					...(Array.isArray(a.splitBy) ? { splitBy: a.splitBy.filter((x) => x && typeof x.metricId === 'string' && typeof x.name === 'string').map((x) => ({ metricId: x.metricId, name: x.name })) } : {})
				}
			: null;
	const part = typeof c.part === 'string' && aim?.parts?.options.some((o) => o.id === c.part) ? c.part : null;
	const split = c.split && typeof c.split === 'object' ? Object.fromEntries(Object.entries(c.split).filter(([, v]) => num(v))) : {};
	return {
		aim,
		mode: c.mode!,
		phase: c.phase!,
		status: c.status!,
		start: c.start!,
		pausedAt: c.pausedAt ?? null,
		done: c.done!,
		logged: c.logged!,
		op: c.op,
		kept: c.kept !== false,
		lengths,
		part,
		split,
		partFrom: num(c.partFrom) ? c.partFrom! : 0,
		still: num(c.still) ? c.still! : 0,
		...(num(c.own, 1) ? { own: c.own } : {})
	};
}

/** An aim's parts as kept: none is left out. */
function readParts(raw: unknown): { parts?: AimParts } {
	if (!raw || typeof raw !== 'object') return {};
	const p = raw as Partial<AimParts>;
	if (typeof p.metricId !== 'string' || typeof p.name !== 'string' || !Array.isArray(p.options)) return {};
	const options = p.options.filter((o) => o && typeof o.id === 'string').map((o) => ({ id: o.id, name: typeof o.name === 'string' ? o.name : '' }));
	const split = p.split && typeof p.split === 'object' ? Object.fromEntries(Object.entries(p.split).filter(([, v]) => typeof v === 'number' && Number.isFinite(v) && v >= 0)) : {};
	return { parts: { metricId: p.metricId, name: p.name, options, split } };
}

/** The cookie that brings the clock to the server, so a reload draws the tab as it was from the first paint. */
export const FOCUS_COOKIE = 'focus';
/** The cookie that names this browser to the server, so it can tell whether the clock runs here or on another device. */
export const DEVICE_COOKIE = 'focus_device';

/** A clock as it may leave this tab (storage, the cookie): a private habit's name, and its parts' names, stay behind. */
export const kept = (c: Clock): Clock =>
	c.aim?.private ? { ...c, aim: { ...c.aim, name: '', parts: c.aim.parts ? { ...c.aim.parts, name: '', options: c.aim.parts.options.map((o) => ({ id: o.id, name: '' })) } : c.aim.parts } } : c;
/** As the cookie keeps it, small: of the parts only the one on now, which the tab names. */
export const cookieClock = (c: Clock): Clock => {
	const k = kept(c);
	const p = k.aim?.parts;
	return p ? { ...k, aim: { ...k.aim!, parts: { ...p, options: p.options.filter((o) => o.id === k.part), split: {} } } } : k;
};
/** The part on now's name, if it has one. */
export const partName = (c: Pick<Clock, 'aim' | 'part'> | null) => (c?.part && c.aim?.parts?.options.find((o) => o.id === c.part)?.name) || null;
/** Worth keeping: something is on it, a habit is picked, or it counts up or has lengths of its own. */
export const worthKeeping = (c: Clock | null): c is Clock =>
	!!c && (c.status !== 'idle' || !!c.aim || c.mode !== 'rounds' || (Object.keys(USUAL) as (keyof Lengths)[]).some((k) => c.lengths[k] !== USUAL[k]));

/** The clock the cookie holds for this account, and when it last changed on this device; else none. */
export function readFocusCookie(raw: string | undefined, account: string): { clock: Clock | null; at: number } | null {
	try {
		const v = JSON.parse(raw ?? '') as { u?: unknown; c?: unknown; t?: unknown };
		if (v?.u !== account) return null;
		const clock = readClock(v.c);
		return clock || v.c === null ? { clock, at: typeof v.t === 'number' && Number.isFinite(v.t) ? v.t : 0 } : null;
	} catch {
		return null;
	}
}

// ----- One clock for every device (server/focus-clock.ts) -----

/** What a device is, as another one names it: "On your phone". */
export type Kind = 'phone' | 'tablet' | 'computer';
export const KINDS: readonly Kind[] = ['phone', 'tablet', 'computer'];
/**
 * The clock as kept for the account (in this browser, and on the server for every device): the device it runs on, which
 * logs its rounds and keeps its screen awake, and when it last changed (ms; a newer change wins). Null: nothing on it.
 */
export interface Held {
	clock: Clock | null;
	device: string;
	kind: Kind;
	at: number;
}
/** The device that runs the clock is away this long after a round ran out before another one logs it. */
export const AWAY_MS = 2 * 60_000;
/** A round that ran out this long before it logged was over while no page was open: the band says so. */
export const AWAY_SAID = 30_000;

/** A clock as kept for the account, or null when it isn't one. */
export function readHeld(raw: unknown): Held | null {
	if (!raw || typeof raw !== 'object') return null;
	const h = raw as Partial<Record<keyof Held, unknown>>;
	if (typeof h.device !== 'string' || !h.device || h.device.length > 64 || !KINDS.includes(h.kind as Kind)) return null;
	if (typeof h.at !== 'number' || !Number.isFinite(h.at) || h.at < 0) return null;
	const clock = h.clock === null ? null : readClock(h.clock);
	if (!clock && h.clock !== null) return null;
	return { clock, device: h.device, kind: h.kind as Kind, at: h.at };
}

/** How another device is named: "your phone", or "your other phone" when this one is a phone too. */
export const deviceWords = (kind: Kind, mine: Kind) => `your ${kind === mine ? 'other ' : ''}${kind}`;
/** Whether a clock is under way somewhere: running or paused (a break counts). Only then is it said where. */
export const busy = (c: Clock | null) => !!c && (c.status === 'running' || c.status === 'paused');

/** "25 min", "1 h 03 min": a span of whole minutes, as focus time says it. */
export const spanSaid = (minutes: number) => (minutes < 60 ? `${minutes} min` : `${Math.floor(minutes / 60)} h ${String(minutes % 60).padStart(2, '0')} min`);

/** A goal for the day in words: "4 h", "2 h 30 min". */
export const goalSaid = (minutes: number) => (minutes >= 60 && minutes % 60 === 0 ? `${minutes / 60} h` : spanSaid(minutes));

/** How a stretch of focus time ended, as History says it beside its times. */
export const WHY_SAID: Record<Log['why'], string> = { round: 'a round', stop: 'stopped', break: 'cut short', mode: 'cut short', switch: 'switched' };
