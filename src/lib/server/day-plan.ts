// Changing what a day holds without logging it: ticking a prep step for tomorrow, starting a resting
// rotation's next Variant early, swapping or picking again a Slot's Task for one day, and answering
// Today's "raise the targets?" with Raise or Not yet. Today, the log screen and the AI tools
// (core/plan.ts, and setup's progression change) all call these, so each works the same everywhere.
import { and, asc, desc, eq, inArray, isNotNull, isNull, lt, lte, max, ne, notInArray, sql } from 'drizzle-orm';
import { db } from './db';
import { entry, habit, metric, occurrence, prepTick, slot, task, taskPart, taskTag, variant, type SlotGoals } from './db/schema';
import { candidates, createOccurrence, emptyExtra, ensurePicks, pickForVariant, previewRaise } from './today';
import { getGroups } from './settings';
import { kidsOn } from './rollup';
import { keepGoals, stepsOf } from './progress';
import { raise, raiseText, type Progression } from '#lib/engine/progression.ts';
import { addDays } from '#lib/engine/dates.ts';
import { pickNext, seededTie, type FillRule } from '#lib/engine/fill.ts';
import { ActionError, type Actor } from './core/actor';
import { emit } from './core/events';
import { changedSince, overtaken } from './core/waited';
import { rowText } from '#lib/log/run.ts';
import { isSet } from '#lib/log/places.ts';
import { slotOfPath } from '#lib/engine/parts.ts';

type OccLike = { id: string; habitId: string; date: string; variantId: string | null; goals: Record<string, SlotGoals> | null };

/** Tick (or untick) a prep step for tomorrow. Returns tomorrow's date. */
export function tickPrep(actor: Actor, h: { id: string; prep: string[] | null }, item: string, done: boolean, today: string): string {
	if (!h.prep?.includes(item)) throw new ActionError('not_found', 'No such prep step');
	const date = addDays(today, 1);
	if (done) db.insert(prepTick).values({ habitId: h.id, date, item }).onConflictDoNothing().run();
	else db.delete(prepTick).where(and(eq(prepTick.habitId, h.id), eq(prepTick.date, date), eq(prepTick.item, item))).run();
	emit(actor, 'plan.changed', { habitId: h.id, date, data: { what: 'prep', item, done } });
	return date;
}

/** Start a rotation's next Variant today, ahead of its rest days. A day that already has its log keeps it. */
export function startEarly(actor: Actor, habitId: string, variantId: string, today: string) {
	const v = db
		.select({ id: variant.id })
		.from(variant)
		.where(and(eq(variant.id, variantId), eq(variant.habitId, habitId), eq(variant.archived, false)))
		.get();
	if (!v) throw new ActionError('not_found', 'No such Variant');
	const had = db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, today))).get();
	if (had && !emptyExtra(had)) return had;
	// A log opened today and left empty becomes the early start, with its Variant.
	if (had) db.update(occurrence).set({ extra: false, variantId: v.id, picks: pickForVariant(actor.accountId, v.id, had) }).where(eq(occurrence.id, had.id)).run();
	const occ = had ? db.select().from(occurrence).where(eq(occurrence.id, had.id)).get()! : createOccurrence(actor.accountId, habitId, v.id, today);
	emit(actor, 'plan.changed', { habitId, date: today, data: { what: 'early', occurrenceId: occ.id, variantId: v.id } });
	return occ;
}

/**
 * Take back a Start early that nothing was logged in: the day goes, with the days of the habits inside it (a routine)
 * that hold nothing either, so the rotation's turn is as it was. A day with a log or a note keeps it.
 */
export function unstartEarly(actor: Actor, occ: { id: string; habitId: string; date: string; variantId: string | null; notes: string | null }): boolean {
	const empty = (o: { id: string; notes: string | null }) => !o.notes && !db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, o.id)).get();
	if (!empty(occ)) return false;
	const kids = kidsOn(occ.habitId, occ.date).filter((k) => k.occ.status !== 'done' && empty(k.occ));
	db.transaction((tx) => {
		for (const k of kids) tx.delete(occurrence).where(eq(occurrence.id, k.occ.id)).run();
		tx.delete(occurrence).where(eq(occurrence.id, occ.id)).run();
	});
	emit(actor, 'plan.changed', { habitId: occ.habitId, date: occ.date, data: { what: 'unearly', occurrenceId: occ.id, variantId: occ.variantId } });
	return true;
}

/** A Slot of the day's Variant. */
function slotOf(occ: OccLike, slotId: string) {
	const s = occ.variantId ? db.select().from(slot).where(and(eq(slot.id, slotId), eq(slot.variantId, occ.variantId))).get() : undefined;
	if (!s) throw new ActionError('not_found', 'No such Slot');
	return s;
}

