import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray, isNotNull, isNull, like, lt, notInArray, or } from 'drizzle-orm';
import { db } from '../db';
import { area, entry, habit, habitIdentity, identity, metric, occurrence, slot, task, taskPart, variant } from '../db/schema';
import {
	DEFAULT_TRIGGERS,
	defaultLevels,
	emptyCue,
	type HabitForm,
	type ScheduleForm
} from '#lib/forms.ts';
import { changeLimit } from '#lib/engine/limit.ts';
import { makesLoop } from '#lib/engine/stack.ts';
import { keepEarlier, recountFromOver, sameSchedule, scheduleOn, scheduleStartBy, startMovedBack, type EarlierSchedule } from '#lib/engine/unlogged.ts';
import { isFollow, isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { fitFollow, plansWithout, standaloneSchedule } from '#lib/engine/follow.ts';
import { keepParent, makesCycle, parentOn, parentsEver, type EarlierParent } from '#lib/engine/tree.ts';
import { keepValue, type EarlierArea } from '#lib/engine/dated.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import { addDays } from '#lib/engine/dates.ts';
import { startFrom } from '../backfill';
import { followPlan, keepGoals, keepSlots, type LogsFollow } from '../progress';
import type { StreakRule } from '#lib/engine/streak.ts';
import { checkHabit, checkHabitPast, removedTriggers, type HabitCheck, type HabitCtx } from '#lib/rules/habit.ts';
import { keepRoutineDays } from '../rollup';
import { feelingsUsed, habitLogged, PastEditError } from '../history';
import { activeOptions, mergeOptions } from '#lib/options.ts';
import { mapSchedule } from '#lib/template.ts';
import { routineTurnFor, type RoutineTurn } from '../routine-start';
import { dropMisses, rejudge } from '../today';
import { byName } from '../db/order';
import { privateHabitIds } from '../core/private';
import { carriesOver } from '../worked-out';

/** What the habit rules need to know from the database. */
export function habitCtx(f: HabitForm): HabitCtx {
	const ids = [...new Set(f.variants.flatMap((v) => v.slots.map((s) => s.taskId)).filter((x): x is string => !!x))];
	const repeating = new Set(
		ids.length
			? db
					.select({ taskId: metric.taskId })
					.from(metric)
					.where(and(inArray(metric.taskId, ids), eq(metric.repeats, true), eq(metric.archived, false)))
					.all()
					.map((r) => r.taskId)
			: []
	);
	const withParts = new Set(
		ids.length
			? db
					.select({ taskId: taskPart.taskId })
					.from(taskPart)
					.where(and(inArray(taskPart.taskId, ids), eq(taskPart.archived, false)))
					.all()
					.map((r) => r.taskId)
			: []
	);
	return {
		taskRepeats: (id) => (ids.includes(id) ? repeating.has(id) : undefined),
		taskHasParts: (id) => (ids.includes(id) ? withParts.has(id) : undefined)
	};
}

/** Clean and check a habit against the conflict rules (src/lib/rules). */
export const checkHabitForm = (f: HabitForm, opts: { resolve?: boolean } = {}): HabitCheck =>
	checkHabit(f, habitCtx(f), opts);

export function listHabits(accountId: string, opts: { archived?: boolean; /** Also the deleted ones still to be put back (they are archived). */ deleted?: boolean } = {}) {
	return db
		.select({
			id: habit.id,
			name: habit.name,
			direction: habit.direction,
			scoring: habit.scoring,
			schedule: habit.schedule,
			cue: habit.cue,
			areaId: habit.areaId,
			archived: habit.archived,
			createdAt: habit.createdAt,
			parentId: habit.parentId,
			private: habit.private,
			startDate: habit.startDate,
			deleteAfter: habit.deleteAfter
		})
		.from(habit)
		.where(and(eq(habit.accountId, accountId), opts.deleted ? undefined : isNull(habit.deleteAfter), opts.archived ? undefined : eq(habit.archived, false)))
		.orderBy(asc(habit.sortOrder), asc(byName))
		.all()
		.map((h) => ({ ...h, schedule: h.schedule as ScheduleForm | null }));
}

export function getHabitForm(accountId: string, id: string): HabitForm | null {
	const h = db
		.select()
		.from(habit)
		.where(and(eq(habit.id, id), eq(habit.accountId, accountId)))
		.get();
	if (!h) return null;
	// Links to a habit that was deleted since are dropped, so the form still saves.
	const exists = (other: string | null | undefined) =>
		!!other &&
		!!db.select({ id: habit.id }).from(habit).where(and(eq(habit.id, other), eq(habit.accountId, accountId))).get();
	const cue = { ...emptyCue(), ...(h.cue ?? {}), range: h.cue?.range ?? null };
	if (cue.afterHabitId && !exists(cue.afterHabitId)) cue.afterHabitId = null;
	const ifThen = h.ifThen ?? { when: '', then: '', habitId: null };
	if (ifThen.habitId && !exists(ifThen.habitId)) ifThen.habitId = null;
	return {
		name: h.name,
		direction: h.direction,
		scoring: h.scoring,
		notes: h.notes ?? '',
		startDate: h.startDate,
		schedule: h.schedule as ScheduleForm | null,
		cue,
		streakRule: h.streakRule as StreakRule,
		minimumCounts: h.minimumCounts,
		levels: h.levels ?? defaultLevels(),
		logButton: h.logButton ?? null,
		private: h.private,
		remind: h.remind,
		reminder: h.reminder ?? null,
		identityIds: db
			.select({ id: habitIdentity.identityId })
			.from(habitIdentity)
			.where(eq(habitIdentity.habitId, id))
			.all()
			.map((r) => r.id),
		ifThen,
		slipMeans: h.slipMeans ?? '',
		// Archived feelings stay with past slips; the editor offers the rest.
		triggers: activeOptions(h.triggers ?? DEFAULT_TRIGGERS).map(({ id, name }) => ({ id, name })),
		reframe: h.reframe ?? '',
		bundle: h.bundle ?? { reward: '', strict: false },
		prep: h.prep ?? [],
		reward: h.reward ?? { celebrate: false, message: '', jar: null },
		cost: h.cost ?? null,
		limit: h.limit ? { max: h.limit.max, period: h.limit.period, start: h.limit.start, taper: h.limit.taper ? { floor: 0, ...h.limit.taper } : null, days: h.limit.days ?? null, hours: h.limit.hours ?? null } : null,
		progression: h.progression ?? null,
		areaId: h.areaId,
		parentId: h.parentId && exists(h.parentId) ? h.parentId : null,
		unlogged: h.unlogged,
		variants: variantForms(id)
	};
}

/** A habit's Variants as its page has them: the ones in use, or the archived ones. */
export function variantForms(habitId: string, archived = false): HabitForm['variants'] {
	const variants = db
		.select()
		.from(variant)
		.where(and(eq(variant.habitId, habitId), eq(variant.archived, archived)))
		.orderBy(asc(variant.sortOrder))
		.all();
	const slots = variants.length
		? db
				.select()
				.from(slot)
				.where(
					inArray(
						slot.variantId,
						variants.map((v) => v.id)
					)
				)
				.orderBy(asc(slot.sortOrder))
				.all()
		: [];
	return variants.map((v) => ({
		id: v.id,
		name: v.name,
		slots: slots
			.filter((s) => s.variantId === v.id)
			.map((s) => ({
				id: s.id,
				taskId: s.taskId,
				fillRule: s.fillRule as HabitForm['variants'][number]['slots'][number]['fillRule'],
				sets: s.sets,
				targets: s.targets ?? {},
				minTargets: s.minTargets ?? {},
				stretchTargets: s.stretchTargets ?? {},
				minSets: s.minSets,
				stretchSets: s.stretchSets,
				fromLevel: s.fromLevel,
				time: s.time
			}))
	}));
}

/** The Variants something was logged on: removing one archives it. */
export function variantsLogged(habitId: string, tx: Tx | typeof db = db): Set<string> {
	const rows = tx
		.selectDistinct({ id: occurrence.variantId })
		.from(occurrence)
		.leftJoin(entry, eq(entry.occurrenceId, occurrence.id))
		.where(and(eq(occurrence.habitId, habitId), or(inArray(occurrence.status, ['done', 'skipped']), isNotNull(occurrence.notes), isNotNull(entry.id))))
		.all();
	return new Set(rows.flatMap((r) => (r.id ? [r.id] : [])));
}

/** A Habit's links to other rows must point at this account's rows, and stacking can't loop. */
export function checkLinks(accountId: string, id: string | null, f: HabitForm): string | null {
	const others = db
		.select({ id: habit.id, cue: habit.cue, direction: habit.direction, scoring: habit.scoring, schedule: habit.schedule, parentId: habit.parentId, archived: habit.archived })
		.from(habit)
		.where(eq(habit.accountId, accountId))
		.all();
	// Ids come from a page: never another habit's Variant or Slot, nor another account's Task.
	const ids = f.variants.map((v) => v.id);
	const slots = f.variants.flatMap((v) => v.slots);
	const fixed = [...new Set(slots.flatMap((s) => (s.taskId ? [s.taskId] : [])))];
	if (
		(ids.length && db.select({ habitId: variant.habitId }).from(variant).where(inArray(variant.id, ids)).all().some((v) => v.habitId !== id)) ||
		(slots.length &&
			db.select({ habitId: variant.habitId }).from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(inArray(slot.id, slots.map((s) => s.id))).all().some((v) => v.habitId !== id))
	)
		return 'A Variant here belongs to another habit. Reload the page and try again';
	if (fixed.length && db.select({ id: task.id }).from(task).where(and(inArray(task.id, fixed), eq(task.accountId, accountId))).all().length !== fixed.length)
		return 'A Task here is not in your Library any more. Pick another one';
	const parent = f.parentId ? others.find((o) => o.id === f.parentId) : undefined;
	if (f.parentId) {
		// A group, or a routine: a habit with its own schedule and no Tasks of its own.
		if (!parent || parent.direction !== 'build' || !parent.schedule || isTracker(parent)) return 'Pick a group or a routine to put this habit in';
		if (!isGroup(parent.schedule as Schedule) && hasSlots(parent.id))
			return 'That habit has Tasks of its own, so it can’t hold habits yet. Pick a group or a habit with no Tasks';
		if (parent.archived && others.find((o) => o.id === id)?.parentId !== f.parentId) return 'That habit is archived. Pick another one';
		if (id && makesCycle(others, id, f.parentId)) return "A habit can't sit inside itself or a habit inside it";
		// A routine's Done marks what is inside it, and a group can't be marked: it is judged.
		if (isGroup(f.schedule) && !isGroup(parent.schedule as Schedule)) return 'A group can only sit inside another group for now';
	}
	if (isFollow(f.schedule)) {
		if (!parent || isGroup(parent.schedule as Schedule | null))
			return 'A habit can only follow a routine it sits in. Put it in a routine, or give it a schedule of its own';
		const theirs = new Set(variantIdsOf(parent.id));
		if (f.schedule.on && !f.schedule.on.some((v) => theirs.has(v))) return `Pick at least one of the routine's Variants`;
	}
	if (id && isTracker(f) && others.some((o) => o.parentId === id && o.direction === 'build'))
		return 'This habit has habits inside it, and a tracker counts nothing for them. Move them out first';
	// A routine's Tasks are the habits inside it, for now.
	if (id && f.variants.some((v) => v.slots.length) && !isGroup(f.schedule) && others.some((o) => o.parentId === id && o.direction === 'build'))
		return 'This habit has habits inside it, so it has no Tasks of its own for now. Put these Tasks in a habit inside it';
	const after = f.cue.afterHabitId;
	if (after) {
		if (!others.some((o) => o.id === after && o.direction === 'build') || after === id)
			return 'Pick another habit to stack after';
		const anchors = new Map(others.map((o) => [o.id, o.cue?.afterHabitId ?? null]));
		if (id && makesLoop(id, after, anchors)) return 'Stacking these habits would make a loop';
	}
	if (f.ifThen.habitId && !others.some((o) => o.id === f.ifThen.habitId && o.direction === 'build'))
		return 'Pick a build habit as the replacement';
	if (f.areaId && !db.select({ id: area.id }).from(area).where(and(eq(area.id, f.areaId), eq(area.accountId, accountId))).get())
		return 'Unknown area';
	if (f.identityIds.length) {
		const owned = db
			.select({ id: identity.id })
			.from(identity)
			.where(and(eq(identity.accountId, accountId), inArray(identity.id, f.identityIds)))
			.all();
		if (owned.length !== new Set(f.identityIds).size) return 'Unknown identity';
	}
	return null;
}

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Which days a schedule edit applies to: from today on (the past keeps its plan), or past days too. */
export type ScheduleApplies = 'today' | 'past';

/**
 * Where a habit sat before, after a save or a move: a move applies from today on, so the days
 * before keep where it was. For past days too it sat where it is now on every day, and so did
 * a habit whose plan follows its routine for past days too (it can only follow what it is in).
 */
export function parentsAfter(
	before: { id?: string; parentId: string | null; earlierParents: EarlierParent[] | null; startDate: string },
	after: { parentId: string | null; schedule: unknown },
	applies: ScheduleApplies,
	today: string
): EarlierParent[] | null {
	const moved = before.parentId !== after.parentId;
	const follows = isFollow(after.schedule as Schedule | null);
	if (applies === 'past' && after.parentId && (moved || follows)) return keepParent(before.earlierParents, before.parentId, after.parentId, before.startDate, today, 'past');
	const from = moved && after.parentId && keepsOwnDay(after.parentId, before.id ?? null, today) ? addDays(today, 1) : today;
	return keepParent(before.earlierParents, before.parentId, after.parentId, before.startDate, from);
}

/**
 * A habit with nothing inside it today becomes a routine when one goes in, and a routine's day is judged from the
 * habits inside. If it was already done or skipped today by its own tap, that day stays its own: the habit going in
 * counts there from tomorrow, so the Done isn't rewritten (and Take out has nothing to give back).
 */
function keepsOwnDay(parentId: string, movingId: string | null, today: string): boolean {
	const p = db.select({ schedule: habit.schedule }).from(habit).where(eq(habit.id, parentId)).get();
	if (!p?.schedule || isGroup(p.schedule as Schedule)) return false;
	const own = db
		.select({ status: occurrence.status })
		.from(occurrence)
		.where(and(eq(occurrence.habitId, parentId), eq(occurrence.date, today)))
		.get();
	if (own?.status !== 'done' && own?.status !== 'skipped') return false;
	const inside = db
		.select({ id: habit.id, parentId: habit.parentId, earlierParents: habit.earlierParents })
		.from(habit)
		.where(and(eq(habit.direction, 'build'), or(eq(habit.parentId, parentId), like(habit.earlierParents, `%"${parentId}"%`))))
		.all()
		.filter((h) => h.id !== movingId && parentOn(h.parentId, h.earlierParents, today) === parentId);
	return !inside.length;
}

/**
 * A habit's past days count in a group from the habit's start: a group that starts later reaches
 * back to it, as "Start from this day" does. A routine keeps its start: its days are its own plan.
 * Returns the group's new start, if it moved.
 */
export function reachBack(accountId: string, parentId: string, startDate: string): string | null {
	const g = db.select().from(habit).where(and(eq(habit.id, parentId), eq(habit.accountId, accountId))).get();
	if (!g || !isGroup(g.schedule as Schedule | null) || startDate >= g.startDate) return null;
	startFrom(g, startDate);
	return startDate;
}

interface Before {
	startDate: string;
	unlogged: 'missed' | 'ignore';
	schedule: unknown;
	earlierSchedules: EarlierSchedule[] | null;
}

/**
 * A schedule edit that applies from today on: the old schedule keeps the days up to yesterday,
 * so they stay as they were, whatever is logged later. One that applies to past days too (a
 * plan that was wrong from the start) counts every past day again with the new schedule.
 * A habit with no past days yet (it starts today or later) has no old plan to keep, and a
 * schedule whose start only moved back with Started on is the same plan begun earlier.
 * Today's log is planned again either way while nothing is logged in it.
 */
function scheduleAfter(
	tx: Tx,
	id: string,
	before: Before,
	after: { startDate: string; schedule: unknown },
	applies: ScheduleApplies,
	today: string
): { earlierSchedules?: EarlierSchedule[] | null; settledThrough?: null } {
	const changed = !!before.schedule && !!after.schedule && !sameSchedule(before.schedule, after.schedule);
	const movedBack = changed && startMovedBack(before.schedule, after.schedule, before.startDate, after.startDate);
	if (changed) {
		const untouched = tx
			.select({ id: occurrence.id, notes: occurrence.notes })
			.from(occurrence)
			.where(and(eq(occurrence.habitId, id), eq(occurrence.date, today), eq(occurrence.status, 'due')))
			.all()
			.filter((o) => !o.notes && !tx.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, o.id)).get());
		if (untouched.length) tx.delete(occurrence).where(inArray(occurrence.id, untouched.map((o) => o.id))).run();
	}
	// Starting earlier: the earliest schedule covers the new days, from a start in time.
	const earliest = (list: EarlierSchedule[] | null) =>
		list?.length && after.startDate < before.startDate
			? [{ ...list[0], schedule: scheduleStartBy(list[0].schedule, after.startDate) }, ...list.slice(1)]
			: list;
	if (!changed || movedBack) {
		const list = earliest(before.earlierSchedules);
		return list !== before.earlierSchedules ? { earlierSchedules: list } : {};
	}
	if (applies === 'past' || before.startDate >= today) return { earlierSchedules: null, settledThrough: null };
	const old = before.earlierSchedules?.length || after.startDate >= before.startDate ? (before.schedule as Schedule) : scheduleStartBy(before.schedule as Schedule, after.startDate);
	return { earlierSchedules: keepEarlier(earliest(before.earlierSchedules), old, after.startDate, today) };
}

