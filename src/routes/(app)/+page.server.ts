import { randomUUID } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { craving, habit, occurrence, slip, slot, variant } from '#lib/server/db/schema.ts';
import { emptyExtra, loadPrep, loadToday, recount, timeIn, userToday } from '#lib/server/today.ts';
import { DAY_HEADER, sayDay } from '#lib/copy.ts';
import { withSnapshot } from '#lib/server/snapshot.ts';
import { aheadHref } from '#lib/ahead/ahead.ts';
import { addDays } from '#lib/engine/dates.ts';
import { getPacks, getSettings, saveSettings } from '#lib/server/settings.ts';
import { startHabit, unstart, unstartNamed } from '#lib/server/start.ts';
import { takeFlash } from '#lib/server/flash.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { PAGE_PATH, identityNames, isHidden } from '#lib/views.ts';
import { listIdentities } from '#lib/server/repo/identities.ts';
import { getDayNote } from '#lib/server/journal.ts';
import { finishFirstRun, showFirstRun } from '#lib/server/onboarding.ts';
import { daysData } from '#lib/server/days.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import type { Level } from '#lib/engine/streak.ts';
import { ownedHabit, ownedOccurrence } from '#lib/server/owned.ts';
import { once } from '#lib/server/ops.ts';
import { headlineTexts } from '#lib/server/stats.ts';
import { occurrenceOn, restore, snapshot, startFrom, unloggedOn, windowFor } from '#lib/server/backfill.ts';
import { isRealDate, logWindow } from '#lib/engine/backfill.ts';
import { ActionError, type Actor } from '#lib/server/core/actor.ts';
import { routineActor, tapActor } from '#lib/server/core/http.ts';
import { countedSince, momentSince, refusal, saidSince } from '#lib/server/core/waited.ts';
import { undoRoutine, withRoutineUndo } from '#lib/server/routine-day.ts';
import { fewLines } from '#lib/engine/progression.ts';
import { notYet, raiseSome, startEarly, tickPrep, unstartEarly } from '#lib/server/day-plan.ts';
import { contentOf } from '#lib/server/stale.ts';
import { revOf } from '#lib/logrev.ts';
import type { Parts } from '#lib/parts.ts';
import { letSeveral } from '#lib/server/progress.ts';
import { momentsOn, timesIn } from '#lib/server/moments.ts';
import { addSlip, countOcc, doneOcc, doneTime, focusOcc, hasLog, leftOpen, logUndo, plusOcc, removeCraving, removeSlip, reopenOcc, resistCraving, skipOcc, undoClears } from '#lib/server/core/log.ts';
import { buildDay, change, occurrenceFor } from '#lib/server/core/day.ts';
import { keepDay, keptDay, takeBack, withDayCopies } from '#lib/server/core/day-copies.ts';
import { isRoutine } from '#lib/server/rollup.ts';
import { emit, startedEarlyOn } from '#lib/server/core/events.ts';
import { isGroup, planOn, variantsIn, type Schedule } from '#lib/engine/schedule.ts';
import { scheduleOn } from '#lib/engine/unlogged.ts';
import { DEFAULT_TRIGGERS, type ScheduleForm } from '#lib/forms.ts';
import { findOption, optionName } from '#lib/options.ts';
import type { Actions, PageServerLoad } from './$types';
import { keptRows, lockable, lockActions, lockToday, unseenHabits } from '#lib/server/withhold.ts';
import { shownViews } from '#lib/server/shown-views.ts';
import { dropFocus, FOCUS_WHYS, keepFocus, readStretch, type FocusWhy } from '#lib/server/focus-time.ts';
import { logRound } from '#lib/server/focus-log.ts';
import { closeOldLevels, oldLevelsOf } from '#lib/server/old-levels.ts';
import { changeTodo, doneLately, loadTodos } from '#lib/server/todos.ts';
import { dayOrder } from '#lib/engine/day.ts';
import { notifier } from '#lib/server/notify.ts';

/** The signed-in person, as the core's actions and the event log see them. */
const actorOf = (locals: App.Locals, cookies: { get: (k: string) => string | undefined }) => tapActor(locals, cookies.get('tz'));
/** Taking back something already gone is not an error worth showing. */
const quietly = (run: () => unknown) => {
	try {
		run();
	} catch (e) {
		if (!(e instanceof ActionError)) throw e;
	}
};

