import { error, fail, redirect } from '@sveltejs/kit';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { entry, habit, occurrence } from '#lib/server/db/schema.ts';
import { loadPrep, loadToday, recount, timeIn, userToday } from '#lib/server/today.ts';
import { addDays } from '#lib/engine/dates.ts';
import { getPacks, getSettings, getViews, saveSettings } from '#lib/server/settings.ts';
import { startHabit, unstart } from '#lib/server/start.ts';
import { takeFlash } from '#lib/server/flash.ts';
import { listHabits } from '#lib/server/repo/habits.ts';
import { PAGE_PATH, isHidden } from '#lib/views.ts';
import { getDayNote } from '#lib/server/journal.ts';
import { finishFirstRun, showFirstRun } from '#lib/server/onboarding.ts';
import { daysData } from '#lib/server/days.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import type { Level } from '#lib/engine/streak.ts';
import { ownedHabit, ownedOccurrence } from '#lib/server/owned.ts';
import { once } from '#lib/server/ops.ts';
import { headlineTexts } from '#lib/server/stats.ts';
import { startFrom, unloggedOn, windowFor } from '#lib/server/backfill.ts';
import { isRealDate, logWindow } from '#lib/engine/backfill.ts';
import { ActionError, appActor, type Actor } from '#lib/server/core/actor.ts';
import { undoRoutine, withRoutineUndo } from '#lib/server/routine-day.ts';
import { notYet, raiseTargets, startEarly, tickPrep } from '#lib/server/day-plan.ts';
import { addSlip, doneOcc, leftOpen, logUndo, plusOcc, removeCraving, removeSlip, reopenOcc, resistCraving, skipOcc, undoClears } from '#lib/server/core/log.ts';
import { buildDay, change, occurrenceFor } from '#lib/server/core/day.ts';
import { isGroup, type Schedule } from '#lib/engine/schedule.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import type { Actions, PageServerLoad } from './$types';

/** The signed-in person, as the core's actions and the event log see them. */
const actorOf = (locals: App.Locals, cookies: { get: (k: string) => string | undefined }) => appActor(locals.account!.id, cookies.get('tz'));
/** Taking back something already gone is not an error worth showing. */
const quietly = (run: () => unknown) => {
	try {
		run();
	} catch (e) {
		if (!(e instanceof ActionError)) throw e;
	}
};

export const load: PageServerLoad = ({ locals, cookies, url, request }) => {
	const accountId = locals.account!.id;
	const tz = cookies.get('tz');
	// Reminders run on the server, so it needs to know the user's time zone.
	const settings = getSettings(accountId);
	const views = getViews(accountId);
	// Opening the app (home screen icon, bookmark, typed address) goes to the chosen start page.
	// Links inside the app, like the Today tab, are same-origin and stay here.
	if (views.startPage !== 'today' && request.headers.get('sec-fetch-site') === 'none' && !url.search)
		redirect(303, PAGE_PATH[views.startPage]);
	if (tz && settings.timeZone !== tz) saveSettings(accountId, { timeZone: tz });
	const now = userToday(accountId, tz);
	// A past day is Today with a date (?day=): the same view, filters and logging, counting for that day.
	const asked = url.searchParams.get('day');
	if (asked !== null && (!isRealDate(asked) || asked >= now)) redirect(303, '/');
	const today = asked ?? now;
	const past = today < now;
	const yesterday = addDays(now, -1);
	const loaded = loadToday(accountId, today, now);
	const canBackfill = logWindow(yesterday, now, settings.pastDays) === 'ok';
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
		headlines: past ? {} : headlineTexts(accountId, tz),
		/** Past days can be logged (Settings). */
		canBackfill,
		// Build habits due yesterday that were never logged, for the nudge. Checked after
		// loadToday, which settles yesterday first.
		unlogged: !past && canBackfill && settings.nudgeYesterday ? unloggedOn(accountId, yesterday) : [],
		// The Log screen sends you back here after Finish, so the reward can show.
		finished: url.searchParams.get('finished'),
		prep: past ? [] : loadPrep(accountId, today),
		// Asked the first time it matters: after midnight, before most days start, with something to log.
		firstRun: !past && showFirstRun(),
		askDay: !past && settings.dayStart === undefined && timeIn(tz || settings.timeZone) < LATE && listHabits(accountId).length > 0,
		packs: getPacks(accountId),
		habitCount: listHabits(accountId).length,
		hints: settings.hints ?? [],
		/** The days block, round the day shown. */
		block: daysData(accountId, now, views.today.days, today),
		/** What a quick link just did. */
		flash: takeFlash(cookies),
		views,
		ranges: settings.ranges,
		/** When the user's day starts: by time, 01:00 comes after 23:00 when the day starts at 04:00. */
		dayStart: settings.dayStart ?? '00:00',
		areas: listAreas(accountId),
		/** J3: the day note, when it is on (Settings) and the Journal feature is too. */
		dayNote: settings.dayNote && !isHidden(views, 'journal') ? getDayNote(accountId, today) : null
	};
};

