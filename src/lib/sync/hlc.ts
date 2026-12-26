// The hybrid logical clock that orders edits across devices (Kulkarni et al., 2014): the wall clock,
// except that it never goes back and always moves past every change it has seen. So "the last edit
// wins" holds for edits that knew of each other however wrong a device's clock is, and follows the
// wall clock for those that didn't.
import type { Hlc } from './types';

export interface ClockState {
	ms: number;
	ctr: number;
}

const MAX_CTR = 0xffff;
const hex = (n: number, width: number) => n.toString(16).padStart(width, '0');
const DEVICE = /^[0-9a-f]{32}$/;
const HLC = /^([0-9a-f]{12})([0-9a-f]{4})-([0-9a-f]{32})$/;

export const isDevice = (s: unknown): s is string => typeof s === 'string' && DEVICE.test(s);
export const formatHlc = (c: ClockState, device: string): Hlc => `${hex(c.ms, 12)}${hex(c.ctr, 4)}-${device}`;

/** The clock and the device of a reading, or null when it isn't one. */
export function parseHlc(h: unknown): (ClockState & { device: string }) | null {
	const m = typeof h === 'string' ? HLC.exec(h) : null;
	return m && { ms: parseInt(m[1], 16), ctr: parseInt(m[2], 16), device: m[3] };
}

/** Below every reading: the clock of what was there before a device started to sync. */
export const EPOCH: Hlc = formatHlc({ ms: 0, ctr: 0 }, '0'.repeat(32));

const roll = (ms: number, ctr: number): ClockState => (ctr > MAX_CTR ? { ms: ms + 1, ctr: 0 } : { ms, ctr });

/** Right after a reading: later than it, and than nothing else that is. */
export const next = (c: ClockState): ClockState => roll(c.ms, c.ctr + 1);
export const latest = (a: ClockState, b: ClockState): ClockState => (b.ms > a.ms || (b.ms === a.ms && b.ctr > a.ctr) ? b : a);

/** The clock after an edit of our own at `now`. */
export function send(s: ClockState, now: number): ClockState {
	const ms = Math.max(s.ms, Math.floor(now));
	return roll(ms, ms === s.ms ? s.ctr + 1 : 0);
}

/** The clock after seeing `r` from another device. The caller has checked that `r` isn't from the future. */
export function receive(s: ClockState, r: ClockState, now: number): ClockState {
	const ms = Math.max(s.ms, r.ms, Math.floor(now));
	if (ms === s.ms && ms === r.ms) return roll(ms, Math.max(s.ctr, r.ctr) + 1);
	if (ms === s.ms) return roll(ms, s.ctr + 1);
	if (ms === r.ms) return roll(ms, r.ctr + 1);
	return { ms, ctr: 0 };
}

export const later = (a: Hlc | undefined, b: Hlc | undefined): Hlc | undefined => (a === undefined ? b : b === undefined || a > b ? a : b);