export const load: PageServerLoad = lockable(({ locals, cookies, url, request, setHeaders }) => {
	const accountId = locals.account!.id;
	const tz = cookies.get('tz');
	// Reminders run on the server, so it needs to know the user's time zone.
	const settings = getSettings(accountId);
	const views = shownViews(locals);
	// Opening the app (home screen icon, bookmark, typed address) goes to the chosen start page.
	// Links inside the app, like the Today tab, are same-origin and stay here.
	if (views.startPage !== 'today' && request.headers.get('sec-fetch-site') === 'none' && !url.search)
		redirect(303, PAGE_PATH[views.startPage]);
	if (tz && settings.timeZone !== tz) saveSettings(accountId, { timeZone: tz });
	const now = userToday(accountId, tz);
	// A past day is Today with a date (?day=): the same view, filters and logging, counting for that day.
	const asked = url.searchParams.get('day');
	if (asked !== null && (!isRealDate(asked) || asked >= now)) redirect(303, (isRealDate(asked) && aheadHref(asked, now)) || '/');
	const today = asked ?? now;
	const past = today < now;
	// The app opens here, so it may open on this device's copy while the day lasts.
	if (!past && views.startPage === 'today') setHeaders({ [DAY_HEADER]: sayDay(now, settings.dayStart ?? '00:00') });
	const yesterday = addDays(now, -1);
	const day = loadToday(accountId, today, now);
	const canBackfill = logWindow(yesterday, now, settings.pastDays) === 'ok';
	// Logged on a day with no log yet (an extra, a past day): every habit that can be, and the past day's rows.
	const extra = extraWays([...day.resting, ...day.paused, ...day.tracking, ...day.build.filter((b) => b.multiVariant)].map((b) => b.habitId), today);
	const loaded = lockToday(locals, day, new Set(extra.plain));
	return {
		/** The day shown: today, or a past day. */
		today,
		/** The user's real today. */
		now,
		past,
		/** Whether the day shown can still be changed: a past day too far back (or with past days off in Settings) is only looked at. */
		window: past ? windowFor(accountId, today, now) : ('ok' as const),
		pastDays: settings.pastDays,
		...loaded,
		/** Number tiles picked on habit Stats tabs to show on Today: today's numbers, so not on a past day. */
		headlines: past ? {} : headlineTexts(accountId, tz, locals.privacy?.locked),
		/** Past days can be logged (Settings). */
		canBackfill,
		// Build habits due yesterday that were never logged, for the nudge. Checked after
		// loadToday, which settles yesterday first.
		unlogged: !past && canBackfill && settings.nudgeYesterday ? unloggedOn(accountId, yesterday, unseenHabits(locals)) : [],
		// The Log screen sends you back here after Finish, so the reward can show.
		finished: url.searchParams.get('finished'),
		prep: past ? [] : loadPrep(accountId, today),
		/** To-dos: open ones and those ticked today. None on a past day (History says what was done), nor while they are switched off. */
		todos: past || isHidden(views, 'todos') ? null : loadTodos(accountId, now),
		todosDone: past || isHidden(views, 'todos') ? [] : doneLately(accountId, now),
		/** This account gets reminders somewhere, so a to-do with a time says it will remind. */
		reminds: !past && notifier().targets(accountId) > 0,
		// Asked the first time it matters: after midnight, before most days start, with something to log.
		firstRun: !past && showFirstRun(),
		/** Old logs an update corrected from Target to Minimum, until they were looked at. */
		oldLevels: past ? [] : oldLevelsOf(accountId, locals.privacy?.locked ?? new Set()),
		askDay: !past && settings.dayStart === undefined && timeIn(tz || settings.timeZone) < LATE && listHabits(accountId).length > 0,
		packs: getPacks(accountId),
		habitCount: listHabits(accountId).length,
		/** The days block, round the day shown. */
		block: daysData(accountId, now, views.today.days, today, unseenHabits(locals)),
		/** What a quick link just did. */
		flash: takeFlash(cookies),
		/** A view an assistant made names an identity by its id: Today filters and says it by its sentence. */
		views: identityNames(views, listIdentities(accountId)),
		ranges: settings.ranges,
		/** When the user's day starts: by time, 01:00 comes after 23:00 when the day starts at 04:00. */
		dayStart: settings.dayStart ?? '00:00',
		areas: listAreas(accountId),
		/** J3: the day note, when it is on (Settings) and the Journal feature is too. */
		dayNote: settings.dayNote && !isHidden(views, 'journal') ? getDayNote(accountId, today) : null,
		/** The day note is off while the Journal is on: Today offers to turn it on. */
		dayNoteOff: !settings.dayNote && !isHidden(views, 'journal'),
		/** Each break habit's slips and resisted cravings on the day shown, to change or remove from its ⋯. */
		breakDays: breakDays(today, loaded.breaking.map((b) => b.habitId)),
		/** Variants to pick from when a habit is logged on a day it has no log, by habit (only those with several). */
		variants: extra.variants,
		/** Habits with nothing to fill in: Done logs them on such a day without opening a log. */
		plain: extra.plain,
		/** On a past day, the logs that hold something already, missed or not: they keep their Variant, so no other is offered. */
		logged: past ? loaded.build.filter((b) => b.multiVariant && b.occurrence && hasLog(b.occurrence.id)).map((b) => b.occurrence!.id) : [],
		/** On a past day, each log's note by its id, to add to or change from its row (the log's ?/note keeps it, its status as it is). */
		notes: past ? notesOf(loaded.build.flatMap((b) => (b.occurrence && !('locked' in b) ? [b.occurrence.id] : []))) : {}
	};
	// A locked private habit keeps its row (withhold.ts lockToday), unless no sign of it is to be seen; nothing else of it is sent.
}, { keep: ({ locals }) => keptRows(locals) });


/** The notes these logs hold, by log; a log with none is left out. */
function notesOf(ids: string[]): Record<string, string> {
	if (!ids.length) return {};
	const rows = db.select({ id: occurrence.id, notes: occurrence.notes }).from(occurrence).where(inArray(occurrence.id, ids)).all();
	return Object.fromEntries(rows.flatMap((r) => (r.notes?.trim() ? [[r.id, r.notes] as const] : [])));
}

export interface DaySlip {
	id: string;
	time: string | null;
	count: number;
	place: string | null;
	/** The feeling's id, and its name now. */
	feeling: string | null;
	feelingName: string | null;
	withWhom: string | null;
	notes: string | null;
}

