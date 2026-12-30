// The stats engine: turns one card definition and everything an account logged into the
// numbers a chart draws. Pure functions only, so every number is testable and the same code
// runs for the Stats page, a habit's Stats tab, a Task's history and Today's headline numbers.
import { addDays, daysBetween, toDays, fromDays, weekStart, weekday, type ISODate } from '../engine/dates';
import { areaOn, valuesEver, type EarlierArea } from '../engine/dated';
import { bestStreak, daysSinceSlip, longestRun, streak, type Level, type Mark, type StreakRule } from '../engine/streak';
import { chainCells } from '../engine/chain';
import { dayParts } from '../engine/day';
import { withinOn, withinStreak, periodWithin, type Limit } from '../engine/limit';
import { counts, type Scoring } from '../engine/scoring';
import { canRead, compile, countsSets, evaluate, FormulaError, type Lookup } from './formula';
import { excerpt } from '../markdown';
import { inReadingOrder, joinRow } from '../rowtext';
import { addsIn, kindOf, setsIn, setTexts } from '../set-kind';
import { withFailed } from '../to-failure';
import { groupTable, readGroupings, type GroupTable } from '../groupings';
import { effectiveUnit, STARTER, TIME_BASE, withShownUnits, type UnitTable } from '../units';
import { parentPath, parsePath, withoutRounds } from '../engine/parts';
import { meets } from '../engine/progress';
import { partsOf as heldParts, partsSaid, splitOf } from '../parts';
import { parentOn, type EarlierParent } from '../engine/tree';
import { optionName, scoresOn, type ChoiceOption, type EarlierScores, type Scores } from '../options';
import {
	ADDS_UP,
	SHARE_MEASURES,
	measureOf,
	perLogOf,
	type BoardFilter,
	type Bucket,
	type CustomMeasure,
	type OverTime,
	type StatCard,
	type StatsSettings
} from './model';

// ---------- what the engine reads ----------

export type Values = Record<string, unknown>;

export interface DsHabit {
	id: string;
	name: string;
	direction: 'build' | 'break';
	/** A tracker's logs are records, never done or missed: outcome and streak cards leave it out (engine/scoring.ts). */
	scoring?: Scoring;
	areaId: string | null;
	/** Its Areas before a change: a day counts in the Area it had then (engine/dated.ts). */
	earlierAreas?: EarlierArea[] | null;
	/** The habit it sits in, and the ones it sat in before (engine/tree.ts): a group picked reads what its habits log. */
	parentId?: string | null;
	earlierParents?: EarlierParent[] | null;
	startDate: ISODate;
	archived: boolean;
	identities: string[];
	cost: { amount: number; unit: string; perDay: number | null } | null;
	streakRule: StreakRule;
	minimumCounts: boolean;
	/** Reduce mode: slips are allowed up to a daily or weekly limit. */
	limit: Limit | null;
	/** A group: its days are worked out from the habits inside it, so they'd count twice in a total. */
	group?: boolean;
}
export interface DsTask {
	id: string;
	name: string;
	areaId: string | null;
	parentTaskId: string | null;
	archived: boolean;
	/** level: the id of a level of the tag's grouping */
	tags: { name: string; level: number }[];
}
export interface DsMetric {
	id: string;
	taskId: string;
	name: string;
	type: string;
	unit: string | null;
	repeats: boolean;
	/** In a row it is written after a ×. */
	times?: boolean;
	/** Which way is better; more when left out. */
	better?: 'more' | 'less' | null;
	/** Choice fields: the options. Logs store an option's id. */
	choices: ChoiceOption[] | null;
	/** Choice fields: it can pick several, each with a share of the log's time (lib/parts.ts). */
	several?: boolean;
	/** Choice fields: a number per option id, for averages (J5). */
	scores?: Scores | null;
	/** Numbers an edit replaced, with the last day each applied. */
	earlierScores?: EarlierScores[] | null;
}
export interface DsVariant {
	id: string;
	habitId: string;
	name: string;
}
export interface DsSlot {
	id: string;
	variantId: string;
	taskId: string | null;
	sets: number | null;
	targets: Record<string, number> | null;
	minTargets: Record<string, number> | null;
	stretchTargets: Record<string, number> | null;
	/** The lowest level it is part of (engine/levels.ts): one from Stretch is an extra the Target never asks for. */
	fromLevel?: Level | null;
}
export interface DsOcc {
	id: string;
	habitId: string;
	variantId: string | null;
	date: ISODate;
	status: 'due' | 'done' | 'skipped' | 'missed';
	level: Level | null;
	picks: Record<string, string> | null;
	/** HH:MM it was finished, in the user's time zone. */
	time: string | null;
	/** Every Slot the log was planned with, kept when the Variant's Slots changed later. */
	goals?: Record<
		string,
		{ sortOrder?: number; taskId?: string | null; sets: number | null; targets: Record<string, number> | null; minTargets?: Record<string, number> | null; stretchTargets?: Record<string, number> | null; fromLevel?: Level | null }
	> | null;
	/** A group's or routine's day worked out from the habits inside: how many were done, of how many that counted. */
	rollup?: { done: number; total: number } | null;
	/** A miss put on this date only because a weekly or monthly target ended short (engine/unlogged.ts): it says nothing about the weekday. */
	byPeriod?: boolean;
}
export interface DsEntry {
	occurrenceId: string;
	taskId: string;
	values: Values;
	sortOrder: number;
	/** Where it sits in the log (engine/parts.ts); null from before paths. */
	path?: string | null;
}
/** A Task inside a Task (engine/parts.ts). */
export interface DsPart {
	id: string;
	taskId: string;
	childTaskId: string;
	sets: number | null;
	targets: Record<string, number> | null;
	minTargets: Record<string, number> | null;
	stretchTargets: Record<string, number> | null;
	archived: boolean;
}
export interface DsSlip {
	habitId: string;
	date: ISODate;
	count: number;
	time: string | null;
}
export interface DsCraving {
	habitId: string;
	date: ISODate;
	time: string | null;
}
export interface Dataset {
	today: ISODate;
	/** When the account's day starts; midnight when left out. */
	dayStart?: string;
	/** The unit Weight is shown in. */
	/** The account's measures, for the cards it gets by itself; the starting ones when left out. */
	measures?: CustomMeasure[];
	/** The account's groupings; its tags with the weights set in Stats when left out. */
	groups?: GroupTable;
	/** The account's units; the starting ones when left out. */
	units?: UnitTable;
	ranges: { name: string; start: string; end: string }[];
	areas: { id: string; name: string }[];
	habits: DsHabit[];
	tasks: DsTask[];
	metrics: DsMetric[];
	variants: DsVariant[];
	slots: DsSlot[];
	occurrences: DsOcc[];
	entries: DsEntry[];
	slips: DsSlip[];
	cravings: DsCraving[];
	/** Tasks inside Tasks. */
	parts?: DsPart[];
	/** Identities only habits left out of this have: no filter offers them. */
	identitiesLeftOut?: ReadonlySet<string>;
}

/**
 * One Task in one place of one log: its sets, its once-per-log values, and how many of the
 * parts inside it have anything logged. A Task inside another gets its own Log too (a private
 * step only counts in its parent), with its part as its `slot`, so its targets are judged.
 */
export interface Log {
	occ: DsOcc;
	habit: DsHabit;
	task: DsTask;
	sets: Values[];
	/** Once-per-log values; for a Task in a Circuit that repeats, the last round's (see `rounds`). */
	single: Values;
	/** Each round's once-per-log values, in order, for a Task inside a Circuit that repeats; else empty. */
	rounds: Values[];
	subsTotal: number;
	subsDone: number;
	slot: DsSlot | null;
}

export interface Prepared {
	ds: Dataset;
	habits: Map<string, DsHabit>;
	tasks: Map<string, DsTask>;
	metrics: Map<string, DsMetric>;
	metricsByTask: Map<string, DsMetric[]>;
	variants: Map<string, DsVariant>;
	slotsByVariant: Map<string, DsSlot[]>;
	/** The Slots a log was planned with: kept with it when its Variant's Slots changed later, else its Variant's now. */
	slotsOf: (o: DsOcc) => DsSlot[];
	occsByHabit: Map<string, DsOcc[]>;
	logs: Log[];
	logsByTask: Map<string, Log[]>;
	logsByOcc: Map<string, Log[]>;
	/** The parts inside each Task (archived ones left out). */
	partsOf: Map<string, DsPart[]>;
	/** First date anything was logged. */
	earliest: ISODate;
}

const group = <T, K>(xs: T[], key: (x: T) => K) => {
	const m = new Map<K, T[]>();
	for (const x of xs) {
		const k = key(x);
		const list = m.get(k);
		if (list) list.push(x);
		else m.set(k, [x]);
	}
	return m;
};

/** A log's once-per-log values as rows: one per round for a Task in a Circuit that repeats, else the one. */
export const singleRows = (l: Pick<Log, 'single' | 'rounds'>): Values[] => (l.rounds.length ? l.rounds : [l.single]);

export function num(v: unknown): number | null {
	if (typeof v === 'number') return Number.isFinite(v) ? v : null;
	if (typeof v === 'string' && v.trim() !== '' && Number.isFinite(Number(v))) return Number(v);
	return null;
}

const filled = (v: unknown) => v !== null && v !== undefined && v !== '' && v !== false;

