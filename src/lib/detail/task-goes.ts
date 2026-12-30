// How a Task goes, at a glance, on its page on a phone (TaskGoes.svelte): one or two figures, and a small picture of its
// last times. It is read from the Task's own charts (its history), so it never says a number that they don't.
import type { CardResult } from '#lib/stats/engine.ts';
import { value } from '#lib/stats/format.ts';
import type { StatCard } from '#lib/stats/model.ts';
import type { Figure } from './chain-days.ts';

interface Item {
	card: StatCard;
	result: CardResult | null;
}
export interface Picture {
	/** What it draws ("estimated 1RM"). */
	name: string;
	/** A line for a value each time, bars for what adds up over a week. */
	kind: 'line' | 'bars';
	points: { label: string; value: number }[];
	/** The same in words. */
	says: string;
}
export interface TaskGoes {
	figures: Figure[];
	picture: Picture | null;
}

/** So many of the last points: more don't read at this size. */
const MOST = 10;
/** A figure longer than this is a sentence, not a figure. */
const LONGEST = 9;

const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const and = (xs: string[]) => (xs.length < 2 ? (xs[0] ?? '') : `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}`);

/** A chart's name on the Task's own page, where the Task's name goes without saying: "Estimated 1RM". */
export const chartName = (title: string, task: string) => upper(title.startsWith(`${task}: `) ? title.slice(task.length + 2) : title);

/**
 * The last time as a figure and the rest of it: "70 kg × 8, 8, 8" is 70 kg, "last time, 8, 8 and 8". A first set too long
 * for a figure gives its weight: "62.5 kg × 8, 60 kg × 6" is 62.5 kg, "last time, 8, then 60 kg × 6".
 */
export function lastFigure(text: string): Figure | null {
	const [first = '', ...rest] = text.split(', ');
	const fits = (s: string) => !!s && s.length <= LONGEST;
	const at = first.indexOf(' × ');
	const [weight, count] = at > 0 ? [first.slice(0, at), first.slice(at + 3)] : ['', ''];
	const then = rest.length ? `, then ${and(rest)}` : '';
	if (fits(weight) && !rest.some((x) => x.includes(' × '))) return { value: weight, name: `last time, ${and([count, ...rest])}` };
	if (fits(first)) return { value: first, name: `last time${then}` };
	return fits(weight) ? { value: weight, name: `last time, ${count}${then}` } : null;
}

export function taskGoes(items: Item[], task: string): TaskGoes | null {
	const drawn = items.filter((i) => i.result && !i.result.empty);
	const of = (chart: string) => drawn.filter((i) => i.card.look.chart === chart).map((i) => ({ name: lower(chartName(i.card.title, task)), r: i.result! }));
	const top = of('line')[0];
	const chart = top ?? of('bars')[0];

	const points = (chart?.r.buckets ?? []).flatMap((b, i) => {
		const v = chart!.r.series[0]?.values[i];
		return typeof v === 'number' ? [{ label: b.label, value: v }] : [];
	});
	// Weeks before the first log say nothing.
	const from = top ? 0 : Math.max(points.findIndex((p) => p.value), 0);
	const last = points.slice(from).slice(-MOST);
	const say = (p: { label: string; value: number }) => `${value(p.value, chart!.r.unit, chart!.r.kind)} on ${p.label}`;
	const picture: Picture | null =
		last.length < 2 ? null : { name: chart!.name, kind: top ? 'line' : 'bars', points: last, says: `${upper(chart!.name)}: ${top ? '' : 'week by week, '}from ${say(last[0])} to ${say(last.at(-1)!)}` };

	const figures: Figure[] = [];
	const session = of('sessions')[0]?.r.sessions?.[0];
	const level = top && points.at(-1);
	// What a figure can't hold says what its chart does, by the chart's name: an estimate is not what was done.
	const lastTime = session && (lastFigure(session.counted ?? session.text) ?? (level && { value: value(level.value, top.r.unit, top.r.kind), name: `latest ${top.name}` }));
	if (lastTime) figures.push(lastTime);
	if (top) {
		const best = of('records')[0]?.r.records?.find((r) => r.label.toLowerCase() === `best ${top.name}`.toLowerCase());
		if (best) figures.push({ value: value(best.value, best.unit, best.kind), name: `best ${top.name}` });
		else if (points.length && session) figures.push({ value: value(Math.max(...points.map((p) => p.value)), top.r.unit, top.r.kind), name: 'highest in 90 days' });
	}
	for (const t of of('tile')) if (t.r.total !== null) figures.push({ value: value(t.r.total, t.r.unit, t.r.kind), name: t.name });
	return figures.length || picture ? { figures: figures.slice(0, 2), picture } : null;
}
