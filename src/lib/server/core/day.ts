// Finding what an action is about: a habit by id or name, a day, and that habit's log on that
// day. Follows the same rules as Today and the past-day page: past days only within the
// window set in Settings, never before a habit's start, never in the future, and a past
// change plans today again and recounts misses, exactly as the Day page does.
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence, variant } from '../db/schema';
import { dropMisses, ensureToday, pausesOf, recount, scheduleAt, settle, settleAll, userToday } from '../today';
import { insideRoutine, occurrenceOn, planOfToday, replanToday, windowFor } from '../backfill';
import { occurrenceIdOf } from '../ids';
import { ownedOccurrence } from '../owned';
import { dayOf as dayAt } from '../focus-time';
import { dependsOnHistory, isRealDate, type LogWindow } from '#lib/engine/backfill.ts';
import { addDays } from '#lib/engine/dates.ts';
import { pauseOn } from '#lib/engine/pause.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { isFollow, isGroup, type Schedule } from '#lib/engine/schedule.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import { ActionError, canSeeHabit, type Actor } from './actor';
import { byName } from '../db/order';
import { worksOut } from '../worked-out';

const dropEmpty = worksOut(dropMisses);

export type HabitRow = typeof habit.$inferSelect;
export type OccRow = typeof occurrence.$inferSelect;

/** Habits this actor may see, active first. */
export function visibleHabits(actor: Actor, opts: { archived?: boolean } = {}): HabitRow[] {
	return db
		.select()
		.from(habit)
		.where(and(eq(habit.accountId, actor.accountId), opts.archived ? undefined : eq(habit.archived, false)))
		.orderBy(asc(habit.archived), asc(habit.sortOrder), asc(byName))
		.all()
		.filter((h) => canSeeHabit(actor, h.id));
}

/** The account's habits this actor may not see: what answers about a whole day are worked out without. */
export const outOfSight = (actor: Actor): ReadonlySet<string> =>
	new Set(db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, actor.accountId)).all().flatMap((h) => (canSeeHabit(actor, h.id) ? [] : [h.id])));

/** A habit by id, or by name (any case) so Siri and assistants can say "water". */
export function findHabit(actor: Actor, ref: string): HabitRow {
	const r = ref.trim();
	const all = visibleHabits(actor, { archived: true });
	const byId = all.find((h) => h.id === r);
	if (byId) return byId;
	const named = all.filter((h) => h.name.trim().toLowerCase() === r.toLowerCase());
	const active = named.filter((h) => !h.archived);
	if (active.length === 1) return active[0];
	if (!active.length && named.length === 1) return named[0];
	if (named.length > 1) throw new ActionError('conflict', `More than one habit is called “${r}”. Use its id.`, { ids: named.map((h) => h.id) });
	// A start of a name is enough when it points at one habit: "spanish" for "Spanish practice".
	const q = r.toLowerCase();
	const starts = all.filter((h) => !h.archived && h.name.trim().toLowerCase().startsWith(q));
	if (q.length >= 3 && starts.length === 1) return starts[0];
	// Or a whole word of it: "water" for "Drink water".
	const word = new RegExp(`(^|[^\\p{L}\\p{N}])${q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}($|[^\\p{L}\\p{N}])`, 'u');
	const words = all.filter((h) => !h.archived && word.test(h.name.toLowerCase()));
	if (q.length >= 3 && !starts.length && words.length === 1) return words[0];
	if (starts.length > 1 || words.length > 1)
		throw new ActionError('conflict', `“${r}” could be ${[...new Set([...starts, ...words])].map((h) => h.name).join(' or ')}. Use the full name or the id.`);
	throw new ActionError('not_found', `No habit called “${r}”.`);
}

/** The day an action is about: `date` (YYYY-MM-DD), "today", "yesterday", or today when left out. */
export function dayOf(actor: Actor, date?: string | null): { date: string; today: string } {
	const today = userToday(actor.accountId, actor.tz);
	if (!date || date === 'today') return { date: today, today };
	if (date === 'yesterday') {
		const d = new Date(`${today}T12:00:00Z`);
		d.setUTCDate(d.getUTCDate() - 1);
		return { date: d.toISOString().slice(0, 10), today };
	}
	if (!isRealDate(date)) throw new ActionError('invalid', `“${date}” is not a date. Use YYYY-MM-DD.`);
	if (date > today) throw new ActionError('invalid', `${date} is in the future. Today is ${today}.`);
	return { date, today };
}