export function prepare(ds: Dataset): Prepared {
	const habits = new Map(ds.habits.map((h) => [h.id, h]));
	const tasks = new Map(ds.tasks.map((t) => [t.id, t]));
	const metrics = new Map(ds.metrics.map((m) => [m.id, m]));
	const metricsByTask = group(ds.metrics, (m) => m.taskId);
	const variants = new Map(ds.variants.map((v) => [v.id, v]));
	const slotsByVariant = group(ds.slots, (s) => s.variantId);
	const occsByHabit = group(
		[...ds.occurrences].sort((a, b) => a.date.localeCompare(b.date)),
		(o) => o.habitId
	);
	const occs = new Map(ds.occurrences.map((o) => [o.id, o]));
	const partsOf = group(
		(ds.parts ?? []).filter((p) => !p.archived),
		(p) => p.taskId
	);
	const partById = new Map((ds.parts ?? []).map((p) => [p.id, p]));
	const planned = new Map<string, DsSlot[]>();
	const slotsOf = (o: DsOcc): DsSlot[] => {
		let out = planned.get(o.id);
		if (out) return out;
		out = o.goals
			? Object.entries(o.goals)
					.map(([id, g], i) => ({ id, g, at: g.sortOrder ?? i }))
					.sort((a, b) => a.at - b.at)
					.map(({ id, g }) => ({
						id,
						variantId: o.variantId ?? '',
						// Older kept targets have no Task: the Slot's own, when it is still there.
						taskId: g.taskId !== undefined ? g.taskId : (slotsByVariant.get(o.variantId ?? '')?.find((s) => s.id === id)?.taskId ?? null),
						sets: g.sets,
						targets: g.targets,
						minTargets: g.minTargets ?? null,
						stretchTargets: g.stretchTargets ?? null,
						fromLevel: g.fromLevel ?? null
					}))
			: o.variantId
				? (slotsByVariant.get(o.variantId) ?? [])
				: [];
		planned.set(o.id, out);
		return out;
	};

	// One Log per place. An Entry with a path says where it sits; rounds of a Circuit share
	// one Log per Task. Before paths, a Variant could use the same Task twice (reading in the
	// morning and at night): Entries came in Slot order, each Slot's sets before its
	// once-per-log values, so once a Log has those values the next entry starts the next Slot's.
	const logsByKey = new Map<string, Log>();
	const nth = new Map<string, number>();
	const sealed = new Set<string>();
	const mkLog = (o: DsOcc, t: DsTask, k: string, slot: DsSlot | null) => {
		let l = logsByKey.get(k);
		if (!l) {
			l = { occ: o, habit: habits.get(o.habitId)!, task: t, sets: [], single: {}, rounds: [], subsTotal: partsOf.get(t.id)?.length ?? 0, subsDone: 0, slot };
			logsByKey.set(k, l);
		}
		return l;
	};
	const logFor = (o: DsOcc, t: DsTask, n: number) => {
		const slots = slotsOf(o).filter((s) => (o.picks?.[s.id] ?? s.taskId) === t.id);
		return mkLog(o, t, `${o.id}|${t.id}|${n}`, slots[n] ?? slots[0] ?? null);
	};
	/** The Task at a place in a log, and what it aims for there: its Slot, or its part as one. */
	const placeOf = (o: DsOcc, path: string): { task: DsTask; slot: DsSlot | null } | null => {
		const segs = parsePath(path);
		const top = slotsOf(o).find((s) => s.id === segs[0].id);
		let taskId = top ? (o.picks?.[top.id] ?? top.taskId) : null;
		let slot: DsSlot | null = top ?? null;
		for (const seg of segs.slice(1)) {
			const p = partById.get(seg.id);
			// A part of another Task: done there before its Slot was swapped, so not this place's.
			if (!p || p.taskId !== taskId) return null;
			taskId = p.childTaskId;
			slot = { id: p.id, variantId: '', taskId: p.childTaskId, sets: p.sets, targets: p.targets, minTargets: p.minTargets, stretchTargets: p.stretchTargets, fromLevel: top?.fromLevel ?? null };
		}
		const task = taskId ? tasks.get(taskId) : undefined;
		return task ? { task, slot } : null;
	};
	const partsDone = new Map<string, Set<string>>();
	/** Once-per-log values by round, for Tasks inside a Circuit that repeats: each round is its own row. */
	const roundRows = new Map<Log, Map<string, Values>>();
	for (const e of [...ds.entries].sort((a, b) => a.sortOrder - b.sortOrder)) {
		const o = occs.get(e.occurrenceId);
		const t = tasks.get(e.taskId);
		// Every log's values count, done or not: a partial day's minutes are still minutes.
		if (!o || !t || o.status === 'skipped' || !habits.has(o.habitId)) continue;
		if (e.path) {
			// Each Task it sits inside has one more part with something logged.
			for (let at = e.path, up = parentPath(at); up; at = up, up = parentPath(at)) {
				const outer = placeOf(o, up);
				const part = parsePath(at).at(-1)!.id;
				// Done inside a Task its Slot was swapped away from: it adds no part to the Task there now.
				const of = partById.get(part)?.taskId;
				if (!outer || (of && of !== outer.task.id)) break;
				const k = `${o.id}|@${withoutRounds(up)}`;
				const done = partsDone.get(k) ?? new Set<string>();
				if (!done.has(part)) {
					done.add(part);
					mkLog(o, outer.task, k, outer.slot).subsDone++;
				}
				partsDone.set(k, done);
			}
			// A private step only counts in its parent.
			if (t.parentTaskId) continue;
			const here = placeOf(o, e.path);
			// Done there with another Task before its Slot was swapped: a Log of that Task's own, without the Slot.
			const mine = here?.task.id === t.id;
			const l = mkLog(o, t, `${o.id}|@${withoutRounds(e.path)}${mine ? '' : `|${t.id}`}`, mine ? here.slot : null);
			const isSet = !e.values._summary && Object.keys(e.values).some((k) => (metrics.get(k)?.repeats ?? false));
			if (isSet) l.sets.push(e.values);
			else {
				Object.assign(l.single, e.values);
				if (withoutRounds(e.path) !== e.path) {
					const byRound = roundRows.get(l) ?? new Map<string, Values>();
					byRound.set(e.path, { ...(byRound.get(e.path) ?? {}), ...e.values });
					roundRows.set(l, byRound);
				}
			}
			continue;
		}
		if (t.parentTaskId) {
			const parent = tasks.get(t.parentTaskId);
			if (parent) logFor(o, parent, nth.get(`${o.id}|${parent.id}`) ?? 0).subsDone++;
			continue;
		}
		const base = `${o.id}|${t.id}`;
		let n = nth.get(base) ?? 0;
		if (sealed.has(`${base}|${n}`)) nth.set(base, ++n);
		const l = logFor(o, t, n);
		const isSet = !e.values._summary && Object.keys(e.values).some((k) => (metrics.get(k)?.repeats ?? false));
		if (isSet) l.sets.push(e.values);
		else {
			Object.assign(l.single, e.values);
			sealed.add(`${base}|${n}`);
		}
	}
	for (const [l, byRound] of roundRows) l.rounds = [...byRound.values()];
	const logs = [...logsByKey.values()].sort((a, b) => a.occ.date.localeCompare(b.occ.date));
	const dates = [
		...ds.occurrences.filter((o) => o.status !== 'due').map((o) => o.date),
		...ds.slips.map((s) => s.date),
		...ds.cravings.map((c) => c.date),
		...ds.habits.filter((h) => h.direction === 'break').map((h) => h.startDate)
	].sort();
	return {
		ds,
		habits,
		tasks,
		metrics,
		metricsByTask,
		variants,
		slotsByVariant,
		slotsOf,
		occsByHabit,
		logs,
		logsByTask: group(logs, (l) => l.task.id),
		logsByOcc: group(logs, (l) => l.occ.id),
		partsOf,
		earliest: dates[0] ?? addDays(ds.today, -29)
	};
}

// ---------- units ----------
// The table is the account's (src/lib/units.ts).
export const unitsOf = (P: Prepared): UnitTable => P.ds.units ?? STARTER;
/** The account's groupings; a dataset without them has the one there was before they were data. */
export const groupsOf = (P: Prepared, ctx?: Pick<Ctx, 'settings'>): GroupTable => P.ds.groups ?? groupTable(readGroupings(null, ctx?.settings.muscle));

/** A field's unit: what it names, or minutes for a duration that names none (as the log screen shows it). */
export const unitOfMetric = (m: Pick<DsMetric, 'unit' | 'type'>): string | null => effectiveUnit(m) || null;

/** Is this a unit of time (s, min, h…)? Times add up in minutes and show as hours and minutes. */
const isTimeUnit = (u: string | null, P: Prepared) => unitsOf(P).isTime(u);

// ---------- ranges and buckets ----------

export interface Range {
	from: ISODate;
	to: ISODate;
}

