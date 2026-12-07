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
