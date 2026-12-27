// The card builder's own words: what each card type draws, what one choice does said in the card's terms, the labels
// that change with the card type, and why a choice isn't offered. Pure, so the builder, Add a card and the tests share them.
import type { Chart, StatCard } from './model';

/** One line on what each card type draws (the builder under its chips, and Add a card under each card). */
export const CHART_ABOUT: Record<Chart, string> = {
	tile: 'One number for the range, with the change from the period before when asked.',
	bars: 'A bar for each day, week or month, side by side or stacked.',
	line: 'A line through each day, week or session, to see where it is heading.',
	calendar: 'One square per day, darker for more.',
	goal: 'How far along a goal is, for each week, month or the range.',
	records: 'The best it has done: the top log, the best week, the longest streak.',
	table: 'One row for each habit, Task or part, with its total, best and latest.',
	streak: 'Days in a row now and the longest, for each habit.',
	breakdown: 'One bar cut into parts, each with its share.',
	pattern: 'Which weekdays and parts of the day it happens on.',
	sessions: 'The latest logs of a Task, set by set.'
};

const and = (xs: string[]) => (xs.length < 2 ? xs.join('') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);
const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);

/** Choices a select leaves out, said once per reason: "Lowest and Highest aren’t offered. Options … can only be counted." */
export function notOffered(pairs: { label: string; reason: string | null }[]): string[] {
	const by = new Map<string, string[]>();
	for (const p of pairs) if (p.reason) by.set(p.reason, [...(by.get(p.reason) ?? []), p.label]);
	return [...by].map(([reason, labels]) => `${and(labels)} ${labels.length > 1 ? 'aren’t' : 'isn’t'} offered. ${stop(reason)}`);
}

/** The label over the bucket, by what the card draws; null where the card has no bucket of its own. */
export function bucketLabel(chart: Chart): string | null {
	if (chart === 'bars') return 'One bar per';
	if (chart === 'line') return 'One point per';
	if (chart === 'tile') return 'Its trend, one step per';
	if (chart === 'goal') return 'A goal for each';
	return null;
}

/** The label over the split, by what the card draws. */
export function splitLabel(chart: Chart): string {
	if (chart === 'bars') return 'A bar of its own for each';
	if (chart === 'line') return 'A line of its own for each';
	if (chart === 'breakdown') return 'One part for each';
	if (chart === 'table' || chart === 'goal') return 'One row for each';
	return 'Split by';
}

/** The label of look.top, only where the card type uses it. */
export function topLabel(c: Pick<StatCard, 'split'> & { look: Pick<StatCard['look'], 'chart'> }): string | null {
	const ch = c.look.chart;
	if (ch === 'sessions') return 'Sessions shown';
	if (ch === 'streak') return 'Habits shown';
	if (ch === 'breakdown') return 'Parts shown before the rest join Other';
	if (c.split === 'none') return null;
	if (ch === 'bars') return 'Bars shown before the rest join Other';
	if (ch === 'line') return 'Lines shown before the rest join Other';
	if (ch === 'goal') return 'Rows shown';
	return null;
}

/** A whole number from a number box, kept within min and max; null when the box holds no number. */
export function clampInt(raw: string | number | null | undefined, min: number, max: number): number | null {
	if (raw === null || raw === undefined || raw === '') return null;
	const n = Number(raw);
	if (!Number.isFinite(n)) return null;
	return Math.min(max, Math.max(min, Math.round(n)));
}

/** A goal from a number box: a finite number, or null for an empty or unreadable box. */
export function goalOf(raw: string): number | null {
	if (raw.trim() === '') return null;
	const n = Number(raw);
	return Number.isFinite(n) ? n : null;
}

/** What the range goes back to once a since date is cleared: the range it had before, or the board's. */
export const rangeBeforeSince = (before: string | null): string => (before && !before.startsWith('since:') ? before : 'page');

/** A since date that is typed in full. A date box gives a date after each part typed, so "0002-03-01" while its year is
 *  half typed: only a year of 1000 or later is one to keep. */
export const sinceReady = (d: string): boolean => /^\d{4}-\d{2}-\d{2}$/.test(d) && d >= '1000-01-01';

const short = (s: string, n = 60) => (s.length > n ? `${s.slice(0, n - 1)}…` : s);

/** What one log gives, in the card's own words: "Each log gives its best set of Reps." */
export function perLogSaid(perLog: string, o: { source: StatCard['what']['source']; field?: string; measure?: { name: string; formula: string } | null; /** Split by the parts of its time: the Choice they are options of. */ parts?: string | null }): string {
	const f = o.field || 'the field';
	if (o.measure) return `Each log gives ${o.measure.name}, worked out as ${short(o.measure.formula)}.`;
	switch (perLog) {
		case 'done':
			return 'Each time it was done counts 1.';
		case 'rate':
			return 'Done counts 1 and missed 0, so the average is how often it was done.';
		case 'targetMet':
			return 'A log that met its Target counts 1, one that didn’t counts 0.';
		case 'value':
			return o.parts ? `Each log gives the time each part of ${o.parts} had, and what no part had as “Not split”.` : `Each log gives the number logged for ${f}.`;
		case 'sum':
			return `Each log gives its sets of ${f} added up.`;
		case 'best':
			return `Each log gives its best set of ${f}.`;
		case 'avg':
			return `Each log gives the average of its sets of ${f}.`;
		case 'sets':
			return 'Each log gives how many sets it has.';
		case 'ticked':
			return `A log with ${f} ticked counts 1, one without counts 0.`;
		case 'option':
			return 'Each log counts once for each option it picked.';
		case 'score':
			return 'Each log gives the number of the option it picked.';
		case 'present':
			return `A log counts when ${f} is filled in.`;
		case 'pctTarget':
			return 'Each log gives how much of its target it did, in %.';
		case 'count':
			return o.source === 'cravings' ? 'Each craving resisted counts 1.' : 'Each slip counts 1.';
		case 'saved':
			return 'Each clean day adds what it would have cost.';
		default:
			return 'Each log gives one number.';
	}
}

const WHO: Record<StatCard['bucket'], string> = {
	day: 'Each day',
	week: 'Each week',
	month: 'Each month',
	quarter: 'Each quarter',
	year: 'Each year',
	session: 'Each session',
	auto: '',
	all: 'The whole range'
};

/** How the logs combine, in the card's own words: "Each week’s numbers are added up." */
export function overSaid(c: Pick<StatCard, 'overTime' | 'bucket'> & { look: Pick<StatCard['look'], 'chart'> }): string {
	const ch = c.look.chart;
	const bucketed = ch === 'bars' || ch === 'line' || ch === 'goal';
	const who = ch === 'calendar' ? 'Each day' : !bucketed ? 'The range' : WHO[c.bucket] || (ch === 'bars' ? 'Each bar' : ch === 'line' ? 'Each point' : 'Each period');
	switch (c.overTime) {
		case 'sum':
			return `${who}’s numbers are added up.`;
		case 'avg':
			return `${who}’s numbers are averaged.`;
		case 'median':
			return `${who} shows the middle one of its numbers.`;
		case 'min':
			return `${who} shows its lowest number.`;
		case 'max':
			return `${who} shows its highest number.`;
		case 'last':
			return `${who} shows its latest number.`;
		case 'count':
			return `${who} shows how many logs it has.`;
		case 'days':
			return `${who} shows how many days had a log.`;
	}
}