const monthStart = (d: ISODate) => `${d.slice(0, 7)}-01`;
const lastOfMonth = (y: number, m: number) => new Date(Date.UTC(y, m, 0)).getUTCDate();
function shiftMonths(d: ISODate, n: number): ISODate {
	const y = Number(d.slice(0, 4));
	const m = Number(d.slice(5, 7)) - 1 + n;
	const yy = y + Math.floor(m / 12);
	const mm = ((m % 12) + 12) % 12;
	const day = Math.min(Number(d.slice(8, 10)), lastOfMonth(yy, mm + 1));
	return `${yy}-${String(mm + 1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function resolveRange(r: string, today: ISODate, earliest: ISODate): Range {
	if (r.startsWith('since:')) {
		const from = r.slice(6);
		return { from: from > today ? today : from, to: today };
	}
	switch (r) {
		case 'week':
			return { from: weekStart(today), to: today };
		case '7d':
			return { from: addDays(today, -6), to: today };
		case 'month':
			return { from: monthStart(today), to: today };
		case '90d':
			return { from: addDays(today, -89), to: today };
		case 'year':
			return { from: `${today.slice(0, 4)}-01-01`, to: today };
		case '12m':
			return { from: addDays(shiftMonths(today, -12), 1), to: today };
		case 'all':
			return { from: earliest < today ? earliest : addDays(today, -29), to: today };
		default:
			return { from: addDays(today, -29), to: today };
	}
}

/** The period just before: the same days of last week, month or year, or the same length for rolling ranges. */
export function previousRange(r: string, cur: Range): Range {
	if (r === 'week') return { from: addDays(cur.from, -7), to: addDays(cur.to, -7) };
	if (r === 'month') return { from: shiftMonths(cur.from, -1), to: shiftMonths(cur.to, -1) };
	if (r === 'year') return { from: shiftMonths(cur.from, -12), to: shiftMonths(cur.to, -12) };
	const len = daysBetween(cur.from, cur.to) + 1;
	return { from: addDays(cur.from, -len), to: addDays(cur.from, -1) };
}

/** T4: day up to 31 days, week up to about 6 months, month beyond. */
export function autoBucket(range: Range): 'day' | 'week' | 'month' {
	const len = daysBetween(range.from, range.to) + 1;
	return len <= 31 ? 'day' : len <= 186 ? 'week' : 'month';
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const shortDate = (d: ISODate) => `${MONTHS[Number(d.slice(5, 7)) - 1]} ${Number(d.slice(8, 10))}`;

export interface BucketInfo {
	key: string;
	label: string;
	from: ISODate;
	to: ISODate;
}

export function bucketOf(d: ISODate, b: Exclude<Bucket, 'auto' | 'session'>): { key: string; from: ISODate; to: ISODate } {
	switch (b) {
		case 'day':
			return { key: d, from: d, to: d };
		case 'week': {
			const s = weekStart(d);
			return { key: s, from: s, to: addDays(s, 6) };
		}
		case 'month': {
			const s = monthStart(d);
			return { key: s.slice(0, 7), from: s, to: addDays(shiftMonths(s, 1), -1) };
		}
		case 'quarter': {
			const q = Math.floor((Number(d.slice(5, 7)) - 1) / 3);
			const s = `${d.slice(0, 4)}-${String(q * 3 + 1).padStart(2, '0')}-01`;
			return { key: `${d.slice(0, 4)}-Q${q + 1}`, from: s, to: addDays(shiftMonths(s, 3), -1) };
		}
		case 'year':
			return { key: d.slice(0, 4), from: `${d.slice(0, 4)}-01-01`, to: `${d.slice(0, 4)}-12-31` };
		default:
			return { key: 'all', from: '0000-01-01', to: '9999-12-31' };
	}
}

function bucketLabel(k: { key: string; from: ISODate }, b: Exclude<Bucket, 'auto' | 'session'>, sameYear: boolean): string {
	if (b === 'day' || b === 'week') return shortDate(k.from);
	if (b === 'month') return sameYear ? MONTHS[Number(k.from.slice(5, 7)) - 1] : `${MONTHS[Number(k.from.slice(5, 7)) - 1]} ${k.from.slice(2, 4)}`;
	if (b === 'quarter') return k.key.slice(5) + (sameYear ? '' : ` ${k.key.slice(2, 4)}`);
	if (b === 'year') return k.key;
	return 'All';
}

export function bucketList(range: Range, b: Exclude<Bucket, 'auto' | 'session'>): BucketInfo[] {
	if (b === 'all') return [{ key: 'all', label: 'Whole range', from: range.from, to: range.to }];
	const out: BucketInfo[] = [];
	const sameYear = range.from.slice(0, 4) === range.to.slice(0, 4);
	let d = range.from;
	// Every bucket in the range: cutting the list would drop the newest data. The guard only
	// stops a bad range from looping (100,000 days is over 270 years).
	let guard = 0;
	while (d <= range.to && guard++ < 100_000) {
		const k = bucketOf(d, b);
		out.push({ key: k.key, label: bucketLabel(k, b, sameYear), from: k.from < range.from ? range.from : k.from, to: k.to > range.to ? range.to : k.to });
		d = addDays(k.to, 1);
	}
	return out;
}

// ---------- points ----------

export interface SeriesTag {
	key: string;
	label: string;
	w: number;
	order: number;
}

/** One number from one log (or one slip, or one day of savings), with the series it belongs to. */
export interface Point {
	date: ISODate;
	value: number;
	series: SeriesTag[];
	occId: string | null;
	habitId: string;
	taskId: string | null;
	time: string | null;
}

export interface Ctx {
	today: ISODate;
	boardRange: string;
	boardFilter: BoardFilter;
	settings: Pick<StatsSettings, 'muscle' | 'measures'>;
}

const WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const LEVEL_ORDER: Record<string, number> = { minimum: 0, target: 1, stretch: 2 };
const LEVEL_LABEL: Record<string, string> = { minimum: 'Minimum', target: 'Target', stretch: 'Stretch' };
export const partsOf = (ds: Dataset) => [...dayParts(ds.ranges)];
function partIndex(parts: { start: string; end: string }[], time: string): number {
	return parts.findIndex((r) => (r.start <= r.end ? time >= r.start && time < r.end : time >= r.start || time < r.end));
}

/** Which habits and Tasks a card looks at. */
export function scope(card: StatCard, P: Prepared, ctx: Ctx) {
	const bf = ctx.boardFilter;
	const cf = card.filter;
	const areas = [bf.areas, cf.areas].filter((a) => a.length);
	const tags = [...new Set([...bf.tags, ...cf.tags])].map((t) => t.toLowerCase());
	const picked = (h: DsHabit) => bf.habit === h.id || cf.habits.includes(h.id);
	// A group is only counted when it is picked: in "all habits" its days would count twice.
	const habitOk = (h: DsHabit) =>
		(!h.group || picked(h)) &&
		(!bf.habit || h.id === bf.habit) &&
		(!cf.habits.length || cf.habits.includes(h.id)) &&
		(!bf.identity || h.identities.includes(bf.identity)) &&
		(bf.direction === 'all' || h.direction === bf.direction);
	/** The habit is `id`, or sits in it (at any depth) on the day: a group or routine logs no numbers of its own. */
	const within = (h: DsHabit, id: string, on?: ISODate) => {
		let x: DsHabit | undefined = h;
		for (let depth = 0; x && depth < 16; depth++) {
			if (x.id === id) return true;
			const up: string | null = on ? parentOn(x.parentId ?? null, x.earlierParents, on) : (x.parentId ?? null);
			x = up ? P.habits.get(up) : undefined;
		}
		return false;
	};
	/** For what is logged: a group or routine picked stands for the habits inside it on that day. */
	const loggedOk = (h: DsHabit, on?: ISODate) =>
		(!h.group || picked(h)) &&
		(!bf.habit || within(h, bf.habit, on)) &&
		(!cf.habits.length || cf.habits.some((id) => within(h, id, on))) &&
		(!bf.identity || h.identities.includes(bf.identity)) &&
		(bf.direction === 'all' || h.direction === bf.direction);
	// A habit counts in the Area it had on the day (`on`); 'ever' lets in one that had it on any day,
	// for a loop that then checks each day; without a day, the Area it has now.
	const areaOk = (h: DsHabit, t: DsTask | null, on?: ISODate | 'ever') => {
		const mine = on === 'ever' ? valuesEver('areaId', h.areaId, h.earlierAreas) : [(on ? areaOn(h, on) : h.areaId) ?? ''];
		return areas.every((a) => mine.some((x) => a.includes(x)) || (!!t && a.includes(t.areaId ?? '')));
	};
	const tagOk = (t: DsTask | null) => !tags.length || (!!t && t.tags.some((x) => tags.includes(x.name.toLowerCase())));
	/** Tasks a habit's Variants use, for tag filters on habit outcomes. */
	const habitTasks = (h: DsHabit) =>
		P.ds.variants
			.filter((v) => v.habitId === h.id)
			.flatMap((v) => P.slotsByVariant.get(v.id) ?? [])
			.map((s) => (s.taskId ? P.tasks.get(s.taskId) : undefined))
			.filter((t): t is DsTask => !!t);
	const logOk = (l: { habit: DsHabit; task: DsTask; occ?: { date: ISODate } | null }) => loggedOk(l.habit, l.occ?.date) && areaOk(l.habit, l.task, l.occ?.date) && tagOk(l.task);
	const habitOnlyOk = (h: DsHabit, on?: ISODate | 'ever') => habitOk(h) && areaOk(h, null, on) && (!tags.length || habitTasks(h).some(tagOk));
	/** A routine's day worked out from the habits inside it is only counted when the routine is picked, as a group's is. */
	const dayOk = (h: DsHabit, o: DsOcc) => !o.rollup || picked(h);
	return { habitOk, areaOk, tagOk, logOk, habitOnlyOk, dayOk };
}

/** The fields a field card reads, all in one unit (the first one found). */
export function fieldsFor(card: StatCard, P: Prepared, ctx: Ctx): { metrics: DsMetric[]; unit: string | null; left: string[] } {
	const sc = scope(card, P, ctx);
	let ms: DsMetric[];
	if (card.what.metrics.length) ms = card.what.metrics.map((id) => P.metrics.get(id)).filter((m): m is DsMetric => !!m);
	else if (card.what.name) {
		const n = card.what.name.trim().toLowerCase();
		ms = P.ds.metrics.filter((m) => m.name.trim().toLowerCase() === n);
		ms = ms.filter((m) => {
			const t = P.tasks.get(m.taskId);
			return !!t && !t.archived && sc.tagOk(t);
		});
	} else ms = [];
	if (!ms.length) return { metrics: [], unit: null, left: [] };
	const type = ms[0].type;
	const first = unitOfMetric(ms[0]);
	// Times are added up in minutes whatever unit they were logged in, and shown as hours and minutes.
	const unit = isTimeUnit(first, P) ? TIME_BASE : first;
	const left: string[] = [];
	const keep = ms.filter((m) => {
		const ok = m.type === type && unitsOf(P).convertible(unitOfMetric(m), unit);
		if (!ok) left.push(`${m.name} in ${P.tasks.get(m.taskId)?.name ?? 'a Task'} (${m.unit || m.type}) can't be added to ${unit || type} and was left out`);
		return ok;
	});
	return { metrics: keep, unit, left };
}

function splitTags(card: StatCard, P: Prepared, ctx: Ctx, l: { habit: DsHabit; task: DsTask | null; occ: DsOcc | null; date: ISODate; time: string | null }): SeriesTag[] {
	const one = (key: string, label: string, order = 0): SeriesTag[] => [{ key, label, w: 1, order }];
	switch (card.split) {
		case 'habit':
			return one(l.habit.id, l.habit.name);
		case 'task':
			return l.task ? one(l.task.id, l.task.name) : one('none', 'No Task', 1e9);
		case 'area': {
			// A habit's log counts in the Area it had that day; a Task's own Area wins.
			const id = l.task?.areaId ?? areaOn(l.habit, l.date);
			const a = id ? P.ds.areas.find((x) => x.id === id) : null;
			return a ? one(a.id, a.name) : one('none', 'No area', 1e9);
		}
		case 'variant': {
			const v = l.occ?.variantId ? P.variants.get(l.occ.variantId) : null;
			return v ? one(v.id, v.name) : one('none', 'No Variant', 1e9);
		}
		case 'level': {
			const lv = l.occ?.level ?? 'target';
			return one(lv, LEVEL_LABEL[lv], LEVEL_ORDER[lv]);
		}
		case 'weekday': {
			if (l.occ?.byPeriod) return one('none', 'Any day', 1e9);
			const w = weekday(l.date);
			return one(String(w), WEEKDAYS[w], w);
		}
		case 'part': {
			if (!l.time) return one('none', 'No time', 1e9);
			const parts = partsOf(P.ds);
			const i = partIndex(parts, l.time);
			return i < 0 ? one('none', 'Other times', 1e8) : one(`p${i}`, parts[i].name, i);
		}
		case 'tag': {
			if (!l.task || !l.task.tags.length) return one('none', 'No tag', 1e9);
			const weighted = !!measureOf(card.perLog, ctx.settings.measures)?.weigh;
			const groups = groupsOf(P, ctx);
			const tags = l.task.tags
				.filter((t) => !card.grouping || groups.of(t.name).id === card.grouping)
				.map((t) => ({ key: `t:${t.name.toLowerCase()}`, label: t.name, w: weighted ? groups.weight(t.name, t.level) : 1, order: 0 }))
				.filter((t) => t.w > 0);
			return tags.length ? tags : one('none', 'No tag', 1e9);
		}
		default:
			return one('all', '', 0);
	}
}

/**
 * The Target a log aimed for and how many sets were planned: the targets kept with the log
 * when they changed later (Raise, an edit), else the Slot's own. Always the Target level, so a
 * Minimum day is not a target met. Only fields of the Task logged count: a target left behind
 * by a Task the Slot no longer uses is ignored.
 */
function targetsFor(l: Log, P: Prepared): { targets: Record<string, number>; sets: number | null } | null {
	if (!l.slot) return null;
	const kept = l.occ.goals?.[l.slot.id];
	const all = (kept ?? l.slot).targets;
	if (!all) return null;
	const targets = Object.fromEntries(Object.entries(all).filter(([mid]) => P.metrics.get(mid)?.taskId === l.task.id));
	if (!Object.keys(targets).length) return null;
	return { targets, sets: kept ? kept.sets : l.slot.sets };
}

/**
 * 1 when every target was reached (and every sub-task ticked), 0.5 when some were, 0 when none.
 * Null with nothing to compare. Cards average `metOf` of it: a day either met its target or not.
 */
export function targetMetOfLog(l: Log, P: Prepared): number | null {
	// A Yes or no Task's tick is its whole target.
	if (isYesNo(P, l.task.id)) return l.single.done === true ? 1 : null;
	const results: number[] = [];
	const t = targetsFor(l, P);
	if (t) {
		for (const [mid, goal] of Object.entries(t.targets)) {
			const m = P.metrics.get(mid);
			if (!m || goal === null || goal === undefined) continue;
			// Where less is better the target is a most: at or under it is a hit, and over it isn't part of one.
			const less = m.better === 'less';
			const hit = (v: number | null) => v !== null && meets(v, goal, less);
			if (m.repeats) {
				const need = t.sets ?? 1;
				const hits = setsIn(l.sets).filter((s) => hit(num(s[mid]))).length;
				results.push(hits >= need ? 1 : hits > 0 ? 0.5 : 0);
			} else {
				// Each round of a Circuit aims for the target on its own.
				for (const row of singleRows(l)) {
					const v = num(row[mid]);
					results.push(hit(v) ? 1 : !less && v !== null && v > 0 ? 0.5 : 0);
				}
			}
		}
	}
	if (l.subsTotal > 0) results.push(l.subsDone >= l.subsTotal ? 1 : l.subsDone > 0 ? 0.5 : 0);
	if (!results.length) return null;
	return results.every((r) => r === 1) ? 1 : results.every((r) => r === 0) ? 0 : 0.5;
}

