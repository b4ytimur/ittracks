import { randomUUID } from 'node:crypto';
import { error, fail, redirect } from '@sveltejs/kit';
import { and, asc, eq, inArray, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '#lib/server/db/index.ts';
import { entry, metric, occurrence, slot, task, variant } from '#lib/server/db/schema.ts';
import { groupOfOccurrence, ownedOccurrence } from '#lib/server/owned.ts';
import { isRoutine } from '#lib/server/rollup.ts';
import { currentOccurrenceId, formerOccurrenceIds } from '#lib/server/rekey.ts';
import { currentForm } from '#lib/server/habit-patch.ts';
import { canRepeat, earlyOf, ensurePicks, lastEntries, lastLog, lastPlan, recount, syncTree, userToday } from '#lib/server/today.ts';
import { finishAs, timedFor } from '#lib/server/progress.ts';
import { momentOpen, momentsLeft, momentsOn } from '#lib/server/moments.ts';
import { PATH_RE, place, startsRound } from '#lib/engine/parts.ts';
import { aimFor, aimText, goneFrom } from '#lib/log/places.ts';
import { partIdsIn, plannedSlots, positionsOf } from '#lib/server/positions.ts';
import { getSettings, getUnits } from '#lib/server/settings.ts';
import { recapFor } from '#lib/server/stats.ts';
import { planOfToday, replanToday, snapshot, windowFor } from '#lib/server/backfill.ts';
import { NOTE_MAX, type ScheduleForm } from '#lib/forms.ts';
import { ActionError, appActor, timeOf } from '#lib/server/core/actor.ts';
import { routineActor, tapActor } from '#lib/server/core/http.ts';
import { refusal, saidSince } from '#lib/server/core/waited.ts';
import { hasParts, ownTask, rerollSlot, swapLibrary, swapSlot, usedBefore, type Used } from '#lib/server/day-plan.ts';
import { emptyDayAgain, logById, windowOf } from '#lib/server/core/day.ts';
import { keepCopies } from '#lib/server/core/day-copies.ts';
import { emit } from '#lib/server/core/events.ts';
import { doneOcc, leftOpen, reopenOcc, skipOcc, undoClears, writeLogNote } from '#lib/server/core/log.ts';
import { routineDay, routineSteps, undoRoutine, withRoutineUndo } from '#lib/server/routine-day.ts';
import { contentOf, staleSave } from '#lib/server/stale.ts';
import { splitOf } from '#lib/parts.ts';
import { fitsNote } from '#lib/row-note.ts';
import { fitsKind } from '#lib/set-kind.ts';
import { fitsTurn } from '#lib/set-turn.ts';
import { fitsFailure } from '#lib/to-failure.ts';
import { revOf } from '#lib/logrev.ts';
import type { Level } from '#lib/engine/streak.ts';
import type { Actions, PageServerLoad } from './$types';
import { gate, lockable, lockActions, unseenHabits } from '#lib/server/withhold.ts';

/** One place in the log (see engine/parts.ts): a Slot's Task, or a Task inside it. */
export interface LogTask {
	path: string;
	slotId: string;
	/** 0 for a Slot's own Task; parts sit deeper. */
	depth: number;
	/** Parts inside it, which follow it in the list. */
	kids: number;
	/** "Circuit · round 2 of 3", above the first place of each round. */
	roundHead: string | null;
	/** An auto-filled Slot: can be rerolled. Only a Slot's own Task can be rerolled or swapped. */
	open: boolean;
	/** The Task its Slot has in the plan, without this log's swap: null for an auto-filled one. */
	own: string | null;
	/** An open log's fixed Slot: the other Tasks used in it before, newest first, for its ⋯ and the swap picker. */
	used: Used[];
	sets: number | null;
	targets: Record<string, number>;
	minTargets: Record<string, number>;
	stretchTargets: Record<string, number>;
	/** Sets at the Minimum and Stretch; null asks for `sets` (see engine/levels.ts). */
	minSets: number | null;
	stretchSets: number | null;
	/** A Slot's lowest level (see engine/levels.ts); null goes by its numbers. */
	fromLevel: Level | null;
	task: {
		id: string;
		name: string;
		restTimerEnabled: boolean;
		restTimerSeconds: number;
		/** Its own words: one row, several, the clock between two. */
		rowOne: string;
		rowMany: string;
		betweenName: string;
		metrics: {
			id: string;
			name: string;
			type: string;
			unit: string | null;
			repeats: boolean;
			times: boolean;
			/** A Choice's options: the value is the option's id. */
			choices: { id: string; name: string }[] | null;
			prefill: 'last' | 'target' | 'blank';
			step: number | null;
			required: boolean;
			quick: boolean;
			/** A number logged again the same day: added to what it holds (a day's water), or put in its place. */
			sameDay: 'add' | 'replace';
			/** Which way is better: 'less' makes the target a most ("at most 5") and starts a lower target from it. */
			better: 'more' | 'less' | null;
			long: boolean;
			/** A Choice that picks several, each with its minutes (lib/parts.ts). */
			several: boolean;
			starter: string;
			prompts: string[];
			promptOrder: 'order' | 'random';
		}[];
		/** Markdown: shown as a collapsible "How to" on the log screen. */
		notes: string;
	} | null;
	saved: Record<string, unknown>[];
	previous: Record<string, unknown>[];
	/** The log those are from. */
	previousIn: string | null;
	/** What this Task's place asked for the last time, when that was on another Variant (another phase, the other day of a rotation); null otherwise. */
	lastPlan: Record<string, number> | null;
}

/**
 * A Task as the log screen shows it. Archived fields are left out, except those this log
 * already has a value for (`kept`), so a past log shows and saves them as they are.
 */
function loadTask(id: string, kept: Set<string>) {
	const t = db.select().from(task).where(eq(task.id, id)).get();
	if (!t) return null;
	return {
		id: t.id,
		name: t.name,
		restTimerEnabled: t.restTimerEnabled,
		restTimerSeconds: t.restTimerSeconds,
		rowOne: t.rowOne,
		rowMany: t.rowMany,
		betweenName: t.betweenName,
		notes: t.notes ?? '',
		metrics: db
			.select()
			.from(metric)
			.where(eq(metric.taskId, id))
			.orderBy(asc(metric.sortOrder))
			.all()
			.filter((m) => !m.archived || kept.has(m.id))
			.map(({ id, name, type, unit, repeats, times, choices, prefill, step, required, quick, sameDay, better, long, several, starter, prompts, promptOrder }) => ({
				id,
				name,
				type,
				unit,
				repeats,
				times,
				several,
				// Options a new log offers, and archived ones this log picked, so it reads and saves as is.
				choices: choices ? choices.filter((o) => !o.archived || kept.has(o.id)).map((o) => ({ id: o.id, name: o.name })) : null,
				prefill,
				step,
				required,
				quick,
				sameDay,
				better,
				long: type === 'text' && long,
				starter: starter ?? '',
				prompts: prompts ?? [],
				promptOrder
			}))
	};
}

/** The Library, for the done lines' names, the plan editor and, in an open log, the swap picker: its Tags and last time too. */
function libraryFor(accountId: string, occ: { id: string; date: string }, swaps: boolean, without?: ReadonlySet<string>) {
	const rows = db
		.select({ id: task.id, name: task.name, archived: task.archived, rowOne: task.rowOne, rowMany: task.rowMany })
		.from(task)
		.where(and(eq(task.accountId, accountId), isNull(task.parentTaskId), isNull(task.deleteAfter)))
		.orderBy(asc(task.name))
		.all();
	const { tags, last } = swaps ? swapLibrary(accountId, occ, without) : { tags: {}, last: {} };
	return rows.map((r) => ({ ...r, tags: tags[r.id] ?? [], last: last[r.id] ?? null }));
}

/** Why a finished log refuses a swap or Pick another: what it counted is settled. */
const FINISHED = 'This log is finished: its Tasks stay as logged.';

/** Where to go back to: a page of this app, or null. */
const safeBack = (v: string | null | undefined) => (v && /^\/(?!\/)[\w\-/.?=&%]*$/.test(v) && v.length <= 200 ? v : null);

/**
 * The times of a day done several times (engine/moments.ts) as its log shows them: those still to come wait behind a
 * button, so Finish says nothing of them. A quick log shows the one it was opened for (`at`), else the one it is time for.
 */
function timesOnLog(accountId: string, occ: typeof occurrence.$inferSelect, tz: string | undefined, q: URLSearchParams): { clock: string | null; slotIds: string[]; shown: boolean }[] {
	const moments = momentsOn(accountId, occ);
	const open = occ.status !== 'done';
	const at = q.get('at');
	const asked = moments.find((m) => (m.clock ?? 'any') === at) ?? momentOpen(accountId, occ, tz, moments);
	const later = open ? momentsLeft(accountId, occ, tz, moments) : [];
	const shown = (m: (typeof moments)[number]) => (open && q.has('quick') && asked ? m === asked : m === asked || !later.includes(m));
	return moments.map((m) => ({ clock: m.clock, slotIds: m.slotIds, shown: shown(m) }));
}

export const load: PageServerLoad = lockable(({ locals, params, cookies, url }) => {
	const accountId = locals.account!.id;
	// An id the day had before it was rekeyed: its page is at the day's id, where its drafts are kept.
	const id = currentOccurrenceId(params.id);
	if (id !== params.id) redirect(308, `/log/${id}${url.search}`);
	const o = ownedOccurrence(accountId, params.id) ?? emptyDayAgain(appActor(accountId, cookies.get('tz')), params.id);
	if (!o) {
		// A group's day has no log of its own: its page shows the days and the habits inside.
		const group = groupOfOccurrence(accountId, params.id);
		if (group) redirect(303, `/habits/${group}/chain`);
		error(404, 'Not found');
	}
	// A private habit's log, while they are locked: the passcode first.
	gate(locals, o.habit.id, url);
	const today = userToday(accountId, cookies.get('tz'));
	const past = o.occ.date < today;
	const back = safeBack(url.searchParams.get('back')) ?? (past ? `/?day=${o.occ.date}` : '/');
	// A routine's day: the habits inside it are its places. Its own day follows them first (a step just finished on its
	// own log), so its header says where it stands now. A past day that is no miss goes with that as long as not enough
	// was done in it (see syncRoutine): it is open here all the same.
	if (isRoutine(o.habit.id, o.occ.date)) {
		syncTree(accountId, today);
		if (!ownedOccurrence(accountId, params.id)) emptyDayAgain(appActor(accountId, cookies.get('tz')), params.id);
	}
	const routine = routineSteps(accountId, params.id, unseenHabits(locals));
	// Its own note, the routine's day as a whole.
	if (routine) return { routine, today, back, canLog: !past || windowFor(accountId, o.occ.date, today) === 'ok', note: o.occ.notes ?? '' };
	const win = windowFor(accountId, o.occ.date, today);
	// A Task here can be a private habit's too: what that one logged is not this log's last time while they are hidden.
	const without = locals.privacy?.locked;
	const v = o.occ.variantId
		? db.select().from(variant).where(eq(variant.id, o.occ.variantId)).get()
		: null;
	const slots = v
		? db.select().from(slot).where(eq(slot.variantId, v.id)).orderBy(asc(slot.sortOrder)).all()
		: [];
	// An auto-filled Slot of a day written as missed gets its Task now, so it can be logged.
	const picks = ensurePicks(o.occ.id) ?? {};
	const entries = db
		.select()
		.from(entry)
		.where(eq(entry.occurrenceId, o.occ.id))
		.orderBy(asc(entry.sortOrder))
		.all();

	// Ids this log holds: Tasks, fields, and the options its Choice values are; shown even when archived since.
	const kept = new Set(
		entries.flatMap((e) => [
			e.taskId,
			...Object.keys(e.values ?? {}),
			...Object.values(e.values ?? {}).filter((v): v is string => typeof v === 'string'),
			// Each part a Choice that picks several had (lib/parts.ts).
			...Object.values(splitOf(e.values)).flatMap((p) => Object.keys(p))
		])
	);
	const positions = positionsOf({ ...o.occ, picks }, { keep: partIdsIn(entries) });
	const placed = place(positions, entries);
	const tasks = new Map<string, ReturnType<typeof loadTask>>();
	const taskOf = (id: string) => (tasks.has(id) ? tasks.get(id)! : tasks.set(id, loadTask(id, kept)).get(id)!);
	const byPath = new Map(positions.map((p) => [p.path, p]));
	const items: LogTask[] = positions.map((p, i) => {
		const s = slots.find((x) => x.id === p.slotId);
		const t = taskOf(p.taskId);
		const last = lastLog(p.taskId, o.occ.id, p.path, { without });
		const head = startsRound(positions, i) && p.parent ? `${taskOf(byPath.get(p.parent)!.taskId)?.name ?? ''} · round ${p.round!.n} of ${p.round!.of}` : null;
		return {
			path: p.path,
			slotId: p.slotId,
			depth: p.depth,
			kids: p.kids,
			roundHead: head,
			open: p.depth === 0 && !!s?.fillRule,
			own: ownTask(o.occ, p.slotId, s),
			used: [],
			sets: p.sets,
			targets: p.targets ?? {},
			minTargets: p.minTargets ?? {},
			stretchTargets: p.stretchTargets ?? {},
			minSets: p.minSets ?? null,
			stretchSets: p.stretchSets ?? null,
			fromLevel: p.fromLevel ?? null,
			task: t,
			saved: (placed.at.get(p.path) ?? []).map((e) => e.values).filter((v) => !(v._summary === true && Object.keys(v).length === 1)),
			previous: last.values,
			previousIn: last.id,
			lastPlan: lastPlan(p.taskId, o.occ, without)
		};
	});
	// An auto-filled Slot with no Task to match: shown, so it can be swapped. Only Slots of the
	// plan this log has (a log kept from before the Slots changed keeps its own).
	const plan = plannedSlots({ ...o.occ, picks }, slots);
	for (const s of plan)
		if (!s.taskId) {
			const at = items.findIndex((it) => plan.findIndex((x) => x.slotId === it.slotId) > plan.indexOf(s));
			const empty: LogTask = { path: s.slotId, slotId: s.slotId, depth: 0, kids: 0, roundHead: null, open: !!slots.find((x) => x.id === s.slotId)?.fillRule, own: null, used: [], sets: s.sets, targets: {}, minTargets: {}, stretchTargets: {}, minSets: s.minSets, stretchSets: s.stretchSets, fromLevel: s.fromLevel, task: null, saved: [], previous: [], previousIn: null, lastPlan: null };
			if (at < 0) items.push(empty);
			else items.splice(at, 0, empty);
		}
	// An open log can swap: each fixed Slot's ⋯ lists the plan's Task and up to 2 used there before. Their fields and
	// last time come along (Tasks with parts don't: their places are the server's), so a swap to one shows at once offline.
	const canLog = win === 'ok' || win === 'today';
	const alts: Record<string, Pick<LogTask, 'previous' | 'previousIn'> & { task: NonNullable<LogTask['task']> }> = {};
	if (o.occ.status !== 'done' && canLog)
		for (const it of items) {
			if (it.depth || it.open || !it.own) continue;
			it.used = usedBefore(o.occ, it.slotId).filter((u) => u.taskId !== it.own && u.taskId !== it.task?.id);
			for (const id of [...(it.task?.id === it.own ? [] : [it.own]), ...it.used.slice(0, 2).map((u) => u.taskId)]) {
				const t = alts[id] || hasParts(id) ? null : taskOf(id);
				if (!t) continue;
				const last = lastLog(id, o.occ.id, it.slotId, { without });
				alts[id] = { task: t, previous: last.values, previousIn: last.id };
			}
		}
	// What this log holds that no place in it shows now (a part removed, a Slot swapped):
	// sent back with every save, so it is never lost.
	const orphans = placed.orphans.map((e) => ({ taskId: e.taskId, path: e.path, values: e.values }));
	// Their Tasks' names and words, steps inside a Task too, which the Library leaves out.
	const orphanTasks = Object.fromEntries(
		[...new Set(orphans.map((e) => e.taskId))].flatMap((id) => {
			const t = db.select({ name: task.name, rowOne: task.rowOne, rowMany: task.rowMany }).from(task).where(eq(task.id, id)).get();
			return t ? [[id, t] as const] : [];
		})
	);
	// Done in a Slot before it was swapped is shown in that Slot: only what has no place shown is gone from the habit.
	const orphanNames = [...new Set(goneFrom(orphans, items).map((e) => e.taskId))].flatMap((id) => (orphanTasks[id] ? [orphanTasks[id].name] : []));
	const content = contentOf(o.occ);
	const times = timesOnLog(accountId, o.occ, cookies.get('tz'), url.searchParams);

	return {
		routine: null,
		occurrence: {
			id: o.occ.id,
			date: o.occ.date,
			variantId: o.occ.variantId,
			status: o.occ.status,
			notes: o.occ.notes ?? '',
			level: o.occ.level ?? 'target',
			/** Ids it had before: a draft or timer kept under one moves to this one. */
			formerIds: formerOccurrenceIds(o.occ.id)
		},
		/** What this log holds, for telling a save made from an older version of it (see logrev.ts). */
		rev: revOf(content),
		/**
		 * A past day not finished keeps its note on its own (?/note), its status as it is: what the log holds besides
		 * the note, so the page knows the version each note it sends leaves, and Finish still grows from it.
		 */
		noteBase: past && o.occ.status !== 'done' ? { entries: content.entries, level: content.level } : null,
		habitName: o.habit.name,
		habitId: o.habit.id,
		/** Finishing it hours ahead of its time asks first (engine/day.ts): today's open log only. */
		early: !past && o.occ.status === 'due' ? earlyOf(accountId, o.habit.id) : null,
		/** A past day: no autosave or timer, and Back goes to that day. */
		past,
		/** Today's log with a time field the focus timer adds to (progress.ts timedFor): its Focus on this. */
		timed: past ? null : (timedFor([o.occ], accountId).get(o.occ.id) ?? null),
		/** False for a past day outside the window in Settings: only a finished log can be changed. */
		canLog,
		/** Same as last time has something to copy (Today's own rule): never two ticks, nor another Variant's log. */
		canRepeat: !times.length && canRepeat(o.habit.id, { id: o.occ.id, date: o.occ.date, variantId: o.occ.variantId }),
		back,
		levels: o.habit.levels?.enabled ? o.habit.levels : null,
		variantName: v?.name ?? null,
		/** Its times, when it is done several times a day: the Slots of each, and whether that one is `shown` (engine/moments.ts). */
		times,
		/** Its Variant is one of several: the header names it ("W2 · Tue, Dec 8"); a habit's only one ("Main") goes unsaid. */
		manyVariants: db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, o.habit.id), eq(variant.archived, false))).all().length > 1,
		variantId: v?.id ?? null,
		logLayouts: getSettings(accountId).logLayouts ?? {},
		logGuides: getSettings(accountId).logGuides ?? {},
		/** The plan this log follows, to change where it stands: an open log of today only. */
		plan: !past && o.occ.status === 'due' && v && !v.archived ? (currentForm(accountId, o.habit.id)?.variants ?? null) : null,
		items,
		alts,
		orphans,
		orphanTasks,
		orphanNames,
		/** "Last time … · best …" per Task. */
		recap: recapFor(
			accountId,
			[...items.flatMap((it) => (it.task ? [it.task.id] : [])), ...Object.keys(alts)],
			o.occ.id,
			o.occ.date,
			without
		),
		library: libraryFor(accountId, o.occ, o.occ.status !== 'done' && canLog, without)
	};
});

