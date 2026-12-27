// What one day of a habit's chain shows and says, and the figures over it. No Svelte here, so it can be tested.
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import type { chainCells, Cell } from '#lib/engine/chain.ts';
import { periodOn, roomOn, usedIn, withinStreak, type Limit, type Logged } from '#lib/engine/limit.ts';
import type { HabitStats } from '#lib/engine/stats.ts';
import { daysSinceSlip, longestRun, type StreakResult, type StreakRule } from '#lib/engine/streak.ts';

export interface ChainDay {
	date: ISODate;
	/** Its mark (day-tile.css), or null where there is nothing to mark. */
	mark: string | null;
	/** The same in words: "done at minimum". */
	says: string;
}
/** A number that sums the days up, and what it counts. */
export interface Figure {
	value: string;
	name: string;
}

const cellSays = (c: Cell) => {
	switch (c.kind) {
		case 'done':
			return `done${c.level !== 'target' ? ` at ${c.level}` : ''}`;
		case 'missed':
			return c.forgiven ? 'missed, forgiven' : 'missed';
		case 'rest':
			return 'not due';
		case 'unlogged':
			return 'not logged';
		case 'before':
			return 'before you started';
		default:
			return c.kind;
	}
};
const cellMark = (c: Cell) => {
	if (c.kind === 'done') return c.level === 'target' ? 'done' : c.level;
	if (c.kind === 'missed') return c.forgiven ? 'forgiven' : 'missed';
	return ['rest', 'before', 'future'].includes(c.kind) ? null : c.kind;
};
/** The days of a habit you build or track. */
export const chainDays = (cells: ReturnType<typeof chainCells>): ChainDay[] => cells.map(({ date, cell }) => ({ date, mark: cellMark(cell), says: cellSays(cell) }));

/** The days of a habit you break: clean, or how many slips. */
export function breakDays(slips: { date: ISODate; count: number }[], from: ISODate, to: ISODate, today: ISODate, start: ISODate, within: (d: ISODate) => boolean): ChainDay[] {
	const counts = new Map<ISODate, number>();
	for (const s of slips) counts.set(s.date, (counts.get(s.date) ?? 0) + s.count);
	const out: ChainDay[] = [];
	for (let d = from; d <= to; d = addDays(d, 1)) {
		const n = counts.get(d) ?? 0;
		if (d > today) out.push({ date: d, mark: null, says: 'still to come' });
		else if (d < start) out.push({ date: d, mark: null, says: 'before you started' });
		else if (!n) out.push({ date: d, mark: 'clean', says: 'clean' });
		else out.push({ date: d, mark: within(d) ? 'within' : 'slip', says: `${n} slip${n === 1 ? '' : 's'}${within(d) ? ', within limit' : ''}` });
	}
	return out;
}

/** Whole weeks without the ones that end before the habit began, so a new habit isn't a page of empty boxes. The week you
 *  are in always stays. */
export function sinceStart(list: ChainDay[], start: ISODate): ChainDay[] {
	const first = list.findIndex((d) => d.date >= start);
	return list.slice(Math.min(first < 0 ? list.length : first - (first % 7), list.length - 7));
}

const days = (n: number) => (n === 1 ? 'day' : 'days');

/** Its streak, and how many of its days were done lately. A rule without a streak has only the second, over its own days. */
export function doneFigures(now: StreakResult, rule: StreakRule, stats: HabitStats): Figure[] {
	const over = (n: number) => `kept in ${n} ${days(n)}`;
	if (rule.kind === 'consistency') return [...(now.empty ? [] : [{ value: `${now.value}%`, name: over(rule.days) }]), { value: String(stats.total), name: `${days(stats.total)} done in total` }];
	return [{ value: String(now.value), name: `${days(now.value)} in a row` }, ...(stats.consistency === null ? [] : [{ value: `${stats.consistency}%`, name: over(stats.days) }])];
}
/** A tracker's logs are records: how many, not how well. */
export const trackedFigures = (stats: HabitStats): Figure[] => [
	{ value: String(stats.week), name: 'logged this week' },
	{ value: String(stats.total), name: 'logged in total' }
];
/** Days since the last slip and the most there have been; with a limit, how long it was kept and how much of it is used. */
export function breakFigures(slips: Logged[], start: ISODate, today: ISODate, limit: Limit | null, dayStart?: string): Figure[] {
	const past = slips.filter((s) => s.date <= today);
	const dates = past.map((s) => s.date);
	if (limit) {
		const kept = withinStreak(limit, past, start, today, dayStart);
		const weekly = periodOn(limit, today) === 'week';
		return [
			{ value: String(kept), name: `${weekly ? (kept === 1 ? 'week' : 'weeks') : days(kept)} within limit` },
			{ value: `${usedIn(limit, past, today)} of ${roomOn(limit, today)}`, name: weekly ? 'this week' : 'today' }
		];
	}
	const now = Math.max(daysSinceSlip(dates, start, today), 0);
	return [{ value: String(now), name: `${days(now)} ${dates.length ? 'since a slip' : 'without a slip'}` }, ...(dates.length ? [{ value: String(longestRun(dates, start, today)), name: 'the most so far' }] : [])];
}

/** What a stretch of days comes to, for a screen reader: "28 done, 1 missed". Days with nothing to say are left out. */
export function daysSay(list: ChainDay[]): string {
	const by = new Map<string, number>();
	for (const d of list) {
		if (!d.mark || d.mark === 'due') continue;
		const word = ['done', 'minimum', 'stretch'].includes(d.mark) ? 'done' : d.mark === 'forgiven' ? 'missed' : d.mark === 'slip' || d.mark === 'within' ? 'with a slip' : d.mark === 'unlogged' ? 'not logged' : d.mark;
		by.set(word, (by.get(word) ?? 0) + 1);
	}
	return [...by].map(([word, n]) => `${n} ${word}`).join(', ');
}
