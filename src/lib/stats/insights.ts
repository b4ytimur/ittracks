// Insights: questions a person can ask of their logs, answered with the same statistics the assistant uses
// (src/lib/server/core/statistics.ts and analysis.ts), in plain sentences. What can be asked about (a habit done or
// missed, a field, slips), what the address says was asked, and the words for each answer: what it found, how sure it
// can be, what it is based on and what to keep in mind. Nothing here reads the database; the page's load does.
import { dayFormat } from '#lib/day-format.ts';
import { daysBetween } from '../engine/dates';
import { num, shortDay, value } from './format';
import type { ValueKind } from './engine';

// ---------- what can be asked about ----------

export const QUESTIONS = {
	trend: 'Is it going up or down?',
	days: 'Which days of the week stand out?',
	change: 'Before and after a date',
	link: 'Does it go with something else?'
} as const;
export type Question = keyof typeof QUESTIONS;

/** The ranges an answer can look back over, in days. */
export const SPANS = { 30: 'Last 30 days', 90: 'Last 90 days', 180: 'Last 6 months', 365: 'Last year' } as const;
export type Span = 30 | 90 | 180 | 365;

/** What a measure asks the statistics for: the analysis tools' measure (source, measure, combine, habits, fields). */
export interface InsightSpec {
	source: 'outcomes' | 'field' | 'slips';
	measure: string;
	combine: 'avg' | 'sum' | 'max';
	habits?: string[];
	fields?: string[];
	/** Of a time field: only the time one part had, by its option's name (engine.ts timeByPart). */
	part?: string;
}

/** One thing to ask about, with the words the answers use for it. */
export interface InsightMeasure {
	key: string;
	/** Its name in the list. */
	label: string;
	group: 'habits' | 'breaking' | 'fields' | 'archived';
	spec: InsightSpec;
	/** In a sentence: "the share of days Read is done", "Pages in Book". */
	subject: string;
	/** After "On days": "Read is done", "with more Pages in Book". */
	when: string;
	/** What came out on those days: "Read was done more often", "Pages in Book came out lower". */
	went: (up: boolean) => string;
	/** The habit it is about, for a habit's own tab. */
	habitId: string | null;
	/** The Task its field belongs to. */
	taskId: string | null;
}

export interface InsightInput {
	/** counts: its days are done or missed (not a tracker). */
	habits: { id: string; name: string; direction: 'build' | 'break'; archived: boolean; counts: boolean }[];
	tasks: { id: string; name: string; archived: boolean; logged: number }[];
	metrics: { id: string; taskId: string; name: string; type: string; repeats: boolean; scored?: boolean; /** A time field: the parts its time went to, as the options of its Choice are named now. */ parts?: { id: string; name: string }[] }[];
}

const NUMERIC = ['number', 'count', 'duration'];

/** Everything there is to ask about, in groups: habits done or missed, breaking habits' slips, the fields you log, then
 *  what is archived (its history is still there to ask about). Fields of a Task never logged are left out. */