const savePayload = z.object({
	finish: z.boolean(),
	/** Autosave and offline sync: save without leaving the page. */
	stay: z.boolean().default(false),
	notes: z.string().max(NOTE_MAX),
	level: z.enum(['minimum', 'target', 'stretch']).default('target'),
	/** The Variant it was opened as, for a day that was settled away empty meanwhile. */
	variant: z.string().max(64).nullish(),
	/** Where to go after Finish on a past day. */
	back: z.string().max(200).nullish(),
	/** The versions of the log this one grew from; left out by saves queued before it existed. */
	bases: z.array(z.string().max(32)).max(40).optional(),
	entries: z.array(
		z.object({
			taskId: z.string().uuid(),
			/** Where it sits in the log (engine/parts.ts); null for one kept from before paths. */
			path: z.string().regex(PATH_RE).nullable().default(null),
			values: z.record(z.string(), z.unknown()).refine((v) => fitsNote(v) && fitsKind(v) && fitsTurn(v) && fitsFailure(v))
		})
	)
});

/** What the helpers below read of an action's event. */
type Ev = Pick<Parameters<Actions[string]>[0], 'locals' | 'cookies'> & { params: { id?: string } };

/** A routine's day, or a habit inside it, from the form. */
function step(event: Ev, f: FormData) {
	const accountId = event.locals.account!.id;
	logById(tapActor(event.locals, event.cookies.get('tz')), event.params.id ?? '');
	const day = routineDay(accountId, event.params.id ?? '');
	if (!day) error(404, 'Not found');
	const id = currentOccurrenceId(String(f.get('occurrence') ?? ''));
	const occ = id === day.o.occ.id ? day.o.occ : day.kids.find((k) => k.occ.id === id)?.occ;
	if (!occ) error(404, 'Not found');
	// A day further back than Settings allow can only be looked at.
	const today = userToday(accountId, event.cookies.get('tz'));
	if (occ.date < today && windowFor(accountId, occ.date, today) !== 'ok') error(400, 'This day is too far back to log.');
	return { occ, actor: routineActor(event.locals, event.cookies.get('tz')) };
}

