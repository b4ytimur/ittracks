import { describe, expect, it } from 'vitest';
import {
	AWAY_MS,
	cookieClock,
	deviceWords,
	elapsed,
	endOf,
	face,
	faceWords,
	fresh,
	kept,
	known,
	left,
	minutesOf,
	notSplit,
	partMinutes,
	partName,
	pause,
	pick,
	pickPart,
	readClock,
	readFocusCookie,
	readHeld,
	roundNo,
	settle,
	renew,
	skipBreak,
	goalSaid,
	spanSaid,
	start,
	STILL,
	stillHere,
	stillThere,
	stop,
	stopAtAsk,
	switchMode,
	throwAway,
	toBreak,
	unthrow,
	withLengths,
	WHY_SAID,
	type Aim,
	type Clock
} from './clock';

const MIN = 60_000;
const aim = (name: string, occurrence = name): Aim => ({ habitId: `h-${name}`, occurrence, date: '2026-12-17', name, private: false, value: 0, target: 30, unit: 'min' });
let n = 0;
const id = () => `op-${++n}`;
const T0 = 1_000_000;
/** A round started at T0 for Spanish. */
const running = (): Clock => start(fresh(undefined, aim('Spanish')), T0, id).clock;

describe('a round', () => {
	it('counts down 25 minutes and logs itself as it ends, then the break runs from that moment', () => {
		const c = running();
		expect(left(c, T0 + 10 * MIN) / 60).toBe(15);
		expect(settle(c, T0 + 24 * MIN).logs).toEqual([]);
		const s = settle(c, T0 + 26 * MIN);
		expect(s.logs).toEqual([{ aim: c.aim, minutes: 25, op: c.op, why: 'round', from: T0, end: T0 + 25 * MIN }]);
		expect(s.clock).toMatchObject({ phase: 'break', status: 'running', done: 1, kept: true, start: T0 + 25 * MIN });
		expect(left(s.clock, T0 + 26 * MIN) / 60).toBe(4);
	});

	it('logs once while the page was away, and its break then waits for the next round', () => {
		const s = settle(running(), T0 + 3 * 60 * MIN);
		expect(s.logs.map((l) => l.minutes)).toEqual([25]);
		expect(s.clock).toMatchObject({ phase: 'focus', status: 'ready', done: 1 });
		expect(roundNo(s.clock)).toBe(2);
	});

	it('takes a long break after the fourth round, and starts again at round 1', () => {
		let c = running();
		for (let r = 0; r < 4; r++) {
			c = settle(c, c.start + 25 * MIN).clock;
			c = r < 3 ? skipBreak(c, c.start + MIN, id).clock : c;
		}
		expect(c).toMatchObject({ phase: 'long', done: 4 });
		expect(left(c, c.start) / 60).toBe(15);
		expect(roundNo(c)).toBe(1);
	});

	it('pauses and resumes without counting the pause', () => {
		const c = running();
		const p = pause(c, T0 + 5 * MIN).clock;
		expect(settle(p, T0 + 60 * MIN).logs).toEqual([]);
		const r = start(p, T0 + 50 * MIN, id).clock;
		expect(elapsed(r, T0 + 51 * MIN) / 60).toBe(6);
		// The same round: its log still counts once.
		expect(r.op).toBe(c.op);
	});
});