export function insightMeasures(d: InsightInput): InsightMeasure[] {
	const out: InsightMeasure[] = [];
	const build = d.habits.filter((h) => h.direction === 'build' && h.counts);
	if (build.filter((h) => !h.archived).length > 1)
		out.push({
			key: 'all',
			label: 'Every habit, done or missed',
			group: 'habits',
			spec: { source: 'outcomes', measure: 'rate', combine: 'avg' },
			subject: 'the share of planned days done',
			when: 'more of your habits are done',
			went: (up) => `${up ? 'more' : 'fewer'} of your habits were done`,
			habitId: null,
			taskId: null
		});
	for (const h of build)
		out.push({
			key: `h:${h.id}`,
			label: h.archived ? `${h.name} (archived)` : h.name,
			group: h.archived ? 'archived' : 'habits',
			spec: { source: 'outcomes', measure: 'rate', combine: 'avg', habits: [h.id] },
			subject: `the share of days ${h.name} is done`,
			when: `${h.name} is done`,
			went: (up) => `${h.name} was done ${up ? 'more' : 'less'} often`,
			habitId: h.id,
			taskId: null
		});
	for (const h of d.habits.filter((x) => x.direction === 'break'))
		out.push({
			key: `s:${h.id}`,
			label: `${h.name}: slips${h.archived ? ' (archived)' : ''}`,
			group: h.archived ? 'archived' : 'breaking',
			spec: { source: 'slips', measure: 'count', combine: 'sum', habits: [h.id] },
			subject: `slips for ${h.name}`,
			when: `with more slips for ${h.name}`,
			went: (up) => `slips for ${h.name} came out ${up ? 'higher' : 'lower'}`,
			habitId: h.id,
			taskId: null
		});
	const tasks = new Map(d.tasks.map((t) => [t.id, t]));
	for (const m of d.metrics) {
		const t = tasks.get(m.taskId);
		if (!t || !t.logged) continue;
		const scored = m.type === 'choice' && !!m.scored;
		if (!NUMERIC.includes(m.type) && !scored) continue;
		// A number logged per set reads its best set (a weight); counts and times per set add up (reps, minutes).
		const best = m.repeats && m.type === 'number';
		const spec: InsightSpec = {
			source: 'field',
			fields: [m.id],
			measure: scored ? 'score' : best ? 'best' : m.repeats ? 'sum' : 'value',
			combine: scored || m.type === 'number' ? (best ? 'max' : 'avg') : 'sum'
		};
		const same = m.name.trim().toLowerCase() === t.name.trim().toLowerCase();
		const noun = best ? `the best ${m.name} set in ${t.name}` : same ? m.name : `${m.name} in ${t.name}`;
		out.push({
			key: `f:${m.id}`,
			label: `${same ? m.name : `${m.name} · ${t.name}`}${best ? ' (best set)' : ''}${t.archived ? ' (archived)' : ''}`,
			group: t.archived ? 'archived' : 'fields',
			spec,
			subject: noun,
			when: `with more ${noun}`,
			went: (up) => `${noun} came out ${up ? 'higher' : 'lower'}`,
			habitId: null,
			taskId: t.id
		});
		for (const p of m.parts ?? []) {
			const its = `${m.name} of ${p.name} in ${t.name}`;
			out.push({
				key: `p:${m.id}:${p.id}`,
				label: `${same ? m.name : `${m.name} · ${t.name}`} · ${p.name}${t.archived ? ' (archived)' : ''}`,
				group: t.archived ? 'archived' : 'fields',
				spec: { ...spec, part: p.name },
				subject: its,
				when: `with more ${its}`,
				went: (up) => `${its} came out ${up ? 'higher' : 'lower'}`,
				habitId: null,
				taskId: t.id
			});
		}
	}
	const order = ['habits', 'breaking', 'fields', 'archived'];
	return out.map((m, i) => ({ m, i })).sort((x, y) => order.indexOf(x.m.group) - order.indexOf(y.m.group) || x.i - y.i).map((x) => x.m);
}

export const GROUP_LABEL: Record<InsightMeasure['group'], string> = { habits: 'Habits, done or missed', breaking: 'Breaking habits', fields: 'What you log', archived: 'Archived' };

// ---------- what was asked ----------

export interface Ask {
	q: Question;
	a: string;
	/** The second thing, for Does it go with something else. */
	b: string;
	days: Span;
	/** The first day after the change, for Before and after. */
	at: string;
	by: 'weekday' | 'weekend';
	/** The second thing a day later. */
	lag: 0 | 1;
}

const ISO = /^\d{4}-\d{2}-\d{2}$/;

/** What the address asks, every part checked and filled in: an unknown question asks for the trend, an unknown measure
 *  takes the one preferred (a habit's own), then the first; the second is never the first, and starts as the one `pair`
 *  offers for it. A date after today is none. */
export function readAsk(p: URLSearchParams, keys: string[], today: string, prefer?: string | null, pair?: (a: string) => string | null): Ask {
	const q = (p.get('q') ?? '') in QUESTIONS ? (p.get('q') as Question) : 'trend';
	const a = keys.find((k) => k === p.get('a')) ?? keys.find((k) => k === prefer) ?? keys[0] ?? '';
	const b = keys.find((k) => k === p.get('b') && k !== a) ?? keys.find((k) => k === pair?.(a) && k !== a) ?? keys.find((k) => k !== a) ?? '';
	const span = Number(p.get('days'));
	const days = (Object.keys(SPANS).map(Number).includes(span) ? span : 90) as Span;
	const at = p.get('at') ?? '';
	const okAt = ISO.test(at) && !Number.isNaN(Date.parse(at)) && at <= today ? at : '';
	return { q, a, b, days, at: okAt, by: p.get('by') === 'weekend' ? 'weekend' : 'weekday', lag: p.get('lag') === '1' ? 1 : 0 };
}

