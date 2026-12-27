// Conflict rules for the habit editor. Ids (H1, B2...) name each rule.
import { z } from 'zod';
import { DEFAULT_TRIGGERS, streakRuleForm, time, type HabitForm } from '../forms';
import { variantsIn, type Schedule } from '../engine/schedule';
import { isTracker } from '../engine/scoring';
import type { FieldEditor, FieldSpec } from '../bulk/fields';
import {
	check,
	defineRules,
	evaluate,
	exclusive,
	independent,
	isSet,
	normalize,
	onlyWhen,
	type FieldPath,
	type Issue
} from './core';
import { archive, definePolicies, display, locked, pastIssues, recompute, removedItems, unguarded, versioned } from './history';

export type SlotForm = HabitForm['variants'][number]['slots'][number];

export interface HabitCtx {
	/** Does this Task log anything per set? Unknown Tasks are given the benefit of the doubt. */
	taskRepeats?: (taskId: string) => boolean | undefined;
	/** Does this Task have Tasks inside it? Then its sets are rounds. */
	taskHasParts?: (taskId: string) => boolean | undefined;
}

const build = (h: HabitForm) => h.direction === 'build';
const brk = (h: HabitForm) => h.direction === 'break';
/** A group: a build habit whose days come from the habits inside it (G rules). */
const isGroupForm = (h: HabitForm) => h.schedule?.kind === 'group';
const notGroup = (h: HabitForm) => !isGroupForm(h);
/** A tracker (engine/scoring.ts): it keeps what you log, and nothing it logs is done or missed. */
const notTracker = (h: HabitForm) => !isTracker(h);
const BUILD_ONLY = 'Only build habits use this';
const TRACKER = 'A tracker only keeps what you log, so nothing is done or missed and it doesn’t use this';
const BREAK_ONLY = 'Only break habits use this';
/** A Slot a Minimum day leaves out has no Minimum of its own. */
const inMinimumDay = (s: SlotForm) => s.fromLevel !== 'target' && s.fromLevel !== 'stretch';
const NOT_IN_MINIMUM = 'It isn’t part of a Minimum day, so it has no Minimum numbers';
const LEVEL_SETS = 'A level’s own sets need a Task that logs something per set';
const NOT_GROUP = "A group's days come from the habits inside it, so it doesn't use this";

/** Times a habit comes up per week or month, when the Schedule says. */
function timesPer(h: HabitForm, period: 'week' | 'month'): number | null {
	const s = h.schedule;
	if (!s) return null;
	if (s.kind === 'group' || s.kind === 'follow' || s.kind === 'phases') return null;
	const perWeek =
		s.kind === 'weekly'
			? Object.keys(s.days).length
			: s.kind === 'frequency'
				? s.period === 'week'
					? s.times
					: s.times / 4.35
				: s.kind === 'interval'
					? 7 / s.every
					: s.step === 'week'
						? s.weekdays.length
						: null;
	if (perWeek === null) return null;
	return period === 'week' ? perWeek : perWeek * 4.35;
}

const hasTasks = (h: HabitForm) => h.variants.some((v) => v.slots.length > 0);
const hasNumberTarget = (h: HabitForm) => h.variants.some((v) => v.slots.some((s) => Object.keys(s.targets).length > 0));