/** A habit's own log, from the page's id. How far back it can change is write_log_note's to say. */
function ownLog(event: Ev) {
	const actor = tapActor(event.locals, event.cookies.get('tz'));
	const o = logById(actor, event.params.id ?? '');
	if (!o) error(404, 'Not found');
	return { occ: o.occ, actor };
}

export const actions: Actions = lockActions({
	/** Done: a habit inside a routine, or the routine (every habit inside still open gets its one tap). */
	stepDone: async (event) => {
		const { occ, actor } = step(event, await event.request.formData());
		const { result, undo } = withRoutineUndo(occ, () => doneOcc(actor, occ, 'mark', null));
		// The routine's habits still open: one waits for its time today, or needs values first.
		return { needsInput: result === 'needsInput', undo, left: result === 'needsInput' ? leftOpen(actor, occ) : [] };
	},
	stepSkip: async (event) => {
		const { occ, actor } = step(event, await event.request.formData());
		return { undo: withRoutineUndo(occ, () => skipOcc(actor, occ)).undo };
	},
	/**
	 * A note, a moment after typing: a routine's own, or a habit's on a day it isn't finished (skipped, missed, open on a
	 * past day), from the log screen or the day's row on Today. Saved as any log's note is (write_log_note): what is
	 * logged and the day's status stay as they are, but for a miss that was there for its note alone.
	 */
	note: async (event) => {
		const f = await event.request.formData();
		const accountId = event.locals.account!.id;
		const own = ownLog(event);
		const { occ, actor } = routineDay(accountId, event.params.id ?? '') ? step(event, f) : own;
		const text = String(f.get('text') ?? '').slice(0, NOTE_MAX);
		try {
			writeLogNote(actor, { habit: occ.habitId, date: occ.date, text });
		} catch (e) {
			if (e instanceof ActionError) return refusal(e);
			throw e;
		}
		return { noted: true };
	},
	stepUndo: async (event) => {
		const f = await event.request.formData();
		const { occ, actor } = step(event, f);
		const undo = String(f.get('undo') ?? '');
		if (undo) return undoRoutine(actor, occ, undo) ? undefined : fail(400, { error: 'Could not undo.' });
		// What one tap filled in goes again; what you logged stays. Without a word on it, the event log says.
		reopenOcc(actor, occ, f.has('clear') ? f.get('clear') === '1' : undoClears(actor, occ));
	},
	save: async ({ request, locals, params, cookies }) => {
		let parsed;
		try {
			parsed = savePayload.safeParse(JSON.parse(String((await request.formData()).get('payload'))));
		} catch {
			return fail(400, { error: 'Could not read the log.' });
		}
		if (!parsed.success) return fail(400, { error: 'Could not read the log.' });
		const p = parsed.data;
		const o = logById(tapActor(locals, cookies.get('tz')), params.id, p.variant);
		if (!o) error(404);
		const today = userToday(locals.account!.id, cookies.get('tz'));
		const past = o.occ.date < today;
		// Only Tasks of this account can be logged.
		const ids = [...new Set(p.entries.map((e) => e.taskId))];
		const ok = ids.length
			? db
					.select({ id: task.id })
					.from(task)
					.where(and(inArray(task.id, ids), eq(task.accountId, locals.account!.id)))
					.all().length === ids.length
			: true;
		if (!ok) return fail(400, { error: 'Unknown task.' });
		// Settings can limit how far back a day can still be marked done; a finished log can always be corrected.
		const win = windowOf(tapActor(locals, cookies.get('tz')), o.occ.date, today);
		if (past && o.occ.status !== 'done' && win !== 'ok')
			return fail(400, { error: win === 'off' ? 'Logging past days is off in Settings.' : 'This day is too far back to log. You can change how far back in Settings.' });
		// Another device, a link or an assistant wrote this log since: say so instead of overwriting it.
		// Nothing is awaited between here and the write, so nothing can come in between.
		const stale = staleSave(o.occ, p, p.bases);
		if (stale) return fail(409, { error: 'This log changed on another device.', stale });
		const actor = tapActor(locals, cookies.get('tz'));
		// Finished on a device without a connection, and the day skipped since: the log is as it was, the day isn't.
		try {
			if (p.finish) saidSince(actor, o.occ, 'done');
		} catch (e) {
			if (e instanceof ActionError) return refusal(e);
			throw e;
		}
		const schedule = o.habit.schedule as ScheduleForm | null;
		// A past day has no autosave: Undo of its Finish puts back what it held before.
		const was = past && p.finish && !p.stay ? snapshot(o.habit.id, o.occ.date) : null;
		const plan = past && schedule ? planOfToday(o.habit.id, schedule, today) : null;

		db.transaction((tx) => {
			tx.delete(entry).where(eq(entry.occurrenceId, o.occ.id)).run();
			p.entries.forEach((e, i) =>
				tx
					.insert(entry)
					.values({ id: randomUUID(), occurrenceId: o.occ.id, taskId: e.taskId, path: e.path, values: e.values, sortOrder: i })
					.run()
			);
			tx.update(occurrence)
				.set({
					notes: p.notes || null,
					level: p.level === 'target' ? null : p.level,
					// A finished log that is corrected was still done when it was.
					...(p.finish ? { status: 'done' as const, finishedAt: (o.occ.status === 'done' && o.occ.finishedAt) || timeOf(actor) } : {})
				})
				.where(eq(occurrence.id, o.occ.id))
				.run();
		});
		// Finished: done when it counts under the habit's rule, at the level its values reached (5 minutes of a Minimum
		// of 5 is a Minimum day, whatever chip was left on), else at the chip picked. A log that falls short stays
		// open today, and is missed on a day that is over. Its values stay either way.
		// One of its times is still to come, with nothing in it: the day stays open for that one, whatever is in the others.
		const waits = p.finish && !past && o.occ.status !== 'done' && momentsLeft(actor.accountId, o.occ, actor.tz, momentsOn(actor.accountId, o.occ, p.level)).length > 0;
		if (waits) db.update(occurrence).set({ status: o.occ.status, finishedAt: null }).where(eq(occurrence.id, o.occ.id)).run();
		const status = waits || !p.finish ? o.occ.status : finishAs(o.occ.id, today);
		// Corrected to less than counts: the day is open again and aims for its Target, not for the level its old values reached.
		if (o.occ.status === 'done' && status !== 'done') db.update(occurrence).set({ level: null }).where(eq(occurrence.id, o.occ.id)).run();
		const level = db.select({ level: occurrence.level }).from(occurrence).where(eq(occurrence.id, o.occ.id)).get()?.level ?? 'target';
		// The event log: finishing is a habit done; saving a finished log again is an edit.
		const ev = { habitId: o.habit.id, date: o.occ.date };
		if (p.finish && status === 'done' && o.occ.status !== 'done')
			emit(actor, 'occurrence.done', { ...ev, data: { occurrenceId: o.occ.id, level: level === 'target' ? null : level, how: 'log', entries: p.entries.length } });
		else if (waits || (o.occ.status === 'done' && (!p.stay || p.finish))) emit(actor, 'log.saved', { ...ev, data: { occurrenceId: o.occ.id, entries: p.entries.length } });
		// A past log can change what is due today (a weekly target met, a rotation moved on).
		if (past && schedule) {
			replanToday(locals.account!.id, o.habit.id, schedule, today, plan);
			if (p.finish) recount(locals.account!.id, o.habit.id, schedule, o.occ.date, today);
		}
		if (was) keepCopies(actor, [was], o.habit.name);
		if (p.finish && !p.stay) {
			const from = safeBack(p.back);
			// A routine's step comes back to the routine, which says what it did.
			if (past || from?.startsWith('/log/')) {
				const back = from ?? `/?day=${o.occ.date}`;
				redirect(303, `${back}${back.includes('?') ? '&' : '?'}did=${o.occ.id}`);
			}
			// One of its times: Today says which are done.
			if (waits) redirect(303, `/?did=${o.occ.id}`);
			// Short of what counts: back on Today it shows how far it got, and stays open.
			if (status !== 'done') redirect(303, `/?did=${o.occ.id}&short=${o.habit.minimumCounts ? 'minimum' : 'target'}`);
			redirect(303, `/?did=${o.occ.id}&finished=${o.habit.id}`);
		}
		return { saved: true, status, level };
	},

	/** Pick a different Task for an auto-filled Slot. */
	reroll: async ({ request, locals, params, cookies }) => {
		const o = logById(tapActor(locals, cookies.get('tz')), params.id);
		if (!o || !o.occ.variantId) error(404);
		if (o.occ.status === 'done') return fail(400, { error: FINISHED });
		const slotId = String((await request.formData()).get('slot'));
		try {
			rerollSlot(tapActor(locals, cookies.get('tz')), o.occ, slotId);
		} catch (e) {
			if (!(e instanceof ActionError)) throw e;
			if (e.code === 'not_found') error(404);
			return refusal(e);
		}
	},

	/**
	 * What a Task would aim for as a fixed Slot's own (Keep in the plan, Replace…), by aimFor: from `today`, what it
	 * logged in the Slot today (sent, since it may not be saved yet), else its last time. The page then changes the plan.
	 */
	aim: async ({ request, locals, params }) => {
		const accountId = locals.account!.id;
		const o = ownedOccurrence(accountId, params.id);
		if (!o || !o.occ.variantId) error(404);
		const f = await request.formData();
		const s = db.select().from(slot).where(and(eq(slot.id, String(f.get('slot'))), eq(slot.variantId, o.occ.variantId))).get();
		const t = db.select({ id: task.id }).from(task).where(and(eq(task.id, String(f.get('task'))), eq(task.accountId, accountId), isNull(task.deleteAfter), isNull(task.parentTaskId))).get();
		if (!s || !t) error(404);
		// An auto-filled Slot keeps its Fill rule: a Task is pinned there in the habit's editor.
		if (!s.taskId || s.fillRule) return fail(400, { error: 'An auto-filled Slot picks its Task by its rule.' });
		let today: Record<string, unknown>[] = [];
		try {
			today = z.array(z.record(z.string(), z.unknown())).max(200).parse(JSON.parse(String(f.get('today') ?? '[]')));
		} catch {
			/* nothing logged today that it can read: its last time */
		}
		const fields = (id: string) => db.select().from(metric).where(and(eq(metric.taskId, id), eq(metric.archived, false))).orderBy(asc(metric.sortOrder)).all();
		const to = fields(t.id);
		const targets = aimFor(fields(s.taskId), s.targets ?? {}, to, today, lastEntries(t.id, o.occ.id, s.id, { without: locals.privacy?.locked }));
		return { targets, aim: aimText(s.sets, to, targets) };
	},

	/**
	 * Use a Task of your choice in a Slot, for this Occurrence only; an empty `task` takes an auto-filled Slot's pick away.
	 * `was`: the pick it replaced, so an Undo can put it back.
	 */
	swap: async ({ request, locals, params, cookies }) => {
		const o = logById(tapActor(locals, cookies.get('tz')), params.id);
		if (!o || !o.occ.variantId) error(404);
		// A band's Undo can still reach it after Finish.
		if (o.occ.status === 'done') return fail(400, { error: FINISHED });
		const f = await request.formData();
		try {
			return { was: swapSlot(tapActor(locals, cookies.get('tz')), o.occ, String(f.get('slot')), String(f.get('task') ?? '') || null) ?? null };
		} catch (e) {
			if (!(e instanceof ActionError)) throw e;
			if (e.code === 'not_found') error(404);
			return refusal(e);
		}
	}
});