/**
 * Its earlier Areas after a save: an Area change counts from today on, so Stats
 * keep crediting its past days to the Area they had, like a move into a group. Past days too
 * (also for a change made earlier today) puts every day in the Area it has now.
 */
export function areasAfter(
	before: { areaId: string | null; earlierAreas: EarlierArea[] | null; startDate: string },
	after: { areaId: string | null },
	applies: ScheduleApplies,
	today: string
): EarlierArea[] | null {
	if (applies === 'past') return null;
	if (before.areaId === after.areaId) return before.earlierAreas;
	return keepValue('areaId', before.earlierAreas, before.areaId, after.areaId, before.startDate, today);
}

/** The routine a habit starts to follow, turned to start where the habit is now: from today on, as any schedule edit. */
function turnRoutine(tx: Tx, turn: RoutineTurn, today: string) {
	const before = tx
		.select({ startDate: habit.startDate, unlogged: habit.unlogged, schedule: habit.schedule, earlierSchedules: habit.earlierSchedules })
		.from(habit)
		.where(eq(habit.id, turn.routineId))
		.get();
	if (!before) return;
	const sched = scheduleAfter(tx, turn.routineId, before, { startDate: before.startDate, schedule: turn.schedule }, 'today', today);
	tx.update(habit).set({ schedule: turn.schedule, ...sched }).where(eq(habit.id, turn.routineId)).run();
}