export const habitRules = defineRules<HabitForm, HabitCtx>({
	name: independent,
	direction: independent,
	// T1: a group's days come from the habits inside it, so it is always judged.
	scoring: [onlyWhen(build, BUILD_ONLY, 'habit'), onlyWhen(notGroup, NOT_GROUP, 'habit')],
	notes: independent,
	startDate: independent,
	areaId: independent,
	identityIds: independent,
	reframe: independent,
	// G1: only build habits sit in groups and routines for now (break habits log slips, not days).
	// T4: a group or routine is judged from what is inside it, and a tracker is never judged.
	parentId: [onlyWhen(build, BUILD_ONLY, null), check((h) => isTracker(h) && !!h.parentId, 'A tracker counts nothing, so it can’t sit in a group or routine')],

	// B1: a break habit has no Schedule or Variants. G2: nor does a group; the habits inside it do.
	variants: [onlyWhen(build, BUILD_ONLY, []), onlyWhen(notGroup, 'A group has no Tasks of its own; the habits inside it do', [])],
	schedule: [
		onlyWhen(build, BUILD_ONLY, null),
		// R1: following a routine needs the routine it sits in.
		check((h) => h.schedule?.kind === 'follow' && !h.parentId, 'Pick the routine it sits in, or give it a schedule of its own'),
		// R2 (S4 for a habit that follows its routine): a Variant it never logs never comes up.
		check(
			(h) => {
				if (h.schedule?.kind !== 'follow') return false;
				const used = new Set(variantsIn(h.schedule as Schedule));
				return h.variants.some((v) => !used.has(v.id));
			},
			"A Variant isn't picked for any of the routine's Variants, so it never comes up",
			'warn'
		),
		// G3: the Minimum is fewer habits than the target.
		check(
			(h) => h.schedule?.kind === 'group' && h.schedule.minimum !== null && h.schedule.target !== null && h.schedule.minimum >= h.schedule.target,
			'The Minimum must be fewer habits than the target'
		),
		// S3: rotation weekdays only apply to a rotation by week, and it needs some.
		check(
			(h) => h.schedule?.kind === 'rotation' && h.schedule.step === 'week' && h.schedule.weekdays.length === 0,
			'Pick at least one weekday for a weekly rotation'
		),
		// S6: fixed weekdays with none picked never come up. A tracker's are when it asks, and none is "logged any day";
		// one empty phase among others is a rest phase.
		check(
			(h) =>
				notTracker(h) &&
				((h.schedule?.kind === 'weekly' && !Object.keys(h.schedule.days).length) ||
					(h.schedule?.kind === 'phases' && h.schedule.phases.every((p) => p.schedule.kind === 'weekly' && !Object.keys(p.schedule.days).length))),
			'No day is picked, so it never comes up. Pick at least one day',
			'warn'
		),
		// S4: these schedules only ever use one Variant.
		check(
			(h) => (h.schedule?.kind === 'frequency' || h.schedule?.kind === 'interval') && h.variants.length > 1,
			'This schedule uses one Variant; the others never come up. Use a rotation to take turns.',
			'warn'
		),
		// S7 (S4 for a rotation): a rotation has its own order of turns, and a Variant with no turn in it never comes up.
		check(
			(h) => h.schedule?.kind === 'rotation' && h.variants.some((v) => !variantsIn(h.schedule as Schedule).includes(v.id)),
			'A Variant takes no turn in the rotation, so it never comes up. Give it a turn, or remove it',
			'warn'
		),
		// P1: phases after one with no end never come.
		check(
			(h) => h.schedule?.kind === 'phases' && h.schedule.phases.slice(0, -1).some((p) => p.length === null),
			'Only the last phase can run on with no end; the phases after it would never come'
		),
		// P2 (S3 inside a phase): a weekly rotation in a phase needs weekdays.
		check(
			(h) => h.schedule?.kind === 'phases' && h.schedule.phases.some((p) => p.schedule.kind === 'rotation' && p.schedule.step === 'week' && p.schedule.weekdays.length === 0),
			'Pick at least one weekday for each weekly rotation'
		),
		// P3 (S4 for phases): a Variant no phase uses never comes up.
		check(
			(h) => {
				if (h.schedule?.kind !== 'phases') return false;
				const used = new Set(variantsIn(h.schedule as Schedule));
				return h.variants.some((v) => !used.has(v.id));
			},
			'A Variant isn\'t in any phase, so it never comes up',
			'warn'
		)
	],

	// H1: a time or a part of the day, not both. Old data keeps the time.
	'cue.time': [
		onlyWhen(build, BUILD_ONLY, null),
		exclusive('cue.range', 'Pick a time or a part of the day, not both', { wins: true })
	],
	'cue.range': [onlyWhen(build, BUILD_ONLY, null), exclusive('cue.time', 'Pick a time or a part of the day, not both', { fixed: 'kept the time, cleared the part of the day' })],
	'cue.place': [onlyWhen(build, BUILD_ONLY, null)],
	// Early is against a time.
	'cue.askEarly': [onlyWhen(build, BUILD_ONLY, null), onlyWhen((h) => !!(h.cue.time || h.cue.range), 'Set a time or a part of the day first', null)],
	// H2: stack after one thing. Old data keeps the habit.
	'cue.afterHabitId': [
		onlyWhen(build, BUILD_ONLY, null),
		exclusive('cue.afterText', 'Stack after a habit or after something else, not both', { wins: true })
	],
	'cue.afterText': [
		onlyWhen(build, BUILD_ONLY, null),
		exclusive('cue.afterHabitId', 'Stack after a habit or after something else, not both', {
			fixed: 'kept the habit it is stacked after, cleared the other cue'
		})
	],
	// H3: a reminder needs a moment to fire.
	remind: [onlyWhen(build, BUILD_ONLY, false), onlyWhen(notGroup, NOT_GROUP, false), onlyWhen((h) => !!(h.cue.time || h.cue.range || h.reminder?.time), 'Set a time or a part of the day first', false)],
	reminder: [onlyWhen(build, BUILD_ONLY, null)],

	// L1 is the streakRule type itself. S5: grace that can never run out.
	streakRule: [
		onlyWhen(build, BUILD_ONLY, { kind: 'neverTwice' }),
		// T2: a tracker has no streak, Levels, short days, misses, one-tap targets, raises or jar.
		onlyWhen(notTracker, TRACKER, { kind: 'neverTwice' }),
		check((h) => {
			if (h.streakRule.kind !== 'grace') return false;
			const n = timesPer(h, h.streakRule.period);
			return n !== null && h.streakRule.misses >= n;
		}, 'With this many grace misses the streak can never break. Lower the misses or use Consistency.', 'warn')
	],
	// L2, L3: Levels.
	// G4: a group's Minimum is a number of habits, set on its schedule.
	'levels.enabled': [onlyWhen(build, BUILD_ONLY, false), onlyWhen(notGroup, NOT_GROUP, false), onlyWhen(notTracker, TRACKER, false)],
	'levels.minimum': [onlyWhen((h) => build(h) && h.levels.enabled, 'Turn on Levels first', '')],
	'levels.target': [onlyWhen((h) => build(h) && h.levels.enabled, 'Turn on Levels first', '')],
	'levels.stretch': [onlyWhen((h) => build(h) && h.levels.enabled, 'Turn on Levels first', '')],
	// A day short of its target: counts at the Minimum (any log without Levels), or only in full.
	minimumCounts: [onlyWhen(build, BUILD_ONLY, true), onlyWhen(notTracker, TRACKER, true)],
	// Days nobody logged: break habits count slips, not days, so only build habits choose.
	// A tracker's days nobody logged are never missed: settling leaves them out like any ignored day.
	unlogged: [onlyWhen(build, BUILD_ONLY, 'missed'), onlyWhen(notGroup, NOT_GROUP, 'missed'), onlyWhen(notTracker, TRACKER, 'ignore')],
	// Today's button: a pick among the ways to log a habit with Tasks (src/lib/log/usual.ts); Minimum is a level.
	logButton: [
		onlyWhen(build, BUILD_ONLY, null),
		onlyWhen(notGroup, NOT_GROUP, null),
		onlyWhen(notTracker, TRACKER, null),
		onlyWhen(hasTasks, 'Only a habit with Tasks picks its button on Today', null),
		onlyWhen((h) => h.logButton !== 'minimum' || h.levels.enabled, 'Turn on Levels first', null)
	],
	// Any kind can be kept from keys without private access.
	private: [],
	// L4: progression raises targets, so it needs some.
	progression: [
		onlyWhen(build, BUILD_ONLY, null),
		onlyWhen(notGroup, NOT_GROUP, null),
		onlyWhen(notTracker, TRACKER, null),
		check((h) => !!h.progression && build(h) && !hasNumberTarget(h), 'Progression needs a number target on at least one Slot')
	],
	'bundle.reward': [onlyWhen(build, BUILD_ONLY, '')],
	'bundle.strict': [onlyWhen((h) => build(h) && !!h.bundle.reward, 'Name what you pair it with first', false)],
	prep: [onlyWhen(build, BUILD_ONLY, [])],
	'reward.celebrate': [onlyWhen(build, BUILD_ONLY, false)],
	'reward.message': [onlyWhen(build, BUILD_ONLY, '')],
	'reward.jar': [onlyWhen(build, BUILD_ONLY, null), onlyWhen(notTracker, TRACKER, null)],

	// B3: break habits only. B4 (quit vs limit) is the nullable limit itself.
	'ifThen.when': [onlyWhen(brk, BREAK_ONLY, '')],
	'ifThen.then': [onlyWhen(brk, BREAK_ONLY, '')],
	'ifThen.habitId': [onlyWhen(brk, BREAK_ONLY, null)],
	slipMeans: [onlyWhen(brk, BREAK_ONLY, '')],
	triggers: [onlyWhen(brk, BREAK_ONLY, DEFAULT_TRIGGERS)],
	cost: [onlyWhen(brk, BREAK_ONLY, null)],
	// L5: the taper can't go below its own floor.
	limit: [
		onlyWhen(brk, BREAK_ONLY, null),
		check(
			(h) => !!h.limit?.taper && (h.limit.taper.floor ?? 0) > h.limit.max,
			'The lowest limit must be at or below the starting limit'
		),
		check((h) => h.limit?.days?.length === 0, 'Pick at least one day any are allowed on'),
		check((h) => !!h.limit?.hours && !h.limit.hours.from && !h.limit.hours.to, 'Say from when, until when, or both')
	]
});

