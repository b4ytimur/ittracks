// Progress of logs ("3 of 6 glasses", "2 of 4 steps") for many Occurrences at once,
// and the +1 button on Today that counts toward a habit's one target.
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, lt } from 'drizzle-orm';
import { db } from './db';
import { entry, habit, metric, occurrence, slot, task, type SlotGoals } from './db/schema';
import { getUnits } from './settings';
import { positionsFor } from './positions';
import { worksOut } from './worked-out';
import { place, slotOfPath, type Position } from '#lib/engine/parts.ts';
import { isTick } from '#lib/engine/groups.ts';
import { meetsLevel, ownsLevel, placesAt, type PlaceLog } from '#lib/engine/levels.ts';
import { amountTarget, easierThan, timeField, isPartial, loggedValue, meets, progressOf, verdict, type Progress, type ProgressMetric, type ProgressSlot, type Verdict } from '#lib/engine/progress.ts';
import { defaultStep } from '#lib/task-types.ts';
import { STARTER, TIME_BASE, effectiveUnit, type UnitTable } from '#lib/units.ts';
import { activeOptions, type ChoiceOption } from '#lib/options.ts';
import { SPLIT, fitSplit, partsOf, withParts, type Parts } from '#lib/parts.ts';
import type { Level } from '#lib/engine/streak.ts';

interface OccRow {
	id: string;
	variantId: string | null;
	picks: Record<string, string> | null;
	level: Level | null;
	status: string;
	/** The targets the Slots had when they changed later; null when today's still apply. */
	goals?: Record<string, SlotGoals> | null;
	kept?: Record<string, SlotGoals> | null;
}

type Goals = Pick<SlotGoals, 'targets' | 'minTargets' | 'stretchTargets'>;

/** Targets at a level, falling back to Target for Metrics the level doesn't set. */
export function targetsAt(s: Goals, level: Level | null): Record<string, number> {
	return {
		...(s.targets ?? {}),
		...((level === 'minimum' ? s.minTargets : level === 'stretch' ? s.stretchTargets : null) ?? {})
	};
}

/** What a Slot aimed for in one log: the targets kept with the log, else the Slot's own. */
export const goalsOf = (s: typeof slot.$inferSelect, o: { goals?: Record<string, SlotGoals> | null }): Goals => o.goals?.[s.id] ?? s;

/**
 * The places in each Occurrence's log (each Slot's Task and the parts inside it), with what
 * each one has and aims for. `level` measures against another level than the one logged
 * (null is Target).
 */
function slotsFor(occs: OccRow[], level?: (o: OccRow) => Level | null): Map<string, ProgressSlot[]> {
	const positions = positionsFor(occs);
	const taskIds = [...new Set([...positions.values()].flat().map((p) => p.taskId))];
	const metrics = taskIds.length
		? db
				.select({ id: metric.id, taskId: metric.taskId, name: metric.name, type: metric.type, unit: metric.unit, repeats: metric.repeats, step: metric.step, better: metric.better })
				.from(metric)
				// A log is measured by the fields it asks for: archived ones are kept for History only.
				.where(and(inArray(metric.taskId, taskIds), eq(metric.archived, false)))
				.orderBy(asc(metric.sortOrder))
				.all()
		: [];
	const metricsOf = new Map<string, ProgressMetric[]>();
	for (const m of metrics) metricsOf.set(m.taskId, [...(metricsOf.get(m.taskId) ?? []), m]);
	const out = new Map<string, ProgressSlot[]>();
	for (const o of occs) {
		const lv = level ? level(o) : o.level;
		const all = positions.get(o.id) ?? [];
		// A short day is the places its level holds (engine/levels.ts): a Minimum log is measured by the Minimum's plan.
		const held = placesAt(all, lv, (p) => !p.kids && !metricsOf.get(p.taskId)?.length);
		out.set(
			o.id,
			all
				.filter((p) => held.has(p.path))
				.map((p) => ({
					path: p.path,
					taskId: p.taskId,
					metrics: metricsOf.get(p.taskId) ?? [],
					kids: p.kids,
					targets: targetsAt(p, lv)
				}))
		);
	}
	return out;
}