/**
 * Whether a past day may still be logged. What waited on a device is judged by the day it was made on: a habit done on
 * Friday, sent on Saturday, was no past day.
 */
export function windowOf(actor: Actor, date: string, today: string): LogWindow {
	const made = actor.madeAt === undefined ? today : dayAt(actor.accountId, actor.madeAt, actor.tz);
	if (date === made && date < today) return 'ok';
	return windowFor(actor.accountId, date, made > date && made < today ? made : today);
}

export interface Day {
	habit: HabitRow;
	schedule: ScheduleForm;
	date: string;
	today: string;
	past: boolean;
}

/** A build habit on a day, checked against the start date and the past-day window. */
export function buildDay(actor: Actor, habitRef: string, date?: string | null): Day {
	const h = findHabit(actor, habitRef);
	if (h.direction !== 'build' || !h.schedule) throw new ActionError('invalid', `${h.name} is a break habit: log a slip instead.`);
	if (isGroup(h.schedule as Schedule)) throw new ActionError('invalid', `${h.name} is a group: its day comes from the habits inside it. Log one of those instead.`);
	if (h.archived) throw new ActionError('invalid', `${h.name} is archived.`);
	const d = dayOf(actor, date);
	if (d.date < h.startDate) throw new ActionError('invalid', `${h.name} started on ${h.startDate}.`);
	const past = d.date < d.today;
	if (past) {
		const w = windowOf(actor, d.date, d.today);
		if (w === 'off') throw new ActionError('forbidden', 'Logging past days is off in Settings.');
		if (w === 'tooOld') throw new ActionError('forbidden', `${d.date} is too far back to log. You can change how far back in Settings → Past days.`);
	}
	return { habit: h, schedule: h.schedule as ScheduleForm, date: d.date, today: d.today, past };
}

/**
 * The habit's log on that day, created when there is none. Today uses the schedule; a day
 * the schedule has nothing due needs `extra` (as "Start early" or logging a day off would).
 * A tracker logs any day: its schedule only says when to ask.
 */
export function occurrenceFor(actor: Actor, day: Day, opts: { extra?: boolean; variant?: string | null } = {}): OccRow {
	const { habit: h, schedule, date, today } = day;
	if (date === today) {
		const occ = ensureToday(actor.accountId, h.id, schedule, today);
		if (occ) return db.select().from(occurrence).where(eq(occurrence.id, occ.id)).get()!;
		if (pauseOn(pausesOf(actor.accountId), h.id, today)) throw new ActionError('not_due', `${h.name} is paused today.`);
		// A log already opened today on a day off (an extra with nothing in it yet) is still that log.
		const opened = !!db.select({ id: occurrence.id }).from(occurrence).where(and(eq(occurrence.habitId, h.id), eq(occurrence.date, today))).get();
		if (!opts.extra && !isTracker(h) && !opened) throw new ActionError('not_due', `${h.name} isn't due today. To log it anyway, send extra: true (or add &extra=1 to a link).`);
	} else {
		const onDay = () => db.select().from(occurrence).where(and(eq(occurrence.habitId, h.id), eq(occurrence.date, date))).get();
		let existing = onDay();
		// A habit that follows its routine takes its days from the routine's, which are counted up to now first.
		if (!existing && isFollow(scheduleAt(h, date))) {
			settle(actor.accountId, h.id, schedule, today);
			existing = onDay();
		}
		if (existing) return existing;
	}
	const variantId = opts.variant ? variantOf(h.id, opts.variant).id : null;
	const occ = occurrenceOn(actor.accountId, h, date, variantId);
	if (!occ) throw new ActionError('not_due', `${h.name} has nothing to log.`);
	return db.select().from(occurrence).where(eq(occurrence.id, occ.id)).get()!;
}

/** How far back a day's id is looked for. */
const DAYS_BACK = 400;
/**
 * The log of a day that went while its page was open: a past day opened to log that wasn't due is settled away as long as
 * it is empty (today.ts), whichever page asks for that. Its id says which habit and day it was (ids.ts), so it is made
 * again. Null for any other id.
 */
export function emptyDayAgain(actor: Actor, id: string, variantId?: string | null): ReturnType<typeof ownedOccurrence> {
	const today = userToday(actor.accountId, actor.tz);
	for (const h of visibleHabits(actor)) {
		for (let n = 0; n <= DAYS_BACK; n++) {
			const date = addDays(today, -n);
			if (date < h.startDate) break;
			if (occurrenceIdOf(h.id, date) !== id) continue;
			try {
				const day = buildDay(actor, h.id, date);
				if (variantId && day.past && !occurrenceOn(actor.accountId, day.habit, date, variantId)) return null;
				occurrenceFor(actor, day, { extra: true });
				return ownedOccurrence(actor.accountId, id);
			} catch (e) {
				if (e instanceof ActionError) return null;
				throw e;
			}
		}
	}
	return null;
}