export interface SlotCtx extends HabitCtx {
	habit: HabitForm;
}

const sameKey = (a: Record<string, number>, b: Record<string, unknown> | string[]) =>
	Object.keys(a).filter((k) => (Array.isArray(b) ? b.includes(k) : k in b));

export const slotRules = defineRules<SlotForm, SlotCtx>({
	id: independent,
	// F1: a Slot is a fixed Task or a Fill rule. Old data keeps the Task.
	taskId: [exclusive('fillRule', 'A Slot uses a fixed Task or a Fill rule, not both', { wins: true })],
	fillRule: [
		exclusive('taskId', 'A Slot uses a fixed Task or a Fill rule, not both', { fixed: 'kept the fixed Task, cleared the Fill rule' }),
		// F2, F3: rules that can never match or never apply.
		check(
			(s) => !!s.fillRule && sameKey(s.fillRule.must, s.fillRule.mustNot).length > 0,
			'A tag can\'t be in both "Must have" and "Must not have"'
		),
		check(
			(s) => !!s.fillRule && s.fillRule.prefer.some((t) => t in s.fillRule!.mustNot),
			'A preferred tag is also in "Must not have", so it never applies',
			'warn'
		)
	],
	// F4: sets need something logged per set, or Tasks inside to repeat in rounds.
	sets: [
		onlyWhen(
			(s, c) => !s.taskId || c.taskRepeats?.(s.taskId) !== false || c.taskHasParts?.(s.taskId) === true,
			'Sets need a Task that logs something per set, or has Tasks inside it to repeat in rounds',
			null
		)
	],
	// T2: a tracker has no goal to aim for.
	targets: [onlyWhen((_s, c) => notTracker(c.habit), TRACKER, {})],
	minTargets: [onlyWhen((_s, c) => c.habit.levels.enabled, 'Turn on Levels first', {}), onlyWhen(inMinimumDay, NOT_IN_MINIMUM, {})],
	stretchTargets: [onlyWhen((_s, c) => c.habit.levels.enabled, 'Turn on Levels first', {})],
	// A level's own sets: rows to log, so not a Task whose sets are rounds of the Tasks inside it.
	minSets: [
		onlyWhen((_s, c) => c.habit.levels.enabled, 'Turn on Levels first', null),
		onlyWhen((s, c) => !s.taskId || c.taskRepeats?.(s.taskId) !== false, LEVEL_SETS, null),
		onlyWhen(inMinimumDay, NOT_IN_MINIMUM, null)
	],
	stretchSets: [onlyWhen((_s, c) => c.habit.levels.enabled, 'Turn on Levels first', null), onlyWhen((s, c) => !s.taskId || c.taskRepeats?.(s.taskId) !== false, LEVEL_SETS, null)],
	// Which levels it is part of (engine/levels.ts): only a habit with levels has them.
	fromLevel: [onlyWhen((_s, c) => c.habit.levels.enabled, 'Turn on Levels first', null)],
	// Its own time of day (engine/moments.ts): a tracker is never due, so it has no times to be done at.
	time: [onlyWhen((_s, c) => notTracker(c.habit), TRACKER, null)]
});