/** Met or not, for averaging: only a full hit counts. */
const metOf = (r: number | null): number | null => (r === null ? null : r === 1 ? 1 : 0);

/** A Yes or no Task: nothing to fill in and no steps, so a tick is its whole target. */
const isYesNo = (P: Prepared, taskId: string) => !(P.metricsByTask.get(taskId)?.length) && !P.partsOf.has(taskId);

/** Part of the Target: not an extra only a Stretch day has. */
const inTarget = (s: DsSlot | null) => s?.fromLevel !== 'stretch';

/**
 * Whether a day met its target: 1 when every Slot reached its Target (every number and set,
 * every sub-task, every Yes or no tick), 0 when not, null when it had nothing to aim for.
 * An extra only a Stretch day has is left out, logged or not: the Target doesn't ask for it.
 */
export function targetMetOfOcc(o: DsOcc, P: Prepared): number | null {
	const logs = (P.logsByOcc.get(o.id) ?? []).filter((l) => inTarget(l.slot));
	const slots = P.slotsOf(o).filter(inTarget);
	const rs: number[] = [];
	for (const l of logs) {
		const r = targetMetOfLog(l, P);
		if (r !== null) rs.push(r);
	}
	const nth = new Map<string, number>();
	for (const s of slots) {
		const taskId = o.picks?.[s.id] ?? s.taskId;
		if (!taskId) continue;
		const n = nth.get(taskId) ?? 0;
		nth.set(taskId, n + 1);
		const mine = logs.filter((l) => l.task.id === taskId);
		// A Yes or no Task is met by its tick.
		if (isYesNo(P, taskId)) {
			rs.push(mine.length > n ? 1 : 0);
			continue;
		}
		// A Slot with targets (for its own Task's fields) that has nothing logged counts as not reached.
		const kept = o.goals?.[s.id];
		const targets = (kept ?? s).targets ?? {};
		const hasTargets = Object.keys(targets).some((mid) => P.metrics.get(mid)?.taskId === taskId);
		const hasSubs = P.partsOf.has(taskId);
		if ((hasTargets || hasSubs) && mine.length <= n) rs.push(0);
	}
	if (!rs.length) return null;
	return rs.every((r) => r === 1) ? 1 : 0;
}

/** A field's value in a set (or the log) by name, read the way the measure reads it. */
function fieldLookup(l: Log, P: Prepared, set: Values | null, mode: 'set' | 'log', m: CustomMeasure): Lookup {
	const ms = P.metricsByTask.get(l.task.id) ?? [];
	const units = unitsOf(P);
	return (name, minutes) => {
		const n = name.trim().toLowerCase();
		const f = ms.find((x) => (!m.sets || x.repeats) && x.name.trim().toLowerCase() === n);
		if (!f) return undefined;
		let v: number | null;
		if (f.repeats) {
			if (mode === 'set') v = set ? num(set[f.id]) : null;
			else {
				const vs = addsIn(l.sets).map((s) => num(s[f.id])).filter((x): x is number => x !== null);
				v = vs.length ? vs.reduce((a, b) => a + b, 0) : null;
			}
		} else if (f.type === 'checkbox') return l.single[f.id] === true ? 1 : 0;
		else v = num(l.single[f.id]);
		if (v === null) return null;
		const unit = unitOfMetric(f);
		if (minutes) return units.convert(v, unit, TIME_BASE);
		return m.read === 'shown' ? units.convert(v, unit, units.kindOf(unit)?.shown ?? unit) : v;
	};
}

/** Whether a Task has what a measure reads. */
export function fits(m: CustomMeasure, fields: Pick<DsMetric, 'name' | 'type' | 'repeats'>[]): boolean {
	const f = compile(m.formula);
	if (f instanceof FormulaError) return false;
	const own = fields.filter((x) => ['number', 'count', 'duration', 'checkbox'].includes(x.type) && (!m.sets || x.repeats));
	if ((m.sets || countsSets(f)) && !fields.some((x) => x.repeats)) return false;
	return canRead(f, (name) => own.some((x) => x.name.trim().toLowerCase() === name.trim().toLowerCase()));
}

/** The measure's unit on a card: the unit a kind is shown in, or a field's own on its Task. */
export function unitText(m: CustomMeasure, P: Prepared, taskId: string | null): string {
	return withShownUnits(m.unit, unitsOf(P)).replace(/\[([^\]]+)\]/g, (_, list: string) => {
		const names = list.split('|').map((x) => x.trim().toLowerCase());
		const named = P.ds.metrics.filter((x) => names.includes(x.name.trim().toLowerCase()) && x.unit);
		const own = taskId ? named.find((x) => x.taskId === taskId)?.unit : null;
		return own || unitsOf(P).kindOf(named[0]?.unit)?.shown || named[0]?.unit || '';
	});
}

/** The number one log gives for a Task measure. */
export function taskValue(perLog: string, l: Log, P: Prepared, ctx: Ctx): number | null {
	const repIds = (P.metricsByTask.get(l.task.id) ?? []).filter((m) => m.repeats).map((m) => m.id);
	// What hangs on a set (a drop) adds to what the sets come to, and is neither one of them nor the best of them. A warm-up is neither.
	const done = addsIn(l.sets).filter((s) => repIds.some((id) => filled(s[id])));
	const doneSets = setsIn(done);
	switch (perLog) {
		case 'sets':
			return repIds.length ? doneSets.length || null : null;
		case 'pctTarget': {
			const t = targetsFor(l, P);
			if (!t) return null;
			const parts: number[] = [];
			for (const [mid, goal] of Object.entries(t.targets)) {
				const m = P.metrics.get(mid);
				if (!m || !(goal > 0)) continue;
				if (m.repeats) {
					const need = t.sets ?? 1;
					const got = setsIn(l.sets).reduce((a, s) => a + Math.min(num(s[mid]) ?? 0, goal), 0);
					parts.push(Math.min(got / (goal * need), 1.5));
				} else parts.push(Math.min((num(l.single[mid]) ?? 0) / goal, 1.5));
			}
			return parts.length ? (parts.reduce((a, b) => a + b, 0) / parts.length) * 100 : null;
		}
		case 'targetMet':
			// A log still open today isn't judged yet.
			return l.occ.status === 'due' ? null : metOf(targetMetOfLog(l, P));
		default: {
			const m = measureOf(perLog, ctx.settings.measures);
			if (!m) return null;
			const f = compile(m.formula);
			if (f instanceof FormulaError) return null;
			const sets = repIds.length ? doneSets.length || null : null;
			if (m.per === 'log' || (!doneSets.length && !m.sets)) return evaluate(f, fieldLookup(l, P, null, 'log', m), sets);
			const vs = (m.combine === 'sum' ? done : doneSets).map((s) => evaluate(f, fieldLookup(l, P, s, 'set', m), sets)).filter((v): v is number => v !== null);
			if (!vs.length) return null;
			if (m.combine === 'max') return Math.max(...vs);
			if (m.combine === 'avg') return vs.reduce((a, b) => a + b, 0) / vs.length;
			return vs.reduce((a, b) => a + b, 0);
		}
	}
}

/**
 * The Choice whose options share out a time field (lib/parts.ts): the one of its Task that picks several, or one that did
 * when some of the logs were made. Null for a field that isn't the one time its Task logs.
 */
export function partsChoice(P: Prepared, m: DsMetric): DsMetric | null {
	const mine = P.metricsByTask.get(m.taskId) ?? [];
	if (m.type !== 'duration' || m.repeats || mine.filter((x) => x.type === 'duration' && !x.repeats).length !== 1) return null;
	const choices = mine.filter((c) => c.type === 'choice' && !c.repeats);
	return choices.find((c) => c.several) ?? choices.find((c) => (P.logsByTask.get(m.taskId) ?? []).some((l) => Object.keys(splitOf(l.single)[c.id] ?? {}).length > 0)) ?? null;
}

/**
 * One log's time by the parts it went to, in the field's unit; what no part had is "Not split". A log whose Choice holds
 * one option and no parts (from before it could pick several) gives that option all of it.
 */
export function timeByPart(c: DsMetric | null, row: Values, time: number): { value: number; series: SeriesTag }[] {
	const held = c && (splitOf(row)[c.id] ?? (typeof row[c.id] === 'string' ? { [row[c.id] as string]: time } : {}));
	const by = new Map<string, { value: number; series: SeriesTag }>();
	let left = time;
	for (const [id, n] of Object.entries(held ?? {})) {
		const said = n > 0 ? optionSeries(c!, id) : null;
		if (!said) continue;
		by.set(said.key, { value: (by.get(said.key)?.value ?? 0) + n, series: said });
		left -= n;
	}
	const rest = Math.round(left * 1000) / 1000;
	return [...by.values(), ...(rest > 0 || !by.size ? [{ value: Math.max(0, rest), series: { key: 'none', label: 'Not split', w: 1, order: 1e9 } }] : [])];
}

/** The parts a time field's logs gave time to, as their options are named now, in the options' order. */
export function partsUsed(P: Prepared, m: DsMetric): { id: string; name: string }[] {
	const c = partsChoice(P, m);
	if (!c) return [];
	const used = new Map<string, SeriesTag>();
	for (const l of P.logsByTask.get(m.taskId) ?? []) for (const row of singleRows(l)) for (const x of timeByPart(c, row, num(row[m.id]) ?? 0)) if (x.series.key !== 'none') used.set(x.series.key, x.series);
	const idOf = (name: string) => ((c.choices ?? []).find((o) => !o.archived && o.name === name) ?? (c.choices ?? []).find((o) => o.name === name))!.id;
	return [...used.values()].sort((a, b) => a.order - b.order).map((s) => ({ id: idOf(s.label), name: s.label }));
}

/** An option as a series: by its name now, so a renamed one keeps its past logs, and an archived one and a new one of the
 *  same name count together, shown as the one offered now. */
function optionSeries(m: DsMetric, id: string): SeriesTag | null {
	const said = optionName(m.choices, id);
	const name = said?.toLowerCase();
	if (!said || !name) return null;
	const at = (m.choices ?? []).findIndex((o) => !o.archived && o.name.toLowerCase() === name);
	return { key: `o:${name}`, label: at >= 0 ? m.choices![at].name : said, w: 1, order: at >= 0 ? at : (m.choices ?? []).findIndex((o) => o.id === id) };
}