/** Progress of each Occurrence by id; ones with nothing worth saying are left out. */
export function progressFor(occs: OccRow[]): Map<string, Progress> {
	const out = new Map<string, Progress>();
	if (!occs.length) return out;
	const slots = slotsFor(occs);
	const entries = db
		.select({ occurrenceId: entry.occurrenceId, taskId: entry.taskId, path: entry.path, values: entry.values })
		.from(entry)
		.where(inArray(entry.occurrenceId, occs.map((o) => o.id)))
		.orderBy(asc(entry.sortOrder))
		.all();
	for (const o of occs) {
		const p = progressOf(slots.get(o.id) ?? [], entries.filter((e) => e.occurrenceId === o.id), o.status);
		if (p) out.set(o.id, p);
	}
	return out;
}

const occCols = {
	id: occurrence.id,
	habitId: occurrence.habitId,
	date: occurrence.date,
	variantId: occurrence.variantId,
	picks: occurrence.picks,
	level: occurrence.level,
	status: occurrence.status,
	goals: occurrence.goals
};

/** Progress by Occurrence id, looking the Occurrences up first. */
export function progressForIds(ids: string[]): Map<string, Progress> {
	if (!ids.length) return new Map();
	const occs = [];
	for (let i = 0; i < ids.length; i += 900) occs.push(...db.select(occCols).from(occurrence).where(inArray(occurrence.id, ids.slice(i, i + 900))).all());
	return progressFor(occs);
}

/**
 * How each log with something in it counts under its habit's rule (see engine/progress.ts
 * `verdict`). Logs with nothing in them are left out: a plain Done counts, and an untouched
 * day is a miss (or ignored) as settling decides.
 */
export function verdictsFor(ids: string[]): Map<string, Verdict> {
	const out = new Map<string, Verdict>();
	if (!ids.length) return out;
	const occs: (OccRow & { habitId: string })[] = [];
	for (let i = 0; i < ids.length; i += 900) occs.push(...db.select(occCols).from(occurrence).where(inArray(occurrence.id, ids.slice(i, i + 900))).all());
	const withEntries = new Set<string>();
	for (let i = 0; i < occs.length; i += 900)
		for (const e of db
			.selectDistinct({ id: entry.occurrenceId })
			.from(entry)
			.where(inArray(entry.occurrenceId, occs.slice(i, i + 900).map((o) => o.id)))
			.all())
			withEntries.add(e.id);
	const logged = occs.filter((o) => withEntries.has(o.id));
	if (!logged.length) return out;
	const habits = new Map(
		db
			.select({ id: habit.id, minimumCounts: habit.minimumCounts, levels: habit.levels })
			.from(habit)
			.where(inArray(habit.id, [...new Set(logged.map((o) => o.habitId))]))
			.all()
			.map((h) => [h.id, h])
	);
	// Measured against the Target whatever level was logged, and against the Minimum.
	const atTarget = slotsFor(logged, () => null);
	const atMinimum = slotsFor(logged, () => 'minimum');
	const entriesOf = new Map<string, { taskId: string; path: string | null; values: Record<string, unknown> }[]>();
	for (let i = 0; i < logged.length; i += 900)
		for (const e of db
			.select({ occurrenceId: entry.occurrenceId, taskId: entry.taskId, path: entry.path, values: entry.values })
			.from(entry)
			.where(inArray(entry.occurrenceId, logged.slice(i, i + 900).map((o) => o.id)))
			.orderBy(asc(entry.sortOrder))
			.all()) {
			const list = entriesOf.get(e.occurrenceId) ?? [];
			list.push(e);
			entriesOf.set(e.occurrenceId, list);
		}
	for (const o of logged) {
		const h = habits.get(o.habitId);
		const mine = entriesOf.get(o.id) ?? [];
		const t = progressOf(atTarget.get(o.id) ?? [], mine, 'due');
		// The habit has a Minimum when Levels are on and it sets a lower number to reach.
		const m = h?.levels?.enabled ? progressOf(atMinimum.get(o.id) ?? [], mine, 'due') : null;
		const hasMinimum = !!m && !!t && m.kind === 'amount' && t.kind === 'amount' && easierThan(m.target, t.target, t.less);
		out.set(o.id, verdict(t, hasMinimum ? m : undefined, h?.minimumCounts ?? true));
	}
	return out;
}