export interface HabitCheck {
	form: HabitForm;
	/** Problems that stop a save. */
	errors: Issue[];
	/** Probably a mistake, but allowed. */
	warnings: Issue[];
	/** What `resolve` changed in old data, for a one-line note. */
	fixed: string[];
}

/**
 * Clean a habit and check it. Values that can't apply are cleared silently; conflicts
 * are returned. With `resolve`, conflicts in old data are fixed by each rule's winner.
 */
export function checkHabit(input: HabitForm, ctx: HabitCtx = {}, opts: { resolve?: boolean } = {}): HabitCheck {
	const top = normalize(habitRules, input, ctx, opts);
	let form = top.form;
	const fixed = [...top.fixed];
	const issues = evaluate(habitRules, form, ctx);
	form = {
		...form,
		variants: form.variants.map((v, vi) => ({
			...v,
			slots: v.slots.map((s, si) => {
				const sc: SlotCtx = { ...ctx, habit: form };
				const n = normalize(slotRules, s, sc, opts);
				fixed.push(...n.fixed);
				issues.push(...evaluate(slotRules, n.form, sc, `variants.${vi}.slots.${si}.`));
				return n.form;
			})
		}))
	};
	return {
		form,
		errors: issues.filter((i) => i.severity === 'block'),
		warnings: issues.filter((i) => i.severity === 'warn'),
		fixed: [...new Set(fixed)]
	};
}