/**
 * A habit's log by its id, for a save. A device that went on without the server (#lib/keeping.ts) logs days that were
 * never opened here: they are made as opening the app each morning would have. `variantId`: the Variant it was logged
 * as there. The plan may have moved on otherwise since, and a log with nothing in it yet takes what was done.
 */
export function logById(actor: Actor, id: string, variantId?: string | null): ReturnType<typeof ownedOccurrence> {
	let o = ownedOccurrence(actor.accountId, id);
	if (!o) {
		settleAll(actor.accountId, userToday(actor.accountId, actor.tz), true);
		o = ownedOccurrence(actor.accountId, id) ?? emptyDayAgain(actor, id, variantId);
	}
	if (o && actor.madeAt !== undefined && variantId && o.occ.variantId !== variantId && occurrenceOn(actor.accountId, o.habit, o.occ.date, variantId)) return ownedOccurrence(actor.accountId, id);
	return o;
}

/** A Variant of the habit by id or name. */
export function variantOf(habitId: string, ref: string): { id: string; name: string } {
	const rows = db.select({ id: variant.id, name: variant.name }).from(variant).where(and(eq(variant.habitId, habitId), eq(variant.archived, false))).all();
	const v = rows.find((x) => x.id === ref) ?? rows.find((x) => x.name.toLowerCase() === ref.toLowerCase());
	if (!v) throw new ActionError('not_found', `No Variant called “${ref}”. Pick one of: ${rows.map((x) => x.name).join(', ')}.`);
	return v;
}

/**
 * Run a change to a habit's day. A past day can change what is due today (a weekly target
 * met, a rotation moved on) and which earlier days count as missed, so both are worked out
 * again afterwards, as the Day page does. A routine's Done, Skip and Undo change the days of the
 * habits inside it, so the same goes for each of those whose days depend on what was done.
 * All of it or nothing: a change that is refused halfway leaves the days as they were.
 */
export const change = <T>(actor: Actor, day: Day, run: () => T): T => db.transaction(() => changed(actor, day, run));
function changed<T>(actor: Actor, day: Day, run: () => T): T {
	const { habit: h, schedule, date, today } = day;
	const inside = day.past ? insideRoutine(h.id, date) : [];
	const depends = !inside.length ? [] : db.select({ id: habit.id, schedule: habit.schedule }).from(habit).where(inArray(habit.id, inside)).all().filter((k) => k.schedule && dependsOnHistory(k.schedule as Schedule, date));
	const plans = (day.past ? [{ id: h.id, schedule }, ...(depends as { id: string; schedule: ScheduleForm }[])] : []).map((x) => ({ ...x, before: planOfToday(x.id, x.schedule, today) }));
	const out = run();
	// What is left with nothing in it is a day nobody logged, and no miss where the habit ignores those.
	if (day.past && h.unlogged === 'ignore') dropEmpty(and(eq(occurrence.habitId, h.id), eq(occurrence.date, date)));
	for (const p of plans) {
		replanToday(actor.accountId, p.id, p.schedule, today, p.before);
		recount(actor.accountId, p.id, p.schedule, date, today);
	}
	return out;
}

/**
 * Run a change to a day's log. Today's runs as it is; a past day's (Today with a date) is checked against the past-day
 * window and the habit's start first, and today's plan and the misses are worked out again after, as for any past log.
 */
export function onDay<T>(actor: Actor, occ: { habitId: string; date: string }, run: () => T): T {
	const today = userToday(actor.accountId, actor.tz);
	if (occ.date >= today) return run();
	const schedule = db.select({ schedule: habit.schedule }).from(habit).where(eq(habit.id, occ.habitId)).get()?.schedule as ScheduleForm | null;
	// A group's day comes from the habits inside it: the day is checked, then the group counted again.
	if (schedule && isGroup(schedule as Schedule)) {
		const w = windowOf(actor, occ.date, today);
		if (w !== 'ok') throw new ActionError('forbidden', w === 'off' ? 'Logging past days is off in Settings.' : 'This day is too far back to log. You can change how far back in Settings.');
		const out = run();
		recount(actor.accountId, occ.habitId, schedule, occ.date, today);
		return out;
	}
	return change(actor, buildDay(actor, occ.habitId, occ.date), run);
}
