import { error, fail, redirect } from '@sveltejs/kit';
import {
	defaultTriggers,
	defaultLevels,
	emptyCue,
	type HabitForm,
	rowWords
} from '#lib/forms.ts';
import { DEFAULT_STREAK_RULE } from '#lib/engine/streak.ts';
import {
	checkHabitForm,
	copyHabitForm,
	getHabitForm,
	listHabits,
	variantForms,
	variantsLogged
} from '#lib/server/repo/habits.ts';
import { feelingsUsed, habitLogged } from '#lib/server/history.ts';
import { identityFor, listIdentities } from '#lib/server/repo/identities.ts';
import { dropUnusedTasks, listTagNames, listTasks, saveTask } from '#lib/server/repo/tasks.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { getNewLines, getViews, getSettings, getTaskTypes, getUnits, iconTap, pinnable, setPinned } from '#lib/server/settings.ts';
import { history, previewRaise, raiseFor, userToday } from '#lib/server/today.ts';
import { raiseSome } from '#lib/server/day-plan.ts';
import { ActionError } from '#lib/server/core/actor.ts';
import { fewLines } from '#lib/engine/progression.ts';
import { withSnapshot } from '#lib/server/snapshot.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { ownedHabit } from '#lib/server/owned.ts';
import { slipHabit } from '#lib/server/slip-habit.ts';
import { chainOf } from '#lib/server/chain.ts';
import { sinceStart } from '#lib/detail/chain-days.ts';
import { deviceTarget } from '#lib/server/notify.ts';
import { trash } from '#lib/server/trash.ts';
import { addPause, removePause } from '#lib/server/pauses.ts';
import { saveHabitChecked } from '#lib/server/core/save.ts';
import { archiveHabit, unarchiveHabit } from '#lib/server/habit-actions.ts';
import { defaultStep, metricsFromType, PLAIN_TASK_TYPES } from '#lib/task-types.ts';
import { randomUUID } from 'node:crypto';
import { and, asc, eq, inArray } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { metric, occurrence, pause, slot, taskPart, variant } from '#lib/server/db/schema.ts';
import { isGroup, variantsIn, type Schedule } from '#lib/engine/schedule.ts';
import { nextVariantName } from '#lib/ui/schedule.ts';
import { descendants } from '#lib/engine/tree.ts';
import { fitsIn, kindOf } from '#lib/detail/sections.ts';
import type { Actions, PageServerLoad } from './$types';
import { lockable, lockActions, seenRows, seenTags } from '#lib/server/withhold.ts';

/** Numeric Metrics per Task, so Slots can set targets for each level. */
function numericMetrics(accountId: string, taskIds: string[]) {
	const units = getUnits(accountId);
	if (!taskIds.length) return {};
	const rows = db
		.select({ id: metric.id, taskId: metric.taskId, name: metric.name, unit: metric.unit, type: metric.type, step: metric.step, better: metric.better })
		.from(metric)
		.where(and(inArray(metric.taskId, taskIds), eq(metric.archived, false)))
		.orderBy(asc(metric.sortOrder))
		.all()
		.filter((m) => m.type === 'number' || m.type === 'count' || m.type === 'duration');
	const out: Record<string, { id: string; name: string; unit: string; step: number; less?: boolean }[]> = {};
	for (const m of rows)
		(out[m.taskId] ??= []).push({ id: m.id, name: m.name, unit: m.unit || (m.type === 'duration' ? 'min' : ''), step: m.step ?? defaultStep(m.type, m.unit, units), less: m.better === 'less' });
	return out;
}

/** Tasks with at least one field logged per set. */
function repeatingTasks(taskIds: string[]): string[] {
	if (!taskIds.length) return [];
	return [
		...new Set(
			db
				.select({ taskId: metric.taskId })
				.from(metric)
				.where(and(inArray(metric.taskId, taskIds), eq(metric.repeats, true), eq(metric.archived, false)))
				.all()
				.map((m) => m.taskId)
		)
	];
}

/** The raise Today suggests for a habit now, or null: only for a habit that is judged and not archived, as Today shows it. */
function raiseOf(accountId: string, id: string) {
	const h = ownedHabit(accountId, id);
	if (!h || h.archived || h.deleteAfter || h.direction !== 'build' || h.scoring === 'track') return null;
	return raiseFor(h);
}

/** How many weeks a habit's page on a phone shows over its lines, at most: none from before it began. */
const WEEKS_SHOWN = 5;
const goesOf = (accountId: string, id: string, today: string) => {
	const h = ownedHabit(accountId, id);
	if (!h) return null;
	const { days, figures } = chainOf(accountId, h, WEEKS_SHOWN, today);
	return { days: sinceStart(days, h.startDate), figures };
};