// ---------- history: what an edit may do to data already logged (rules/history.ts) ----------

const RECOUNT = 'Logs stay as they are; past days are judged again under the new setting';

export const habitPast = definePolicies<HabitForm>({
	name: display(),
	// Build habits log days and break habits log slips: switching would hide one or the other.
	direction: locked('This habit has logs. Build habits keep days and break habits keep slips, so switching would hide them. Make a new habit instead'),
	// Habit and tracker keep the same days, so switching only judges them again.
	scoring: recompute('What you logged stays. Streaks, misses and counts are worked out again; a tracker drops targets, Levels, the streak rule and raises'),
	notes: display(),
	startDate: recompute('Days before a later start stop counting; an earlier start counts the days in between'),
	areaId: display(),
	parentId: recompute("A group's or routine's past days are counted again from the habits inside it now"),
	identityIds: recompute('Identity votes are counted again from the days done'),
	reframe: display(),
	slipMeans: display('Past slips stay as they were logged'),
	variants: versioned('Past days keep the Variant they were logged on: one with logs is archived, not removed'),
	schedule: versioned('Earlier days keep the schedule they had, unless the change applies to past days too'),
	'cue.time': display(),
	'cue.range': display(),
	'cue.askEarly': display(),
	'cue.place': display(),
	'cue.afterHabitId': display(),
	'cue.afterText': display(),
	remind: display(),
	reminder: display(),
	streakRule: recompute('Streaks are worked out again from the days logged'),
	'levels.enabled': recompute(RECOUNT),
	'levels.minimum': display(),
	'levels.target': display(),
	'levels.stretch': display(),
	minimumCounts: recompute(RECOUNT),
	unlogged: recompute('Days nobody logged are counted again: as missed, or left out'),
	logButton: display(),
	private: display(),
	progression: display('A raise changes targets from then on; past logs keep the targets they aimed for'),
	'bundle.reward': display(),
	'bundle.strict': display(),
	prep: display(),
	'reward.celebrate': display(),
	'reward.message': display(),
	'reward.jar': recompute('The jar is filled again from the days done, at the new amount'),
	'ifThen.when': display(),
	'ifThen.then': display(),
	'ifThen.habitId': display(),
	triggers: archive('Slips store the feeling, not its word: a renamed feeling is renamed in past slips too, and one removed after a slip used it is archived'),
	cost: unguarded("Money saved uses today's price for every day, so a new price changes past savings"),
	limit: versioned('A changed limit applies from today; past days keep the limit they had')
});