/** The bucket a trend reads in: days for a few months, weeks beyond, so a long range isn't hundreds of single days. */
export const trendBucket = (days: Span): 'day' | 'week' => (days > 90 ? 'week' : 'day');

// ---------- the words of an answer ----------

export interface Answer {
	/** What it found, in a sentence or two. */
	said: string;
	/** How sure it can be. */
	sure: string;
	/** What it is based on: how many, from when to when. */
	base: string;
	/** What to keep in mind. */
	mind: string[];
	/** The server's own reading, with its tests, for anyone who wants them. */
	numbers: string;
	methods: string[];
	/** Too little to answer from: said says what would help. */
	empty?: boolean;
}

/** The unit a measure's numbers are in. */
export interface Unit {
	unit: string;
	kind: ValueKind;
}

const cap = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
/** A level: "45 min", "80%", "12 pages". */
const amount = (v: number | null | undefined, u: Unit) => value(v, u.unit, u.kind);
/** A difference: "+12 min", "−4 points", or without its sign where the words say which way. A share moves in points,
 *  not in percent of itself. */
function change(v: number | null | undefined, u: Unit, signed = true): string {
	if (v === null || v === undefined || !Number.isFinite(v)) return '–';
	const sign = !signed ? '' : v > 0 ? '+' : v < 0 ? '−' : '';
	const a = Math.abs(v);
	const text = u.kind === 'percent' ? `${num(a)} ${a === 1 ? 'point' : 'points'}` : amount(a, u);
	// "under 1 s" takes no sign: the words around it say which way.
	return `${text.startsWith('under') ? '' : sign}${text}`;
}
/** "a day" after a level, but not after a share: 80% is already of the days. */
const per = (u: Unit, bucket: string) => (u.kind === 'percent' ? '' : ` a ${bucket}`);
/** "Sep 9 to Dec 7", with the years once the two are in different ones. */
const yearDay = dayFormat({ day: 'numeric', month: 'short', year: 'numeric' });
const span = (from: string, to: string) => (from.slice(0, 4) === to.slice(0, 4) ? `${shortDay(from)} to ${shortDay(to)}` : `${yearDay(from)} to ${yearDay(to)}`);
/** The days an answer rests on, from its first value to its last, or the range when it has none. */
const dataSpan = (r: { from: string; to: string; dataFrom?: string | null; dataTo?: string | null }) => span(r.dataFrom ?? r.from, r.dataTo ?? r.to);
/**
 * What one value is: a day (or week) with a log, or for slips every day the habit was tracked, a clean one counting
 * as 0. A skipped or missed day has no log, so it isn't a value.
 */
const counted = (m: Pick<InsightMeasure, 'spec'>, bucket = 'day') =>
	m.spec.source === 'slips'
		? { one: `${bucket} tracked`, many: `${bucket}s tracked`, have: 'were tracked' }
		: { one: `${bucket} with a log`, many: `${bucket}s with a log`, have: 'have a log' };

/** How likely chance alone gives a result this clear. */
export function chanceWords(p: number | null | undefined): string {
	if (p === null || p === undefined) return 'There is too little to say how sure this is.';
	if (p < 0.01) return 'Very unlikely to be chance.';
	if (p < 0.05) return 'Unlikely to be chance.';
	if (p < 0.2) return 'Could be chance: a few more weeks of logs would tell.';
	return 'Could easily be chance.';
}

/** The few cautions every answer may need, in plain words. */
function cautions(n: number, one: string, many = `${one}s`): string[] {
	if (n < 10) return [`Only ${plural(n, one, many)} to go on: too few to say much yet.`];
	if (n < 30) return [`${cap(plural(n, one, many))} is a small sample, so this can change with a few more.`];
	return [];
}

export interface TrendResult {
	n: number;
	bucket: string;
	from: string;
	to: string;
	dataFrom?: string | null;
	dataTo?: string | null;
	leastSquares: { slope: number | null; p: number | null } | null;
	mannKendall: { p: number | null } | null;
	changePoint: { from: string; before: { mean: number | null }; after: { mean: number | null }; p: number | null } | null;
	residualLag1: number | null;
	reading: string;
	methods: string[];
}

