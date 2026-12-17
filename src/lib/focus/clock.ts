// The focus timer's clock: rounds of focus with breaks between them, or one count up, for one habit's log or for
// nothing (Just time). It keeps when its phase started and when it was paused, never a ticking count, so it reads
// right after a reload, a locked phone or another page. Each change is a step from one clock to the next, with the
// minutes it logs: a round logs itself as it ends, and Stop, a skip to the break, another habit or a switch to counting
// up log the time so far. Nothing here posts or draws; focus.svelte.ts does (and FocusTab, FocusScreen).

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
	/** Null is Just time: the clock runs and nothing logs. */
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
}

/** Minutes for a habit's log (`aim`), or timed for nothing (null). `why` is what logged them. */
export interface Log {
	aim: Aim | null;
	minutes: number;
	op: string;
	why: 'round' | 'stop' | 'switch' | 'break' | 'mode';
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
	lengths
});

/** Seconds into the phase. */
export const elapsed = (c: Clock, now: number) => (c.status === 'running' || c.status === 'paused' ? Math.max(0, ((c.pausedAt ?? now) - c.start) / 1000) : 0);
/** The phase's length in seconds; a count up has none. */
export const lengthOf = (c: Pick<Clock, 'mode' | 'phase' | 'lengths'>) =>
	c.phase === 'focus' ? (c.mode === 'up' ? Infinity : c.lengths.focus * 60) : (c.phase === 'long' ? c.lengths.long : c.lengths.break) * 60;
export const left = (c: Clock, now: number) => lengthOf(c) - elapsed(c, now);
/** The round on now or next, counted from 1 up to the rounds before a long break. */
export const roundNo = (c: Pick<Clock, 'done' | 'lengths'>) => (c.done % c.lengths.rounds) + 1;
/** Seconds of this round not logged yet. */
export const unlogged = (c: Clock, now: number) => (c.phase === 'focus' ? Math.max(0, elapsed(c, now) - c.logged) : 0);
/** Whole minutes, as a log takes them: under half a minute is nothing. */
export const minutesOf = (seconds: number) => Math.round(seconds / 60);
/** Something of a round is on the clock: Stop and log, a skip or Throw away have something to do. */
export const underway = (c: Clock, now: number) => c.phase === 'focus' && (c.status === 'running' || c.status === 'paused') && elapsed(c, now) > 0;

const logOf = (c: Clock, seconds: number, why: Log['why']): Log[] => {
	const minutes = minutesOf(seconds);
	return minutes > 0 ? [{ aim: c.aim, minutes, op: c.op, why }] : [];
};
/** The time so far of a round, logged as `why`, with the clock as it stands. */
const soFar = (c: Clock, now: number, why: Log['why']) => logOf(c, unlogged(c, now), why);
/** A round that starts: from now, with an id of its own. */
const round = (c: Clock, now: number, id: () => string): Clock => ({ ...c, phase: 'focus', status: 'running', start: now, pausedAt: null, logged: 0, op: id() });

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
		const logs = logOf(c, len - c.logged, 'round');
		const done = c.done + 1;
		const next: Clock = { ...c, phase: done % c.lengths.rounds === 0 ? 'long' : 'break', start: end, done, logged: 0, kept: logs.length > 0 };
		const after = settle(next, now);
		return { clock: after.clock, logs: [...logs, ...after.logs] };
	}
	return { clock: { ...c, phase: 'focus', status: 'ready', start: 0, pausedAt: null, logged: 0 }, logs: [] };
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
	return { clock: { ...fresh(c.lengths, c.aim), mode: c.mode }, logs: soFar(c, now, 'stop') };
}

/** Skip to a break (or pick one on the track): what the round timed logs as a round, and the break starts now. */
export function toBreak(c: Clock, now: number, kind?: 'break' | 'long'): Step {
	if (c.phase !== 'focus') return { clock: { ...c, phase: kind ?? c.phase, status: 'running', start: now, pausedAt: null }, logs: [] };
	const logs = soFar(c, now, 'break');
	const done = elapsed(c, now) > 0 ? c.done + 1 : c.done;
	const phase = kind ?? (done > 0 && done % c.lengths.rounds === 0 ? 'long' : 'break');
	return { clock: { ...c, phase, status: 'running', start: now, pausedAt: null, done, logged: 0, kept: logs.length > 0 }, logs };
}

/** Skip the break: the next round starts now. */
export const skipBreak = (c: Clock, now: number, id: () => string): Step => ({ clock: round(c, now, id), logs: [] });