/**
 * Misses written for days nobody logged follow the habit's settings. Switching to ignore them
 * takes them away; switching back, or starting earlier, counts them again from the start
 * (on the next settle). Starting later drops misses before the new start. `recountAll`: a schedule
 * edit that applies to past days too, or a later start that takes more than its own days, counts them all again.
 */
export function settledAfter(
	tx: Tx | typeof db,
	id: string,
	before: { startDate: string; unlogged: 'missed' | 'ignore' },
	after: { startDate: string; unlogged: 'missed' | 'ignore' },
	recountAll = false
): { settledThrough?: null } {
	if ((after.unlogged === 'ignore' && before.unlogged !== 'ignore') || recountAll) dropMisses(eq(occurrence.habitId, id), tx);
	else if (after.startDate > before.startDate) dropMisses(and(eq(occurrence.habitId, id), lt(occurrence.date, after.startDate)), tx);
	return after.unlogged === 'missed' && (before.unlogged !== 'missed' || after.startDate < before.startDate || recountAll)
		? { settledThrough: null }
		: {};
}

/** Edits of a saved habit its history policies refuse (build or break, once something is logged). */
export function checkHabitEdit(accountId: string, id: string, f: HabitForm): string | null {
	const before = getHabitForm(accountId, id);
	if (!before) return null;
	// A group's days are worked out from the habits inside it, so a habit's own logs can't become a group's.
	const wasGroup = isGroup(before.schedule);
	if (!wasGroup && isGroup(f.schedule) && habitLogged(id))
		return 'This habit has logs, and a group gets its days from the habits inside it. Make a new habit for the group instead';
	if (wasGroup && !isGroup(f.schedule) && db.select({ id: habit.id }).from(habit).where(eq(habit.parentId, id)).get())
		return 'Move the habits inside this group out of it first';
	// A group has no days of its own for the habits inside to follow.
	if (!wasGroup && isGroup(f.schedule) && followers(id).length)
		return 'Habits inside this one follow its schedule. Give them a schedule of their own first';
	// Guarded fields changed: only then is it worth asking whether anything is logged.
	const issues = checkHabitPast(before, f, true);
	return issues.length && habitLogged(id) ? issues[0].reason : null;
}