/** Every number a card reads in a range, one per log (or per set, slip or day). */
export function pointsFor(card: StatCard, P: Prepared, ctx: Ctx, range: Range): Point[] {
	const sc = scope(card, P, ctx);
	const inRange = (d: ISODate) => d >= range.from && d <= range.to && d <= ctx.today;
	const out: Point[] = [];
	const src = card.what.source;
	const tagsFor = (l: { habit: DsHabit; task: DsTask | null; occ: DsOcc | null; date: ISODate; time: string | null }) =>
		splitTags(card, P, ctx, l);

	if (src === 'outcomes') {
		for (const h of P.ds.habits) {
			if (h.direction !== 'build' || !counts(h) || !sc.habitOnlyOk(h, 'ever')) continue;
			for (const o of P.occsByHabit.get(h.id) ?? []) {
				if (!inRange(o.date) || o.status === 'due' || !sc.dayOk(h, o) || !sc.areaOk(h, null, o.date)) continue;
				let v: number | null = null;
				if (card.perLog === 'done') v = o.status === 'done' ? 1 : null;
				else if (card.perLog === 'rate') v = o.status === 'done' ? 1 : o.status === 'missed' ? 0 : null;
				// A day logged short and marked missed didn't meet it; a missed day with nothing logged is Consistency's to say.
				else if (card.perLog === 'targetMet') v = o.status === 'done' || (o.status === 'missed' && P.logsByOcc.has(o.id)) ? targetMetOfOcc(o, P) : null;
				if (v === null) continue;
				out.push({ date: o.date, value: v, series: tagsFor({ habit: h, task: null, occ: o, date: o.date, time: o.time }), occId: o.id, habitId: h.id, taskId: null, time: o.time });
			}
		}
		return out;
	}

	if (src === 'field') {
		const { metrics, unit } = fieldsFor(card, P, ctx);
		for (const m of metrics) {
			// A box left unticked is never saved, so each Slot of a finished log that planned this
			// Task and saved nothing for it counts as unticked.
			if (card.perLog === 'ticked' && m.type === 'checkbox' && !m.repeats) {
				const task = P.tasks.get(m.taskId);
				const logged = new Map<string, number>();
				for (const l of P.logsByTask.get(m.taskId) ?? []) logged.set(l.occ.id, (logged.get(l.occ.id) ?? 0) + 1);
				for (const o of P.ds.occurrences) {
					const habit = P.habits.get(o.habitId);
					if (!task || !habit || o.status !== 'done' || !inRange(o.date) || !sc.logOk({ habit, task, occ: o })) continue;
					const slots = P.slotsOf(o);
					const left = slots.filter((x) => (o.picks?.[x.id] ?? x.taskId) === m.taskId).length - (logged.get(o.id) ?? 0);
					const series =
						card.split === 'field'
							? [{ key: `f:${m.name.toLowerCase()}`, label: m.name, w: 1, order: card.what.metrics.indexOf(m.id) }]
							: tagsFor({ habit, task, occ: o, date: o.date, time: o.time });
					for (let i = 0; i < left; i++) out.push({ date: o.date, value: 0, series, occId: o.id, habitId: habit.id, taskId: task.id, time: o.time });
				}
			}
			const byPart = card.split === 'option' ? partsChoice(P, m) : null;
			for (const l of P.logsByTask.get(m.taskId) ?? []) {
				if (!inRange(l.occ.date) || !sc.logOk(l)) continue;
				const base = { habit: l.habit, task: l.task, occ: l.occ, date: l.occ.date, time: l.occ.time };
				const push = (value: number, series = tagsFor(base)) =>
					out.push({ date: l.occ.date, value, series, occId: l.occ.id, habitId: l.habit.id, taskId: l.task.id, time: l.occ.time });
				const conv = (v: number) => unitsOf(P).convert(v, unitOfMetric(m), unit);
				const fieldSeries = (): SeriesTag[] => [{ key: `f:${m.name.toLowerCase()}`, label: m.name, w: 1, order: card.what.metrics.indexOf(m.id) }];
				const series = card.split === 'field' ? fieldSeries() : undefined;
				if (m.repeats) {
					const valueIn = (s: Values) => (m.type === 'checkbox' ? (s[m.id] === true ? 1 : 0) : num(s[m.id]));
					const vals = setsIn(l.sets).map(valueIn);
					// Added up, what hangs on a set (a drop) counts; the best, the average and the count are the sets' own.
					const adds = !['best', 'avg', 'sets', 'ticked'].includes(card.perLog);
					const nums = (adds ? addsIn(l.sets).map(valueIn) : vals).filter((v): v is number => v !== null);
					if (card.split === 'set') {
						vals.forEach((v, i) => v !== null && push(conv(v), [{ key: `s${i}`, label: `Set ${i + 1}`, w: 1, order: i }]));
						continue;
					}
					if (!nums.length) continue;
					const v =
						card.perLog === 'best'
							? Math.max(...nums)
							: card.perLog === 'avg'
								? nums.reduce((a, b) => a + b, 0) / nums.length
								: card.perLog === 'sets'
									? nums.length
									: card.perLog === 'ticked'
										? nums.filter((x) => x > 0).length / nums.length
										: nums.reduce((a, b) => a + b, 0);
					push(card.perLog === 'sets' || card.perLog === 'ticked' ? v : conv(v), series);
				} else {
					// Each round of a Circuit is a value of its own (6 rep times, not the last one).
					for (const row of singleRows(l)) {
						const raw = row[m.id];
						if (card.perLog === 'ticked') {
							push(raw === true ? 1 : 0, series);
						} else if (card.perLog === 'option') {
							// A log of several parts counts for each option it holds, once.
							const seen = new Set<string>();
							for (const id of Object.keys(heldParts(row, m.id))) {
								const s = optionSeries(m, id);
								if (!s || seen.has(s.key)) continue;
								seen.add(s.key);
								if (card.split === 'option' || card.split === 'none') push(1, [s]);
							}
							if (seen.size && card.split !== 'option' && card.split !== 'none') push(1, tagsFor(base));
						} else if (card.perLog === 'score') {
							const sc = typeof raw === 'string' ? scoresOn(m.scores, m.earlierScores, l.occ.date)[raw] : undefined;
							if (typeof sc === 'number') push(sc, series);
						} else if (card.perLog === 'present') {
							if (filled(raw)) push(1, series);
						} else {
							const v = m.type === 'checkbox' ? (raw === true ? 1 : raw === false ? 0 : null) : num(raw);
							// Its time by the parts it went to (Anki, Vocabulary), and what no part had.
							if (v !== null && card.split === 'option') for (const x of timeByPart(byPart, row, v)) push(conv(x.value), [x.series]);
							else if (v !== null) push(m.type === 'checkbox' ? v : conv(v), series);
						}
					}
				}
			}
		}
		return out;
	}

	if (src === 'task') {
		const tasks = card.what.taskId ? [P.tasks.get(card.what.taskId)].filter((t): t is DsTask => !!t) : P.ds.tasks.filter((t) => !t.parentTaskId);
		for (const t of tasks) {
			for (const l of P.logsByTask.get(t.id) ?? []) {
				if (!inRange(l.occ.date) || !sc.logOk(l)) continue;
				const v = taskValue(card.perLog, l, P, ctx);
				if (v === null) continue;
				out.push({
					date: l.occ.date,
					value: v,
					series: tagsFor({ habit: l.habit, task: l.task, occ: l.occ, date: l.occ.date, time: l.occ.time }),
					occId: l.occ.id,
					habitId: l.habit.id,
					taskId: t.id,
					time: l.occ.time
				});
			}
		}
		return out;
	}

	if (src === 'slips' || src === 'cravings') {
		const rows = src === 'slips' ? P.ds.slips : P.ds.cravings.map((c) => ({ ...c, count: 1 }));
		for (const s of rows) {
			const h = P.habits.get(s.habitId);
			if (!h || !inRange(s.date) || !sc.habitOnlyOk(h, s.date)) continue;
			out.push({ date: s.date, value: s.count, series: tagsFor({ habit: h, task: null, occ: null, date: s.date, time: s.time }), occId: null, habitId: h.id, taskId: null, time: s.time });
		}
		return out;
	}

	if (src === 'money') {
		const slipsBy = group(P.ds.slips, (s) => `${s.habitId}|${s.date}`);
		for (const h of P.ds.habits) {
			if (h.direction !== 'break' || !h.cost?.perDay || !sc.habitOnlyOk(h, 'ever')) continue;
			// Only finished days count, so today doesn't count before it ends.
			const from = h.startDate > range.from ? h.startDate : range.from;
			const to = addDays(ctx.today, -1) < range.to ? addDays(ctx.today, -1) : range.to;
			for (let d = from; d <= to; d = addDays(d, 1)) {
				if (!sc.areaOk(h, null, d)) continue;
				const n = (slipsBy.get(`${h.id}|${d}`) ?? []).reduce((a, s) => a + s.count, 0);
				// The old daily rate less what was used that day, at what each one costs (as Today counts it).
				out.push({ date: d, value: (h.cost.perDay - n) * h.cost.amount, series: tagsFor({ habit: h, task: null, occ: null, date: d, time: null }), occId: null, habitId: h.id, taskId: null, time: null });
			}
		}
	}
	return out;
}

// ---------- combining ----------

type WV = { v: number; w: number; date: ISODate };

/** Sums and counts of nothing are 0; an average or a best of nothing is no number. */
export function combine(xs: WV[], how: OverTime): number | null {
	const ys = xs.filter((x) => x.w > 0);
	if (!ys.length) return ADDS_UP.includes(how) ? 0 : null;
	switch (how) {
		case 'sum':
			return ys.reduce((a, x) => a + x.v * x.w, 0);
		case 'avg': {
			const w = ys.reduce((a, x) => a + x.w, 0);
			return w ? ys.reduce((a, x) => a + x.v * x.w, 0) / w : null;
		}
		case 'median': {
			const s = ys.map((x) => x.v).sort((a, b) => a - b);
			const m = Math.floor(s.length / 2);
			return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
		}
		case 'min':
			return Math.min(...ys.map((x) => x.v));
		case 'max':
			return Math.max(...ys.map((x) => x.v));
		case 'last': {
			const latest = ys.reduce((a, x) => (x.date >= a.date ? x : a), ys[0]);
			return latest.v;
		}
		case 'count':
			return ys.reduce((a, x) => a + x.w, 0);
		case 'days':
			return new Set(ys.map((x) => x.date)).size;
	}
}

const wvOf = (p: Point, key: string | null): WV | null => {
	if (key === null) return { v: p.value, w: Math.max(...p.series.map((s) => s.w), 0) || (p.series.length ? 0 : 1), date: p.date };
	const s = p.series.find((x) => x.key === key);
	return s ? { v: p.value, w: s.w, date: p.date } : null;
};

/** Combined over every series. A set that counts toward two tags is counted once here. */
const allOf = (ps: Point[]): WV[] => ps.map((p) => ({ v: p.value, w: 1, date: p.date }));

// ---------- results ----------

export type ValueKind = 'number' | 'duration' | 'percent' | 'count';

export interface SeriesOut {
	key: string;
	label: string;
	values: (number | null)[];
	total: number | null;
}

export interface CardResult {
	chart: StatCard['look']['chart'];
	range: Range;
	unit: string;
	kind: ValueKind;
	/** Less is better here. */
	better?: 'less';
	empty: boolean;
	notes: string[];
	total: number | null;
	previousTotal: number | null;
	buckets: BucketInfo[];
	series: SeriesOut[];
	previous: (number | null)[] | null;
	rolling: (number | null)[] | null;
	goal: { min: number; max: number | null } | null;
	days?: { date: ISODate; value: number | null; status: string | null }[];
	records?: { label: string; value: number; unit: string; kind: ValueKind; date: ISODate | null; occId: string | null }[];
	rows?: { key: string; label: string; total: number | null; best: number | null; last: number | null; lastDate: ISODate | null; logs: number }[];
	grid?: { rows: string[]; cols: string[]; values: (number | null)[][] };
	/** `instead`: the plan's Task it was done instead of, for a Task swapped in for the day (see insteadOf). `counted`: the text without what counts nowhere (a warm-up), where there is any. */
	sessions?: { date: ISODate; occId: string; habit: string; task: string; instead: string | null; text: string; counted?: string; met: number | null }[];
	streaks?: { habitId: string; name: string; current: number; unit: 'streak' | 'percent' | 'days' | 'withinDays' | 'withinWeeks'; best: number | null; atRisk: boolean; strip: { date: ISODate; status: string }[] }[];
	goalRows?: { key: string; label: string; value: number | null; goal: number | null; goalMax: number | null; period: string }[];
	breakdown?: { key: string; label: string; value: number; share: number }[];
}