/** Before this, "today" may still be yesterday for someone. */
const LATE = '05:00';

const field = (f: FormData, k: string) => String(f.get(k) ?? '');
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
function ended(actor: Actor, o: { occ: { id: string; habitId: string; date: string }; habit: { id: string; name: string; minimumCounts: boolean } }, clear: boolean, undo?: string) {
	const status = db.select({ status: occurrence.status }).from(occurrence).where(eq(occurrence.id, o.occ.id)).get()?.status;
	const left = open(status) ? leftOpen(actor, o.occ) : [];
	const short = open(status) && !left.length ? (o.habit.minimumCounts ? 'minimum' : 'target') : undefined;
	return { finished: status === 'done' ? o.habit.id : null, did: { occurrence: o.occ.id, habit: o.habit.name, clear, short, undo, left } };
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

/** A refusal (a day too far back, a habit not started yet) answers as the form's error. */
function answer<T>(run: () => T) {
	try {
		return run();
	} catch (e) {
		if (e instanceof ActionError) return fail(400, { error: e.message });
		throw e;
	}
}

export const actions: Actions = {
	/** The first-run greeting, put away. */
	firstRunDone: async () => {
		finishFirstRun();
	},
	/** Mark a habit with nothing to log as done, straight from Today. */
	done: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			const { undo } = onDay(actor, o.occ, () => withRoutineUndo(o.occ, () => doneOcc(actor, o.occ, 'mark', levelOf(f))));
			return ended(actor, o, false, undo);
		});
	},
	/** One tap: done at a level, logging that level's Slot targets. */
	quick: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			if (onDay(actor, o.occ, () => doneOcc(actor, o.occ, 'targets', levelOf(f))) === 'needsInput') redirect(303, `/log/${o.occ.id}?quick`);
			return ended(actor, o, true);
		});
	},
	/** +1 toward a habit's one target ("3 of 6 glasses"), or by=-1 to take a tap back. Reaching the target finishes it. */
	plus: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const by = field(f, 'by') === '-1' ? -1 : 1;
		const actor = actorOf(locals, cookies);
		return answer(() => {
			// Sent again by the outbox when no answer came: the same tap counts once.
			const r = once(locals.account!.id, field(f, 'op'), () => onDay(actor, o.occ, () => plusOcc(actor, o.occ, by)));
			if (!r) return fail(400, { error: `${o.habit.name} has no single number to count.` });
			return {
				plus: { occurrence: o.occ.id, habit: o.habit.name, by, ...r },
				...(r.done && by > 0 && o.occ.status !== 'done' ? { finished: o.habit.id } : {})
			};
		});
	},
	/** Tick or untick a prep step for tomorrow's Occurrence. */
	prep: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		const item = field(f, 'item');
		if (!h || !h.prep?.includes(item)) error(404);
		tickPrep(actorOf(locals, cookies), h, item, field(f, 'done') === 'true', userToday(locals.account!.id, cookies.get('tz')));
	},
	/** Accept a progression suggestion: raise Target and Stretch in every Slot. */
	raise: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h?.progression) error(404);
		raiseTargets(actorOf(locals, cookies), h, userToday(locals.account!.id, cookies.get('tz')));
		return { raised: h.id };
	},
	/** Not yet: start counting again from today. */
	notYet: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h) error(404);
		notYet(actorOf(locals, cookies), h.id, userToday(locals.account!.id, cookies.get('tz')));
	},
	/** Same as last time: copy the last log and finish. */
	same: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		// Same as last keeps what was already logged, so Undo must not clear it.
		const started = !!db.select({ id: entry.id }).from(entry).where(eq(entry.occurrenceId, o.occ.id)).get();
		const actor = actorOf(locals, cookies);
		return answer(() => {
			if (open(o.occ.status) && onDay(actor, o.occ, () => doneOcc(actor, o.occ, 'same', null)) === 'needsInput') redirect(303, `/log/${o.occ.id}?quick`);
			return ended(actor, o, !started);
		});
	},
	skip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		return answer(() => {
			const { undo } = onDay(actor, o.occ, () => withRoutineUndo(o.occ, () => skipOcc(actor, o.occ)));
			return { did: { occurrence: o.occ.id, habit: o.habit.name, clear: false, skipped: true, undo } };
		});
	},
	/**
	 * Back to due. `clear` also removes what a one-tap log wrote. A past day always clears: its log is judged as soon as
	 * it changes, so one reopened with its values would only be judged done again.
	 */
	undo: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const o = ownedOccurrence(locals.account!.id, field(f, 'occurrence'));
		if (!o) error(404);
		const actor = actorOf(locals, cookies);
		const undo = field(f, 'undo');
		return answer(() => {
			if (undo) return onDay(actor, o.occ, () => undoRoutine(actor, o.occ, undo)) ? undefined : fail(400, { error: 'Could not undo.' });
			if (o.occ.date < userToday(actor.accountId, actor.tz)) return void logUndo(actor, { habit: o.habit.id, date: o.occ.date, clear: true });
			// The row's Undo after a reload doesn't know how the day was logged: the event log does.
			reopenOcc(actor, o.occ, f.has('clear') ? field(f, 'clear') === '1' : undoClears(actor, o.occ));
		});
	},
	/**
	 * A habit's log on a day, made when there is none: a tracker's, or one on a day it wasn't due or was paused. Nothing is
	 * counted again here: an empty log on a past day would be settled away before it opens. Saving the log counts it.
	 */
	open: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const actor = actorOf(locals, cookies);
		return answer(() => {
			const occ = occurrenceFor(actor, buildDay(actor, field(f, 'habit'), field(f, 'date') || null), { extra: true });
			redirect(303, `/log/${occ.id}?quick`);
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
	unstart: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const ok = unstart(locals.account!.id, field(f, 'habit'), field(f, 'task') || null, userToday(locals.account!.id, cookies.get('tz')));
		return ok ? undefined : fail(404, { error: 'It is already gone.' });
	},
	/** Start a rotation's next Variant today, ahead of its rest days. */
	early: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h) error(404);
		try {
			startEarly(actorOf(locals, cookies), h.id, field(f, 'variant'), userToday(locals.account!.id, cookies.get('tz')));
		} catch (e) {
			if (e instanceof ActionError) error(404);
			throw e;
		}
	},
	slip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h || h.direction !== 'break') error(404);
		const today = userToday(locals.account!.id, cookies.get('tz'));
		const date = field(f, 'date') || today;
		const count = Number(field(f, 'count') || 1);
		const real = /^\d{4}-\d{2}-\d{2}$/.test(date) && new Date(`${date}T00:00:00Z`).toISOString().slice(0, 10) === date;
		if (!real || date > today || date < h.startDate)
			return fail(400, { habit: h.id, error: `Pick a date between ${h.startDate} and today.` });
		if (!Number.isInteger(count) || count < 1 || count > 1000)
			return fail(400, { habit: h.id, error: 'Count must be a whole number from 1 to 1000.' });
		const clockTime = field(f, 'time');
		const { slipId: id } = addSlip(
			actorOf(locals, cookies),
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
		);
		return { slipped: { id, habit: h.name } };
	},
	unslip: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		quietly(() => removeSlip(actorOf(locals, cookies), field(f, 'id')));
	},
	uncraving: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		quietly(() => removeCraving(actorOf(locals, cookies), field(f, 'id')));
	},
	/** A craving resisted, usually by doing the if-then replacement: now, or on a past day (`date`), without a time. */
	craving: async ({ request, locals, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, field(f, 'habit'));
		if (!h || h.direction !== 'break') error(404);
		const date = field(f, 'date') || null;
		return answer(() => {
			const { cravingId: id } = resistCraving(actorOf(locals, cookies), { habit: h.id, date, time: date ? null : timeIn(cookies.get('tz')) });
			return { resisted: h.id, cravingId: id };
		});
	}
};