/** Break habits on a day: each slip and resisted craving then, and everyone slips were ever with, for the With box's list. */
function breakDays(date: string, ids: string[]) {
	const out: Record<string, { slips: DaySlip[]; cravings: { id: string; time: string | null }[]; with: string[] }> = {};
	if (!ids.length) return out;
	for (const id of ids) out[id] = { slips: [], cravings: [], with: [] };
	const feelings = new Map(db.select({ id: habit.id, triggers: habit.triggers }).from(habit).where(inArray(habit.id, ids)).all().map((h) => [h.id, h.triggers ?? DEFAULT_TRIGGERS]));
	for (const s of db.select().from(slip).where(inArray(slip.habitId, ids)).orderBy(asc(slip.createdAt)).all()) {
		const at = out[s.habitId];
		if (s.withWhom && !at.with.includes(s.withWhom)) at.with.push(s.withWhom);
		if (s.date === date)
			at.slips.push({ id: s.id, time: s.time, count: s.count, place: s.place, feeling: s.feeling, feelingName: optionName(feelings.get(s.habitId), s.feeling), withWhom: s.withWhom, notes: s.notes });
	}
	for (const c of db.select({ id: craving.id, habitId: craving.habitId, time: craving.time }).from(craving).where(and(inArray(craving.habitId, ids), eq(craving.date, date))).all())
		out[c.habitId].cravings.push({ id: c.id, time: c.time });
	const byTime = (a: { time: string | null }, b: { time: string | null }) => (a.time ?? '').localeCompare(b.time ?? '');
	for (const id of ids) {
		out[id].slips.sort(byTime);
		out[id].cravings.sort(byTime);
	}
	return out;
}

/**
 * For habits logged on a day they have no log: their Variants when there are several, each with whether it has Tasks to
 * fill in (Log opens it) or not (Done logs it), and the habits with nothing to fill in in any.
 */
function extraWays(ids: string[], date: string) {
	const variants: Record<string, { id: string; name: string; slotted: boolean }[]> = {};
	const plain: string[] = [];
	if (!ids.length) return { variants, plain };
	const rows = db.select({ id: variant.id, name: variant.name, habitId: variant.habitId }).from(variant).where(and(inArray(variant.habitId, ids), eq(variant.archived, false))).orderBy(asc(variant.sortOrder)).all();
	const slotted = new Set(rows.length ? db.select({ v: slot.variantId }).from(slot).where(inArray(slot.variantId, rows.map((r) => r.id))).all().map((x) => x.v) : []);
	// A habit in phases offers the Variants of the phase that day ran in, not the other phases' ones.
	const plans = new Map(
		db
			.select({ id: habit.id, schedule: habit.schedule, earlier: habit.earlierSchedules })
			.from(habit)
			.where(inArray(habit.id, ids))
			.all()
			.map((h) => {
				const s = h.schedule ? scheduleOn(h.schedule as Schedule, h.earlier, date) : null;
				return [h.id, s && s.kind === 'phases' ? new Set(variantsIn(planOn(s, date))) : null] as const;
			})
	);
	for (const id of new Set(ids)) {
		const phase = plans.get(id);
		const vs = rows.filter((r) => r.habitId === id && (!phase?.size || phase.has(r.id)));
		if (vs.length > 1) variants[id] = vs.map((v) => ({ id: v.id, name: v.name, slotted: slotted.has(v.id) }));
		if (vs.length && !vs.some((v) => slotted.has(v.id))) plain.push(id);
	}
	return { variants, plain };
}

/** A slip as Undo puts it back. */
const slipCopy = (s: typeof slip.$inferSelect) => ({ habitId: s.habitId, date: s.date, count: s.count, time: s.time, place: s.place, feeling: s.feeling, withWhom: s.withWhom, notes: s.notes });

/**
 * A log made only to log a day off (an extra) and opened again with nothing in it goes: the habit isn't due today after
 * all. Nothing in it is what Today means by it too (emptyExtra): a routine's day with habits done inside it stays.
 */
function dropEmptyExtra(occId: string) {
	const o = db.select().from(occurrence).where(eq(occurrence.id, occId)).get();
	if (!o || !emptyExtra(o)) return;
	db.delete(occurrence).where(eq(occurrence.id, o.id)).run();
}

/** Before this, "today" may still be yesterday for someone. */
const LATE = '05:00';

const field = (f: FormData, k: string) => String(f.get(k) ?? '');
/** The focus timer's parts of `minutes` ({ optionId: minutes }), each the same way round and together no more than them. */
/** A stretch of focus time as a form sends it (focus-time.ts readStretch). */
const stretchOf = (f: FormData) => readStretch({ id: field(f, 'id'), end: field(f, 'end'), minutes: field(f, 'minutes'), why: field(f, 'why') });

function readSplit(raw: string, minutes: number): Parts | undefined {
	if (!raw) return undefined;
	try {
		const v = JSON.parse(raw) as unknown;
		if (!v || typeof v !== 'object' || Array.isArray(v)) return undefined;
		const p = Object.entries(v as Record<string, unknown>);
		if (p.length > 50 || !p.every(([k, n]) => k.length <= 64 && typeof n === 'number' && Number.isFinite(n) && Math.sign(n) === Math.sign(minutes))) return undefined;
		const sum = p.reduce((a, [, n]) => a + Math.abs(n as number), 0);
		return sum <= Math.abs(minutes) + 0.01 ? (Object.fromEntries(p) as Parts) : undefined;
	} catch {
		return undefined;
	}
}
const levelOf = (f: FormData): Level | null => {
	const v = field(f, 'level');
	return v === 'minimum' || v === 'stretch' || v === 'target' ? v : null;
};
const clip = (v: string, n = 120) => v.trim().slice(0, n) || null;

/** Still open to log: due, or a past day's miss. */
const open = (status: string | undefined) => status === 'due' || status === 'missed';

/**
 * What a Done from Today ended as. A log that falls short of the habit's rule stays open, and
 * the toast says why instead of celebrating. A routine left open says which habits inside it
 * are still to do, and why (`left`).
 */