/** Display unit and kind, and whether values are shares to show as %. */
export function unitOf(card: StatCard, P: Prepared, ctx: Ctx): { unit: string; kind: ValueKind; share: boolean } {
	const share = SHARE_MEASURES.includes(card.perLog) && !ADDS_UP.includes(card.overTime);
	if (card.overTime === 'count') return { unit: 'logs', kind: 'count', share: false };
	if (card.overTime === 'days') return { unit: 'days', kind: 'count', share: false };
	if (share) return { unit: '%', kind: 'percent', share };
	const src = card.what.source;
	if (src === 'outcomes') return { unit: card.perLog === 'done' ? 'times' : '', kind: 'count', share: false };
	if (src === 'slips') return { unit: 'slips', kind: 'count', share: false };
	if (src === 'cravings') return { unit: 'resisted', kind: 'count', share: false };
	if (src === 'money') {
		const h = P.ds.habits.find((x) => x.cost?.perDay);
		return { unit: h?.cost?.unit ?? '', kind: 'number', share: false };
	}
	if (src === 'field') {
		if (['sets', 'option', 'present', 'ticked'].includes(card.perLog))
			return { unit: card.perLog === 'sets' ? 'sets' : card.perLog === 'ticked' ? 'ticked' : 'times', kind: 'count', share: false };
		const f = fieldsFor(card, P, ctx);
		const m = f.metrics[0];
		const isTime = m?.type === 'duration' || isTimeUnit(f.unit, P);
		return { unit: isTime ? 'min' : (f.unit ?? ''), kind: isTime ? 'duration' : m?.type === 'count' ? 'count' : 'number', share: false };
	}
	// task
	switch (card.perLog) {
		case 'sets':
			return { unit: 'sets', kind: 'count', share: false };
		case 'pctTarget':
			return { unit: '%', kind: 'percent', share: false };
		case 'targetMet':
			return { unit: 'times', kind: 'count', share: false };
		default: {
			const m = measureOf(card.perLog, ctx.settings.measures);
			return { unit: m ? unitText(m, P, card.what.taskId) : '', kind: m?.kind ?? 'number', share: false };
		}
	}
}

const round = (v: number | null, d = 2) => (v === null ? null : Math.round(v * 10 ** d) / 10 ** d);

/** The span a range covers, as a goal names it: "this week", "in the last 30 days". */
export function rangeName(r: string): string {
	if (r.startsWith('since:')) return `since ${shortDate(r.slice(6))}`;
	switch (r) {
		case 'week':
			return 'this week';
		case 'month':
			return 'this month';
		case 'year':
			return 'this year';
		case '7d':
			return 'in the last 7 days';
		case '30d':
			return 'in the last 30 days';
		case '90d':
			return 'in the last 90 days';
		case '12m':
			return 'in the last 12 months';
		default:
			return 'all time';
	}
}

function seriesList(points: Point[]): { key: string; label: string; order: number }[] {
	const m = new Map<string, { key: string; label: string; order: number }>();
	for (const p of points) for (const s of p.series) if (!m.has(s.key)) m.set(s.key, { key: s.key, label: s.label, order: s.order });
	return [...m.values()];
}

function bucketPoints(points: Point[], buckets: BucketInfo[]): Point[][] {
	const out: Point[][] = buckets.map(() => []);
	let i = 0;
	const sorted = [...points].sort((a, b) => a.date.localeCompare(b.date));
	for (const p of sorted) {
		while (i < buckets.length && p.date > buckets[i].to) i++;
		if (i >= buckets.length) break;
		if (p.date >= buckets[i].from) out[i].push(p);
	}
	return out;
}

function sessionBuckets(points: Point[]): { buckets: BucketInfo[]; groups: Point[][] } {
	const g = new Map<string, Point[]>();
	for (const p of [...points].sort((a, b) => a.date.localeCompare(b.date))) {
		const k = p.occId ?? p.date;
		const list = g.get(k);
		if (list) list.push(p);
		else g.set(k, [p]);
	}
	const keys = [...g.keys()];
	return {
		buckets: keys.map((k) => {
			const d = g.get(k)![0].date;
			return { key: k, label: shortDate(d), from: d, to: d };
		}),
		groups: keys.map((k) => g.get(k)!)
	};
}

/** Work out a card. */
/** Is less better: the measure says so, or every field it reads does. */
function lessIsBetter(card: StatCard, P: Prepared, ctx: Ctx): boolean {
	if (card.what.source !== 'field') return measureOf(card.perLog, ctx.settings.measures)?.better === 'less';
	const ms = fieldsFor(card, P, ctx).metrics;
	return ms.length > 0 && ms.every((m) => m.better === 'less');
}

export function computeCard(card: StatCard, P: Prepared, ctx: Ctx): CardResult {
	const rangeKey = card.range === 'page' ? ctx.boardRange : card.range;
	const range = resolveRange(rangeKey, ctx.today, P.earliest);
	const notes: string[] = [];
	const { unit, kind, share } = unitOf(card, P, ctx);
	const scale = (v: number | null) => (v === null ? null : share ? v * 100 : v);
	if (card.what.source === 'field') notes.push(...fieldsFor(card, P, ctx).left);

	const points = pointsFor(card, P, ctx, range);
	const chart = card.look.chart;
	const base: CardResult = {
		chart,
		range,
		unit,
		kind,
		...(lessIsBetter(card, P, ctx) ? { better: 'less' as const } : {}),
		empty: points.length === 0,
		notes,
		total: null,
		previousTotal: null,
		buckets: [],
		series: [],
		previous: null,
		rolling: null,
		goal: goalOf(card, P)
	};
	const how = card.overTime;
	base.total = round(scale(combine(allOf(points), how)));

	if (card.compare.previous) {
		const pr = previousRange(rangeKey, range);
		base.previousTotal = round(scale(combine(allOf(pointsFor(card, P, ctx, pr)), how)));
	}

	const bucketKind = card.bucket === 'auto' ? autoBucket(range) : card.bucket;

	const lineLike = () => {
		let buckets: BucketInfo[];
		let groups: Point[][];
		if (bucketKind === 'session') ({ buckets, groups } = sessionBuckets(points));
		else {
			buckets = bucketList(range, bucketKind);
			groups = bucketPoints(points, buckets);
		}
		let keys = seriesList(points).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
		const totalOf = (k: string) => combine(points.map((p) => wvOf(p, k)).filter((x): x is WV => !!x), how) ?? 0;
		let other: string[] = [];
		if (keys.length > card.look.top) {
			const ranked = [...keys].sort((a, b) => Math.abs(totalOf(b.key)) - Math.abs(totalOf(a.key)));
			const keep = new Set(ranked.slice(0, card.look.top).map((k) => k.key));
			other = keys.filter((k) => !keep.has(k.key)).map((k) => k.key);
			keys = keys.filter((k) => keep.has(k.key));
			notes.push(
				ADDS_UP.includes(how)
					? `Showing the top ${card.look.top} series; the rest are grouped as Other`
					: `Showing the top ${card.look.top} series; ${other.length} more are left out`
			);
		}
		const series: SeriesOut[] = keys.map((k) => ({
			key: k.key,
			label: k.label,
			values: groups.map((g) => round(scale(combine(g.map((p) => wvOf(p, k.key)).filter((x): x is WV => !!x), how)))),
			total: round(scale(totalOf(k.key)))
		}));
		if (other.length && ADDS_UP.includes(how)) {
			const inOther = (p: Point) => p.series.filter((s) => other.includes(s.key));
			series.push({
				key: 'other',
				label: 'Other',
				values: groups.map((g) =>
					round(combine(g.flatMap((p) => inOther(p).map((s) => ({ v: p.value, w: s.w, date: p.date }))), how))
				),
				total: round(combine(points.flatMap((p) => inOther(p).map((s) => ({ v: p.value, w: s.w, date: p.date }))), how))
			});
		}
		if (card.compare.running && ADDS_UP.includes(how)) {
			for (const s of series) {
				let run = 0;
				s.values = s.values.map((v) => round((run += v ?? 0)));
			}
		}
		base.buckets = buckets;
		base.series = series;
		if (card.compare.rolling && bucketKind !== 'all') base.rolling = rollingAvg(card, P, ctx, range, buckets, scale);
		if (card.compare.previous && bucketKind !== 'session') {
			const pr = previousRange(rangeKey, range);
			const pb = bucketList(pr, bucketKind);
			const pg = bucketPoints(pointsFor(card, P, ctx, pr), pb);
			base.previous = buckets.map((_, i) => (pg[i] ? round(scale(combine(allOf(pg[i]), how))) : null));
		}
	};

	switch (chart) {
		case 'tile': {
			// A small trend under the number.
			const bk = bucketKind === 'session' || bucketKind === 'all' ? autoBucket(range) : bucketKind;
			const buckets = bucketList(range, bk);
			const groups = bucketPoints(points, buckets);
			base.buckets = buckets;
			base.series = [{ key: 'all', label: '', values: groups.map((g) => round(scale(combine(allOf(g), how)))), total: base.total }];
			if (card.compare.running && ADDS_UP.includes(how)) {
				let run = 0;
				base.series[0].values = base.series[0].values.map((v) => round((run += v ?? 0)));
			}
			break;
		}
		case 'bars':
		case 'line':
			lineLike();
			break;
		case 'calendar': {
			const from = daysBetween(range.from, range.to) > 370 ? addDays(range.to, -370) : range.from;
			const r2 = { from, to: range.to };
			const days = bucketList(r2, 'day');
			const groups = bucketPoints(points, days);
			const single = card.what.source === 'outcomes' ? singleHabit(card, P, ctx) : null;
			const statusBy = single ? new Map((P.occsByHabit.get(single.id) ?? []).map((o) => [o.date, o.status])) : null;
			base.days = days.map((d, i) => ({
				date: d.from,
				value: round(scale(combine(allOf(groups[i]), how))),
				status: statusBy ? (statusBy.get(d.from) ?? (d.from > ctx.today ? 'future' : 'rest')) : null
			}));
			base.range = r2;
			break;
		}
		case 'goal': {
			// Automatic and Whole range measure the goal over the card's range; a bucket size
			// measures it over the current day, week, month… of that size.
			const whole = card.bucket === 'auto' || bucketKind === 'session' || bucketKind === 'all';
			const bk = whole ? null : bucketKind;
			const cur = bk ? bucketOf(range.to, bk) : range;
			const inCur = points.filter((p) => p.date >= cur.from && p.date <= range.to);
			const keys = seriesList(inCur.length ? inCur : points);
			const g = base.goal;
			const period = !bk
				? rangeName(rangeKey)
				: bk === 'day'
					? 'today'
					: bk === 'week'
						? 'this week'
						: bk === 'month'
							? 'this month'
							: bk === 'quarter'
								? 'this quarter'
								: 'this year';
			base.goalRows = (keys.length ? keys : [{ key: 'all', label: '', order: 0 }])
				.sort((a, b) => a.order - b.order)
				.slice(0, card.look.top)
				.map((k) => ({
					key: k.key,
					label: k.label,
					value: round(scale(combine(inCur.map((p) => (k.key === 'all' ? { v: p.value, w: 1, date: p.date } : wvOf(p, k.key))).filter((x): x is WV => !!x), how))),
					goal: g?.min ?? null,
					goalMax: g?.max ?? null,
					period
				}));
			break;
		}
		case 'records':
			base.records = recordsFor(card, P, ctx, range, points, unit, kind);
			base.empty = !base.records.length;
			break;
		case 'table': {
			const keys = seriesList(points).sort((a, b) => a.order - b.order || a.label.localeCompare(b.label));
			base.rows = keys.map((k) => {
				const mine = points.filter((p) => p.series.some((s) => s.key === k.key));
				const last = mine.reduce<Point | null>((a, p) => (!a || p.date >= a.date ? p : a), null);
				return {
					key: k.key,
					label: k.label || 'All',
					total: round(scale(combine(mine.map((p) => wvOf(p, k.key)!), how))),
					best: mine.length ? round(scale(Math.max(...mine.map((p) => p.value)))) : null,
					last: last ? round(scale(last.value)) : null,
					lastDate: last?.date ?? null,
					logs: new Set(mine.map((p) => p.occId ?? p.date)).size
				};
			});
			break;
		}
		case 'breakdown': {
			const keys = seriesList(points);
			const vals = keys
				.map((k) => ({ key: k.key, label: k.label, value: combine(points.map((p) => wvOf(p, k.key)).filter((x): x is WV => !!x), how) ?? 0 }))
				.sort((a, b) => b.value - a.value);
			let list = vals;
			if (vals.length > card.look.top) {
				const rest = vals.slice(card.look.top);
				list = [...vals.slice(0, card.look.top), { key: 'other', label: 'Other', value: rest.reduce((a, x) => a + x.value, 0) }];
			}
			const sum = list.reduce((a, x) => a + Math.max(x.value, 0), 0);
			base.breakdown = list.map((x) => ({ ...x, value: round(scale(x.value))!, share: sum ? Math.max(x.value, 0) / sum : 0 }));
			break;
		}
		case 'pattern': {
			const parts = partsOf(P.ds);
			const cells: WV[][][] = WEEKDAYS.map(() => parts.map(() => []));
			let untimed = 0;
			for (const p of points) {
				if (!p.time) {
					untimed++;
					continue;
				}
				const c = partIndex(parts, p.time);
				if (c >= 0) cells[weekday(p.date)][c].push({ v: p.value, w: 1, date: p.date });
			}
			if (untimed) notes.push(`${untimed} ${untimed === 1 ? 'log has' : 'logs have'} no time and ${untimed === 1 ? 'is' : 'are'} left out`);
			base.grid = { rows: WEEKDAYS, cols: parts.map((p) => p.name), values: cells.map((r) => r.map((c) => round(scale(combine(c, how))))) };
			base.empty = points.length === untimed;
			break;
		}
		case 'sessions':
			base.sessions = sessionsFor(card, P, ctx, range);
			base.empty = !base.sessions.length;
			break;
		case 'streak':
			base.streaks = streaksFor(card, P, ctx);
			base.empty = !base.streaks.length;
			break;
	}
	return base;
}