/** What each place of these logs holds (engine/levels.ts), by Occurrence: its Tasks' numbers, its sets and its ticks. */
function placeLogs(occs: OccRow[]): Map<string, { places: Position[]; at: (p: { path: string }) => PlaceLog; logged: boolean }> {
	const positions = positionsFor(occs);
	const taskIds = [...new Set([...positions.values()].flat().map((p) => p.taskId))];
	const fields = new Map<string, { id: string; type: string; repeats: boolean; better: string | null }[]>();
	const entries = new Map<string, { taskId: string; path: string | null; values: Record<string, unknown> }[]>();
	for (let i = 0; i < taskIds.length; i += 900)
		for (const m of db
			.select({ id: metric.id, taskId: metric.taskId, type: metric.type, repeats: metric.repeats, better: metric.better })
			.from(metric)
			.where(and(inArray(metric.taskId, taskIds.slice(i, i + 900)), eq(metric.archived, false)))
			.all())
			fields.set(m.taskId, [...(fields.get(m.taskId) ?? []), m]);
	const ids = occs.map((o) => o.id);
	for (let i = 0; i < ids.length; i += 900)
		for (const e of db
			.select({ occurrenceId: entry.occurrenceId, taskId: entry.taskId, path: entry.path, values: entry.values })
			.from(entry)
			.where(inArray(entry.occurrenceId, ids.slice(i, i + 900)))
			.orderBy(asc(entry.sortOrder))
			.all())
			entries.set(e.occurrenceId, [...(entries.get(e.occurrenceId) ?? []), e]);
	return new Map(
		occs.map((o) => {
			const places = positions.get(o.id) ?? [];
			const mine = entries.get(o.id) ?? [];
			const { at, orphans } = place(places, mine);
			const byPath = new Map(
				places.map((p): [string, PlaceLog] => {
					const here = (at.get(p.path) ?? []).map((e) => e.values);
					const own = fields.get(p.taskId) ?? [];
					return [
						p.path,
						{
							fields: own.filter((m) => m.type === 'number' || m.type === 'count' || m.type === 'duration').map((m) => ({ id: m.id, repeats: m.repeats, less: m.better === 'less' })),
							rows: here.filter((v) => v._summary !== true && !isTick(v)),
							once: here.find((v) => v._summary === true) ?? {},
							other: orphans.filter((e) => e.path === p.path && e.values._summary !== true).length,
							tickOnly: !p.kids && !own.length,
							ticked: here.length > 0
						}
					];
				})
			);
			return [o.id, { places, at: (p: { path: string }) => byPath.get(p.path)!, logged: mine.length > 0 }];
		})
	);
}

/**
 * The level a log reached, for a habit with Levels: the highest one whose numbers, sets and ticks it holds all of
 * (engine/levels.ts), whatever level was picked; one short of all of them has the lowest. Undefined when that can't be
 * told from what is logged (nothing logged, or the level picked is only a name here, with nothing of its own to reach),
 * so the level picked stays; a Stretch that wasn't reached is never one. Where less is better, each level is a most.
 */
export function levelReached(occurrenceId: string): Level | undefined {
	const o = db.select(occCols).from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!o) return undefined;
	const levels = db.select({ levels: habit.levels }).from(habit).where(eq(habit.id, o.habitId)).get()?.levels;
	if (!levels?.enabled) return undefined;
	const { places, at, logged } = placeLogs([o]).get(o.id)!;
	if (!logged) return undefined;
	const own = { minimum: ownsLevel(places, 'minimum'), stretch: ownsLevel(places, 'stretch') };
	if (!own.minimum && !own.stretch) return undefined;
	// A level that is only a name here stays as picked, but a Stretch still takes all of the Target.
	const nameOnly = (o.level === 'minimum' || o.level === 'stretch') && !own[o.level];
	if (nameOnly && (o.level === 'minimum' || meetsLevel(places, null, at))) return undefined;
	const one = amountLevels(o);
	if (one) {
		// A Minimum or Stretch that isn't easier or harder than the Target is no level of its own.
		own.minimum &&= one.minimum;
		own.stretch &&= one.stretch;
		if (!own.minimum && !own.stretch) return undefined;
	}
	if (own.stretch && meetsLevel(places, 'stretch', at)) return 'stretch';
	if (meetsLevel(places, null, at)) return 'target';
	if (own.minimum && meetsLevel(places, 'minimum', at)) return 'minimum';
	// Short of all of them, on a day that counts anyway: the lowest there is.
	return own.minimum ? 'minimum' : o.level === 'stretch' ? 'target' : undefined;
}