/** Is it going up or down: the slope per day or week, called clear only when both trend tests agree (as the reading does). */
export function trendWords(m: Pick<InsightMeasure, 'subject' | 'spec'>, r: TrendResult, u: Unit, days: Span): Answer {
	const over = `over the ${SPANS[days].toLowerCase()}`;
	const w = counted(m, r.bucket);
	const base = `Based on ${plural(r.n, w.one, w.many)}, ${dataSpan(r)}.`;
	const out = { numbers: r.reading, methods: r.methods, base };
	if (!r.leastSquares || !r.mannKendall || r.leastSquares.slope === null)
		return { ...out, said: `Not enough ${w.many} to tell (${r.n}). Pick a longer range, or ask again after logging a while longer.`, sure: chanceWords(null), mind: [], empty: true };
	const slope = r.leastSquares.slope;
	const p = Math.max(r.leastSquares.p ?? 1, r.mannKendall.p ?? 1);
	const clear = p < 0.05 && slope !== 0;
	const by = `${change(slope, u)} a ${r.bucket}`;
	let said = clear ? `${cap(m.subject)} went ${slope > 0 ? 'up' : 'down'} ${over}, by about ${change(slope, u, false)} a ${r.bucket}.` : `${cap(m.subject)} stayed about level ${over}: no clear rise or fall.`;
	const cp = r.changePoint;
	if (cp && (cp.p ?? 1) < 0.05 && cp.before.mean !== null && cp.after.mean !== null)
		said += ` The clearest shift came around ${shortDay(cp.from)}: about ${amount(cp.before.mean, u)}${per(u, r.bucket)} before, ${amount(cp.after.mean, u)} after.`;
	const chance = chanceWords(p);
	const sure = clear ? chance : !slope ? 'Nothing moved in this range.' : `The slight lean ${slope > 0 ? 'up' : 'down'} (${by}) ${chance.charAt(0).toLowerCase()}${chance.slice(1)}`;
	// The gaps are counted from the first log on, not from the start of a range that began before it (a habit started Nov 16).
	const start = r.dataFrom && r.dataFrom > r.from ? r.dataFrom : r.from;
	const of = r.bucket === 'week' ? Math.ceil((daysBetween(start, r.to) + 1) / 7) : daysBetween(start, r.to) + 1;
	const mind = [
		...cautions(r.n, w.one, w.many),
		...(of > 0 && r.n / of < 0.6 ? [`Only ${r.n} of the ${of} ${r.bucket}s in this range ${w.have}; what happened in the gaps isn’t counted.`] : []),
		...((r.residualLag1 ?? 0) > 0.3 ? [`One ${r.bucket} follows on from the last, so this looks a little surer than it is.${r.bucket === 'day' ? ' A range of 6 months or a year reads per week, which helps.' : ''}`] : []),
		'A trend says what happened, not what comes next.'
	];
	return { ...out, said, sure, mind };
}

export interface GroupsResult {
	n: number;
	by: string;
	from: string;
	to: string;
	dataFrom?: string | null;
	dataTo?: string | null;
	groups: { label: string; n: number; mean: number | null; vsRest: { pHolm: number | null } }[];
	kruskalWallis: { p: number | null } | null;
	reading: string;
	methods: string[];
}

const DAY_NAME: Record<string, string> = { Mon: 'Mondays', Tue: 'Tuesdays', Wed: 'Wednesdays', Thu: 'Thursdays', Fri: 'Fridays', Sat: 'Saturdays', Sun: 'Sundays', Weekday: 'weekdays', Weekend: 'the weekend' };
const dayName = (l: string) => DAY_NAME[l] ?? l;