describe('the ways out of a round', () => {
	it('Stop and log logs the time so far and starts the next session at round 1', () => {
		const c = settle(running(), T0 + 26 * MIN).clock;
		const r = skipBreak(c, T0 + 30 * MIN, id).clock;
		const s = stop(r, T0 + 37 * MIN);
		expect(s.logs).toMatchObject([{ minutes: 7, why: 'stop', op: r.op }]);
		expect(s.clock).toMatchObject({ status: 'idle', phase: 'focus', done: 0, aim: r.aim });
	});

	it('Skip to break logs what the round did as a round', () => {
		const s = toBreak(running(), T0 + 18 * MIN);
		expect(s.logs).toMatchObject([{ minutes: 18, why: 'break' }]);
		expect(s.clock).toMatchObject({ phase: 'break', status: 'running', done: 1, start: T0 + 18 * MIN, kept: true });
	});

	it('logs nothing under half a minute', () => {
		expect(stop(running(), T0 + 20_000).logs).toEqual([]);
		expect(minutesOf(31)).toBe(1);
	});

	it('Throw away logs nothing, and its Undo puts the time back in the clock while nothing started since', () => {
		const c = running();
		const t = throwAway(c, T0 + 12 * MIN);
		expect(t.clock.status).toBe('idle');
		const u = unthrow(t.clock, t.thrown!, T0 + 13 * MIN);
		expect(u.logs).toEqual([]);
		expect(u.clock).toMatchObject({ status: 'paused', op: c.op });
		expect(elapsed(u.clock, T0 + 99 * MIN) / 60).toBe(12);
	});

	it('Undo of Throw away logs the time to its habit once another round started', () => {
		const c = running();
		const t = throwAway(c, T0 + 12 * MIN);
		const again = start(t.clock, T0 + 14 * MIN, id).clock;
		const u = unthrow(again, t.thrown!, T0 + 15 * MIN);
		expect(u.logs).toEqual([{ aim: c.aim, minutes: 12, op: c.op, why: 'stop', from: T0 }]);
		expect(u.clock).toBe(again);
	});

	it('switching to count up logs the time so far; counting up has no end and logs on Stop', () => {
		const s = switchMode(running(), T0 + 10 * MIN);
		expect(s.logs).toMatchObject([{ minutes: 10, why: 'mode' }]);
		expect(s.clock).toMatchObject({ mode: 'up', status: 'idle' });
		const up = start(s.clock, T0 + 11 * MIN, id).clock;
		expect(settle(up, T0 + 200 * MIN).logs).toEqual([]);
		expect(stop(up, T0 + 101 * MIN).logs).toMatchObject([{ minutes: 90 }]);
		expect(stop(up, T0 + 101 * MIN).clock.mode).toBe('up');
	});
});

describe('another habit mid-round', () => {
	it('logs the time so far to the first, and the rest of the round to the second', () => {
		const c = running();
		const s = pick(c, aim('Reading'), T0 + 7 * MIN, id);
		expect(s.logs).toEqual([{ aim: c.aim, minutes: 7, op: c.op, why: 'switch', from: T0 }]);
		const end = settle(s.clock, T0 + 25 * MIN);
		expect(end.logs).toMatchObject([{ aim: { name: 'Reading' }, minutes: 18, why: 'round' }]);
		// Two logs of one round, each counted once.
		expect(end.logs[0].op).not.toBe(c.op);
	});

	it('takes the whole round from Focus time, and logs nothing in a break', () => {
		const just = start(fresh(), T0, id).clock;
		expect(pick(just, aim('Reading'), T0 + 7 * MIN, id).logs).toEqual([]);
		const brk = settle(running(), T0 + 26 * MIN).clock;
		const s = pick(brk, aim('Reading'), T0 + 27 * MIN, id);
		expect(s.logs).toEqual([]);
		expect(s.clock.aim?.name).toBe('Reading');
	});

	it('Focus time logs for no habit: the round ends with minutes and no habit, kept as focus time', () => {
		const s = settle(start(fresh(), T0, id).clock, T0 + 25 * MIN);
		expect(s.logs).toMatchObject([{ aim: null, minutes: 25, why: 'round' }]);
	});

	it('Stop on Focus time: what Stop would log, and what Throw away leaves for an Undo that puts it back paused', () => {
		const c = start(fresh(), T0, id).clock;
		const at = T0 + 7 * MIN;
		const stopped = stop(c, at);
		expect(stopped.logs).toMatchObject([{ aim: null, minutes: 7, why: 'stop', op: c.op }]);
		// Don't keep them: the clock as Stop leaves it, and the round back, paused at 7 min, as it was.
		const t = throwAway(c, at).thrown!;
		const back = unthrow(stopped.clock, t, at + MIN);
		expect(back.logs).toEqual([]);
		expect(back.clock).toMatchObject({ status: 'paused', op: c.op, aim: null });
		expect(elapsed(back.clock, at + 5 * MIN)).toBe(7 * 60);
		// The clock busy again by then: the minutes go to focus time instead.
		const busy = start(stopped.clock, at + MIN, id).clock;
		expect(unthrow(busy, t, at + 2 * MIN).logs).toMatchObject([{ aim: null, minutes: 7, op: c.op }]);
	});

	it('says a span of focus time, and how a stretch ended', () => {
		expect([spanSaid(5), spanSaid(59), spanSaid(60), spanSaid(63), spanSaid(125)]).toEqual(['5 min', '59 min', '1 h 00 min', '1 h 03 min', '2 h 05 min']);
		expect([goalSaid(45), goalSaid(60), goalSaid(240), goalSaid(150)]).toEqual(['45 min', '1 h', '4 h', '2 h 30 min']);
		expect(WHY_SAID).toEqual({ round: 'a round', stop: 'stopped', break: 'cut short', mode: 'cut short', switch: 'switched' });
	});
});

