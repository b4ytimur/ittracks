// Shapes the editors send to the server. Shared by the browser (types) and the server (validation).
import { z } from 'zod';
import { reminderForm } from './reminder';
import { metricTypes } from './metric-types';
import { optionForm, type ChoiceOption } from './options';
import { SAME_DAY, SCORINGS } from './engine/scoring';
import { LOG_BUTTONS } from './log/usual';

const id = z.string().uuid();
/** The rule for a name of a habit or Task, shared by the editors and rename in place. */
export const name = z.string().trim().min(1, 'A name is required').max(120, 'Keep names to 120 characters or fewer');

/** Notes are Markdown (src/lib/markdown.ts): room for real instructions or a journal entry. */
export const NOTE_MAX = 20000;

/** How a long text field picks the day's prompt. */
export const PROMPT_ORDERS = { order: 'In order, one a day', random: 'Random each day' } as const;

const goals = z.record(z.string(), z.number()).default({});

/** One part of a Task: a private step, or a Library Task inside it. */
export const partForm = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('step'), id, name }),
	z.object({
		kind: z.literal('task'),
		id,
		taskId: id,
		sets: z.number().int().min(0).max(50).nullable().default(null),
		targets: goals,
		minTargets: goals,
		stretchTargets: goals
	})
]);
export type PartForm = z.infer<typeof partForm>;

export const taskForm = z.object({
	name,
	notes: z.string().max(NOTE_MAX).default(''),
	restTimerEnabled: z.boolean(),
	restTimerSeconds: z.number().int().min(5).max(3600),
	/** Its own words: one row of it, several, and the clock between two. */
	rowOne: z.string().trim().min(1, 'One row needs a word').max(20).default('set'),
	rowMany: z.string().trim().min(1, 'Several rows need a word').max(20).default('sets'),
	betweenName: z.string().trim().min(1, 'The clock needs a word').max(20).default('Rest'),
	tags: z.array(z.object({ name: z.string().trim().min(1).max(40), level: z.number().int().min(1).max(99) })),
	metrics: z.array(
		z.object({
			id,
			name,
			type: z.enum(metricTypes),
			unit: z.string().trim().max(20).default(''),
			repeats: z.boolean(),
			/** In a row it is written after a ×: "60 kg × 8". */
			times: z.boolean().default(false),
			/** Which way is better; null is more. */
			better: z.enum(['more', 'less']).nullable().default(null),
			/** A number logged again the same day: added to it (coffees) or put in its place (weight). */
			sameDay: z.enum(SAME_DAY).default('add'),
			/** Choice field: its options. Logs store the option's id, so a rename keeps past values. */
			choices: z.array(optionForm).default([]),
			prefill: z.enum(['last', 'target', 'blank']).default('last'),
			step: z.number().positive().max(10000).nullable().default(null),
			required: z.boolean().default(false),
			quick: z.boolean().default(true),
			/** Text field: several lines of Markdown, shown as a note box on the log screen. */
			long: z.boolean().default(false),
			/** Choice field: a log picks several options, each with its minutes (the focus timer's parts). */
			several: z.boolean().default(false),
			/** Long text field: what a new log starts with, e.g. "## Wins" and "## Lessons". */
			starter: z.string().max(2000).default(''),
			/** Long text field: one prompt shows each day and is saved with the answer. */
			prompts: z.array(z.string().trim().min(1).max(200)).max(100).default([]),
			promptOrder: z.enum(['order', 'random']).default('order'),
			/** Choice field: a number for each option, by its id (Great = 5 ... Bad = 1), so Stats can chart it. */
			scores: z.record(z.string(), z.number().min(-1000).max(1000)).default({})
		})
	),
	/**
	 * What sits inside this Task, in order: private steps (a tick box, hidden from the
	 * Library; the id is the step's own) and Library Tasks with their own sets and targets.
	 * Sets on a Task with parts and no per-set fields are rounds. See engine/parts.ts.
	 */
	parts: z.array(partForm).max(50).default([]),
	areaId: id.nullable().default(null),
	/** Hand-picked Collections this Task is in. */
	collectionIds: z.array(id).default([])
});
export type MetricForm = TaskForm['metrics'][number];
/** Units of a level read off at a moment (a pulse, a pressure, a share, a weigh-in), not an amount done. */
const LEVEL_UNITS = ['%', '‰', '°', '°c', '°f', 'bpm', 'mmhg', 'kg', 'lb', 'lbs', 'mg/dl', 'mmol/l', 'rpe'];
/** Names of such a level, for a field with no unit: a rating, a mood, a heart rate. */
const LEVEL_NAME = /\b(rpe|hr|heart rate|pulse|pressure|systolic|diastolic|top|bottom|weight|mood|energy|score|rating|level|glucose|temperature|retention)\b/i;
/**
 * What a number logged a second time the same day does by default: an amount done adds up (glasses, minutes, km), a
 * level read off replaces (a weigh-in, a pulse, a %).
 */