/** Which days of the week stand out: the highest and the lowest, and whether the days differ by more than chance. */
export function daysWords(m: Pick<InsightMeasure, 'subject' | 'spec'>, r: GroupsResult, u: Unit): Answer {
	const w = counted(m);
	const base = `Based on ${plural(r.n, w.one, w.many)}, ${dataSpan(r)}.`;
	const out = { numbers: r.reading, methods: r.methods, base };
	const ranked = r.groups.filter((g) => g.mean !== null).sort((x, y) => (y.mean ?? 0) - (x.mean ?? 0));
	if (ranked.length < 2) return { ...out, said: `Not enough ${w.many} to compare (${r.n}). Pick a longer range, or ask again after logging a while longer.`, sure: chanceWords(null), mind: [], empty: true };
	const hi = ranked[0];
	const lo = ranked.at(-1)!;
	const said =
		hi.mean === lo.mean
			? `For ${m.subject}, every day of the week comes out about the same (${amount(hi.mean, u)}).`
			: r.by === 'weekend'
				? `For ${m.subject}, ${dayName(hi.label)} ${hi.label === 'Weekend' ? 'comes' : 'come'} out higher (about ${amount(hi.mean, u)}) than ${dayName(lo.label)} (about ${amount(lo.mean, u)}).`
				: `For ${m.subject}, ${dayName(hi.label)} come out highest (about ${amount(hi.mean, u)}) and ${dayName(lo.label)} lowest (about ${amount(lo.mean, u)}).`;
	const p = r.kruskalWallis?.p ?? null;
	// Two groups (weekdays and the weekend) each against the rest is the one test the line before already gives, so
	// only a day of the week is named as standing out.
	const stand = r.by === 'weekend' ? [] : r.groups.filter((g) => (g.vsRest.pHolm ?? 1) < 0.05).map((g) => dayName(g.label));
	const sure =
		hi.mean === lo.mean
			? 'With every day the same, there is nothing to tell apart.'
			: p === null
				? chanceWords(null)
				: `${p < 0.05 ? 'The days differ by more than chance would usually give.' : 'The difference between the days could easily be chance.'}${stand.length ? ` ${cap(stand.join(' and '))} stand${stand.length === 1 && !stand[0].endsWith('s') ? 's' : ''} out from the rest.` : ''}`;
	const fewest = Math.min(...r.groups.map((g) => g.n));
	const mind = [...cautions(r.n, w.one, w.many), ...(fewest < 5 ? [`Some days of the week have fewer than 5 logs, so their numbers are rough.`] : [])];
	return { ...out, said, sure, mind };
}

export interface CompareResult {
	bucket: string;
	before: { from: string; to: string; n: number };
	after: { from: string; to: string; n: number };
	result: {
		a: { mean: number | null };
		b: { mean: number | null };
		meanDifference: number | null;
		welch: { p: number | null } | null;
		mannWhitney: { p: number | null } | null;
		size: string | null;
		proportions: { a: number; b: number; difference: number; fisherP: number | null; size: string | null } | null;
	};
	reading: string;
	methods: string[];
}

const SIZE: Record<string, string> = { negligible: 'A very small difference', small: 'A small difference', medium: 'A medium difference', large: 'A large difference' };

/** Before and after a date: the two sides' levels, the difference, how big it is and whether chance could give it. */
export function changeWords(m: Pick<InsightMeasure, 'subject'>, r: CompareResult, u: Unit, at: string): Answer {
	const base = `Compares ${plural(r.after.n, r.bucket)} from ${span(r.after.from, r.after.to)} with ${plural(r.before.n, r.bucket)} from ${span(r.before.from, r.before.to)}.`;
	const out = { numbers: r.reading, methods: r.methods, base };
	const mind = ['Before and after isn’t an experiment: anything else that changed around then could explain a difference.'];
	if (!r.before.n || !r.after.n)
		return {
			...out,
			said: r.before.n ? `There is nothing logged from ${shortDay(at)} on to compare with. Pick an earlier date.` : `There is nothing logged before ${shortDay(at)} to compare with. Pick a later date.`,
			sure: chanceWords(null),
			mind,
			empty: true
		};
	const c = r.result;
	const day = shortDay(at);
	let said: string;
	let p: number | null;
	let size: string | null;
	let same: boolean;
	if (c.proportions) {
		const pr = c.proportions;
		const diff = pr.difference * 100;
		said = `From ${day}, ${m.subject} came to ${num(pr.b * 100)}%, against ${num(pr.a * 100)}% before: ${diff ? `${num(Math.abs(diff))} ${Math.abs(diff) === 1 ? 'point' : 'points'} ${diff > 0 ? 'higher' : 'lower'}` : 'the same'}.`;
		p = pr.fisherP;
		size = pr.size;
		same = !diff;
	} else {
		const d = c.meanDifference ?? 0;
		said = `From ${day}, ${m.subject} came to about ${amount(c.b.mean, u)}${per(u, r.bucket)}, against ${amount(c.a.mean, u)} before: ${d ? change(d, u) : 'the same'}.`;
		p = c.welch && c.mannWhitney ? Math.max(c.welch.p ?? 1, c.mannWhitney.p ?? 1) : (c.welch?.p ?? c.mannWhitney?.p ?? null);
		size = c.size;
		same = !d;
	}
	const chance = chanceWords(p);
	const sure = same ? 'No difference at all.' : size && SIZE[size] ? `${SIZE[size]}. ${chance}` : chance;
	return { ...out, said, sure, mind: [...cautions(r.before.n + r.after.n, r.bucket), ...(Math.min(r.before.n, r.after.n) < 5 ? ['One side has fewer than 5 to go on, so it is rough.'] : []), ...mind] };
}