describe('kept and read back', () => {
	it('reads a clock it wrote, and nothing else', () => {
		const c = running();
		expect(readClock(JSON.parse(JSON.stringify(c)))).toEqual(c);
		expect(readClock({ ...c, status: 'gone' })).toBeNull();
		expect(readClock('x')).toBeNull();
		expect(readClock({ ...c, lengths: { focus: 0 } })?.lengths).toEqual(fresh().lengths);
	});
	it('shows minutes and seconds, rounded up', () => {
		expect(face(1500)).toBe('25:00');
		expect(face(59.2)).toBe('1:00');
		expect(face(3723)).toBe('1:02:03');
		expect(face(-3)).toBe('0:00');
	});
});

describe('parts', () => {
	const study = (): Aim => ({
		...aim('Spanish'),
		parts: { metricId: 'what', name: 'What', options: [{ id: 'anki', name: 'Anki' }, { id: 'vocab', name: 'Vocabulary' }, { id: 'listen', name: 'Listening' }], split: { anki: 5 } }
	});
	const idle = () => fresh(undefined, study());

	it('a part’s tile starts the round on it, and another part takes the time from then while the clock goes on', () => {
		let c = pickPart(idle(), 'anki', T0, id).clock;
		expect(c).toMatchObject({ status: 'running', part: 'anki', start: T0 });
		c = pickPart(c, 'vocab', T0 + 10.5 * MIN, id).clock;
		expect(c).toMatchObject({ status: 'running', part: 'vocab', partFrom: 630, split: { anki: 630 } });
		const s = settle(c, T0 + 25 * MIN);
		expect(s.logs).toEqual([{ aim: c.aim, minutes: 25, op: c.op, why: 'round', from: T0, end: T0 + 25 * MIN, split: { anki: 10.5, vocab: 14.5 } }]);
		// The break goes on with the part as the next one, and the round after starts on it, with nothing carried over.
		expect(s.clock).toMatchObject({ phase: 'break', part: 'vocab', split: {}, partFrom: 0 });
		expect(skipBreak(s.clock, T0 + 27 * MIN, id).clock).toMatchObject({ phase: 'focus', status: 'running', part: 'vocab', split: {}, partFrom: 0 });
	});

	it('the part on now pauses the round, and resumes it; another one resumes it on that part', () => {
		const c = pickPart(idle(), 'anki', T0, id).clock;
		const p = pickPart(c, 'anki', T0 + 5 * MIN, id).clock;
		expect(p).toMatchObject({ status: 'paused', part: 'anki' });
		expect(pickPart(p, 'anki', T0 + 9 * MIN, id).clock).toMatchObject({ status: 'running', part: 'anki', start: T0 + 4 * MIN });
		const v = pickPart(p, 'vocab', T0 + 9 * MIN, id).clock;
		expect(v).toMatchObject({ status: 'running', part: 'vocab', split: { anki: 300 }, partFrom: 300 });
		expect(stop(v, T0 + 14 * MIN).logs[0].split).toEqual({ anki: 5, vocab: 5 });
	});

	it('the first minute with no part goes to the part picked then; after it, it stays not split', () => {
		const c = start(idle(), T0, id).clock;
		expect(pickPart(c, 'anki', T0 + 50_000, id).clock).toMatchObject({ part: 'anki', split: { anki: 50 } });
		const late = pickPart(c, 'anki', T0 + 3 * MIN, id).clock;
		expect(late).toMatchObject({ part: 'anki', split: { _: 180 } });
		expect(notSplit(late, T0 + 10 * MIN)).toBe(180);
		expect(stop(late, T0 + 10 * MIN).logs[0].split).toEqual({ _: 3, anki: 7 });
	});

	it('in a break a part is the next one, and pressed again is none', () => {
		const b = toBreak(pickPart(idle(), 'anki', T0, id).clock, T0 + 25 * MIN).clock;
		const next = pickPart(b, 'vocab', T0 + 26 * MIN, id).clock;
		expect(next).toMatchObject({ phase: 'break', status: 'running', part: 'vocab' });
		expect(pickPart(next, 'vocab', T0 + 27 * MIN, id).clock.part).toBeNull();
	});

	it('another habit goes on with no part, and a part of none of its options does nothing', () => {
		const c = pickPart(idle(), 'anki', T0, id).clock;
		expect(pickPart(c, 'nope', T0 + MIN, id).clock).toBe(c);
		const s = pick(c, aim('Reading'), T0 + 10 * MIN, id);
		expect(s.logs[0]).toMatchObject({ minutes: 10, split: { anki: 10 } });
		expect(s.clock).toMatchObject({ part: null, split: {}, partFrom: 600, logged: 600 });
		expect(pickPart(s.clock, 'anki', T0 + 11 * MIN, id).clock).toBe(s.clock);
	});

	it('a habit with no parts logs no split', () => {
		expect(stop(running(), T0 + 10 * MIN).logs[0].split).toBeUndefined();
		// Nor when all the time was not split.
		expect(stop(start(idle(), T0, id).clock, T0 + 10 * MIN).logs[0].split).toBeUndefined();
	});

	it('each tile shows its part’s time today, the round’s not logged yet included', () => {
		const c = pickPart(pickPart(idle(), 'anki', T0, id).clock, 'vocab', T0 + 4 * MIN, id).clock;
		expect(partMinutes(c, T0 + 6 * MIN, 1)).toEqual({ anki: 9, vocab: 2 });
		// A field in hours keeps its parts in hours.
		expect(partMinutes({ ...c, aim: { ...c.aim!, parts: { ...c.aim!.parts!, split: { anki: 0.5 } } } }, T0 + 6 * MIN, 1 / 60)).toEqual({ anki: 34, vocab: 2 });
		expect(partName(c)).toBe('Vocabulary');
	});

	it('a throw away and its Undo keep who had the time', () => {
		const c = pickPart(pickPart(idle(), 'anki', T0, id).clock, 'vocab', T0 + 4 * MIN, id).clock;
		const t = throwAway(c, T0 + 10 * MIN);
		expect(unthrow(t.clock, t.thrown!, T0 + 11 * MIN).clock).toMatchObject({ status: 'paused', part: 'vocab', split: { anki: 240 }, partFrom: 240 });
		expect(unthrow(fresh(), t.thrown!, T0 + 11 * MIN).logs[0].split).toEqual({ anki: 4, vocab: 6 });
	});

	it('keeps parts across a reload, leaves a private habit’s names behind, and the cookie keeps only the part on now', () => {
		const c = pickPart(idle(), 'vocab', T0, id).clock;
		expect(readClock(JSON.parse(JSON.stringify(c)))).toEqual(c);
		const priv = kept({ ...c, aim: { ...c.aim!, private: true } });
		expect(priv.aim?.parts?.options.map((o) => o.name)).toEqual(['', '', '']);
		const small = cookieClock(c);
		expect(small.aim?.parts).toMatchObject({ options: [{ id: 'vocab', name: 'Vocabulary' }], split: {} });
		expect(readClock({ ...c, part: 'gone' })?.part).toBeNull();
	});
});