export const sameDayFor = (m: { name: string; unit: string }): 'add' | 'replace' => {
	const unit = m.unit.trim().toLowerCase();
	return LEVEL_UNITS.includes(unit) || (!unit && LEVEL_NAME.test(m.name)) ? 'replace' : 'add';
};
/** Notes and journal options a new Metric starts with: one line, no prompts, no numbers. */
/** What a new Task's words are. */
export const rowWords = () => ({ rowOne: 'entry', rowMany: 'entries', betweenName: 'Pause' });
/** What a new field has besides its name, type and unit. */
export const noteDefaults = (): Pick<MetricForm, 'long' | 'several' | 'starter' | 'prompts' | 'promptOrder' | 'scores' | 'times' | 'better' | 'sameDay'> => ({
	times: false,
	better: null,
	sameDay: 'add',
	long: false,
	several: false,
	starter: '',
	prompts: [],
	promptOrder: 'order',
	scores: {}
});
export type TaskForm = z.infer<typeof taskForm>;

export const fillRule = z.object({
	must: z.record(z.string(), z.number().int().min(1).max(99)).default({}),
	mustNot: z.record(z.string(), z.number().int().min(0).max(99)).default({}),
	prefer: z.array(z.string()).default([])
});

/** How a habit judges its day from the habits inside it: all of them (target null) or `target`. */
const rollupRule = z.object({
	target: z.number().int().min(1).max(100).nullable(),
	minimum: z.number().int().min(1).max(100).nullable()
});
/** A routine's rule, on any schedule of its own (absent: all of them, no Minimum). */
const routine = { rollup: rollupRule.optional() };

// Schedules with days of their own. A phase runs one of these; a habit can use one directly.
const weeklySchedule = z.object({ kind: z.literal('weekly'), days: z.record(z.string(), id) });
const frequencySchedule = z.object({
	kind: z.literal('frequency'),
	times: z.number().int().min(1).max(31),
	period: z.enum(['week', 'month']),
	variantId: id
});
const intervalSchedule = z.object({
	kind: z.literal('interval'),
	every: z.number().int().min(1).max(365),
	start: z.string().date(),
	variantId: id
});
const rotationSchedule = z.object({
	kind: z.literal('rotation'),
	step: z.enum(['variant', 'week']),
	order: z.array(z.object({ variantId: id, restDays: z.number().int().min(0).max(30) })).min(1),
	onMiss: z.enum(['wait', 'skip']),
	weekdays: z.array(z.number().int().min(0).max(6)),
	start: z.string().date()
});
export const plainSchedule = z.discriminatedUnion('kind', [weeklySchedule, frequencySchedule, intervalSchedule, rotationSchedule]);
export type PlainScheduleForm = z.infer<typeof plainSchedule>;

/** One phase: a schedule that runs for `length` days or weeks, or with no end (null, last only). */
export const phaseForm = z.object({
	length: z.number().int().min(1).max(520).nullable(),
	unit: z.enum(['day', 'week']),
	schedule: plainSchedule
});
export type PhaseForm = z.infer<typeof phaseForm>;

const schedule = z.discriminatedUnion('kind', [
	weeklySchedule.extend(routine),
	frequencySchedule.extend(routine),
	intervalSchedule.extend(routine),
	rotationSchedule.extend(routine),
	// Schedules one after another from `start` (see engine/schedule.ts).
	z.object({ kind: z.literal('phases'), start: z.string().date(), phases: z.array(phaseForm).min(1).max(20), ...routine }),
	// A group of habits: due when one inside is due; done when all (target null) or `target` are done.
	z.object({ kind: z.literal('group'), ...rollupRule.shape }),
	// Inside a routine: due whenever the routine is (only on its Variants in `on`, when set), with
	// the Variant `map` pairs with the routine's that day, else `variantId` (see engine/schedule.ts).
	z.object({
		kind: z.literal('follow'),
		variantId: id,
		on: z.array(id).max(50).nullable(),
		map: z
			.record(id, id)
			.refine((m) => Object.keys(m).length <= 50, 'Pair at most 50 of the routine\'s Variants')
			.optional(),
		...routine
	})
]);
export type ScheduleForm = z.infer<typeof schedule>;

