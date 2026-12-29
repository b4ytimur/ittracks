// The moments of a habit's day (engine/moments.ts) with what is logged in them: which of its times are done. A habit
// whose Slots have no times of their own has none, and costs one look at its Slots.
import { and, eq, inArray, isNotNull } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence, slot, variant } from './db/schema';
import { dayNow, timeNow } from './clock';
import { getSettings } from './settings';
import { placeLogs } from './progress';
import { cueClock, dayOrder } from '#lib/engine/day.ts';
import { momentNow, momentsOf, momentsToCome, type Moment, type MomentOn } from '#lib/engine/moments.ts';
import { placesAt } from '#lib/engine/levels.ts';
import type { Level } from '#lib/engine/streak.ts';

type Occ = typeof occurrence.$inferSelect;
/** `empty`: the Tasks in it with nothing logged. */
export type DayMoment = Moment & MomentOn & { empty: string[] };

/** The Variants of these that have a Slot with a time of its own. */
function timedVariants(ids: string[]): Set<string> {
	const out = new Set<string>();
	for (let i = 0; i < ids.length; i += 900)
		for (const s of db.selectDistinct({ id: slot.variantId }).from(slot).where(and(inArray(slot.variantId, ids.slice(i, i + 900)), isNotNull(slot.time))).all()) out.add(s.id);
	return out;
}

/** The moments of these days, by Occurrence id: only days that have several. `clockOf` is a habit's own time, `level` the plan they are for (the Target's). */
export function momentsFor(occs: Occ[], clockOf: (habitId: string) => string | null, dayStart: string, level: Level | null = null): Map<string, DayMoment[]> {
	const out = new Map<string, DayMoment[]>();
	const timed = timedVariants([...new Set(occs.filter((o) => !o.goals && o.variantId).map((o) => o.variantId!))]);
	const mine = occs.filter((o) => (o.goals ? Object.values(o.goals).some((g) => g.time) : !!o.variantId && timed.has(o.variantId)));
	if (!mine.length) return out;
	const logs = placeLogs(mine);
	for (const o of mine) {
		const { places, at } = logs.get(o.id)!;
		// An extra only a Stretch day has is no time of its own: a day without it is done.
		const held = placesAt(places, level, (p) => at(p).tickOnly);
		const planned = places.filter((p) => held.has(p.path));
		const moments = momentsOf(planned.filter((p) => p.depth === 0), clockOf(o.habitId), dayStart);
		if (!moments.length) continue;
		out.set(
			o.id,
			moments.map((m) => {
				const steps = planned.filter((p) => m.slotIds.includes(p.slotId) && at(p).step);
				const empty = steps.filter((p) => !at(p).held).map((p) => p.taskId);
				return { ...m, done: steps.length > 0 && !empty.length, empty };
			})
		);
	}
	return out;
}

/** The moments of these days of an account's habits, by Occurrence id. */
export function momentsOfDays(accountId: string, occs: Occ[], level: Level | null = null): Map<string, DayMoment[]> {
	return momentsFor(occs, (id) => ownClock(accountId, id), getSettings(accountId).dayStart ?? '00:00', level);
}

/** One day's moments; none for most habits. */
export const momentsOn = (accountId: string, occ: Occ, level: Level | null = null): DayMoment[] => momentsOfDays(accountId, [occ], level).get(occ.id) ?? [];

/** The times a day is reminded at: its moments, or the one time of a habit (or a Variant) done in one go. */
export function clocksOn(accountId: string, occ: Occ): MomentOn[] {
	const moments = momentsOn(accountId, occ);
	return moments.length ? moments : [{ clock: ownClock(accountId, occ.habitId), done: false }];
}

const ownClock = (accountId: string, habitId: string) => cueClock(db.select({ cue: habit.cue }).from(habit).where(eq(habit.id, habitId)).get()?.cue, getSettings(accountId).ranges);

/** Every time a habit is done at, over its Variants (or at one of them), in the day's order. Undefined for one done once a day. */
export function timesPlanned(accountId: string, habitId: string, variantId?: string | null): string[] | undefined {
	const slots = db.select({ slotId: slot.id, time: slot.time, variantId: slot.variantId }).from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(and(eq(variant.habitId, habitId), variantId ? eq(variant.id, variantId) : eq(variant.archived, false))).all();
	if (!slots.some((s) => s.time)) return undefined;
	const start = getSettings(accountId).dayStart ?? '00:00';
	const own = ownClock(accountId, habitId);
	const plans = [...new Set(slots.map((s) => s.variantId))].map((v) => momentsOf(slots.filter((s) => s.variantId === v), own, start));
	if (!plans.some((p) => p.length)) return undefined;
	const clocks = plans.flatMap((p) => (p.length ? p.map((m) => m.clock) : [own])).filter((c): c is string => !!c);
	return [...new Set(clocks)].sort((a, b) => dayOrder(a, start) - dayOrder(b, start));
}

/** A day's times as answers tell of them: "any" for the one with none. */
export const timesIn = (moments: MomentOn[]): { time: string; done: boolean }[] => moments.map((m) => ({ time: m.clock ?? 'any', done: m.done }));

/** The moment a Done is about now, on today's log. Null on a day that is over (it is logged whole), or when none is open. */
export function momentOpen(accountId: string, occ: Occ, tz?: string, moments = momentsOn(accountId, occ)): DayMoment | null {
	const s = getSettings(accountId);
	const zone = tz || s.timeZone;
	const start = s.dayStart ?? '00:00';
	return occ.date < dayNow(zone, start) ? null : momentNow(moments, timeNow(zone), start);
}

/** Its times still to come on a log of today: the day stays open for them. */
export function momentsLeft(accountId: string, occ: Occ, tz?: string, moments = momentsOn(accountId, occ)): DayMoment[] {
	const s = getSettings(accountId);
	const zone = tz || s.timeZone;
	const start = s.dayStart ?? '00:00';
	return occ.date < dayNow(zone, start) ? [] : momentsToCome(moments, timeNow(zone), start);
}