/**
 * Create or update a Habit with its Variants and Slots. Returns its id, or null if not found.
 * An edit its history policies refuse (switching build and break once logged) throws PastEditError.
 */
export function saveHabit(
	accountId: string,
	id: string | null,
	f: HabitForm,
	today: string = new Date().toISOString().slice(0, 10),
	/**
	 * `areaApplies`: an Area change counts from today on (the default), or on past days too.
	 * `logsFollow`: which logs take the Slots as they are after the save (see followPlan).
	 */
	opts: { scheduleApplies?: ScheduleApplies; areaApplies?: ScheduleApplies; logsFollow?: LogsFollow } = {}
): string | null {
	// Values that can't apply (Levels on a break habit, a reminder with no time) are cleared.
	f = checkHabitForm(f).form;
	// Following its routine: it logs one of its own Variants, paired only with the routine's.
	if (isFollow(f.schedule)) f = { ...f, schedule: fitFollow(f.schedule, f.variants.map((v) => v.id), f.parentId ? variantIdsOf(f.parentId) : undefined) };
	const refused = id ? checkHabitEdit(accountId, id, f) : null;
	if (refused) throw new PastEditError(refused);
	let judgeAgain = false;
	const saved = db.transaction((tx) => {
		// A changed limit applies from today, so past days keep the limit they had.
		const limit = f.limit && changeLimit(id ? tx.select({ limit: habit.limit }).from(habit).where(eq(habit.id, id)).get()?.limit : null, f.limit, today, f.startDate);
		const habitId = id ?? randomUUID();
		const isBreak = f.direction === 'break';
		const cue = {
			time: f.cue.time || null,
			place: f.cue.place || null,
			afterHabitId: f.cue.afterHabitId,
			afterText: f.cue.afterHabitId ? null : f.cue.afterText || null,
			range: f.cue.range || null,
			...(f.cue.askEarly && (f.cue.time || f.cue.range) ? { askEarly: f.cue.askEarly } : {})
		};
		const values = {
			name: f.name,
			direction: f.direction,
			scoring: isBreak ? ('habit' as const) : f.scoring,
			notes: f.notes || null,
			startDate: f.startDate,
			schedule: isBreak ? null : f.schedule,
			cue: Object.values(cue).some(Boolean) ? cue : null,
			streakRule: f.streakRule,
			minimumCounts: f.minimumCounts,
			levels: f.levels.enabled ? f.levels : null,
			logButton: f.logButton ?? null,
			private: f.private,
			remind: f.remind,
			reminder: isBreak ? null : f.reminder,
			ifThen: isBreak && (f.ifThen.when || f.ifThen.then || f.ifThen.habitId) ? f.ifThen : null,
			slipMeans: isBreak && f.slipMeans ? f.slipMeans : null,
			triggers: isBreak ? f.triggers : null,
			reframe: f.reframe || null,
			bundle: f.bundle.reward ? f.bundle : null,
			prep: !isBreak && f.prep.length ? f.prep : null,
			reward: !isBreak && (f.reward.celebrate || f.reward.message || f.reward.jar) ? f.reward : null,
			cost: isBreak ? f.cost : null,
			limit: isBreak ? limit : null,
			progression: isBreak ? null : f.progression,
			areaId: f.areaId,
			parentId: isBreak ? null : f.parentId,
			unlogged: isBreak ? ('missed' as const) : (f.unlogged ?? 'missed')
		};
		if (id) {
			const owned = tx
				.select({
					id: habit.id,
					startDate: habit.startDate,
					unlogged: habit.unlogged,
					schedule: habit.schedule,
					earlierSchedules: habit.earlierSchedules,
					minimumCounts: habit.minimumCounts,
					levels: habit.levels,
					triggers: habit.triggers,
					parentId: habit.parentId,
					earlierParents: habit.earlierParents,
					areaId: habit.areaId,
					earlierAreas: habit.earlierAreas
				})
				.from(habit)
				.where(and(eq(habit.id, id), eq(habit.accountId, accountId)))
				.get();
			if (!owned) return null;
			// A feeling removed after a slip used it is archived, so that slip keeps its word.
			if (isBreak) {
				const gone = removedTriggers({ triggers: activeOptions(owned.triggers) }, f, feelingsUsed(id, tx));
				values.triggers = mergeOptions(owned.triggers, f.triggers, gone.archive);
			}
			// Becoming a group, or a group becoming a habit: nothing logged by hand crosses over
			// (checkHabitEdit refuses that), so the days written for the old kind go.
			const kindChanged = isGroup(owned.schedule as Schedule | null) !== isGroup(values.schedule as Schedule | null);
			if (kindChanged) tx.delete(occurrence).where(eq(occurrence.habitId, id)).run();
			const sched = kindChanged
				? { earlierSchedules: null, settledThrough: null }
				: scheduleAfter(tx, id, owned, values, opts.scheduleApplies ?? 'today', today);
			// Starting later, the week or month it starts in owes less than it did, and the habits that follow it have fewer days.
			const later = !!values.schedule && values.startDate > owned.startDate;
			const shorter = later && (followersEver(id).length > 0 || !!recountFromOver(values.schedule as Schedule, sched.earlierSchedules ?? owned.earlierSchedules, values.startDate));
			const settled = settledAfter(tx, id, owned, values, sched.settledThrough === null || shorter);
			// Moving into or out of a group or routine applies from today on, like a move on the Habits
			// list, unless the change is for past days too.
			const applies = opts.scheduleApplies ?? 'today';
			const earlierParents = parentsAfter(owned, values, applies, today);
			if (applies === 'past' && values.parentId && owned.parentId !== values.parentId) reachBack(accountId, values.parentId, values.startDate);
			// A rotating habit that starts to follow a routine not yet begun starts it where the habit is now.
			const turn = routineTurnFor(accountId, id, values, today, tx);
			const earlierAreas = areasAfter(owned, values, opts.areaApplies ?? 'today', today);
			tx.update(habit).set({ ...values, ...sched, ...settled, earlierParents, earlierAreas }).where(eq(habit.id, id)).run();
			if (owned.parentId !== values.parentId) keepRoutineDays(tx, parentsEver(owned.parentId, owned.earlierParents));
			if (turn) turnRoutine(tx, turn, today);
			// The rule for what counts changed: past logs are judged again by it.
			judgeAgain = owned.minimumCounts !== values.minimumCounts || !!owned.levels?.enabled !== !!values.levels?.enabled;
		} else {
			tx.insert(habit)
				.values({ id: habitId, accountId, ...values })
				.run();
		}

		tx.delete(habitIdentity).where(eq(habitIdentity.habitId, habitId)).run();
		for (const identityId of new Set(f.identityIds))
			tx.insert(habitIdentity).values({ habitId, identityId }).run();

		// Break habits have no Variants. Keep ids stable so past Occurrences still point at them.
		const variants = isBreak ? [] : f.variants;
		const kept = new Set(variants.map((v) => v.id));
		// One with logs is archived, so past days keep their plan and their name.
		const logged = id ? variantsLogged(id, tx) : new Set<string>();
		for (const v of tx.select().from(variant).where(eq(variant.habitId, habitId)).all()) {
			if (kept.has(v.id) || v.archived) continue;
			if (logged.has(v.id)) tx.update(variant).set({ archived: true }).where(eq(variant.id, v.id)).run();
			else tx.delete(variant).where(eq(variant.id, v.id)).run();
		}
		variants.forEach((v, i) => {
			tx.insert(variant)
				.values({ id: v.id, habitId, name: v.name, sortOrder: i })
				.onConflictDoUpdate({ target: variant.id, set: { name: v.name, sortOrder: i, archived: false } })
				.run();
			const slotIds = v.slots.map((s) => s.id);
			// Logs made against targets that change keep the ones they aimed for.
			const was = tx.select().from(slot).where(eq(slot.variantId, v.id)).all();
			const goal = (x: { taskId: string | null; sets: number | null; targets: unknown; minTargets: unknown; stretchTargets: unknown; minSets?: number | null; stretchSets?: number | null; fromLevel?: string | null; time?: string | null }) =>
				JSON.stringify([x.taskId, x.sets, x.targets ?? {}, x.minTargets ?? {}, x.stretchTargets ?? {}, x.minSets ?? null, x.stretchSets ?? null, x.fromLevel ?? null, x.time ?? null]);
			// A Slot added or taken away changes the plan too: past logs keep the one they had.
			const changed =
				v.slots.some((x) => !was.some((old) => old.id === x.id)) ||
				was.some((old) => {
					const now = v.slots.find((x) => x.id === old.id);
					return !now || goal(old) !== goal({ ...now, taskId: now.fillRule ? null : now.taskId, minTargets: now.minTargets, stretchTargets: now.stretchTargets });
				});
			if (changed) keepGoals(tx, [v.id]);
			keepSlots(tx, was.filter((s) => !slotIds.includes(s.id)));
			tx.delete(slot)
				.where(
					slotIds.length
						? and(eq(slot.variantId, v.id), notInArray(slot.id, slotIds))
						: eq(slot.variantId, v.id)
				)
				.run();
			v.slots.forEach((s, j) => {
				const taskId = s.fillRule ? null : s.taskId;
				// Targets only for fields of the Slot's Task: a Task swapped out leaves none behind.
				const own = taskId
					? new Set(tx.select({ id: metric.id }).from(metric).where(and(eq(metric.taskId, taskId), eq(metric.archived, false))).all().map((m) => m.id))
					: null;
				const keep = (t: Record<string, number>) => (own ? Object.fromEntries(Object.entries(t ?? {}).filter(([k]) => own.has(k))) : (t ?? {}));
				const targets = keep(s.targets);
				const minTargets = keep(s.minTargets);
				const stretchTargets = keep(s.stretchTargets);
				const sv = {
					variantId: v.id,
					taskId,
					fillRule: s.fillRule,
					sets: s.sets,
					targets,
					minTargets: Object.keys(minTargets).length ? minTargets : null,
					stretchTargets: Object.keys(stretchTargets).length ? stretchTargets : null,
					minSets: s.minSets ?? null,
					stretchSets: s.stretchSets ?? null,
					fromLevel: s.fromLevel ?? null,
					time: s.time ?? null,
					sortOrder: j
				};
				tx.insert(slot)
					.values({ id: s.id, ...sv })
					.onConflictDoUpdate({ target: slot.id, set: sv })
					.run();
			});
		});
		if (opts.logsFollow && opts.logsFollow !== 'open') followPlan(tx, variants.map((v) => v.id), opts.logsFollow, today);
		return habitId;
	});
	if (saved && judgeAgain) rejudge(accountId, saved, today);
	return saved;
}