/** An archived habit is left out of a card unless the card is about it by name (an archived habit's own Stats). */
const shownHere = (card: StatCard, h: DsHabit) => !h.archived || card.filter.habits.includes(h.id);

function singleHabit(card: StatCard, P: Prepared, ctx: Ctx): DsHabit | null {
	const sc = scope(card, P, ctx);
	const hs = P.ds.habits.filter((h) => h.direction === 'build' && shownHere(card, h) && sc.habitOnlyOk(h));
	return hs.length === 1 ? hs[0] : null;
}

function goalOf(card: StatCard, P: Prepared): { min: number; max: number | null } | null {
	if (card.compare.goal !== null) return { min: card.compare.goal, max: card.compare.goalMax };
	if (!card.compare.goalFromTargets) return null;
	const mids = card.what.source === 'field' ? card.what.metrics : [];
	let best: number | null = null;
	for (const s of P.ds.slots)
		for (const mid of mids) {
			const v = s.targets?.[mid];
			if (typeof v === 'number' && (best === null || v > best)) best = v;
		}
	return best === null ? null : { min: best, max: null };
}

function rollingAvg(card: StatCard, P: Prepared, ctx: Ctx, range: Range, buckets: BucketInfo[], scale: (v: number | null) => number | null): (number | null)[] {
	const w = card.compare.rolling;
	const ext = { from: addDays(range.from, -(w - 1)), to: range.to };
	const pts = pointsFor(card, P, ctx, ext);
	const days = bucketList(ext, 'day');
	const daily = bucketPoints(pts, days).map((g) => combine(allOf(g), card.overTime === 'sum' ? 'sum' : 'avg'));
	const at = (d: ISODate) => {
		const end = daysBetween(ext.from, d);
		const vals = daily.slice(Math.max(0, end - w + 1), end + 1).filter((v): v is number => v !== null);
		return vals.length ? vals.reduce((a, b) => a + b, 0) / vals.length : null;
	};
	return buckets.map((b) => round(scale(at(b.to > ctx.today ? ctx.today : b.to))));
}

interface Top {
	v: number;
	date: ISODate;
	occId: string;
	label?: string;
}
/** Its record names fields of the set it was done in. */
const ofOneSet = (m: CustomMeasure) => m.per === 'set' && /\[[^\]]+\]/.test(m.record ?? '');

/** The best set by a measure, with the fields its record names: all of them filled, and the larger ones first among equals. */
function bestSet(m: CustomMeasure, logs: Log[], P: Prepared): Top | null {
	const f = compile(m.formula);
	if (f instanceof FormulaError) return null;
	const sign = m.better === 'less' ? -1 : 1;
	let top: (Top & { named: number[] }) | null = null;
	for (const l of logs)
		for (const s of setsIn(l.sets)) {
			const at = fieldLookup(l, P, s, 'set', { ...m, read: 'logged' });
			const v = evaluate(f, fieldLookup(l, P, s, 'set', m));
			const named: number[] = [];
			const label = m.record!.replace(/\[([^\]]+)\]/g, (_, list: string) => {
				const n = list.split('|').map((x) => at(x, false)).find((x) => x !== undefined) ?? 0;
				named.push(n);
				return String(n);
			});
			if (v === null || named.some((n) => !n)) continue;
			const tie = top?.v === v && named.findIndex((n, i) => n !== top!.named[i]);
			if (!top || (v - top.v) * sign > 0 || (typeof tie === 'number' && tie >= 0 && named[tie] > top.named[tie])) top = { v, date: l.occ.date, occId: l.occ.id, label, named };
		}
	return top;
}
function bestLog(perLog: string, less: boolean, logs: Log[], P: Prepared, ctx: Ctx): Top | null {
	let top: Top | null = null;
	for (const l of logs) {
		const v = taskValue(perLog, l, P, ctx);
		if (v !== null && (!top || (less ? v < top.v : v > top.v))) top = { v, date: l.occ.date, occId: l.occ.id };
	}
	return top;
}

function recordsFor(card: StatCard, P: Prepared, ctx: Ctx, range: Range, points: Point[], unit: string, kind: ValueKind): NonNullable<CardResult['records']> {
	const out: NonNullable<CardResult['records']> = [];
	// "Lowest" cards, and what is better when it is less, count the smallest number as the best.
	const lower = card.overTime === 'min' || lessIsBetter(card, P, ctx);
	const best = (ps: Point[]) =>
		ps.reduce<Point | null>((a, p) => (!a || (lower ? p.value < a.value : p.value > a.value) ? p : a), null);
	const byPeriod = (ps: Point[], b: 'day' | 'week') => {
		const m = new Map<string, { v: number; date: ISODate }>();
		for (const p of ps) {
			const k = bucketOf(p.date, b);
			const cur = m.get(k.key) ?? { v: 0, date: k.from };
			cur.v += p.value;
			m.set(k.key, cur);
		}
		// The best day or week is the lowest where less is better, as the best log is.
		return [...m.values()].reduce<{ v: number; date: ISODate } | null>((a, x) => (!a || (lower ? x.v < a.v : x.v > a.v) ? x : a), null);
	};
	const taskId = card.what.source === 'task' ? card.what.taskId : card.what.source === 'field' && card.what.metrics.length ? P.metrics.get(card.what.metrics[0])?.taskId ?? null : null;
	const listed = taskId ? ctx.settings.measures.filter((m) => m.record && !m.off && fits(m, P.metricsByTask.get(taskId) ?? [])) : [];
	if (taskId && listed.length) {
		const t = { ...card, what: { ...card.what, source: 'task' as const, taskId } };
		const logs = (P.logsByTask.get(taskId) ?? []).filter((l) => l.occ.date >= range.from && l.occ.date <= range.to && scope(t, P, ctx).logOk(l));
		// What a single set did comes first, then what the sets did together.
		const rank = (m: CustomMeasure) => (ofOneSet(m) ? 0 : m.per === 'set' && m.combine === 'max' ? 1 : 2);
		for (const m of [...listed].sort((a, b) => rank(a) - rank(b))) {
			const top = ofOneSet(m) ? bestSet(m, logs, P) : bestLog(perLogOf(m), m.better === 'less', logs, P, ctx);
			if (top) out.push({ label: top.label ?? m.record!, value: round(top.v)!, unit: unitText(m, P, taskId), kind: m.kind ?? 'number', date: top.date, occId: top.occId });
		}
		const most = bestLog('sets', false, logs, P, ctx);
		if (most) out.push({ label: 'Most sets in a session', value: round(most.v)!, unit: 'sets', kind: 'count', date: most.date, occId: most.occId });
		return out;
	}
	if (card.what.source === 'outcomes') {
		const h = singleHabit(card, P, ctx);
		if (h) {
			const s = streaksFor({ ...card, filter: { ...card.filter, habits: [h.id] } }, P, ctx)[0];
			if (s?.best !== null && s?.best !== undefined) out.push({ label: 'Longest streak', value: s.best, unit: s.unit === 'percent' ? '%' : 'in a row', kind: 'count', date: null, occId: null });
		}
		const done = points.filter((p) => p.value > 0);
		const wk = byPeriod(done, 'week');
		if (wk) out.push({ label: 'Most in one week', value: round(wk.v)!, unit, kind, date: wk.date, occId: null });
		out.push({ label: 'Total in range', value: done.length, unit: 'times', kind: 'count', date: null, occId: null });
		return out;
	}
	const b = best(points);
	if (b) out.push({ label: 'Best log', value: round(b.value)!, unit, kind, date: b.date, occId: b.occId });
	if (ADDS_UP.includes(card.overTime) || card.overTime === 'sum') {
		const d = byPeriod(points, 'day');
		if (d) out.push({ label: 'Best day', value: round(d.v)!, unit, kind, date: d.date, occId: null });
		const w = byPeriod(points, 'week');
		if (w) out.push({ label: 'Best week', value: round(w.v)!, unit, kind, date: w.date, occId: null });
	}
	return out;
}

/** The plan's Task a log was done instead of: its Slot's own, when another Task was swapped in for the day; else null. */
export const insteadOf = (l: Log, P: Prepared): string | null => (l.slot?.taskId && l.slot.taskId !== l.task.id ? (P.tasks.get(l.slot.taskId)?.name ?? null) : null);