/** For a log with one number to reach: whether its Minimum asks less than its Target, and its Stretch more. Null for any other log. */
function amountLevels(o: OccRow): { minimum: boolean; stretch: boolean } | null {
	const at = (lv: Level | null) => amountTarget(slotsFor([o], () => lv).get(o.id) ?? []);
	const t = at(null);
	if (!t) return null;
	const less = t.metric.better === 'less';
	const [m, s] = [at('minimum'), at('stretch')];
	return { minimum: !!m && easierThan(m.target, t.target, less), stretch: !!s && easierThan(t.target, s.target, less) };
}

/** Of these done logs, the ones that hold values but not all their Target asks for (a day short of its plan). */
export function shortOfTarget(ids: string[]): Set<string> {
	const occs: OccRow[] = [];
	for (let i = 0; i < ids.length; i += 900) occs.push(...db.select(occCols).from(occurrence).where(inArray(occurrence.id, ids.slice(i, i + 900))).all());
	const out = new Set<string>();
	for (const [id, l] of placeLogs(occs)) if (l.logged && !meetsLevel(l.places, null, l.at)) out.add(id);
	return out;
}

/** Keep the level a done log reached (levelReached) with it, after its values changed. */
export function keepLevel(occurrenceId: string) {
	const lv = levelReached(occurrenceId);
	if (lv !== undefined) db.update(occurrence).set({ level: lv === 'target' ? null : lv }).where(eq(occurrence.id, occurrenceId)).run();
}

/**
 * A log was finished (Finish, Done, Same as last): it is done when it counts under its
 * habit's rule, at the level its values reached. One that falls short stays open today, and is
 * missed on a day that is over. Its values stay either way. Returns the status it ends with.
 */
export function finishAs(occurrenceId: string, today: string): 'done' | 'due' | 'missed' | 'skipped' {
	const o = db.select({ status: occurrence.status, date: occurrence.date }).from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!o) return 'due';
	if (o.status !== 'done') return o.status;
	if (verdictsFor([occurrenceId]).get(occurrenceId) !== 'short') {
		keepLevel(occurrenceId);
		return o.status;
	}
	const status = o.date < today ? ('missed' as const) : ('due' as const);
	db.update(occurrence).set({ status, finishedAt: null }).where(eq(occurrence.id, occurrenceId)).run();
	return status;
}

/**
 * Judge logs again by their habit's rule, after the rule changed: a past log with something
 * in it is done when it counts and missed when it falls short. `before` limits it to days
 * that are over.
 */
export const rejudge = worksOut(function rejudge(habitId: string, before: string) {
	const rows = db
		.select({ id: occurrence.id, status: occurrence.status })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, habitId), lt(occurrence.date, before), inArray(occurrence.status, ['done', 'missed'])))
		.all();
	const v = verdictsFor(rows.map((r) => r.id));
	const toDone = rows.filter((r) => r.status === 'missed' && v.has(r.id) && v.get(r.id) !== 'short').map((r) => r.id);
	const toMissed = rows.filter((r) => r.status === 'done' && v.get(r.id) === 'short').map((r) => r.id);
	if (toDone.length) db.update(occurrence).set({ status: 'done' }).where(inArray(occurrence.id, toDone)).run();
	if (toMissed.length) db.update(occurrence).set({ status: 'missed', finishedAt: null }).where(inArray(occurrence.id, toMissed)).run();
});

/** How much one tap of +1 adds: the Metric's own step, else a sensible one for its type. */
export const plusStep = (m: { type: string; unit: string | null; step: number | null }, units: UnitTable) =>
	m.step ?? defaultStep(m.type, m.unit, units);

/** Each Metric's step by id, for a raise by steps (engine/progression.ts). */
export function stepsOf(metricIds: string[], q: Pick<typeof db, 'select'> = db): Record<string, number> {
	if (!metricIds.length) return {};
	const rows = q
		.select({ id: metric.id, type: metric.type, unit: metric.unit, step: metric.step, accountId: task.accountId })
		.from(metric)
		.innerJoin(task, eq(metric.taskId, task.id))
		.where(inArray(metric.id, [...new Set(metricIds)]))
		.all();
	// Fields of one habit: one account.
	const units = rows.length ? getUnits(rows[0].accountId) : STARTER;
	return Object.fromEntries(rows.map((m) => [m.id, plusStep(m, units)]));
}