export function deleteHabit(accountId: string, id: string) {
	const gone = db.select({ id: habit.id }).from(habit).where(and(eq(habit.id, id), eq(habit.accountId, accountId))).get();
	if (!gone) return;
	const own = db.select({ parentId: habit.parentId, earlierParents: habit.earlierParents, earlierSchedules: habit.earlierSchedules }).from(habit).where(eq(habit.id, id)).get()!;
	const cuts = [...(own.earlierSchedules ?? []), ...(own.earlierParents ?? [])].map((e) => e.until);
	// The habits inside move to the top level. One that followed this habit gets its days.
	const plans = followersEver(id).map((k) => ({ id: k.id, ...plansWithout({ ...k, schedule: k.schedule as Schedule }, id, (date) => daysOf(id, date), cuts) }));
	// They stay as private as they were in it.
	const bared = privateHabitIds(accountId).has(id) ? db.select({ id: habit.id }).from(habit).where(and(eq(habit.parentId, id), eq(habit.private, false))).all() : [];
	db.transaction((tx) => {
		for (const { id: kid, ...plan } of plans) tx.update(habit).set(plan).where(eq(habit.id, kid)).run();
		for (const kid of bared) carriesOver([{ table: 'habit', key: [kid.id] }], () => tx.update(habit).set({ private: true }).where(eq(habit.id, kid.id)).run());
		tx.delete(habit)
			.where(and(eq(habit.id, id), eq(habit.accountId, accountId)))
			.run();
		keepRoutineDays(tx, parentsEver(own.parentId, own.earlierParents));
	});
}