/**
 * The Task a Slot has in a day's plan, without that day's swap: the one kept with the log when the
 * plan changed since (see keepGoals), else the Slot's own. Null for an auto-filled Slot. Older kept goals have no
 * Task: the Slot's own, as Stats reads them.
 */
export function ownTask(occ: Pick<OccLike, 'goals'>, slotId: string, s: { taskId: string | null } | undefined) {
	const g = occ.goals?.[slotId];
	return (g && g.taskId !== undefined ? g.taskId : s?.taskId) ?? null;
}

/**
 * What these logs did in place of the plan: for an Entry, the name of its Slot's own Task in that day's plan (see
 * ownTask) when the Entry is the Task picked there instead, else null. A pick in an auto-filled Slot is no swap, nor is
 * one of the plan's own Task (a swap kept in the plan that day); a Task done there before a swap, or inside the Task
 * picked, is its own.
 */
export function insteadIn(occIds: string[]): (e: { occurrenceId: string; taskId: string; path: string | null }) => string | null {
	const occs: Pick<typeof occurrence.$inferSelect, 'id' | 'variantId' | 'picks' | 'goals'>[] = [];
	for (let i = 0; i < occIds.length; i += 900)
		occs.push(
			...db
				.select({ id: occurrence.id, variantId: occurrence.variantId, picks: occurrence.picks, goals: occurrence.goals })
				.from(occurrence)
				.where(and(inArray(occurrence.id, occIds.slice(i, i + 900)), isNotNull(occurrence.picks)))
				.all()
		);
	const variantIds = [...new Set(occs.flatMap((o) => (o.variantId ? [o.variantId] : [])))];
	const slots = new Map(variantIds.length ? db.select({ id: slot.id, taskId: slot.taskId }).from(slot).where(inArray(slot.variantId, variantIds)).all().map((s) => [s.id, s]) : []);
	const swaps = new Map<string, { taskId: string; own: string }>();
	for (const o of occs)
		for (const [slotId, taskId] of Object.entries(o.picks ?? {})) {
			const own = ownTask(o, slotId, slots.get(slotId));
			if (own && own !== taskId) swaps.set(`${o.id}|${slotId}`, { taskId, own });
		}
	const ids = [...new Set([...swaps.values()].map((s) => s.own))];
	const names = new Map(ids.length ? db.select({ id: task.id, name: task.name }).from(task).where(inArray(task.id, ids)).all().map((t) => [t.id, t.name]) : []);
	return (e) => {
		if (!e.path || e.path.includes('/')) return null;
		const s = swaps.get(`${e.occurrenceId}|${slotOfPath(e.path)}`);
		return s?.taskId === e.taskId ? (names.get(s.own) ?? null) : null;
	};
}

/**
 * Use a Task in a Slot for this day. Back to the Slot's own Task there is no pick, so a later change to the plan reaches it;
 * none (null) leaves an auto-filled Slot without a pick, as it was when no Task matched. Returns the pick it replaced.
 */
function setPick(actor: Actor, occ: OccLike, s: typeof slot.$inferSelect, taskId: string | null, what: 'swap' | 'reroll'): string | undefined {
	const { [s.id]: was, ...rest } = ensurePicks(occ.id) ?? {};
	const pick = !taskId || taskId === ownTask(occ, s.id, s) ? undefined : taskId;
	if (pick !== was && changedSince(actor, occ, ['plan.changed'], (e) => e.data.slotId === s.id)) throw overtaken();
	const picks = pick ? { ...rest, [s.id]: pick } : rest;
	db.update(occurrence).set({ picks }).where(eq(occurrence.id, occ.id)).run();
	emit(actor, 'plan.changed', { habitId: occ.habitId, date: occ.date, data: { what, occurrenceId: occ.id, slotId: s.id, taskId } });
	return was;
}

/** Pick a different Task for an auto-filled Slot, for this day only. Returns the Task picked. */
export function rerollSlot(actor: Actor, occ: OccLike, slotId: string): string {
	const s = slotOf(occ, slotId);
	if (!s.fillRule) throw new ActionError('invalid', 'That Slot has its own Task: swap it instead.');
	// Every other Task already in the day is left out.
	const fixed = db
		.select({ taskId: slot.taskId })
		.from(slot)
		.where(eq(slot.variantId, s.variantId))
		.all()
		.flatMap((x) => (x.taskId ? [x.taskId] : []));
	const { [slotId]: now, ...others } = ensurePicks(occ.id) ?? {};
	const used = new Set([...Object.values(others), ...fixed]);
	const next = pickNext(s.fillRule as FillRule, candidates(actor.accountId), getGroups(actor.accountId).rank, used, seededTie(`${occ.habitId}|${occ.date}|${s.id}`), now ?? null);
	if (!next) throw new ActionError('invalid', 'No other Task matches this slot.');
	setPick(actor, occ, s, next, 'reroll');
	return next;
}