function ended(actor: Actor, o: { occ: { id: string; habitId: string; date: string }; habit: { id: string; name: string; minimumCounts: boolean } }, clear: boolean, undo?: string, time?: string) {
	const status = db.select({ status: occurrence.status }).from(occurrence).where(eq(occurrence.id, o.occ.id)).get()?.status;
	const left = open(status) ? leftOpen(actor, o.occ) : [];
	// One of its times logged, another still open: it says which, and what comes next.
	const day = open(status) ? db.select().from(occurrence).where(eq(occurrence.id, o.occ.id)).get() : undefined;
	const times = day ? timesIn(momentsOn(actor.accountId, day)) : [];
	// One left open only by a habit that isn't to be seen says nothing of it.
	const short = open(status) && !left.length && !times.length && !(actor.quiet && isRoutine(o.occ.habitId, o.occ.date)) ? (o.habit.minimumCounts ? 'minimum' : 'target') : undefined;
	// A routine whose habits all wait (for their time, for values): nothing was marked, so there is nothing to undo.
	const nothing = !!left.length && !!undo && unchanged(undo);
	return { finished: status === 'done' ? o.habit.id : null, did: { occurrence: o.occ.id, habit: o.habit.name, clear, short, undo: nothing ? undefined : undo, left, nothing, ...(times.length ? { times, time } : {}) } };
}

/** A routine's Undo whose day is as it was before: its Done marked nothing. */
function unchanged(undo: string): boolean {
	try {
		const u = JSON.parse(undo) as { before?: unknown; after?: unknown };
		return JSON.stringify(u.before) === JSON.stringify(u.after);
	} catch {
		return false;
	}
}

/**
 * Run a change to a day's log. Today's runs as it is; a past day's (Today with a date) is checked against the past-day
 * window and the habit's start first, and today's plan and the misses are worked out again after, as for any past log.
 */
function onDay<T>(actor: Actor, occ: { habitId: string; date: string }, run: () => T): T {
	const today = userToday(actor.accountId, actor.tz);
	if (occ.date >= today) return run();
	const schedule = db.select({ schedule: habit.schedule }).from(habit).where(eq(habit.id, occ.habitId)).get()?.schedule as ScheduleForm | null;
	// A group's day comes from the habits inside it: the day is checked, then the group counted again.
	if (schedule && isGroup(schedule as Schedule)) {
		const w = windowFor(actor.accountId, occ.date, today);
		if (w !== 'ok') throw new ActionError('forbidden', w === 'off' ? 'Logging past days is off in Settings.' : 'This day is too far back to log. You can change how far back in Settings.');
		const out = run();
		recount(actor.accountId, occ.habitId, schedule, occ.date, today);
		return out;
	}
	return change(actor, buildDay(actor, occ.habitId, occ.date), run);
}

/**
 * A tap that logs or skips a day: onDay, with a copy of the day kept from before it, so its Undo puts back exactly what
 * was there (minutes logged earlier, a miss, nothing). A routine's Undo keeps its own copy (withRoutineUndo).
 */
function tapped<T>(actor: Actor, o: { occ: { habitId: string; date: string }; habit: { name: string } }, run: () => T): { result: T; copy: string | null } {
	if (isRoutine(o.occ.habitId, o.occ.date)) return { result: onDay(actor, o.occ, run), copy: null };
	const { result, undo } = withDayCopies(actor, [{ habitId: o.occ.habitId, date: o.occ.date }], o.habit.name, () => onDay(actor, o.occ, run));
	return { result, copy: undo };
}

/** A refusal (a day too far back, a habit not started yet) answers as the form's error. */
function answer<T>(run: () => T) {
	try {
		return run();
	} catch (e) {
		if (e instanceof ActionError) return refusal(e);
		throw e;
	}
}