/**
 * Put `value` in a log's once-per-log field (`at`, the log's one Task) and judge the log by it, for +1 and the focus
 * timer. With a `target` (the one number the log counts toward), reaching it finishes the log, and dropping below `keeps`
 * (the target, or the Minimum of a log finished at its Minimum) on a log that was finished puts it back to due when
 * `back` (a step taken back). Where less is better the day stays open (it is judged when it ends), and going over the
 * most puts a finished log back to due. With no target the value only adds up. On a day that is over (before `today`)
 * there is nothing left to wait for: the log is judged by the habit's rule at once, done when it counts and missed when
 * it falls short, as Finish does. Other saved values are kept, a done log keeps the level its number reached, and a step
 * back to 0 takes the value away again, so nothing is left that nobody logged. Whether the log is done now.
 */
function putLogged(
	o: typeof occurrence.$inferSelect,
	at: { taskId: string; path: string },
	m: ProgressMetric,
	value: number,
	target: number | null,
	mine: (typeof entry.$inferSelect)[],
	back: boolean,
	today?: string,
	more?: (values: Record<string, unknown>) => Record<string, unknown>,
	keeps: number | null = target
): boolean {
	const less = m.better === 'less';
	const ended = !!today && o.date < today;
	const stays = o.status === 'done' && (keeps === null || meets(value, keeps, less) || !(back || less));
	const done = stays || (target !== null && !less && meets(value, target, less));
	db.transaction((tx) => {
		const summary = mine.find((e) => e.taskId === at.taskId && e.values._summary);
		const values = { ...(summary?.values ?? { _summary: true }), [m.id]: value };
		const put = more ? more(values) : values;
		// Time taken off leaves no part with more than what is left.
		const next = back && m.type === 'duration' ? fitSplit(put, value) : put;
		const only = back && value === 0 && !less && Object.entries(next).every(([k, v]) => k === '_summary' || k === m.id || k === SPLIT || v === null || v === undefined || v === '');
		if (summary && only) tx.delete(entry).where(eq(entry.id, summary.id)).run();
		else if (summary) tx.update(entry).set({ values: next, path: at.path }).where(eq(entry.id, summary.id)).run();
		else if (!only) tx.insert(entry).values({ id: randomUUID(), occurrenceId: o.id, taskId: at.taskId, path: at.path, values: next, sortOrder: mine.length }).run();
		if (ended) return;
		if (done && o.status !== 'done') tx.update(occurrence).set({ status: 'done', finishedAt: new Date() }).where(eq(occurrence.id, o.id)).run();
		if (!done && o.status === 'done') tx.update(occurrence).set({ status: 'due', finishedAt: null }).where(eq(occurrence.id, o.id)).run();
	});
	if (!ended) {
		if (done) keepLevel(o.id);
		return done;
	}
	// Skipped days (a pause) stay skipped unless the log now counts. Nothing left in it is a day nobody logged.
	const counts = !!db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, o.id)).get() && verdictsFor([o.id]).get(o.id) !== 'short';
	if (counts && o.status !== 'done') db.update(occurrence).set({ status: 'done', finishedAt: o.finishedAt ?? new Date() }).where(eq(occurrence.id, o.id)).run();
	if (!counts && (o.status === 'done' || o.status === 'due')) db.update(occurrence).set({ status: 'missed', finishedAt: null }).where(eq(occurrence.id, o.id)).run();
	if (counts) keepLevel(o.id);
	return counts;
}

/** The level a log's number counts toward: the one picked while it is open; a finished one is measured by its Target. */
const towards = (o: OccRow): Level | null => (o.status === 'due' ? o.level : null);
/** What a finished log must still hold to stay finished: its Target, or its Minimum when it was finished at that. */
const keepsAt = (o: OccRow, target: number | null): number | null =>
	o.status === 'done' && o.level === 'minimum' ? (amountTarget(slotsFor([o], () => 'minimum').get(o.id) ?? [])?.target ?? target) : target;

const entriesOf = (occurrenceId: string) => db.select().from(entry).where(eq(entry.occurrenceId, occurrenceId)).orderBy(asc(entry.sortOrder)).all();
const accountOf = (o: { habitId: string }) => db.select({ a: habit.accountId }).from(habit).where(eq(habit.id, o.habitId)).get()!.a;

/**
 * +1 from Today, for a habit with one number to reach: add one step to the value logged so
 * far (or take one away with `by: -1`), and judge the log by it (putLogged).
 */