/**
 * Use a Task of your choice in a Slot, for this day only. No Task: an auto-filled Slot goes back to none, the Undo of a
 * swap into one that had no Task to match. Returns the pick it replaced, if there was one.
 */
export function swapSlot(actor: Actor, occ: OccLike, slotId: string, taskId: string | null): string | undefined {
	const s = slotOf(occ, slotId);
	if (!taskId) {
		if (!s.fillRule) throw new ActionError('invalid', 'That Slot has its own Task: swap it back to that.');
		return setPick(actor, occ, s, null, 'swap');
	}
	const t = db
		.select({ id: task.id })
		.from(task)
		.where(and(eq(task.id, taskId), eq(task.accountId, actor.accountId), isNull(task.parentTaskId)))
		.get();
	if (!t) throw new ActionError('not_found', 'No such Task');
	return setPick(actor, occ, s, t.id, 'swap');
}

/** A Task used in a Slot on an earlier day: that day, and its first set done there in words ("50 kg × 8"), or "". */
export interface Used {
	taskId: string;
	date: string;
	text: string;
}

/**
 * The Tasks used in a Slot before this day, newest first, each once: the picks of earlier finished logs of its
 * Variant. For a fixed Slot every pick is a swap (rerollSlot refuses one), so this needs no storage of its own.
 * Archived and deleted Tasks are left out.
 */
export function usedBefore(occ: { id: string; variantId: string | null; date: string }, slotId: string, limit = 5): Used[] {
	if (!occ.variantId) return [];
	const days = db
		.select({ id: occurrence.id, date: occurrence.date, picks: occurrence.picks })
		.from(occurrence)
		.where(and(eq(occurrence.variantId, occ.variantId), eq(occurrence.status, 'done'), lt(occurrence.date, occ.date), ne(occurrence.id, occ.id), sql`json_extract(${occurrence.picks}, ${`$."${slotId}"`}) is not null`))
		.orderBy(desc(occurrence.date))
		.all();
	const out: Used[] = [];
	for (const d of days) {
		const id = d.picks?.[slotId];
		if (!id || out.some((u) => u.taskId === id)) continue;
		const t = db.select({ archived: task.archived, deleteAfter: task.deleteAfter }).from(task).where(eq(task.id, id)).get();
		if (!t || t.archived || t.deleteAfter) continue;
		const fields = db.select().from(metric).where(and(eq(metric.taskId, id), eq(metric.repeats, true), eq(metric.archived, false))).orderBy(asc(metric.sortOrder)).all();
		const first = db
			.select({ values: entry.values })
			.from(entry)
			.where(and(eq(entry.occurrenceId, d.id), eq(entry.taskId, id), eq(entry.path, slotId)))
			.orderBy(asc(entry.sortOrder))
			.all()
			.find((e) => isSet(e.values));
		out.push({ taskId: id, date: d.date, text: first && fields.length ? rowText(fields, first.values) : '' });
		if (out.length === limit) break;
	}
	return out;
}

/**
 * What the swap picker says of each Task of the Library: its Tags (for "Like Bench press"), and when it was last
 * done before this log with the first set done that day in words ("50 kg × 8", or "" with none). `without`: habits whose
 * logs aren't read (private ones, while hidden).
 */