export const slotPast = definePolicies<SlotForm>({
	id: locked('Logs point at a Slot by its id'),
	taskId: versioned('Past logs keep the Task and targets they had'),
	fillRule: versioned('Past days keep the Tasks picked for them'),
	sets: versioned('Past logs keep the sets they aimed for'),
	fromLevel: versioned('Past logs keep the levels each Task was part of'),
	time: versioned('Past logs keep the times they had'),
	targets: versioned('Past logs keep the targets they aimed for'),
	minTargets: versioned('Past logs keep the targets they aimed for'),
	stretchTargets: versioned('Past logs keep the targets they aimed for'),
	minSets: versioned('Past logs keep the sets they aimed for'),
	stretchSets: versioned('Past logs keep the sets they aimed for')
});

/** Feelings an edit removes: archived when a slip used them, deleted otherwise. */
export function removedTriggers(
	before: Pick<HabitForm, 'triggers'>,
	after: Pick<HabitForm, 'triggers'>,
	used: ReadonlySet<string> | readonly string[]
): { archive: string[]; drop: string[] } {
	const usedSet = new Set(used);
	return removedItems(habitPast, before as HabitForm, after as HabitForm, (_, id) => usedSet.has(id)).triggers;
}

/** Edits of a habit refused because of what is logged (build or break, once logged). */
export function checkHabitPast(before: HabitForm, after: HabitForm, logged: boolean): Issue[] {
	return pastIssues(habitPast, before, after, logged).map((i) => ({ path: i.path, reason: i.reason, severity: 'block' as const, rule: 'check' as const }));
}

export { isSet };

// ---------- bulk: fields many habits can be set to at once (src/lib/bulk) ----------

/**
 * A field bulk editing can set on many habits at once: its label, its input (one Zod schema for
 * the app, the API and the MCP server) and how the app asks for it: one input (`editor`), or
 * several that make up one value (`fields` and `value`, a streak rule's kind and its number).
 * The conflict rules above decide which habits it can't apply to. Its history policy must be
 * `display` (past days don't care) or `recompute` (what is worked out from the logs is worked
 * out again, and the preview says so); bulk.test.ts checks both. A new one is one entry here.
 */
export type BulkField = { label: string; input: z.ZodType } & (
	| { editor: FieldEditor }
	| { fields: FieldSpec[]; value: (values: Record<string, unknown>) => unknown }
);