export const actions: Actions = lockActions({
	/** The first-run greeting, put away. */
	firstRunDone: async () => {
		finishFirstRun();
	},
	/** The list of old logs an update corrected was looked at; `back` puts them as they were. */
	oldLevels: async ({ request, locals }) => {
		closeOldLevels(locals.account!.id, field(await request.formData(), 'back') === '1');
	},
	/** Mark a habit with nothing to log as done, straight from Today. */
	done: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = routineActor(locals, cookies.get('tz'));
		return answer(() => {
			if (saidSince(actor, o.occ, 'done')) return;
			const { undo } = tapped(actor, o, () => withRoutineUndo(o.occ, () => doneOcc(actor, o.occ, 'mark', levelOf(f)))).result;
			return ended(actor, o, false, undo);
		});
	},
	/** One tap: done at a level, logging that level's Slot targets. `at`: one time of a habit done several times a day ("20:00", any, all). */
	quick: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		// What was logged before the tap stays, so Undo must not clear it.
		const started = hasLog(o.occ.id);
		const time = doneTime.safeParse(field(f, 'at')).data;
		const at = time === 'any' ? null : time;
		return answer(() => {
			if (at !== undefined && at !== 'all' ? momentSince(actor, o.occ, at) : saidSince(actor, o.occ, 'done')) return;
			if (tapped(actor, o, () => doneOcc(actor, o.occ, 'targets', levelOf(f), at)).result === 'needsInput') redirect(303, `/log/${o.occ.id}?quick${time && time !== 'all' ? `&at=${time}` : ''}`);
			return ended(actor, o, !started, undefined, time);
		});
	},
	/**
	 * +1 toward a habit's one target ("3 of 6 glasses"), or by=-1 to take a tap back. Reaching the target finishes it. Each
	 * tap keeps a copy of the day (`copy`); its Undo sends it, and the day is put back as it was before that tap. Changed
	 * since, only the tap's step comes off.
	 */
	plus: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const by = field(f, 'by') === '-1' ? -1 : 1;
		const actor = actorOf(locals, cookies);
		return answer(() => {
			// Sent again by the outbox when no answer came: the same tap counts once.
			const copy = field(f, 'copy');
			if (by < 0 && copy && takeBack(actor, { habitId: o.habit.id, date: o.occ.date }, copy)) return { back: { occurrence: o.occ.id, habit: o.habit.name } };
			const r = once(locals.account!.id, field(f, 'op'), () => {
				const t = tapped(actor, o, () => plusOcc(actor, o.occ, by));
				return t.result && { ...t.result, copy: t.copy };
			});
			if (!r) return fail(400, { error: `${o.habit.name} has no single number to count.` });
			return {
				plus: { occurrence: o.occ.id, habit: o.habit.name, by, ...r },
				...(r.done && by > 0 && o.occ.status !== 'done' ? { finished: o.habit.id } : {})
			};
		});
	},
	/**
	 * A habit's one number, put at a total: a past day filled in with − and + (or typed) and sent once, instead of a tap
	 * for each. One that waited is refused when something else was said of that day since. Its Undo sends the day's `copy`
	 * instead, and the day is put back as it was, unless it changed since.
	 */
	amount: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		const back = field(f, 'copy');
		if (back) return answer(() => (takeBack(actor, { habitId: o.habit.id, date: o.occ.date }, back) ? { back: { occurrence: o.occ.id, habit: o.habit.name } } : fail(400, { error: 'Not undone: that day changed since.' })));
		const to = field(f, 'value').trim() === '' ? NaN : Number(field(f, 'value'));
		if (!Number.isFinite(to) || to < 0) return fail(400, { error: 'A number of 0 or more.' });
		return answer(() => {
			if (countedSince(actor, o.occ, to)) return;
			const { result, copy } = tapped(actor, o, () => countOcc(actor, o.occ, { to }));
			if (!result) return fail(400, { error: `${o.habit.name} has no single number to count.` });
			return { plus: { occurrence: o.occ.id, habit: o.habit.name, ...result, copy } };
		});
	},
	/**
	 * The focus timer's minutes (a round that ended, Stop and log, a switch to another habit), added to the log's time
	 * field; a negative number takes them off again (Undo). Reaching the field's target finishes the log. Posted from any
	 * page, so the round logs wherever it ends: once, and on the day it began (focus-log.ts).
	 */
	focus: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const minutes = Number(field(f, 'minutes'));
		const op = field(f, 'op');
		// 0: a round thrown away, so another device that logged it meanwhile takes it back.
		if (!Number.isFinite(minutes) || (minutes === 0 && !op) || Math.abs(minutes) > 24 * 60) return fail(400, { error: 'Minutes: a number other than 0, at most a day.' });
		// Each part's share of them, by option id (lib/parts.ts); one that can't be read leaves them all not split.
		const split = readSplit(field(f, 'split'), minutes);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			const why = field(f, 'why') as FocusWhy;
			const round = { op, minutes, split, from: Number(field(f, 'from')) || undefined, why: FOCUS_WHYS.includes(why) ? why : undefined, guess: field(f, 'guess') === '1', undo: field(f, 'undo') || undefined };
			const r = logRound(actor, o, round, (to, n, parts) => (n > 0 ? tapped(actor, to, () => focusOcc(actor, to.occ, n, parts)).result : onDay(actor, to.occ, () => focusOcc(actor, to.occ, n, parts))));
			if (!r) return fail(400, { error: `${o.habit.name} has no time field to add minutes to.` });
			if (!r.added) return { kept: r.kept ?? null, again: r.again };
			// The log's version now, so a log page open on it grows its next save from this one (logrev.ts).
			return { focus: { ...r.on!, minutes: r.minutes, ...r.added, again: r.again, rev: revOf(contentOf(ownedOccurrence(locals.account!.id, r.on!.occurrence)?.occ ?? o.occ)) } };
		});
	},
	/**
	 * Focus time: a stretch of the timer that went to no habit, kept for History under the day it ended (never Today).
	 * Its id is the round's, so the outbox sending it twice keeps one. Also an Undo of deleting one, under its own id.
	 */
	focusKeep: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const s = stretchOf(f);
		if (typeof s === 'string') return fail(400, { error: s });
		const k = keepFocus(locals.account!.id, s, cookies.get('tz'));
		if (!k) return fail(409, { error: 'That focus time can’t be kept.' });
		return { kept: k.line };
	},
	/** Delete a stretch of focus time (History's ⋯, the band's Undo of keeping it). Gone already is no error. */
	focusDrop: async ({ request, locals }) => {
		const f = await request.formData();
		return { dropped: dropFocus(locals.account!.id, field(f, 'id')) };
	},
	/**
	 * To-dos: one change (src/lib/todos.ts Change), its Undo too. `on` is the day it was made: one made offline
	 * yesterday was done yesterday, up to a month back.
	 */
	todo: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const today = userToday(locals.account!.id, cookies.get('tz'));
		const on = field(f, 'on');
		let change: unknown;
		try {
			change = JSON.parse(field(f, 'change'));
		} catch {
			return fail(400, { error: 'That change can’t be read.' });
		}
		const { timeZone, dayStart = '00:00' } = getSettings(locals.account!.id);
		const now = dayOrder(timeIn(cookies.get('tz') || timeZone), dayStart);
		const r = changeTodo(locals.account!.id, change, isRealDate(on) && on < today && on >= addDays(today, -31) ? on : today, Date.now(), (time) => dayOrder(time, dayStart) <= now);
		return 'error' in r ? fail(r.gone ? 404 : 400, { error: r.error }) : undefined;
	},
	/**
	 * Give a stretch of focus time to a habit, whole: it leaves focus time and its minutes go to the log's time field, as
	 * the timer's would (the focus action). Both or neither.
	 */
	focusGive: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const o = ownedOccurrence(accountId, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		return answer(() =>
			once(accountId, field(f, 'op'), () =>
				db.transaction(() => {
					const line = dropFocus(accountId, field(f, 'line'));
					if (!line) throw new ActionError('not_found', 'That focus time is gone: given or deleted already.');
					const r = onDay(actor, o.occ, () => focusOcc(actor, o.occ, line.minutes));
					if (!r) throw new ActionError('invalid', `${o.habit.name} has no time field to add minutes to.`);
					return { gave: { line, occurrence: o.occ.id, habitId: o.habit.id, habit: o.habit.name, minutes: line.minutes, ...r, rev: revOf(contentOf(o.occ)) } };
				})
			)
		);
	},
	/** Give's Undo: the stretch is focus time again, under its own id, and its minutes come off the habit's log. */
	focusUngive: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const o = ownedOccurrence(accountId, field(f, 'occurrence'));
		if (!o) error(404);
		const s = stretchOf(f);
		if (typeof s === 'string') return fail(400, { error: s });
		const actor = actorOf(locals, cookies);
		return answer(() =>
			// Kept under an id of its own when it came without one, so the day's total knows of it (focus-log.ts focusTotal).
			once(accountId, field(f, 'op') || randomUUID(), () =>
				db.transaction(() => {
					const k = keepFocus(accountId, s, actor.tz);
					if (!k) throw new ActionError('conflict', 'That focus time can’t be put back.');
					// Back already (sent twice): its minutes came off then.
					const r = k.fresh ? onDay(actor, o.occ, () => focusOcc(actor, o.occ, -s.minutes)) : null;
					return { ungave: { line: k.line, occurrence: o.occ.id, habitId: o.habit.id, habit: o.habit.name, minutes: k.fresh ? -s.minutes : 0, ...r, rev: revOf(contentOf(o.occ)) } };
				})
			)
		);
	},
	/**
	 * The focus timer's "Split the time by": the log's Choice of one option picks several from now on, and the timer
	 * shows its options as parts (progress.ts letSeveral).
	 */
	parts: async ({ request, locals }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const timed = letSeveral(o.occ, locals.account!.id, field(f, 'metric'));
		if (!timed) return fail(400, { error: `${o.habit.name} has no field to split its time by.` });
		return { parts: { occurrence: o.occ.id, ...timed } };
	},
	/** Tick or untick a prep step for tomorrow's Occurrence. */
	prep: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		const item = field(f, 'item');
		if (!h || !h.prep?.includes(item)) error(404);
		tickPrep(actorOf(locals, cookies), h, item, field(f, 'done') === 'true', userToday(locals.account!.id, cookies.get('tz')));
	},
	/**
	 * Accept a progression suggestion, on Today or the habit's page: raise Target and Stretch in every Slot, or only in
	 * the ones sent (`slot`, a raise for one Task). It answers with what was raised ("Bench press: Reps 8→9"), how many
	 * Tasks stay as they are (`left`) and the Undo that puts the targets and the count back (/api/undo).
	 */
	raise: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const h = ownedHabit(accountId, field(f, 'habit'));
		if (!h) error(404);
		const only = f.getAll('slot').map(String);
		return answer(() => {
			const { result, undo } = withSnapshot(accountId, h.id, () => raiseSome(actorOf(locals, cookies), h, userToday(accountId, cookies.get('tz')), only.length ? only : null));
			return { raised: { habit: h.id, name: h.name, lines: fewLines(result.lines), left: result.left }, undo };
		});
	},
	/** Not yet: the targets stay, and the count starts again from today. It answers with the Undo that brings the suggestion back. */
	notYet: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const h = ownedHabit(accountId, field(f, 'habit'));
		if (!h) error(404);
		const { undo } = withSnapshot(accountId, h.id, () => notYet(actorOf(locals, cookies), h.id, userToday(accountId, cookies.get('tz'))));
		return { kept: { habit: h.id, name: h.name, after: h.progression?.after ?? null }, undo };
	},
	/** Same as last time: copy the last log and finish. */
	same: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		// Same as last keeps what was already logged, so Undo must not clear it.
		const started = hasLog(o.occ.id);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			if (saidSince(actor, o.occ, 'done')) return;
			if (open(o.occ.status) && tapped(actor, o, () => doneOcc(actor, o.occ, 'same', null)).result === 'needsInput') redirect(303, `/log/${o.occ.id}?quick`);
			return ended(actor, o, !started);
		});
	},
	skip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = routineActor(locals, cookies.get('tz'));
		return answer(() => {
			if (saidSince(actor, o.occ, 'skipped')) return;
			const { undo } = tapped(actor, o, () => withRoutineUndo(o.occ, () => skipOcc(actor, o.occ))).result;
			return { did: { occurrence: o.occ.id, habit: o.habit.name, clear: false, skipped: true, undo } };
		});
	},
	/**
	 * The day's last change taken back: put back as it was before it, from the copy that change kept (takeBack). With no
	 * copy (changed since, or logged another way), the day is open again with what it holds, less what one tap wrote into
	 * it. A past day done that way is cleared: its log is judged as soon as it changes, so one reopened with its values
	 * would only be judged done again. A skip only comes off.
	 */
	undo: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		const undo = field(f, 'undo');
		return answer(() => {
			if (undo) return onDay(actor, o.occ, () => undoRoutine(actor, o.occ, undo)) ? undefined : fail(400, { error: 'Could not undo.' });
			// A copy of the day as it was, which `restore` puts back: the Undo of this Undo.
			const before = snapshot(o.habit.id, o.occ.date);
			const routine = isRoutine(o.occ.habitId, o.occ.date);
			if (!routine && takeBack(actor, { habitId: o.habit.id, date: o.occ.date })) dropEmptyExtra(o.occ.id);
			else if (o.occ.date < userToday(actor.accountId, actor.tz)) logUndo(actor, { habit: o.habit.id, date: o.occ.date, clear: routine || o.occ.status !== 'skipped' });
			else {
				// Only what one tap wrote, with nothing logged since, is cleared: the event log knows.
				reopenOcc(actor, o.occ, undoClears(actor, o.occ) && (!f.has('clear') || field(f, 'clear') === '1'));
				dropEmptyExtra(o.occ.id);
			}
			return { undone: { copy: keepDay(actor, before) } };
		});
	},
	/**
	 * Take a finished log away, values too, from its row's ⋯ (a past day's Undo does the same). It keeps a copy
	 * of the day as it was, which `restore` puts back by its id (the band's Undo).
	 */
	clear: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			const before = snapshot(o.habit.id, o.occ.date);
			if (o.occ.date < userToday(actor.accountId, actor.tz)) logUndo(actor, { habit: o.habit.id, date: o.occ.date, clear: true });
			else reopenOcc(actor, o.occ, true);
			return { cleared: { occurrence: o.occ.id, habit: o.habit.name, copy: keepDay(actor, before) } };
		});
	},
	/** Undo of Clear the log: the day as the copy has it, only while the day is still as the clear left it. */
	restore: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const actor = actorOf(locals, cookies);
		const kept = keptDay(actor, field(f, 'copy'));
		const h = kept && ownedHabit(locals.account!.id, kept.before.habitId);
		if (!h) return fail(400, { error: 'Could not put the log back.' });
		// What was logged since the clear stays: an Undo from the band can be pressed much later, on another page.
		if (kept.changed) return fail(400, { error: 'Not put back: the log changed since it was cleared.' });
		const { date } = kept.before;
		return answer(() => {
			if (!onDay(actor, { habitId: h.id, date }, () => restore(actor.accountId, kept.before))) return fail(400, { error: 'Could not put the log back: its Tasks or Variants changed since.' });
			emit(actor, 'occurrence.restored', { habitId: h.id, date });
		});
	},
	/**
	 * A habit's log on a day, made when there is none: a tracker's, or one on a day it wasn't due or was paused. Nothing is
	 * counted again here: an empty log on a past day would be settled away before it opens. Saving the log counts it.
	 * Left empty, it is no day of the habit: today keeps the habit under Not due today (see emptyExtra), and the day it
	 * ends takes it away.
	 */
	open: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const actor = actorOf(locals, cookies);
		const chosen = field(f, 'variant') || null;
		return answer(() => {
			const day = buildDay(actor, field(f, 'habit'), field(f, 'date') || null);
			if (field(f, 'done') === '1' && saidSince(actor, { habitId: day.habit.id, date: day.date }, 'done')) return;
			let occ = occurrenceFor(actor, day, { extra: true, variant: chosen });
			// A past day's log with nothing in it yet can be logged as another Variant (a missed day done another way).
			if (chosen && day.past && occ.variantId !== chosen) occ = occurrenceOn(actor.accountId, day.habit, day.date, chosen) ?? occ;
			// Nothing to fill in: Done logs it here, with Undo, as a due habit's Done does.
			if (field(f, 'done') === '1') {
				const o = ownedOccurrence(actor.accountId, occ.id);
				if (!o) error(404);
				const { undo } = onDay(actor, o.occ, () => withRoutineUndo(o.occ, () => doneOcc(actor, o.occ, 'mark', null)));
				return ended(actor, o, false, undo);
			}
			// The full log: made by hand, it has no reason to be short (a quick log is for links and shortcuts).
			redirect(303, `/log/${occ.id}`);
		});
	},
	/** Start a habit from a past day, for one that was set up later than it really began. */
	startFrom: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const h = ownedHabit(accountId, field(f, 'habit'));
		const date = field(f, 'date');
		if (!h || !isRealDate(date)) error(404);
		const today = userToday(accountId, cookies.get('tz'));
		if (date >= today) return fail(400, { habit: h.id, error: 'Pick a day before today.' });
		if (h.direction === 'build' && windowFor(accountId, date, today) !== 'ok')
			return fail(400, { habit: h.id, error: 'This day is too far back to log. You can change how far back in Settings.' });
		startFrom(h, date);
		return { startedFrom: h.name };
	},
	/** A habit from the sentence it was said in. */
	start: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		let said: unknown;
		try {
			said = JSON.parse(field(f, 'said'));
		} catch {
			return fail(400, { error: 'Say what you want to track.' });
		}
		const r = startHabit(locals.account!.id, said, userToday(locals.account!.id, cookies.get('tz')));
		return 'error' in r ? fail(400, { error: r.error }) : { started: r };
	},
	/** Its Undo, by the note the start kept; a page from before names only the habit and its Task. */
	unstart: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const accountId = locals.account!.id;
		const today = userToday(accountId, cookies.get('tz'));
		const ok = field(f, 'undo') ? unstart(accountId, field(f, 'undo'), today) : unstartNamed(accountId, field(f, 'habit'), field(f, 'task') || null, today);
		return ok ? undefined : fail(404, { error: 'It is already gone.' });
	},
	/** Start a rotation's next Variant today, ahead of its rest days. */
	early: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h) error(404);
		try {
			const occ = startEarly(actorOf(locals, cookies), h.id, field(f, 'variant'), userToday(locals.account!.id, cookies.get('tz')));
			return { early: { occurrence: occ.id, habit: h.name } };
		} catch (e) {
			if (e instanceof ActionError) error(404);
			throw e;
		}
	},
	/** Not today: take back a Start early that holds no log, so the rotation's turn stays where it was. */
	unearly: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		if (o.occ.date !== userToday(actor.accountId, actor.tz) || !startedEarlyOn(actor.accountId, o.habit.id, o.occ.date))
			return fail(400, { error: `${o.habit.name} wasn't started early today.` });
		return answer(() =>
			unstartEarly(actor, o.occ)
				? { notToday: { habit: o.habit.id, variant: o.occ.variantId ?? '', name: o.habit.name } }
				: fail(400, { error: `${o.habit.name} has a log today now, so it stays.` })
		);
	},
	slip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h || h.direction !== 'break') error(404);
		// A slip of a hidden private habit asks for the passcode first (its one-press Resisted doesn't).
		if (locals.privacy?.locked.has(h.id)) return fail(403, { habit: h.id, error: 'This habit is private: show your private habits first, then log the slip again.' });
		const today = userToday(locals.account!.id, cookies.get('tz'));
		const date = field(f, 'date') || today;
		const count = Number(field(f, 'count') || 1);
		const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
		if (!real || date > today || date < h.startDate)
			return fail(400, { habit: h.id, error: `Pick a date between ${h.startDate} and today.` });
		if (!Number.isInteger(count) || count < 1 || count > 1000)
			return fail(400, { habit: h.id, error: 'Count must be a whole number from 1 to 1000.' });
		const clockTime = field(f, 'time');
		const actor = actorOf(locals, cookies);
		// Changing a slip logs it as it is now and takes the old one away; Undo puts that one back (reslip).
		const old = field(f, 'replaces') ? db.select().from(slip).where(and(eq(slip.id, field(f, 'replaces')), eq(slip.habitId, h.id))).get() : undefined;
		let id: string;
		try {
			({ slipId: id } = addSlip(
				actor,
				{
					habit: h.id,
					date,
					count,
					notes: field(f, 'notes') || null,
					time: /^\d{2}:\d{2}$/.test(clockTime) ? clockTime : null,
					place: clip(field(f, 'place')),
					feeling: clip(field(f, 'feeling'), 40),
					withWhom: clip(field(f, 'withWhom'))
				},
				{ stampNow: false }
			));
		} catch (e) {
			// A feeling taken off the habit meanwhile, say: the form says why, beside the slip.
			if (e instanceof ActionError) return fail(400, { habit: h.id, error: e.message });
			throw e;
		}
		if (old) quietly(() => removeSlip(actor, old.id));
		return { slipped: { id, habit: h.name }, ...(old ? { replaced: slipCopy(old) } : {}) };
	},
	/** Take a slip back. It answers with the slip, so Undo can put it back (reslip). */
	unslip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		try {
			return { unslipped: slipCopy(removeSlip(actorOf(locals, cookies), field(f, 'id'))) };
		} catch (e) {
			if (!(e instanceof ActionError)) throw e;
		}
	},
	/** Undo of a slip removed or changed: the slip as it was, again; `drop` is the one a change put in its place. */
	reslip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		let s: Record<string, unknown>;
		try {
			s = JSON.parse(field(f, 'slip'));
		} catch {
			return fail(400, { error: 'Could not put the slip back.' });
		}
		const h = typeof s?.habitId === 'string' ? ownedHabit(locals.account!.id, s.habitId) : null;
		if (!h || h.direction !== 'break') return fail(400, { error: 'Could not put the slip back: its habit is gone.' });
		const actor = actorOf(locals, cookies);
		const str = (v: unknown) => (typeof v === 'string' && v ? v : null);
		const feeling = str(s.feeling);
		return answer(() => {
			const { slipId } = addSlip(
				actor,
				{
					habit: h.id,
					date: str(s.date),
					count: typeof s.count === 'number' ? s.count : 1,
					time: str(s.time),
					place: str(s.place),
					withWhom: str(s.withWhom),
					notes: str(s.notes),
					// A feeling taken off the habit since can't come back with it.
					feeling: feeling && findOption(h.triggers ?? DEFAULT_TRIGGERS, feeling) ? feeling : null
				},
				{ stampNow: false }
			);
			if (field(f, 'drop')) quietly(() => removeSlip(actor, field(f, 'drop')));
			return { slipped: { id: slipId, habit: h.name } };
		});
	},
	uncraving: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		quietly(() => removeCraving(actorOf(locals, cookies), field(f, 'id')));
	},
	/**
	 * A craving resisted, usually by doing the if-then replacement: now, or on a past day (`date`), without a time. A
	 * `time` says when (Resisted earlier…).
	 */
	craving: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h || h.direction !== 'break') error(404);
		const today = userToday(locals.account!.id, cookies.get('tz'));
		const date = field(f, 'date') || null;
		const clock = field(f, 'time');
		const time = /^([01]\d|2[0-3]):[0-5]\d$/.test(clock) ? clock : !date || date === today ? timeIn(cookies.get('tz')) : null;
		const actor = actorOf(locals, cookies);
		return answer(() =>
			// Sent again by the outbox when no answer came: the same tap counts once.
			once(locals.account!.id, field(f, 'op'), () => ({ resisted: h.id, cravingId: resistCraving(actor, { habit: h.id, date, time }).cravingId }))
		);
	}
});