export function swapLibrary(accountId: string, occ: { id: string; date: string }, without?: ReadonlySet<string>) {
	const tags: Record<string, string[]> = {};
	for (const r of db.select({ taskId: taskTag.taskId, tagId: taskTag.tagId }).from(taskTag).innerJoin(task, eq(task.id, taskTag.taskId)).where(eq(task.accountId, accountId)).all())
		(tags[r.taskId] ??= []).push(r.tagId);
	const before = and(eq(occurrence.status, 'done'), lte(occurrence.date, occ.date), ne(occurrence.id, occ.id), without?.size ? notInArray(occurrence.habitId, [...without]) : undefined);
	const lastDay = db
		.select({ taskId: entry.taskId, date: max(occurrence.date).as('last_date') })
		.from(entry)
		.innerJoin(occurrence, eq(occurrence.id, entry.occurrenceId))
		.innerJoin(task, eq(task.id, entry.taskId))
		.where(and(eq(task.accountId, accountId), before))
		.groupBy(entry.taskId)
		.as('last_day');
	// Only the Entries of each Task's last day come back, newest log first, each in its order.
	const rows = db
		.select({ taskId: entry.taskId, date: occurrence.date, values: entry.values })
		.from(entry)
		.innerJoin(occurrence, eq(occurrence.id, entry.occurrenceId))
		.innerJoin(lastDay, and(eq(lastDay.taskId, entry.taskId), eq(lastDay.date, occurrence.date)))
		.where(before)
		.orderBy(desc(occurrence.finishedAt), asc(occurrence.id), asc(entry.sortOrder))
		.all();
	const ids = [...new Set(rows.map((r) => r.taskId))];
	const fields = ids.length ? db.select().from(metric).where(and(inArray(metric.taskId, ids), eq(metric.repeats, true), eq(metric.archived, false))).orderBy(asc(metric.sortOrder)).all() : [];
	const last: Record<string, { date: string; text: string }> = {};
	for (const r of rows) {
		const l = (last[r.taskId] ??= { date: r.date, text: '' });
		const own = fields.filter((f) => f.taskId === r.taskId);
		if (!l.text && own.length && isSet(r.values)) l.text = rowText(own, r.values);
	}
	return { tags, last };
}

/** A Task with parts inside: its places come from the server, so a swap to it shows only once it is saved there. */
export const hasParts = (taskId: string) => !!db.select({ id: taskPart.id }).from(taskPart).where(and(eq(taskPart.taskId, taskId), eq(taskPart.archived, false))).get();

/**
 * Raise the targets, all of them or only some Slots' (`only`: a raise for Bench alone), and say what was raised and how
 * many Tasks stay as they are. The count toward the next suggestion starts again for the habit either way.
 */
export function raiseSome(actor: Actor, h: { id: string; name: string; progression: Progression | null }, today: string, only: readonly string[] | null = null): { lines: string[]; left: number } {
	if (!h.progression) throw new ActionError('invalid', `The targets of ${h.name} aren’t raised: it has no Raise targets line any more.`);
	const variants = db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, h.id), eq(variant.archived, false))).all();
	const all = previewRaise(h.progression, variants.map((v) => v.id));
	const now = only ? all.filter((l) => l.slots.some((s) => only.includes(s))) : all;
	// One of them went or lost its target since the list was read: nothing is raised by half.
	if (only && (!now.length || only.some((s) => !all.some((l) => l.slots.includes(s))))) throw new ActionError('conflict', `The targets of ${h.name} aren’t raised: its Tasks changed since. Look at the list again.`);
	raiseTargets(actor, h, today, now.length < all.length ? now.flatMap((l) => l.slots) : null);
	return { lines: now.map(raiseText), left: all.length - now.length };
}

/**
 * Raise: Target and Stretch go up in every Slot (or only in those given) by the habit's progression; logs before keep
 * what they aimed for.
 */
export function raiseTargets(actor: Actor, h: { id: string; progression: Progression | null }, today: string, only: readonly string[] | null = null) {
	const p = h.progression;
	if (!p) throw new ActionError('invalid', 'That habit has no progression.');
	db.transaction((tx) => {
		const variants = tx.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, h.id), eq(variant.archived, false))).all();
		keepGoals(tx, variants.map((v) => v.id));
		for (const v of variants)
			for (const s of tx.select().from(slot).where(eq(slot.variantId, v.id)).all()) {
				if (only && !only.includes(s.id)) continue;
				// By steps, each target rises by its own field's step: 2.5 kg, 1 rep.
				const steps = stepsOf([...Object.keys(s.targets ?? {}), ...Object.keys(s.stretchTargets ?? {})], tx);
				tx.update(slot)
					.set({
						targets: s.targets ? raise(s.targets, p, steps) : s.targets,
						stretchTargets: s.stretchTargets ? raise(s.stretchTargets, p, steps) : s.stretchTargets
					})
					.where(eq(slot.id, s.id))
					.run();
			}
		tx.update(habit).set({ progressionFrom: today }).where(eq(habit.id, h.id)).run();
	});
	emit(actor, 'plan.changed', { habitId: h.id, date: today, data: { what: 'raise' } });
}

/** Not yet: the targets stay, and the count toward the next suggestion starts again from today. */
export function notYet(actor: Actor, habitId: string, today: string) {
	db.update(habit).set({ progressionFrom: today }).where(eq(habit.id, habitId)).run();
	emit(actor, 'plan.changed', { habitId, date: today, data: { what: 'not_yet' } });
}