export function plusOne(
	occurrenceId: string,
	by: 1 | -1 = 1,
	today?: string
): { value: number; target: number; unit: string; done: boolean; less: boolean } | null {
	const o = db.select().from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!o) return null;
	const slots = slotsFor([o], towards).get(o.id) ?? [];
	const amount = amountTarget(slots);
	if (!amount) return null;
	const m = amount.metric;
	const mine = entriesOf(o.id);
	const before = loggedValue(mine, amount.slot.taskId, m.id);
	const step = plusStep(m, getUnits(accountOf(o)));
	const value = Math.max(0, Math.round((before + by * step) * 1000) / 1000);
	const done = putLogged(o, amount.slot, m, value, amount.target, mine, by < 0, today, undefined, keepsAt(o, amount.target));
	const unit = m.unit || (m.type === 'duration' ? 'min' : m.name.toLowerCase());
	return { value, target: amount.target, unit, done, less: m.better === 'less' };
}

/** What a log's time field holds and counts toward, for the focus timer (engine/progress.ts timeField). */
export interface Timed {
	/** In the field's own unit. */
	value: number;
	target: number | null;
	unit: string;
	done: boolean;
	/** The field, and the Task of the top-level Slot that holds it: where a log page shows the timer (Log.svelte). */
	metricId: string;
	taskId: string;
	/** The Task's Choice that picks several, whose options the timer shows as parts, with each one's time so far (lib/parts.ts). */
	parts: { metricId: string; name: string; options: { id: string; name: string }[]; split: Parts } | null;
	/** Else the Choices of one option the time could be split by, once one picks several (the timer offers each). */
	splitBy: { metricId: string; name: string }[];
}

interface ChoiceRow {
	id: string;
	taskId: string;
	name: string;
	choices: ChoiceOption[] | null;
	several: boolean;
	repeats: boolean;
	scores: Record<string, number> | null;
}

/** The Choices of these Tasks, in order, as the timer's parts read them. */
function choicesOf(taskIds: string[]): ChoiceRow[] {
	if (!taskIds.length) return [];
	return db
		.select({ id: metric.id, taskId: metric.taskId, name: metric.name, choices: metric.choices, several: metric.several, repeats: metric.repeats, scores: metric.scores })
		.from(metric)
		.where(and(inArray(metric.taskId, [...new Set(taskIds)]), eq(metric.type, 'choice'), eq(metric.archived, false)))
		.orderBy(asc(metric.sortOrder))
		.all();
}

/**
 * The parts of a log's time (lib/parts.ts): the first Choice of its Task that picks several, with what the log holds in
 * it. Without one, the Choices of one option that could (logged once, two options or more, and no numbers: a scored
 * rating isn't something time is spent on).
 */
function partsAt(choices: ChoiceRow[], taskId: string, summary: Record<string, unknown> | undefined): Pick<Timed, 'parts' | 'splitBy'> {
	const mine = choices.filter((c) => c.taskId === taskId && !c.repeats && activeOptions(c.choices).length >= 2);
	const several = mine.find((c) => c.several);
	if (several)
		return {
			parts: { metricId: several.id, name: several.name, options: activeOptions(several.choices).map(({ id, name }) => ({ id, name })), split: partsOf(summary, several.id) },
			splitBy: []
		};
	return { parts: null, splitBy: mine.filter((c) => !Object.keys(c.scores ?? {}).length).map((c) => ({ metricId: c.id, name: c.name })) };
}

/** The time field of a log whose unit is a time, or null: minutes convert into it. */
function timedField(o: OccRow & { habitId: string }, units: UnitTable) {
	const t = timeField(slotsFor([o], towards).get(o.id) ?? []);
	if (!t) return null;
	const unit = effectiveUnit(t.metric);
	return units.convertible(TIME_BASE, unit) ? { ...t, unit } : null;
}

/**
 * The focus timer's minutes, added to a log's time field (or taken off again, for an Undo, with a negative number), and
 * the log judged by them (putLogged): reaching the field's target finishes it, and minutes taken off below it reopen it.
 * Null when the log has no time field to add to.
 */