/** What Throw away this round left behind, for its Undo. */
export interface Thrown {
	aim: Aim | null;
	/** The round's seconds, and those of them not logged. */
	elapsed: number;
	seconds: number;
	op: string;
}
/** Throw away this round: nothing logs, and the clock stops. */
export function throwAway(c: Clock, now: number): { clock: Clock; thrown: Thrown | null } {
	if (!underway(c, now)) return { clock: c, thrown: null };
	return { clock: { ...c, status: 'idle', start: 0, pausedAt: null, logged: 0 }, thrown: { aim: c.aim, elapsed: elapsed(c, now), seconds: unlogged(c, now), op: c.op } };
}
/**
 * Undo of Throw away: the time back in the clock, paused, if nothing started since and it is for the same habit;
 * otherwise onto that habit's log.
 */
export function unthrow(c: Clock, t: Thrown, now: number): Step {
	if (c.status === 'idle' && c.phase === 'focus' && c.aim?.occurrence === t.aim?.occurrence)
		return { clock: { ...c, status: 'paused', start: now - t.elapsed * 1000, pausedAt: now, logged: t.elapsed - t.seconds, op: t.op }, logs: [] };
	return { clock: c, logs: logOf({ ...c, aim: t.aim, op: t.op }, t.seconds, 'stop') };
}

/** Count up instead (or back to rounds): the time so far logs, and the clock waits in the other mode. */
export function switchMode(c: Clock, now: number): Step {
	return { clock: { ...fresh(c.lengths, c.aim), mode: c.mode === 'rounds' ? 'up' : 'rounds' }, logs: soFar(c, now, 'mode') };
}

/**
 * Another habit (or Just time): the time so far logs to the one it was for, and the round goes on for the new one. From
 * Just time the whole round goes to the habit picked: it was for nothing yet. The same habit again changes nothing but
 * what is known of its log.
 */
export function pick(c: Clock, aim: Aim | null, now: number, id: () => string): Step {
	if (!c.aim || c.aim.occurrence === aim?.occurrence) return { clock: { ...c, aim }, logs: [] };
	const logs = soFar(c, now, 'switch');
	// What is left of the round logs under an id of its own: the one it had went with the time so far.
	return { clock: { ...c, aim, logged: c.phase === 'focus' ? elapsed(c, now) : 0, op: logs.length ? id() : c.op }, logs };
}

/** A log came back from the server: what the habit's field holds now. */
export const known = (c: Clock, occurrence: string, value: number): Clock => (c.aim?.occurrence === occurrence ? { ...c, aim: { ...c.aim, value } } : c);

/** "25:00", "1:02:03": a clock face, rounded up so it reads 0:00 only at the end. */
export function face(seconds: number): string {
	const t = Math.max(0, Math.ceil(seconds - 1e-6));
	const h = Math.floor(t / 3600);
	const m = Math.floor((t % 3600) / 60);
	const s = t % 60;
	return `${h ? `${h}:${String(m).padStart(2, '0')}` : m}:${String(s).padStart(2, '0')}`;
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
			? { habitId: a.habitId, occurrence: a.occurrence, date: a.date, name: typeof a.name === 'string' ? a.name : '', private: !!a.private, value: num(a.value) ? a.value : 0, target: num(a.target) ? a.target : null, unit: typeof a.unit === 'string' ? a.unit : 'min' }
			: null;
	return { aim, mode: c.mode!, phase: c.phase!, status: c.status!, start: c.start!, pausedAt: c.pausedAt ?? null, done: c.done!, logged: c.logged!, op: c.op, kept: c.kept !== false, lengths };
}

/** The cookie that brings the clock to the server, so a reload draws the tab as it was from the first paint. */
export const FOCUS_COOKIE = 'focus';

/** A clock as it may leave this tab (storage, the cookie): a private habit's name stays behind. */
export const kept = (c: Clock): Clock => (c.aim?.private ? { ...c, aim: { ...c.aim, name: '' } } : c);
/** Worth keeping: something is on it, a habit is picked, or it counts up or has lengths of its own. */
export const worthKeeping = (c: Clock | null): c is Clock =>
	!!c && (c.status !== 'idle' || !!c.aim || c.mode !== 'rounds' || (Object.keys(USUAL) as (keyof Lengths)[]).some((k) => c.lengths[k] !== USUAL[k]));

/** The clock the cookie holds for this account, else none. */
export function readFocusCookie(raw: string | undefined, account: string): Clock | null {
	try {
		const v = JSON.parse(raw ?? '') as { u?: unknown; c?: unknown };
		return v?.u === account ? readClock(v.c) : null;
	} catch {
		return null;
	}
}