describe('away and elsewhere', () => {
	it('marks a round that ran out with when it ended, so one that ended with no page open says so', () => {
		const c = running();
		expect(endOf(c)).toBe(T0 + 25 * MIN);
		const s = settle(c, T0 + 40 * MIN);
		expect(s.logs).toEqual([expect.objectContaining({ minutes: 25, why: 'round', end: T0 + 25 * MIN })]);
		// Only one round can: its break ran out too, and waits.
		expect(s.clock.status).toBe('ready');
		expect(stop(c, T0 + 10 * MIN).logs[0].end).toBeUndefined();
		expect(AWAY_MS).toBeGreaterThan(60_000);
	});
	it('says the clock in words for the tab and the title, never the habit', () => {
		const c = running();
		expect(faceWords(c, T0 + 6 * MIN + 18_000)).toBe('18:42');
		expect(faceWords(pause(c, T0 + 6 * MIN + 18_000).clock, T0 + 9 * MIN)).toBe('Paused 18:42');
		expect(faceWords(toBreak(c, T0 + 10 * MIN).clock, T0 + 10 * MIN + 30_000)).toBe('Break 4:30');
		expect(faceWords(fresh(), T0)).toBe('');
		expect(faceWords(settle(c, T0 + 31 * MIN).clock, T0 + 31 * MIN)).toBe('');
	});
	it('asks a count up after three hours whether you are still there, and again as long after a yes', () => {
		const up = start(switchMode(fresh(undefined, aim('Reading')), T0).clock, T0, id).clock;
		expect(stillThere(up, T0 + STILL * 1000 - 1000)).toBe(false);
		expect(stillThere(up, T0 + STILL * 1000)).toBe(true);
		const yes = stillHere(up, T0 + STILL * 1000 + 60_000).clock;
		expect(stillThere(yes, T0 + STILL * 1000 + 120_000)).toBe(false);
		expect(stillThere(yes, T0 + 2 * STILL * 1000 + 60_000)).toBe(true);
		// No: it stops where it asked, and logs only up to there.
		const no = stopAtAsk(up, T0 + 5 * 3600_000);
		expect(no.logs).toEqual([expect.objectContaining({ minutes: 180, why: 'stop' })]);
		expect(no.clock.status).toBe('idle');
		expect(stopAtAsk(up, T0 + 60_000).logs).toEqual([]);
		// Rounds never ask, nor a paused count.
		expect(stillThere(running(), T0 + STILL * 1000)).toBe(false);
		expect(stillThere(pause(up, T0 + MIN).clock, T0 + STILL * 2000)).toBe(false);
	});
	it('reads a clock kept for every device, and the cookie with when it changed', () => {
		const c = running();
		expect(readHeld({ clock: c, device: 'd-1', kind: 'phone', at: 5 })).toMatchObject({ device: 'd-1', kind: 'phone', at: 5, clock: { op: c.op } });
		expect(readHeld({ clock: null, device: 'd-1', kind: 'tablet', at: 5 })?.clock).toBeNull();
		expect(readHeld({ clock: c, device: 'd-1', kind: 'toaster', at: 5 })).toBeNull();
		expect(readHeld({ clock: { nope: 1 }, device: 'd-1', kind: 'phone', at: 5 })).toBeNull();
		expect(readHeld(c)).toBeNull();
		const raw = JSON.stringify({ u: 'me', c: cookieClock(c), t: 42 });
		expect(readFocusCookie(raw, 'me')).toMatchObject({ at: 42, clock: { op: c.op } });
		expect(readFocusCookie(JSON.stringify({ u: 'me', c: null, t: 7 }), 'me')).toEqual({ clock: null, at: 7 });
		expect(readFocusCookie(raw, 'someone else')).toBeNull();
	});
	it('names the other device', () => {
		expect(deviceWords('phone', 'computer')).toBe('your phone');
		expect(deviceWords('computer', 'computer')).toBe('your other computer');
	});
});