export const time = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Use a time like 07:30');
const shortText = z.string().trim().max(120);

export const cueForm = z.object({
	time: time.nullable().default(null),
	place: shortText.nullable().default(null),
	afterHabitId: id.nullable().default(null),
	afterText: shortText.nullable().default(null),
	range: z.string().trim().max(40).nullable().default(null),
	askEarly: z
		.number()
		.int()
		.min(1)
		.max(12)
		.nullable()
		.default(null)
		.describe('Hours, or null (never). A tap in the app that logs it today longer than this before its time or part of the day asks first. For what must not be taken early, such as medicine.')
});
export type CueForm = z.infer<typeof cueForm>;
export const emptyCue = (): CueForm => ({ time: null, place: null, afterHabitId: null, afterText: null, range: null, askEarly: null });

export const streakRuleForm = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('strict') }),
	z.object({ kind: z.literal('neverTwice') }),
	z.object({
		kind: z.literal('grace'),
		misses: z.number().int().min(1).max(15),
		period: z.enum(['week', 'month'])
	}),
	z.object({ kind: z.literal('consistency'), days: z.number().int().min(7).max(365) })
]);

export const levelsForm = z.object({
	enabled: z.boolean(),
	minimum: shortText.default(''),
	target: shortText.default(''),
	stretch: shortText.default('')
});
export type LevelsForm = z.infer<typeof levelsForm>;
export const defaultLevels = (): LevelsForm => ({ enabled: false, minimum: '', target: '', stretch: '' });

export const ifThenForm = z.object({
	when: shortText.default(''),
	then: shortText.default(''),
	habitId: id.nullable().default(null)
});
export type IfThenForm = z.infer<typeof ifThenForm>;

export const bundleForm = z.object({ reward: shortText.default(''), strict: z.boolean().default(false) });
export const rewardForm = z.object({
	celebrate: z.boolean().default(false),
	message: shortText.default(''),
	jar: z
		.object({ amount: z.number().positive().max(1_000_000), unit: z.string().trim().max(20), goal: shortText })
		.nullable()
		.default(null)
});
export const costForm = z.object({
	amount: z.number().positive().max(1_000_000),
	unit: z.string().trim().max(20),
	perDay: z.number().positive().max(10_000).nullable().default(null)
});
/** A limit as a person sets it; what is kept adds the day it starts and what it was before (engine/limit.ts). */
export const limitRuleForm = z.object({
	max: z.number().int().min(0).max(1000),
	period: z.enum(['day', 'week']),
	taper: z
		.object({
			by: z.number().int().min(1).max(100),
			every: z.enum(['week', 'month']),
			floor: z.number().int().min(0).max(1000).default(0)
		})
		.nullable()
		.default(null),
	/** The weekdays any are allowed on, 0 is Monday; null: every day. */
	days: z.array(z.number().int().min(0).max(6)).max(7).nullable().default(null),
	/** The hours any are allowed in; null: all day. */
	hours: z.object({ from: time.nullable().default(null), to: time.nullable().default(null) }).nullable().default(null)
});
export const limitForm = limitRuleForm.extend({ start: z.string().date() });
export const progressionForm = z.object({
	after: z.number().int().min(2).max(60),
	/** A percentage, or a number of steps: each field's own +/- step, in its own unit. */
	by: z.number().positive().max(1000),
	// 'amount' is the old name for steps, still read from templates and backups.
	unit: z.preprocess((v) => (v === 'amount' ? 'steps' : v), z.enum(['percent', 'steps']))
});
export type RewardForm = z.infer<typeof rewardForm>;

/**
 * The feelings a new break habit offers. Fixed ids: an option id only has to be unique within its
 * habit's list, and a constant keeps the editor's default from changing on every render.
 */
