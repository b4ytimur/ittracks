// Several times a day in one habit. A Slot can have a time of its own; those with the same time are done together, at one
// moment of the day, and a Slot without one goes by the habit's own time. A habit whose Slots all share one time has no
// moments: its day is done in one go. Which ones are done follows from what is logged in their Slots, so nothing else is
// kept. Pure: Today, reminders, quick logs and the AI tools all ask this.
import { dayOrder } from './day';

export interface Moment {
	/** "HH:MM"; null is any time of the day (the habit has no time, and neither have these Slots). */
	clock: string | null;
	slotIds: string[];
}

/** A moment on a day: whether everything in it is logged. */
export interface MomentOn {
	clock: string | null;
	done: boolean;
}

/** The moments of a habit's day, in the order the day is lived, any time last. Fewer than two are none. */
export function momentsOf(slots: { slotId: string; time: string | null }[], habitClock: string | null, dayStart = '00:00'): Moment[] {
	const by = new Map<string | null, string[]>();
	for (const s of slots) {
		const clock = s.time ?? habitClock;
		by.set(clock, [...(by.get(clock) ?? []), s.slotId]);
	}
	if (by.size < 2) return [];
	const at = (clock: string | null) => (clock === null ? Infinity : dayOrder(clock, dayStart));
	return [...by].map(([clock, slotIds]) => ({ clock, slotIds })).sort((a, b) => (at(a.clock) === at(b.clock) ? 0 : at(a.clock) - at(b.clock)));
}

/** A time later in the day can be logged from this long before it. */
const EARLY_MIN = 120;

/**
 * The moment a Done is about: the last one open that it is time for, so at 20:00 the evening's, though the morning's was
 * never logged. It is time for one from two hours before it, or from halfway since the one before when they stand closer;
 * for the day's first from the start of the day, as for any habit. Else one for any time. Null when all are done, and
 * while the next is still to come: a second tap on a Done, right after the morning's, never logs the evening's.
 * Without `now` (a day that is over) it is the first one open.
 */
export function momentNow<M extends MomentOn>(moments: M[], now: string | null, dayStart = '00:00'): M | null {
	const open = moments.filter((m) => !m.done);
	if (now === null) return open[0] ?? null;
	const at = (m: M) => dayOrder(m.clock!, dayStart);
	const timed = moments.filter((m) => m.clock !== null);
	const near = timed.filter((m, i) => dayOrder(now, dayStart) >= Math.max(at(m) - EARLY_MIN, i ? (at(timed[i - 1]) + at(m)) / 2 : 0));
	return near.filter((m) => !m.done).at(-1) ?? open.find((m) => m.clock === null) ?? open.find((m) => m === timed[0]) ?? null;
}

/** Those still to come: open, and later than the one it is time for. */
export function momentsToCome<M extends MomentOn>(moments: M[], now: string, dayStart = '00:00'): M[] {
	const near = momentNow(moments, now, dayStart);
	const at = near?.clock ? moments.indexOf(near) : -1;
	return moments.filter((m, i) => !m.done && m.clock !== null && i > at);
}

/** A moment's time, in words. */
export const momentWord = (clock: string | null) => clock ?? 'any time';

/** How far the day is: "20:00, 1 of 2 done" when it is time for one, "1 of 2 done, next 20:00" while it isn't. */
export function momentsText(moments: MomentOn[], now: MomentOn | null): string {
	const count = `${moments.filter((m) => m.done).length} of ${moments.length} done`;
	const next = now ? null : moments.find((m) => !m.done);
	return now ? `${momentWord(now.clock)}, ${count}` : next ? `${count}, next ${momentWord(next.clock)}` : count;
}