export interface LinkResult {
	from: string;
	to: string;
	dataFrom?: string | null;
	dataTo?: string | null;
	bucket: string;
	lag: number;
	result: { n: number; pearson: number | null; p: number | null; strength: string; direction: 'up' | 'down' | 'none' };
	reading: string;
	/** The paired values, to tell when a yes/no side went the rarer way on only a few days. */
	pairs?: { a: number; b: number }[];
}

/** A yes/no side (done 1, missed 0) that went the rarer way on fewer than 5 of the paired days: how many it did. */
function fewTheOtherWay(xs: number[]): number | null {
	if (!xs.length || xs.some((x) => x !== 0 && x !== 1)) return null;
	const ones = xs.filter((x) => x === 1).length;
	const rare = Math.min(ones, xs.length - ones);
	return rare < 5 ? rare : null;
}

/** Does it go with something else: on days with more of the first, does the second come out higher or lower. */
export function linkWords(a: Pick<InsightMeasure, 'subject' | 'when'>, b: Pick<InsightMeasure, 'subject' | 'went'>, r: LinkResult): Answer {
	const c = r.result;
	const later = r.lag ? ` the ${r.bucket} after` : '';
	const both = { one: `${r.bucket} with a number for both`, many: `${r.bucket}s with a number for both` };
	const base = `Based on ${plural(c.n, both.one, both.many)}, ${dataSpan(r)}.`;
	const out = { numbers: r.reading, methods: ['Pearson correlation with a 95% CI (Fisher’s z) and its p-value', 'Spearman rank correlation', 'least-squares line'], base };
	const mind = ['A link alone doesn’t show that one causes the other: something else can move both.'];
	if (c.pearson === null)
		return {
			...out,
			said:
				c.n < 3
					? `Not enough ${both.many} to compare (${c.n}). Pick a longer range, or log both a while longer.`
					: `One of the two is the same every ${r.bucket} in this range, so nothing moves with it. Pick something that changes from ${r.bucket} to ${r.bucket}.`,
			sure: chanceWords(null),
			mind,
			empty: true
		};
	const said =
		c.direction === 'none' || c.strength === 'none'
			? `No clear link between ${a.subject} and ${b.subject}${later}.`
			: `On ${r.bucket}s ${a.when}, ${b.went(c.direction === 'up')}${later}: a ${c.strength} link.`;
	const rare = (side: Pick<InsightMeasure, 'subject'>, xs: number[]) => {
		const k = fewTheOtherWay(xs);
		return k === null ? [] : [`${cap(side.subject)}: only ${k} of the ${c.n} ${r.bucket}s went the other way, so the link rests on very few.`];
	};
	const few = r.pairs ? [...rare(a, r.pairs.map((x) => x.a)), ...rare(b, r.pairs.map((x) => x.b))] : [];
	return { ...out, said, sure: chanceWords(c.p), mind: [...cautions(c.n, both.one, both.many), ...few, ...mind] };
}

/** The second thing a first one is compared with when none is picked: something of another kind (a field for a habit,
 *  a habit for a field), not Every habit, which holds the first already. */
export function pairFor(measures: Pick<InsightMeasure, 'key' | 'group'>[], a: string): string | null {
	const first = measures.find((m) => m.key === a);
	const other = measures.filter((m) => m.key !== a && m.key !== 'all' && m.group !== 'archived');
	return (other.find((m) => m.group !== first?.group) ?? other[0])?.key ?? null;
}