/** A habit's days on a date as a schedule of its own: a routine that follows another one takes that one's days. */
function daysOf(id: string, date: string, depth = 0): Schedule | null {
	const h = db.select().from(habit).where(eq(habit.id, id)).get();
	const s = h?.schedule ? scheduleOn(h.schedule as Schedule, h.earlierSchedules, date) : null;
	if (!h || !isFollow(s)) return s;
	const parent = parentOn(h.parentId, h.earlierParents, date);
	return standaloneSchedule(parent && depth < 20 ? daysOf(parent, date, depth + 1) : null, s, h.startDate);
}

/** The ids of the Variants a habit has now. */
const variantIdsOf = (habitId: string) =>
	db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, habitId), eq(variant.archived, false))).all().map((v) => v.id);

/** The habits inside this one that follow its schedule. */
const followers = (id: string) => followersEver(id).filter((k) => k.parentId === id && isFollow(k.schedule as Schedule | null));

/** Those, and the ones that did on days they keep. */
const followersEver = (id: string) =>
	db
		.select()
		.from(habit)
		.where(or(eq(habit.parentId, id), like(habit.earlierParents, `%"${id}"%`)))
		.all()
		.filter((k) => [k.schedule, ...(k.earlierSchedules ?? []).map((e) => e.schedule)].some((s) => isFollow(s as Schedule | null)));

const hasSlots = (habitId: string) =>
	!!db.select({ id: slot.id }).from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(and(eq(variant.habitId, habitId), eq(variant.archived, false))).get();

/**
 * A Habit form copied with fresh ids, for "copy one of my habits" and Duplicate.
 * Slots keep their Tasks, so the copy prefills from the same last values.
 */
export function copyHabitForm(f: HabitForm, newId: () => string = randomUUID): HabitForm {
	const variantIds = new Map(f.variants.map((v) => [v.id, newId()]));
	const map = (id: string) => variantIds.get(id) ?? id;
	return {
		...structuredClone(f),
		name: `${f.name} (copy)`.slice(0, 120),
		schedule: mapSchedule(f.schedule, map),
		variants: f.variants.map((v) => ({
			...structuredClone(v),
			id: variantIds.get(v.id)!,
			slots: v.slots.map((s) => ({ ...structuredClone(s), id: newId() }))
		}))
	};
}