export function addMinutes(occurrenceId: string, minutes: number, today?: string, split?: Parts): (Timed & { added: number; less: boolean; addedParts: Parts }) | null {
	const o = db.select().from(occurrence).where(eq(occurrence.id, occurrenceId)).get();
	if (!o || !Number.isFinite(minutes)) return null;
	const units = getUnits(accountOf(o));
	const t = timedField(o, units);
	if (!t) return null;
	const mine = entriesOf(o.id);
	const before = loggedValue(mine, t.slot.taskId, t.metric.id);
	const value = Math.max(0, Math.round((before + units.convert(minutes, TIME_BASE, t.unit)) * 1000) / 1000);
	// Each part's minutes go with them, in the field's unit; a part the Choice doesn't offer (or no part, "_") stays not split.
	const choices = choicesOf([t.slot.taskId]);
	const at = partsAt(choices, t.slot.taskId, undefined).parts;
	const field = at && choices.find((c) => c.id === at.metricId)!;
	const add = field && split ? Object.fromEntries(Object.entries(split).filter(([id, n]) => at.options.some((x) => x.id === id) && Number.isFinite(n)).map(([id, n]) => [id, units.convert(n, TIME_BASE, t.unit)])) : {};
	const order = field ? (field.choices ?? []).map((c) => c.id) : [];
	const more = field && Object.keys(add).length ? (v: Record<string, unknown>) => withParts(v, field.id, add, order) : undefined;
	const done = putLogged(o, t.slot, t.metric, value, t.target, mine, minutes < 0, today, more, keepsAt(o, t.target));
	const summary = entriesOf(o.id).find((e) => e.taskId === t.slot.taskId && e.values._summary)?.values;
	return {
		value,
		target: t.target,
		unit: t.unit,
		done,
		less: t.metric.better === 'less',
		added: Math.round((value - before) * 1000) / 1000,
		metricId: t.metric.id,
		taskId: t.slot.taskId,
		...partsAt(choices, t.slot.taskId, summary),
		addedParts: more ? add : {}
	};
}

/** The time field of each log that has one (addMinutes), by Occurrence id, with what is logged in it so far. */
export function timedFor(occs: OccRow[], accountId: string): Map<string, Timed> {
	const out = new Map<string, Timed>();
	if (!occs.length) return out;
	const units = getUnits(accountId);
	const slots = slotsFor(occs, towards);
	const entries = db
		.select({ occurrenceId: entry.occurrenceId, taskId: entry.taskId, values: entry.values })
		.from(entry)
		.where(inArray(entry.occurrenceId, occs.map((o) => o.id)))
		.orderBy(asc(entry.sortOrder))
		.all();
	const fields = new Map<string, NonNullable<ReturnType<typeof timeField>>>();
	for (const o of occs) {
		const t = timeField(slots.get(o.id) ?? []);
		if (t && units.convertible(TIME_BASE, effectiveUnit(t.metric))) fields.set(o.id, t);
	}
	const choices = choicesOf([...fields.values()].map((t) => t.slot.taskId));
	for (const o of occs) {
		const t = fields.get(o.id);
		if (!t) continue;
		const mine = entries.filter((e) => e.occurrenceId === o.id);
		const value = loggedValue(mine, t.slot.taskId, t.metric.id);
		const summary = mine.find((e) => e.taskId === t.slot.taskId && e.values._summary)?.values;
		out.set(o.id, { value, target: t.target, unit: effectiveUnit(t.metric), done: o.status === 'done', metricId: t.metric.id, taskId: t.slot.taskId, ...partsAt(choices, t.slot.taskId, summary) });
	}
	return out;
}

/**
 * Let a log's Choice of one option pick several (the timer's "Split the time by"), when it is one the timer offers
 * (Timed.splitBy). Its Task's field changes, for every habit with that Task. Gives back what the timer now reads.
 */