describe('lengths changed while a round runs', () => {
	const c = running();
	it('shorter than what has run: the round keeps the length it had, and the next one takes the new', () => {
		const at = T0 + 24 * MIN;
		const s = withLengths(c, { ...c.lengths, focus: 20 }, at);
		expect(settle(s, at).logs).toEqual([]);
		expect(left(s, at)).toBe(60);
		const end = settle(s, T0 + 25 * MIN);
		expect(end.logs).toMatchObject([{ minutes: 25 }]);
		expect(left(skipBreak(end.clock, T0 + 26 * MIN, id).clock, T0 + 26 * MIN)).toBe(20 * 60);
		expect(readClock(JSON.parse(JSON.stringify(s)))?.own).toBe(25);
	});
	it('longer than what has run: it counts at once, and a second change too', () => {
		const at = T0 + 10 * MIN;
		expect(left(withLengths(c, { ...c.lengths, focus: 15 }, at), at)).toBe(5 * 60);
		const kept = withLengths(c, { ...c.lengths, focus: 5 }, at);
		expect(left(withLengths(kept, { ...c.lengths, focus: 50 }, at), at)).toBe(40 * 60);
	});
});

describe('a new day, and what the log holds now', () => {
	const now = T0 + 30 * MIN;
	const day2 = { ...aim('Spanish', 'day2'), date: '2026-12-18', value: 0 };
	const idle = fresh(undefined, { ...aim('Spanish'), value: 11 });

	it('takes the log’s minutes as they are now', () => {
		expect(renew(idle, { date: '2026-12-17', aims: [{ ...aim('Spanish'), value: 5, target: 10 }] }, now).aim).toMatchObject({ value: 5, target: 10, name: 'Spanish' });
	});
	it('goes to the new day’s log of the same habit, also between rounds', () => {
		expect(renew(idle, { date: '2026-12-18', aims: [day2] }, now).aim).toMatchObject({ occurrence: 'day2', date: '2026-12-18', value: 0 });
		const resting = settle(running(), T0 + 26 * MIN).clock;
		expect(renew(resting, { date: '2026-12-18', aims: [day2] }, now).aim?.occurrence).toBe('day2');
	});
	it('a round that began the day before stays on that day’s log, one begun since goes to the new one', () => {
		const c = running();
		const at = T0 + MIN;
		expect(renew(c, { date: '2026-12-18', aims: [day2], began: '2026-12-17' }, at)).toBe(c);
		expect(renew(c, { date: '2026-12-18', aims: [day2], began: '2026-12-18' }, at).aim?.occurrence).toBe('day2');
	});
	it('is on no habit when the habit has no log that day, unless it is a private one the list leaves out', () => {
		expect(renew(idle, { date: '2026-12-18', aims: [] }, now).aim).toBeNull();
		const hidden = fresh(undefined, { ...aim('Spanish'), private: true });
		expect(renew(hidden, { date: '2026-12-18', aims: [] }, now)).toBe(hidden);
	});
	it('minutes the server put on the new day’s log bring the clock there', () => {
		expect(known(idle, { occurrence: 'day2', habitId: 'h-Spanish', date: '2026-12-18', value: 25, target: 30, unit: 'min' }).aim).toMatchObject({ occurrence: 'day2', value: 25 });
		expect(known(idle, { occurrence: 'other', habitId: 'h-Other', date: '2026-12-18', value: 25 })).toBe(idle);
		// An Undo on the day before's log doesn't bring it back there.
		expect(known(fresh(undefined, day2), { occurrence: 'Spanish', habitId: 'h-Spanish', date: '2026-12-17', value: 0 }).aim?.occurrence).toBe('day2');
	});
});

it('an Undo of Throw away pressed in two tabs puts the round back once', () => {
	const c = running();
	const t = throwAway(c, T0 + 12 * MIN);
	const u = unthrow(t.clock, t.thrown!, T0 + 13 * MIN);
	expect(unthrow(u.clock, t.thrown!, T0 + 14 * MIN)).toEqual({ clock: u.clock, logs: [] });
});