const grace = { key: 'kind', is: ['grace'] };

export const habitBulk = {
	areaId: {
		label: 'Area',
		input: z.string().trim().min(1).max(200).nullable().describe('Area id or name; null takes the habits out of their Area.'),
		editor: { kind: 'select', source: 'areas', empty: 'No Area' }
	},
	remind: {
		label: 'Reminders',
		input: z.boolean().describe('Push a reminder at the cue time: true or false.'),
		editor: { kind: 'toggle', on: 'On', off: 'Off' }
	},
	streakRule: {
		label: 'Streak rule',
		input: streakRuleForm.describe(
			'How the streak counts misses: {kind: "neverTwice"} (one miss is forgiven), {kind: "strict"} (any miss resets it), {kind: "grace", misses: 1-15, period: "week" | "month"} (a few misses allowed), or {kind: "consistency", days: 7-365} (% done over the last N days, no streak).'
		),
		fields: [
			{
				key: 'kind',
				label: 'How the streak counts',
				kind: 'choice',
				options: [
					{ value: 'neverTwice', label: 'Never miss twice: one miss is forgiven' },
					{ value: 'strict', label: 'Strict: any miss resets it' },
					{ value: 'grace', label: 'Grace days: a few misses allowed' },
					{ value: 'consistency', label: 'Consistency: % done, no streak' }
				],
				initial: 'neverTwice'
			},
			{ key: 'misses', label: 'Misses', kind: 'number', min: 1, max: 15, initial: 1, when: grace },
			{
				key: 'period',
				label: 'Per',
				kind: 'choice',
				options: [
					{ value: 'week', label: 'week' },
					{ value: 'month', label: 'month' }
				],
				initial: 'week',
				when: grace
			},
			{ key: 'days', label: 'Over the last N days', kind: 'number', min: 7, max: 365, initial: 30, when: { key: 'kind', is: ['consistency'] } }
		],
		value: (v) =>
			v.kind === 'grace'
				? { kind: 'grace', misses: Number(v.misses), period: v.period }
				: v.kind === 'consistency'
					? { kind: 'consistency', days: Number(v.days) }
					: { kind: v.kind }
	},
	unlogged: {
		label: "Days you don't log",
		input: z.enum(['missed', 'ignore']).describe('"missed": a due day nobody logged counts as missed once it is over. "ignore": only what you log counts.'),
		editor: {
			kind: 'choice',
			options: [
				{ value: 'missed', label: 'Count as missed once the day is over' },
				{ value: 'ignore', label: "Don't count them: only what you log counts" }
			],
			initial: 'missed'
		}
	},
	'levels.enabled': {
		label: 'Levels',
		input: z.boolean().describe('Levels (Minimum / Target / Stretch) on or off. Off is refused for a habit whose Slots have Minimum or Stretch numbers: its editor takes them away with it.'),
		editor: { kind: 'toggle', on: 'On', off: 'Off' }
	},
	'cue.time': {
		label: 'Cue time',
		input: time.nullable().describe('A time like "07:30", or null to clear it. A habit with a part of the day is left as it is unless cue.range: null comes too.'),
		fields: [{ key: 'time', label: 'Cue time', kind: 'text', placeholder: '07:30', optional: true }],
		value: (v) => (typeof v.time === 'string' && v.time.trim() ? v.time.trim() : null)
	},
	'cue.range': {
		label: 'Part of the day',
		input: z.string().trim().min(1).max(40).nullable().describe('A part of the day by name (Settings → parts of the day), or null to clear it. A habit with a cue time is left as it is unless cue.time: null comes too.'),
		editor: { kind: 'select', source: 'ranges', empty: 'None' }
	}
} satisfies Partial<Record<FieldPath<HabitForm>, BulkField>>;

export type HabitBulkField = keyof typeof habitBulk;