export function letSeveral(o: OccRow & { habitId: string }, accountId: string, metricId: string): Timed | null {
	const t = timedFor([o], accountId).get(o.id);
	if (!t?.splitBy.some((c) => c.metricId === metricId)) return null;
	db.update(metric).set({ several: true }).where(eq(metric.id, metricId)).run();
	return timedFor([o], accountId).get(o.id) ?? null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/**
 * Slots about to leave a Variant's plan: a log still open with values in one keeps it, without
 * anything left to reach.
 */
export function keepSlots(tx: Tx, gone: (typeof slot.$inferSelect)[]) {
	if (!gone.length) return;
	const open = tx
		.select({ id: occurrence.id, kept: occurrence.kept, picks: occurrence.picks })
		.from(occurrence)
		.where(and(inArray(occurrence.variantId, [...new Set(gone.map((s) => s.variantId))]), eq(occurrence.status, 'due')))
		.all();
	for (const o of open) {
		const paths = tx.select({ path: entry.path }).from(entry).where(eq(entry.occurrenceId, o.id)).all();
		const mine = gone.filter((s) => paths.some((e) => e.path && slotOfPath(e.path) === s.id));
		if (!mine.length) continue;
		const kept = { ...o.kept, ...Object.fromEntries(mine.map((s) => [s.id, { sortOrder: s.sortOrder, taskId: s.taskId ?? o.picks?.[s.id] ?? null, sets: null, targets: null, minTargets: null, stretchTargets: null, minSets: null, stretchSets: null, fromLevel: null }])) };
		tx.update(occurrence).set({ kept }).where(eq(occurrence.id, o.id)).run();
	}
}

/**
 * Which logs take a Variant's Slots as they are after a change. open (the default): logs not
 * finished yet; a finished one keeps the plan it had (keepGoals). today: today's log too, even
 * when finished. all: every log, past ones too.
 */
export const LOGS_FOLLOW = ['open', 'today', 'all'] as const;
export type LogsFollow = (typeof LOGS_FOLLOW)[number];

/**
 * Logs of these Variants that keep an earlier plan (keepGoals) take the Slots as they are now:
 * today's, or every one. What they hold stays where it is: a Slot that left the plan and has
 * values in a log stays in that log (as keepSlots does for open logs). Done, skipped and missed
 * stay as they are; a value logged into one later judges it by the plan it follows now.
 * Returns the dates of the logs that changed.
 */
export function followPlan(tx: Tx, variantIds: string[], which: Exclude<LogsFollow, 'open'>, today: string): string[] {
	if (!variantIds.length) return [];
	const now = new Set(tx.select({ id: slot.id }).from(slot).where(inArray(slot.variantId, variantIds)).all().map((s) => s.id));
	const rows = tx
		.select({ id: occurrence.id, date: occurrence.date, goals: occurrence.goals, kept: occurrence.kept, picks: occurrence.picks })
		.from(occurrence)
		.where(and(inArray(occurrence.variantId, variantIds), isNotNull(occurrence.goals), which === 'today' ? eq(occurrence.date, today) : undefined))
		.all();
	for (const o of rows) {
		const paths = tx.select({ path: entry.path }).from(entry).where(eq(entry.occurrenceId, o.id)).all();
		const gone = Object.entries(o.goals ?? {}).filter(([id]) => !now.has(id) && paths.some((e) => e.path && slotOfPath(e.path) === id));
		const kept = {
			...o.kept,
			...Object.fromEntries(
				gone.map(([id, g]) => [id, { sortOrder: g.sortOrder, taskId: o.picks?.[id] ?? g.taskId, sets: null, targets: null, minTargets: null, stretchTargets: null, minSets: null, stretchSets: null, fromLevel: null }])
			)
		};
		tx.update(occurrence)
			.set({ goals: null, kept: Object.keys(kept).length ? kept : null })
			.where(eq(occurrence.id, o.id))
			.run();
	}
	return rows.map((o) => o.date).sort();
}

/** A Variant's plan as it is now, as a log keeps it: every Slot with its Task, sets and targets. */
export function goalsNow(tx: Pick<Tx, 'select'>, variantId: string): Record<string, SlotGoals> {
	const slots = tx.select().from(slot).where(eq(slot.variantId, variantId)).orderBy(asc(slot.sortOrder)).all();
	return Object.fromEntries(
		slots.map((s, i) => [s.id, { sortOrder: i, taskId: s.taskId, sets: s.sets, targets: s.targets, minTargets: s.minTargets, stretchTargets: s.stretchTargets, minSets: s.minSets, stretchSets: s.stretchSets, fromLevel: s.fromLevel }])
	);
}

/**
 * Before a Variant's Slots or targets change (Raise, an edit, a Slot added or taken away):
 * logs made against the old ones keep them, every Slot with its Task, sets and targets, so
 * Target met, "3 of 6 glasses", the habit's rule and the log screen judge and show each log
 * by the plan it had. Logs that already keep theirs are left as they are.
 */
export function keepGoals(tx: Tx, variantIds: string[]) {
	for (const variantId of variantIds) {
		tx.update(occurrence)
			.set({ goals: goalsNow(tx, variantId) })
			.where(and(eq(occurrence.variantId, variantId), isNull(occurrence.goals), inArray(occurrence.status, ['done', 'missed'])))
			.run();
	}
}