const blank = (today: string): HabitForm => ({
	name: '',
	direction: 'build',
	scoring: 'habit',
	notes: '',
	startDate: today,
	variants: [],
	schedule: null,
	parentId: null,
	cue: emptyCue(),
	streakRule: DEFAULT_STREAK_RULE,
	minimumCounts: true,
	levels: defaultLevels(),
	logButton: null,
	private: false,
	remind: false,
	reminder: null,
	identityIds: [],
	ifThen: { when: '', then: '', habitId: null },
	slipMeans: '',
	triggers: defaultTriggers(),
	reframe: '',
	bundle: { reward: '', strict: false },
	prep: [],
	reward: { celebrate: false, message: '', jar: null },
	cost: null,
	limit: null,
	progression: null,
	areaId: null,
	unlogged: 'missed'
});

export const load: PageServerLoad = lockable(({ locals, params, url, cookies }) => {
	const accountId = locals.account!.id;
	const isNew = params.id === 'new';
	const settings = getSettings(accountId);
	const from = url.searchParams.get('from');
	const source = isNew && from ? getHabitForm(accountId, from) : null;
	const loaded = isNew ? (source ? copyHabitForm(source) : blank(userToday(accountId, cookies.get('tz')))) : getHabitForm(accountId, params.id);
	if (!loaded) error(404, 'Habit not found');
	// A copy made the other way round (a habit with logs can't switch between build and break): what can't apply goes.
	const direction = url.searchParams.get('direction');
	if (source && (direction === 'build' || direction === 'break')) loaded.direction = direction;
	// Old data may break a conflict rule; fix it with each rule's winner and say what changed.
	const { form, fixed } = checkHabitForm(loaded, { resolve: true });
	/** Made from the start page as a group or a routine: a holder of habits. */
	const makeAsked = url.searchParams.get('make');
	const make = isNew && !source && (makeAsked === 'group' || makeAsked === 'routine') ? makeAsked : null;
	if (isNew) {
		form.startDate = userToday(accountId, cookies.get('tz'));
		const area = url.searchParams.get('area');
		if (area && !source) form.areaId = area;
		if (make === 'group') form.schedule = { kind: 'group', target: null, minimum: null };
	}
	// New habits first ask how to start, unless the user turned that off or already chose.
	const asked = url.searchParams.get('mode');
	const mode: 'choose' | 'guided' | 'full' =
		!isNew || source || make ? 'full' : asked === 'guided' || asked === 'full' ? asked : settings.guidedSetup ? 'choose' : 'full';
	const library = listTasks(accountId);
	const tasks = library.map(({ id, name }) => ({ id, name }));
	// Made from a Task (?task=, as its "Use it in a new habit" asks): that Task fills the first Slot, and names the habit
	// until it is given a name of its own. Not for a copy, nor a group or a routine, which hold habits instead.
	const fromTask = isNew && !source && !make ? tasks.find((t) => t.id === url.searchParams.get('task')) : undefined;
	if (fromTask) {
		const variantId = randomUUID();
		form.variants = [{ id: variantId, name: nextVariantName([]), slots: [{ id: randomUUID(), taskId: fromTask.id, fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {} }] }];
		form.name ||= fromTask.name;
	}
	const allHabits = listHabits(accountId);
	// Habits this one can sit in: groups, and routines (a habit with a schedule and no Tasks of
	// its own). Not itself, nor one inside it. Its current parent stays listed even when
	// archived, so the form shows where it is.
	const withArchived = listHabits(accountId, { archived: true });
	const below = isNew ? new Set<string>() : descendants(withArchived, params.id);
	const withSlots = new Set(db.select({ habitId: variant.habitId }).from(slot).innerJoin(variant, eq(slot.variantId, variant.id)).where(eq(variant.archived, false)).all().map((r) => r.habitId));
	const groups = withArchived
		.filter(
			(x) =>
				x.direction === 'build' &&
				x.schedule &&
				(isGroup(x.schedule) || !withSlots.has(x.id)) &&
				x.id !== params.id &&
				!below.has(x.id) &&
				(!x.archived || x.id === form.parentId)
		)
		.map(({ id, name, archived, schedule, startDate }) => ({
			id,
			name,
			archived,
			startDate,
			/** How many habits sit in it now: a habit with none is a routine only once one does. */
			holds: withArchived.filter((c) => c.parentId === id && !c.archived).length,
			/** A routine has days of its own, so a habit inside it can follow them. */
			routine: !isGroup(schedule),
			/** Its days bring up more than one of its Variants, so a habit inside with its own rotation can drift from it. */
			rotates: !isGroup(schedule) && variantsIn(schedule as Schedule).length > 1,
			variants: isGroup(schedule) ? [] : db.select({ id: variant.id, name: variant.name }).from(variant).where(and(eq(variant.habitId, id), eq(variant.archived, false))).orderBy(asc(variant.sortOrder)).all()
		}))
		// The ones that hold habits already come first.
		.sort((a, b) => Number(b.holds > 0) - Number(a.holds > 0));
	// Made from a group's or routine's page (+ New habit inside): it starts inside it, following a routine's days. Only
	// what can sit there: a group never goes in a routine, and a habit to break or a tracker in neither.
	const holder = isNew ? groups.find((g) => g.id === url.searchParams.get('parent') && !g.archived) : undefined;
	if (holder && fitsIn(kindOf(form), holder)) {
		form.parentId = holder.id;
		if (holder.routine) form.schedule = { kind: 'follow', variantId: form.variants[0]?.id ?? '', on: null };
		// It belongs where the habit holding it does, unless the link names an Area.
		if (!url.searchParams.get('area')) form.areaId = withArchived.find((x) => x.id === holder.id)?.areaId ?? form.areaId;
	}
	// The habits above this one: none of them can go inside it.
	const above = new Set<string>();
	for (let up = form.parentId; up && !above.has(up); up = withArchived.find((x) => x.id === up)?.parentId ?? null) above.add(up);
	return {
		id: params.id,
		isNew,
		mode,
		copiedFrom: source?.name ?? null,
		/** Made from this Task: it is in the first Slot. */
		fromTask: fromTask ?? null,
		habit: form,
		fixed,
		tasks,
		metrics: numericMetrics(accountId, tasks.map((t) => t.id)),
		/** Tasks that log something per set: only their Slots can have Target sets. */
		repeating: repeatingTasks(tasks.map((t) => t.id)),
		/** Tasks with parts inside: their Slots can have rounds (when they log nothing per set). */
		withParts: [
			...new Set(
				tasks.length
					? db.select({ taskId: taskPart.taskId }).from(taskPart).where(and(inArray(taskPart.taskId, tasks.map((t) => t.id)), eq(taskPart.archived, false))).all().map((r) => r.taskId)
					: []
			)
		],
		tags: seenTags(locals, listTagNames(accountId)),
		/** Each Library Task's tags and their levels, so a fill rule can say how many it matches. */
		taskTags: seenRows(locals, library).map((t) => ({ tags: Object.fromEntries(t.tags.map((x) => [x.name, x.level])) })),
		/** Each with its kind, so the start page copies into a group or routine only what can sit in it. */
		habits: allHabits.filter((x) => x.id !== params.id).map((x) => ({ id: x.id, name: x.name, direction: x.direction, kind: kindOf(x) })),
		groups,
		/** For a group or routine: the habits inside it. */
		inside: isNew ? [] : withArchived.filter((x) => x.parentId === params.id).map(({ id, name, archived }) => ({ id, name, archived })),
		/**
		 * Habits that could be put inside this one from its page (the move checks again): build habits that are judged,
		 * not already in it, not above it, and no group into a routine.
		 */
		movable: isNew
			? []
			: allHabits
					.filter((x) => x.direction === 'build' && x.scoring !== 'track' && x.id !== params.id && x.parentId !== params.id && !above.has(x.id) && (isGroup(loaded.schedule) || !isGroup(x.schedule)))
					.map(({ id, name, parentId, startDate }) => ({ id, name, parentId, startDate, in: parentId ? (withArchived.find((p) => p.id === parentId)?.name ?? null) : null })),
		/** Made as a group or a routine from the start page. */
		make,
		/** Just made (as a group or a routine, or ''): the page says so, with the next steps. */
		justAdded: isNew ? null : url.searchParams.get('added'),
		/** A habit with its own logs can't become a group: a group's days come from the habits inside it. */
		ownLogs: !isNew && !isGroup(loaded.schedule) && habitLogged(params.id),
		identities: listIdentities(accountId),
		areas: listAreas(accountId),
		ranges: settings.ranges,
		dayStart: settings.dayStart ?? '00:00',
		newLines: getNewLines(settings),
		detail: settings.detail ?? {},
		hidden: getViews(accountId).hidden,
		pinned: !isNew && settings.pinned.includes(params.id),
		iconTap: iconTap(settings, params.id),
		archived: !isNew && !!ownedHabit(accountId, params.id)?.archived,
		/** The raise Today suggests now, if any: the Raise targets line answers it too (Today's /?/raise and /?/notYet). */
		raise: isNew ? null : raiseOf(accountId, params.id),
		/** How it goes: its last weeks and the figures over them, at the top of its page on a phone. */
		goes: isNew ? null : goesOf(accountId, params.id, userToday(accountId, cookies.get('tz'))),
		/** A habit to break: what its slip form asks and offers, for the ⋯ of its page on a phone. */
		slipping: isNew ? null : slipHabit(ownedHabit(accountId, params.id), userToday(accountId, cookies.get('tz'))),
		/** Deleted: when it goes for good. Until then it can be put back. */
		deleteAfter: isNew ? null : (ownedHabit(accountId, params.id)?.deleteAfter?.getTime() ?? null),
		pauses: isNew
			? []
			: db
					.select({ id: pause.id, start: pause.start, end: pause.end, note: pause.note })
					.from(pause)
					.where(and(eq(pause.accountId, accountId), eq(pause.habitId, params.id)))
					.orderBy(asc(pause.start))
					.all(),
		today: userToday(accountId, cookies.get('tz')),
		/** Something is logged: build or break is fixed (history policies, src/lib/rules/history.ts). */
		directionLocked: !isNew && habitLogged(params.id),
		/** Feelings past slips were logged with: removing one archives it. */
		usedFeelings: isNew ? [] : [...feelingsUsed(params.id)],
		/** Variants something was logged on (removing one archives it), and the archived ones, to bring back. */
		/** To turn on this device's reminders where a habit's is. */
		device: deviceTarget(accountId),
		usedVariants: isNew ? [] : [...variantsLogged(params.id)],
		archivedVariants: isNew ? [] : variantForms(params.id, true),
		/** Something was logged already: a rotation's plan has days to keep when the start moves. */
		hasLogs:
			!isNew &&
			!!db
				.select({ id: occurrence.id })
				.from(occurrence)
				.where(and(eq(occurrence.habitId, params.id), inArray(occurrence.status, ['done', 'skipped'])))
				.get(),
		/** Days done or skipped before today: a rotation that waits for a log brings up its next days from them. */
		pastDays: isNew ? [] : history(params.id, userToday(accountId, cookies.get('tz'))),
		types: getTaskTypes(accountId).map(({ key, name, description }) => ({ key, name, description }))
	};
});


