import { describe, expect, it } from 'vitest';
import { elapsed, face, fresh, left, minutesOf, pause, pick, readClock, roundNo, settle, skipBreak, start, stop, switchMode, throwAway, toBreak, unthrow, type Aim, type Clock } from './clock';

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
		expect(s.logs).toEqual([{ aim: c.aim, minutes: 25, op: c.op, why: 'round' }]);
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
		expect(u.logs).toEqual([{ aim: c.aim, minutes: 12, op: c.op, why: 'stop' }]);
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
		expect(s.logs).toEqual([{ aim: c.aim, minutes: 7, op: c.op, why: 'switch' }]);
		const end = settle(s.clock, T0 + 25 * MIN);
		expect(end.logs).toMatchObject([{ aim: { name: 'Reading' }, minutes: 18, why: 'round' }]);
		// Two logs of one round, each counted once.
		expect(end.logs[0].op).not.toBe(c.op);
	});

	it('takes the whole round from Just time, and logs nothing in a break', () => {
		const just = start(fresh(), T0, id).clock;
		expect(pick(just, aim('Reading'), T0 + 7 * MIN, id).logs).toEqual([]);
		const brk = settle(running(), T0 + 26 * MIN).clock;
		const s = pick(brk, aim('Reading'), T0 + 27 * MIN, id);
		expect(s.logs).toEqual([]);
		expect(s.clock.aim?.name).toBe('Reading');
	});

	it('Just time logs for nothing: the round ends with minutes and no habit', () => {
		const s = settle(start(fresh(), T0, id).clock, T0 + 25 * MIN);
		expect(s.logs).toMatchObject([{ aim: null, minutes: 25 }]);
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