/** "80 kg × 6, 6, 6, 5" for sets with the same weight, otherwise each set in full. */
export function describeLog(l: Log, P: Prepared): string {
	const ms = P.metricsByTask.get(l.task.id) ?? [];
	const rep = ms.filter((m) => m.repeats);
	const single = ms.filter((m) => !m.repeats);
	const fmt = (m: DsMetric, v: unknown) => {
		if (v === true) return m.name;
		if (!filled(v)) return null;
		// A text field can hold a whole journal entry: its start is enough here.
		if (m.type === 'text' && typeof v === 'string') return excerpt(v, 80);
		if (m.type === 'choice') return partsSaid(l.single, m.id, (id) => optionName(m.choices, id), (m.choices ?? []).map((o) => o.id)) ?? optionName(m.choices, v);
		return `${v}${m.unit ? ` ${m.unit}` : ''}`;
	};
	const parts: string[] = [];
	const [first, second] = inReadingOrder(rep);
	const rowText = (s: Values) => withFailed(joinRow(rep.map((m) => ({ text: fmt(m, s[m.id]) ?? '', times: m.times }))), s);
	if (l.sets.some(kindOf)) {
		// "warm-up 6 kg × 10, 12 kg × 10 ↓ 10 kg × 8".
		parts.push(setTexts(l.sets, (x) => rowText(x) || '–').join(', '));
	} else if (rep.length === 2 && second.times && second.type === 'count') {
		// "80 kg × 6, 6, 6": the count alone while what it counts stays the same.
		const groups: { w: string; reps: string[] }[] = [];
		for (const s of l.sets) {
			const w = fmt(first, s[first.id]) ?? '–';
			const n = withFailed(filled(s[second.id]) ? String(s[second.id]) : '–', s);
			const last = groups.at(-1);
			if (last && last.w === w) last.reps.push(n);
			else groups.push({ w, reps: [n] });
		}
		if (groups.length) parts.push(groups.map((g) => `${g.w} × ${g.reps.join(', ')}`).join(' · '));
	} else if (rep.length) {
		const sets = l.sets.map(rowText).filter(Boolean);
		if (sets.length) parts.push(sets.join(', '));
	}
	const singles = single.map((m) => fmt(m, l.single[m.id])).filter(Boolean);
	if (singles.length) parts.push(singles.join(' · '));
	if (l.subsTotal) parts.push(`${Math.min(l.subsDone, l.subsTotal)} of ${l.subsTotal} ${l.subsTotal === 1 ? 'step' : 'steps'}`);
	return parts.join(' · ') || 'Done';
}

function sessionsFor(card: StatCard, P: Prepared, ctx: Ctx, range: Range): NonNullable<CardResult['sessions']> {
	const sc = scope(card, P, ctx);
	const taskIds = card.what.taskId
		? [card.what.taskId]
		: card.what.source === 'field'
			? [...new Set(fieldsFor(card, P, ctx).metrics.map((m) => m.taskId))]
			: [];
	const logs = (taskIds.length ? taskIds.flatMap((t) => P.logsByTask.get(t) ?? []) : P.logs.filter((l) => card.what.source === 'outcomes'))
		.filter((l) => l.occ.date >= range.from && l.occ.date <= range.to && sc.logOk(l))
		.sort((a, b) => b.occ.date.localeCompare(a.occ.date) || (b.occ.time ?? '').localeCompare(a.occ.time ?? ''));
	return logs.slice(0, card.look.top).map((l) => {
		const sets = addsIn(l.sets);
		return {
			date: l.occ.date,
			occId: l.occ.id,
			habit: l.habit.name,
			task: l.task.name,
			instead: insteadOf(l, P),
			text: describeLog(l, P),
			...(sets.length && sets.length < l.sets.length ? { counted: describeLog({ ...l, sets }, P) } : {}),
			met: targetMetOfLog(l, P)
		};
	});
}

function streaksFor(card: StatCard, P: Prepared, ctx: Ctx): NonNullable<CardResult['streaks']> {
	const sc = scope(card, P, ctx);
	// Slips cards show breaking habits only; habit outcome cards show both kinds.
	const hs = P.ds.habits
		.filter((h) => shownHere(card, h) && counts(h) && sc.habitOnlyOk(h) && (card.what.source !== 'slips' || h.direction === 'break'))
		.slice(0, card.look.top);
	const from = addDays(ctx.today, -27);
	return hs.map((h) => {
		if (h.direction === 'break' && h.limit) {
			// Reduce mode: periods in a row within the limit, the same count as Today.
			const l = h.limit;
			const slips = P.ds.slips.filter((s) => s.habitId === h.id);
			const current = withinStreak(l, slips, h.startDate, ctx.today, P.ds.dayStart);
			const step = l.period === 'week' ? 7 : 1;
			let best = 0;
			let run = 0;
			for (let d = l.period === 'week' ? weekStart(h.startDate) : h.startDate; d <= ctx.today; d = addDays(d, step)) {
				run = periodWithin(l, slips, d, l.period, P.ds.dayStart) ? run + 1 : 0;
				best = Math.max(best, run);
			}
			const slipDays = new Set(slips.map((s) => s.date));
			const strip = [];
			for (let d = from; d <= ctx.today; d = addDays(d, 1))
				strip.push({ date: d, status: d < h.startDate ? 'rest' : !slipDays.has(d) ? 'clean' : withinOn(l, slips, d, P.ds.dayStart) ? 'within' : 'slip' });
			return { habitId: h.id, name: h.name, current, unit: l.period === 'week' ? ('withinWeeks' as const) : ('withinDays' as const), best, atRisk: false, strip };
		}
		if (h.direction === 'break') {
			// The same counts as Today and the habit page.
			const slipDates = P.ds.slips.filter((s) => s.habitId === h.id).map((s) => s.date);
			const slipDays = new Set(slipDates);
			const current = Math.max(daysSinceSlip(slipDates, h.startDate, ctx.today), 0);
			const best = Math.max(longestRun(slipDates, h.startDate, ctx.today), current);
			const strip = [];
			for (let d = from; d <= ctx.today; d = addDays(d, 1))
				strip.push({ date: d, status: d < h.startDate ? 'rest' : slipDays.has(d) ? 'slip' : 'clean' });
			return { habitId: h.id, name: h.name, current, unit: 'days' as const, best, atRisk: false, strip };
		}
		const marks: Mark[] = (P.occsByHabit.get(h.id) ?? []).filter((o) => o.date <= ctx.today).map((o) => ({ date: o.date, status: o.status, level: o.level }));
		const r = streak(marks, h.streakRule, { minimumCounts: h.minimumCounts, today: ctx.today });
		const longest = r.unit === 'streak' ? bestStreak(marks, h.streakRule, { minimumCounts: h.minimumCounts }) : null;
		const best = longest === null ? null : Math.max(longest, r.value);
		const cells = chainCells(marks, h.streakRule, from, ctx.today, ctx.today);
		return {
			habitId: h.id,
			name: h.name,
			current: r.value,
			unit: r.unit,
			best,
			atRisk: r.atRisk,
			strip: cells.map((c) => ({ date: c.date, status: c.cell.kind === 'missed' && c.cell.forgiven ? 'forgiven' : c.cell.kind }))
		};
	});
}

// ---------- drill down ----------

export interface DrillRow {
	date: ISODate;
	value: number;
	occId: string | null;
	habit: string;
	task: string | null;
	text: string | null;
}

/** The logs behind a number: a whole card, one bucket, or one series in one bucket. */
export function drill(card: StatCard, P: Prepared, ctx: Ctx, range: Range, seriesKey: string | null): DrillRow[] {
	const share = SHARE_MEASURES.includes(card.perLog);
	const ps = pointsFor(card, P, ctx, range).filter((p) => !seriesKey || seriesKey === 'all' || p.series.some((s) => s.key === seriesKey));
	const logBy = new Map(P.logs.map((l) => [`${l.occ.id}|${l.task.id}`, l]));
	return ps
		.sort((a, b) => b.date.localeCompare(a.date))
		.slice(0, 200)
		.map((p) => {
			const l = p.occId && p.taskId ? logBy.get(`${p.occId}|${p.taskId}`) : undefined;
			return {
				date: p.date,
				value: round(share ? p.value * 100 : p.value)!,
				occId: p.occId,
				habit: P.habits.get(p.habitId)?.name ?? '',
				task: p.taskId ? (P.tasks.get(p.taskId)?.name ?? null) : null,
				text: l ? describeLog(l, P) : null
			};
		});
}

/** Rows for a CSV of a card: one row per bucket and series. */
export function cardCsv(card: StatCard, r: CardResult): string[][] {
	const head = ['From', 'To', 'Series', `Value${r.unit ? ` (${r.unit})` : ''}`];
	if (r.series.length && r.buckets.length) {
		const rows = r.buckets.flatMap((b, i) => r.series.map((s) => [b.from, b.to, s.label || card.title || 'All', s.values[i] === null ? '' : String(s.values[i])]));
		return [head, ...rows];
	}
	if (r.days) return [['Date', `Value${r.unit ? ` (${r.unit})` : ''}`, 'Status'], ...r.days.map((d) => [d.date, d.value === null ? '' : String(d.value), d.status ?? ''])];
	if (r.rows) return [['Series', 'Total', 'Best', 'Last', 'Last date', 'Logs'], ...r.rows.map((x) => [x.label, String(x.total ?? ''), String(x.best ?? ''), String(x.last ?? ''), x.lastDate ?? '', String(x.logs)])];
	if (r.breakdown) return [['Series', 'Value', 'Share'], ...r.breakdown.map((x) => [x.label, String(x.value), (x.share * 100).toFixed(1) + '%'])];
	if (r.records) return [['Record', 'Value', 'Unit', 'Date'], ...r.records.map((x) => [x.label, String(x.value), x.unit, x.date ?? ''])];
	if (r.sessions) return [['Date', 'Habit', 'Task', 'What was done', 'Target met'], ...r.sessions.map((s) => [s.date, s.habit, s.task, s.text, s.met === null ? '' : s.met === 1 ? 'yes' : s.met === 0 ? 'no' : 'partly'])];
	if (r.grid) return [['Weekday', ...r.grid.cols], ...r.grid.rows.map((row, i) => [row, ...r.grid!.values[i].map((v) => (v === null ? '' : String(v)))])];
	if (r.goalRows) return [['Series', 'Value', 'Goal', 'Period'], ...r.goalRows.map((g) => [g.label || 'All', String(g.value ?? ''), String(g.goal ?? ''), g.period])];
	if (r.streaks) return [['Habit', 'Current', 'Best'], ...r.streaks.map((s) => [s.name, String(s.current), String(s.best ?? '')])];
	return [head, [r.range.from, r.range.to, card.title || 'All', r.total === null ? '' : String(r.total)]];
}

/** A cell a spreadsheet would run as a formula (=, +, -, @) gets a leading ' unless it is a plain number. */
const safeCell = (c: string) => (/^[=+\-@\t\r]/.test(c) && !/^[-+]?\d+(\.\d+)?$/.test(c) ? `'${c}` : c);

export const toCsv = (rows: string[][]) =>
	rows
		.map((r) =>
			r
				.map(safeCell)
				.map((c) => (/[",\n]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c))
				.join(',')
		)
		.join('\n') + '\n';

/** Today for the board: the same helpers, re-exported for the page. */
export { toDays, fromDays };