export const actions: Actions = lockActions({
	save: async ({ request, locals, params, cookies }) => {
		let json: unknown;
		try {
			json = JSON.parse(String((await request.formData()).get('payload')));
		} catch {
			return fail(400, { error: 'Could not read the form.' });
		}
		const accountId = locals.account!.id;
		// A schedule edit applies from today on unless the editor says past days too.
		const applies = (json as { scheduleApplies?: unknown }).scheduleApplies === 'past' ? 'past' : 'today';
		// The checks and the save are shared with setup (src/lib/server/core/save.ts).
		const r = saveHabitChecked(accountId, params.id === 'new' ? null : params.id, json, userToday(accountId, cookies.get('tz')), applies);
		if ('notFound' in r) error(404, 'Habit not found');
		if ('error' in r) return fail(400, { error: r.error });
		const { id } = r;
		// Home screen shortcut, kept in Settings so the manifest can list it, by the same rule as every pin. A box left as
		// it was changes nothing, so a habit waiting for room takes none by being saved.
		const pin = (json as { pinned?: unknown }).pinned;
		if (typeof pin === 'boolean' && pin !== getSettings(accountId).pinned.includes(id) && (!pin || pinnable(accountId, id))) setPinned(accountId, id, pin);
		// A new one opens on its own page, where the rest of it can be set, with what to do next.
		const made = (json as { make?: unknown }).make;
		redirect(303, params.id === 'new' ? `/habits/${id}?added=${made === 'group' || made === 'routine' ? made : ''}` : '/habits');
	},
	/** Make a Task from inside the editor, from a Task type. Returns it so a Slot can use it. */
	/** Leaving the editor without saving: Tasks made in it that nothing uses go again, so no "Unused" ones pile up. */
	dropTasks: async ({ request, locals }) => {
		const f = await request.formData();
		return { dropped: dropUnusedTasks(locals.account!.id, f.getAll('id').map(String)) };
	},
	quickTask: async ({ request, locals }) => {
		const f = await request.formData();
		const name = String(f.get('name') ?? '').trim().slice(0, 120);
		if (!name) return fail(400, { taskError: 'Name the Task.' });
		const accountId = locals.account!.id;
		const settings = getSettings(accountId);
		const type =
			getTaskTypes(accountId).find((t) => t.key === String(f.get('type'))) ?? PLAIN_TASK_TYPES.at(-1)!;
		const areaId = String(f.get('areaId') ?? '');
		const units = getUnits(accountId);
		const metrics = metricsFromType(type, units, randomUUID);
		const id = saveTask(accountId, null, {
			name,
			notes: '',
			restTimerEnabled: type.restTimerEnabled,
			restTimerSeconds: 90,
			...rowWords(),
			...type.words,
			tags: [],
			metrics,
			parts: [],
			areaId: listAreas(accountId).some((a) => a.id === areaId) ? areaId : null,
			collectionIds: []
		});
		return {
			newTask: {
				id,
				name,
				repeats: metrics.some((m) => m.repeats),
				metrics: metrics
					.filter((m) => m.type === 'number' || m.type === 'count' || m.type === 'duration')
					.map((m) => ({ id: m.id, name: m.name, unit: m.unit || (m.type === 'duration' ? 'min' : ''), step: m.step ?? defaultStep(m.type, m.unit, units) }))
			}
		};
	},
	/**
	 * Raise targets now, by the habit's own step, without waiting for Today to suggest it: one raise, the same as
	 * accepting a suggestion (Target and Stretch in every Slot, or only in the ones sent as `slot`; past logs keep what
	 * they aimed for), with its Undo. With several Tasks to raise and none sent, nothing changes yet: it answers with the
	 * list to pick from.
	 */
	raiseNow: async ({ request, locals, params, cookies }) => {
		const accountId = locals.account!.id;
		const h = ownedHabit(accountId, params.id);
		if (!h) error(404);
		if (!h.progression) return fail(400, { error: 'Targets aren’t raised: set how much to raise them by first.' });
		const only = (await request.formData()).getAll('slot').map(String);
		const variants = db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, h.id), eq(variant.archived, false))).all();
		const lines = previewRaise(h.progression, variants.map((v) => v.id));
		if (!lines.length) return fail(400, { error: 'Targets aren’t raised: no Task under What you do has a number target yet.' });
		if (!only.length && lines.length > 1) return { pick: lines };
		const tz = cookies.get('tz');
		try {
			const { result, undo } = withSnapshot(accountId, h.id, () => raiseSome(appActor(accountId, tz), h, userToday(accountId, tz), only.length ? only : null));
			return { raised: fewLines(result.lines), left: result.left, undo };
		} catch (e) {
			if (e instanceof ActionError) return fail(400, { error: e.message });
			throw e;
		}
	},
	/** Identity created from inside the editor; the page adds it to the Habit. */
	identity: async ({ request, locals }) => {
		const statement = String((await request.formData()).get('statement') ?? '').trim().slice(0, 120);
		if (!statement) return fail(400, { error: 'Write the identity as a sentence.' });
		return { identityId: identityFor(locals.account!.id, statement), statement };
	},
	pause: async ({ request, locals, params, cookies }) => {
		const f = await request.formData();
		const h = ownedHabit(locals.account!.id, params.id);
		if (!h) error(404);
		const r = addPause(locals.account!.id, h.id, String(f.get('start') ?? ''), String(f.get('end') ?? ''), String(f.get('note') ?? ''), userToday(locals.account!.id, cookies.get('tz')));
		if ('error' in r) return fail(400, { error: r.error });
		return { paused: r.id };
	},
	/** Take a pause away. Returns what it was, so its Undo can put it back. */
	unpause: async ({ request, locals, cookies }) => {
		const p = removePause(locals.account!.id, String((await request.formData()).get('id') ?? ''), userToday(locals.account!.id, cookies.get('tz')));
		if (!p) return fail(404, { error: 'That pause is gone already.' });
		return { unpaused: { start: p.start, end: p.end, note: p.note ?? '' } };
	},
	archive: ({ locals, params, cookies }) => {
		archiveHabit(locals.account!.id, params.id, userToday(locals.account!.id, cookies.get('tz')));
		redirect(303, '/habits');
	},
	unarchive: ({ locals, params, cookies }) => {
		unarchiveHabit(locals.account!.id, params.id, userToday(locals.account!.id, cookies.get('tz')));
		return { unarchived: true };
	},
	delete: ({ locals, params, cookies }) => {
		const deleted = trash(locals.account!.id, 'habit', params.id, userToday(locals.account!.id, cookies.get('tz')));
		return deleted ? { deleted } : fail(404, { error: 'No such habit' });
	}
});