export const DEFAULT_TRIGGERS: readonly ChoiceOption[] = [
	{ id: '8ee13388-f221-491d-a043-21f42abeea8c', name: 'Bored' },
	{ id: '429612bf-4d34-4480-b3a4-b380c57d2bfa', name: 'Stressed' },
	{ id: '25161aa7-0837-4363-b0c3-c13b15d33c65', name: 'Tired' },
	{ id: '883eb337-8935-47d1-84c4-8d21247fb80f', name: 'Social' },
	{ id: 'b1ddacee-965e-4e7b-8001-55fa76a09892', name: 'After a meal' }
];
export const defaultTriggers = (): ChoiceOption[] => DEFAULT_TRIGGERS.map((o) => ({ ...o }));

export const habitForm = z
	.object({
		name,
		direction: z.enum(['build', 'break']),
		/** A build habit's days: done, skipped or missed ('habit'), or only what is logged ('track'). See engine/scoring.ts. */
		scoring: z.enum(SCORINGS).default('habit'),
		notes: z.string().max(NOTE_MAX).default(''),
		startDate: z.string().date(),
		variants: z.array(
			z.object({
				id,
				name,
				slots: z.array(
					z.object({
						id,
						taskId: id.nullable(),
						fillRule: fillRule.nullable(),
						sets: z.number().int().min(0).max(50).nullable(),
						targets: z.record(z.string(), z.number()).default({}),
						minTargets: z.record(z.string(), z.number()).default({}),
						stretchTargets: z.record(z.string(), z.number()).default({}),
						/** Sets at the Minimum and Stretch; none asks for the Target's. */
						minSets: z.number().int().min(1).max(50).nullish(),
						stretchSets: z.number().int().min(1).max(50).nullish(),
						/** The lowest level it is part of (src/lib/engine/levels.ts); none goes by its numbers. */
						fromLevel: z.enum(['minimum', 'target', 'stretch']).nullish(),
						/** Its own time of day (src/lib/engine/moments.ts); none goes by the habit's cue. */
						time: time.nullish()
					})
				)
			})
		),
		schedule: schedule.nullable(),
		cue: cueForm.default(emptyCue),
		streakRule: streakRuleForm.default({ kind: 'neverTwice' }),
		minimumCounts: z.boolean().default(true),
		levels: levelsForm.default(defaultLevels),
		/** Today's button (src/lib/log/usual.ts); null is the usual. */
		logButton: z.enum(LOG_BUTTONS).nullable().default(null),
		/** Kept from keys without private access (src/lib/server/core/private.ts). */
		private: z.boolean().default(false),
		remind: z.boolean().default(false),
		reminder: reminderForm.nullable().default(null),
		identityIds: z.array(id).default([]),
		ifThen: ifThenForm.default({ when: '', then: '', habitId: null }),
		/** Break habit: what counts as a slip, in your words, so logging one (or an assistant) knows. */
		slipMeans: z.string().trim().max(200).default(''),
		/** Feelings a slip can be logged with. A slip stores the feeling's id, so a rename keeps past slips. */
		triggers: z.array(optionForm).max(20).default(defaultTriggers),
		reframe: shortText.default(''),
		bundle: bundleForm.default({ reward: '', strict: false }),
		prep: z.array(z.string().trim().min(1).max(120)).max(20).default([]),
		reward: rewardForm.default({ celebrate: false, message: '', jar: null }),
		cost: costForm.nullable().default(null),
		limit: limitForm.nullable().default(null),
		progression: progressionForm.nullable().default(null),
		areaId: id.nullable().default(null),
		/** The group or routine this habit sits in, or null. */
		parentId: id.nullable().default(null),
		/** A due day that ends with no log: counted as missed (the default), or ignored. */
		unlogged: z.enum(['missed', 'ignore']).optional()
	})
	.superRefine((h, ctx) => {
		if (h.direction === 'build' && h.variants.length === 0 && h.schedule?.kind !== 'group')
			ctx.addIssue({ code: 'custom', message: 'A build habit needs at least one Variant' });
		if (h.direction === 'build' && !h.schedule)
			ctx.addIssue({ code: 'custom', message: 'A build habit needs a Schedule' });
	});
export type HabitForm = z.infer<typeof habitForm>;

