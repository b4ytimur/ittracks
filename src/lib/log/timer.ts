// A focus block on the log's timer (Timer.svelte): work and break minutes in turn, a number of rounds.

export interface Block {
	work: number;
	rest: number;
	rounds: number;
}

/** The usual block: 25 minutes of work, 5 of break, 4 rounds. */
export const USUAL: Block = { work: 25, rest: 5, rounds: 4 };

/** A box's value, or the usual when it is empty or makes no sense (a number box emptied reads as null). */
const sane = (v: unknown, least: number, most: number, usual: number) => (typeof v === 'number' && Number.isFinite(v) && v >= least ? Math.min(v, most) : usual);

/** A block as typed, each box that holds nothing sensible read as the usual one. */
export const blockOf = (b: Partial<Record<keyof Block, unknown>>): Block => ({
	work: sane(b.work, 1, 600, USUAL.work),
	rest: sane(b.rest, 0, 600, USUAL.rest),
	rounds: Math.round(sane(b.rounds, 1, 99, USUAL.rounds))
});

/** A timer of a log's time field that runs: a stopwatch, a countdown from the target, or a focus block. */
export interface Running extends Block {
	mode: 'stopwatch' | 'countdown' | 'focus';
	startedAt: number;
}
/**
 * The minutes a timer has to give when it is stopped at `now`: a focus block's work, and a countdown's up to its end,
 * however long after that it is stopped.
 */
export function minutesRun(r: Running, target: number | null, now: number): number {
	const ran = Math.max(0, (now - r.startedAt) / 60_000);
	return r.mode === 'focus' ? focusAt(r, ran).workDone : r.mode === 'countdown' && target ? Math.min(target, ran) : ran;
}

/** A time field's value with a timer's minutes added, `perMinute` of the field's unit each, to a tenth of a minute. */
export const withMinutes = (value: number, minutes: number, perMinute = 1): number => Math.round((value + (Math.round(minutes * 10) / 10) * perMinute) * 1000) / 1000;

/** Where a block stands after `elapsed` minutes: its round, whether it is work, the work done and the phase's minutes left. */
export function focusAt(block: Block, elapsed: number) {
	const { work, rest, rounds } = blockOf(block);
	const cycle = work + rest;
	const total = cycle * rounds - rest;
	const t = Math.min(Math.max(0, elapsed), total);
	const round = Math.min(Math.floor(t / cycle), rounds - 1);
	const inCycle = t - round * cycle;
	const working = inCycle < work;
	return {
		round: round + 1,
		rounds,
		working,
		workDone: round * work + Math.min(inCycle, work),
		phaseLeft: working ? work - inCycle : cycle - inCycle,
		finished: elapsed >= total
	};
}