/** First readable message from a failed parse. */
/** What a field is called in a message, by its key: the words a person sees on the page. */
const FIELD_WORDS: Record<string, string> = {
	name: 'The name',
	notes: 'The notes',
	restTimerSeconds: 'The pause between rows',
	rowOne: 'The word for one row',
	rowMany: 'The word for several rows',
	betweenName: 'The word for the pause',
	tags: 'Tags',
	metrics: 'Fields',
	unit: 'A unit',
	choices: 'Options',
	step: 'The step',
	starter: 'The starter text',
	prompts: 'A prompt',
	scores: 'A score',
	parts: 'What is inside',
	sets: 'Sets',
	targets: 'A target',
	minTargets: 'A Minimum',
	stretchTargets: 'A Stretch',
	minSets: 'The Minimum sets',
	stretchSets: 'The Stretch sets',
	variants: 'Variants',
	slots: 'A Slot',
	schedule: 'The schedule',
	cue: 'The cue',
	levels: 'The levels',
	minimum: 'The Minimum',
	target: 'The Target',
	stretch: 'The Stretch',
	identities: 'Identities',
	reframe: 'The reframe line',
	ifThen: 'The if-then plan',
	slipMeans: 'What counts as a slip',
	when: 'The “If I” part',
	then: 'The “then I will” part',
	cost: 'The cost',
	reward: 'The reward',
	message: 'The message',
	goal: 'The goal',
	prep: 'A step the day before',
	triggers: 'A feeling',
	times: 'How many times',
	every: 'How many days apart',
	days: 'The days',
	time: 'The time',
	place: 'The place',
	after: 'What it comes after',
	afterText: 'What it comes after',
	start: 'The start date',
	end: 'The end date',
	length: 'A phase’s length',
	restDays: 'The rest days',
	misses: 'The grace misses', max: 'The limit', floor: 'The lowest limit', by: 'How much it changes by', amount: 'The amount', perDay: 'Slips a day before you started', variantId: 'The Variant',
	description: 'The description',
	label: 'The question',
	formula: 'The formula',
	color: 'The colour',
	icon: 'The icon'
};
/** Words for a key inside another, where its own name would mislead: the parent's key, a dot, the key. */
const PATH_WORDS: Record<string, string> = {
	'progression.after': 'How many times in a row before a raise',
	'progression.by': 'How much a raise adds',
	'cost.perDay': 'The cost a day',
	'jar.goal': 'What you are saving for',
	'reward.message': 'The message',
	'cue.after': 'What it comes after',
	'phases.length': 'A phase’s length'
};
const words = (path: PropertyKey[]): string => {
	const keys = path.filter((p): p is string => typeof p === 'string');
	const key = keys.at(-1);
	if (!key) return 'This';
	const parent = keys.at(-2);
	return (parent && PATH_WORDS[`${parent}.${key}`]) ?? FIELD_WORDS[key] ?? key.replace(/([a-z])([A-Z])/g, '$1 $2').replace(/^./, (c) => c.toUpperCase());
};
/** The checks' own words where they wrote some; otherwise what is wrong and with what, in a sentence. */
export function friendlyIssue(i: z.core.$ZodIssue): string {
	const own = !/^(Too (small|big):|Invalid (input|option|UUID|string|number|type|date|format)|Expected )/.test(i.message ?? '') && i.message;
	if (own) return i.message;
	const what = words(i.path);
	const iss = i as z.core.$ZodIssue & { origin?: string; minimum?: number | bigint; maximum?: number | bigint };
	switch (i.code) {
		case 'too_small':
			if (iss.origin === 'string') return Number(iss.minimum) <= 1 ? `${what} can’t be empty.` : `${what} needs at least ${iss.minimum} characters.`;
			if (iss.origin === 'array' || iss.origin === 'set') return `${what} needs at least ${iss.minimum}.`;
			return `${what} must be ${iss.minimum} or more.`;
		case 'too_big':
			if (iss.origin === 'string') return `${what} can be ${iss.maximum} characters at most.`;
			if (iss.origin === 'array' || iss.origin === 'set') return `${what} can hold ${iss.maximum} at most.`;
			return `${what} must be ${iss.maximum} or less.`;
		case 'invalid_type':
			return `${what} isn’t filled in the way it needs to be.`;
		case 'invalid_value':
			return `${what} isn’t one of the choices.`;
		default:
			return `${what} isn’t valid.`;
	}
}
export const firstError = (e: z.ZodError) => (e.issues[0] ? friendlyIssue(e.issues[0]) : 'Something here isn’t valid.');
