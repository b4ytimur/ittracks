// Database schema. Terms follow the vocabulary doc:
// Habit > Variant > Slot > Task (from the Library) > Metric,
// Schedule -> Occurrence -> Log -> Entry, and Slips for break habits.
import { randomUUID } from 'node:crypto';
import { sqliteTable, text, integer, real, primaryKey, index, uniqueIndex, type AnySQLiteColumn } from 'drizzle-orm/sqlite-core';
import type { Level, StreakRule } from '../../engine/streak';
import type { Limit } from '../../engine/limit';
import type { Reminder } from '../../reminder';
import type { Progression } from '../../engine/progression';
import type { EarlierSchedule } from '../../engine/unlogged';
import type { EarlierParent } from '../../engine/tree';
import type { EarlierArea } from '../../engine/dated';
import type { Away } from '../../engine/pause';
import type { ShareForm } from '../../share';
import { SAME_DAY, SCORINGS } from '../../engine/scoring';
import type { ChoiceOption, EarlierScores, Scores } from '../../options';
import { LOG_BUTTONS } from '../../log/usual';
import type { Repeat } from '../../todos';

/** Temptation bundling: something you want, paired with the habit. */
export interface Bundle {
	reward: string;
	/** Only enjoy it once the habit is done. */
	strict: boolean;
}

/** What happens when an Occurrence is finished. */
export interface Reward {
	celebrate: boolean;
	message: string;
	/** Each done Occurrence adds `amount` toward `goal`. */
	jar: { amount: number; unit: string; goal: string } | null;
}

/** What each Slip of a break habit costs, and the old daily rate, to show savings. */
export interface Cost {
	amount: number;
	unit: string;
	perDay: number | null;
}

/** When and where a Habit happens, and what it is stacked after. All optional. */
export interface Cue {
	/** HH:MM */
	time: string | null;
	place: string | null;
	/** Stacked after another Habit of this account. */
	afterHabitId: string | null;
	/** Or after something that isn't a Habit: "after I pour my coffee". */
	afterText: string | null;
	/** A named part of the day from Settings, such as "Morning". */
	range?: string | null;
	/** Hours: logging it today longer than this before its time asks first. Null or none never asks. */
	askEarly?: number | null;
}

/** What Minimum, Target and Stretch mean for this Habit, in the user's words. */
export interface Levels {
	enabled: boolean;
	minimum: string;
	target: string;
	stretch: string;
}

/** A break habit's if-then plan: "If I want a cigarette, I will do 10 push-ups." */
export interface IfThen {
	when: string;
	then: string;
	/** Optional build Habit that is the replacement. */
	habitId: string | null;
}

const id = () => text('id').primaryKey();
const createdAt = () =>
	integer('created_at', { mode: 'timestamp' })
		.notNull()
		.$defaultFn(() => new Date());

/** Single user in the MVP; the table leaves room for several Accounts later. */
export const account = sqliteTable('account', {
	id: id(),
	username: text('username').notNull().unique(),
	passwordHash: text('password_hash').notNull(),
	createdAt: createdAt()
});

export const authSession = sqliteTable('auth_session', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull(),
	/** What signed in, as its browser says: "iPhone, Safari". Null for one from before this was kept, or that says nothing known. */
	name: text('name'),
	/** Null for one from before this was kept. */
	createdAt: integer('created_at', { mode: 'timestamp' }),
	/** When it last asked for something, to within `SEEN_MS`. */
	lastUsedAt: integer('last_used_at', { mode: 'timestamp' })
});

/**
 * The passcode that keeps private habits hidden in the app (src/lib/server/private-lock.ts), and the recovery phrase that
 * can set a new one: both as argon2 hashes. Wrong tries are counted, and after five the next waits (`waitUntil`).
 */
export const privateLock = sqliteTable('private_lock', {
	accountId: text('account_id')
		.primaryKey()
		.references(() => account.id, { onDelete: 'cascade' }),
	passcodeHash: text('passcode_hash').notNull(),
	recoveryHash: text('recovery_hash').notNull(),
	wrongTries: integer('wrong_tries').notNull().default(0),
	waitUntil: integer('wait_until', { mode: 'timestamp' }),
	createdAt: createdAt()
});

/**
 * Private habits shown on one sign-in, until hidden again, ten minutes with nothing done, or the browser closing (the cookie
 * holding the token is kept only while it is open). The id is the token's hash; it goes with the sign-in it was made on.
 */
export const privateShown = sqliteTable('private_shown', {
	id: id(),
	sessionId: text('session_id')
		.notNull()
		.references(() => authSession.id, { onDelete: 'cascade' }),
	expiresAt: integer('expires_at', { mode: 'timestamp' }).notNull()
});

/** Default units and other per-user preferences, stored as JSON. */
export const settings = sqliteTable('settings', {
	accountId: text('account_id')
		.primaryKey()
		.references(() => account.id, { onDelete: 'cascade' }),
	data: text('data', { mode: 'json' }).notNull().$type<Record<string, unknown>>()
});

// ---------- Library ----------

export const task = sqliteTable('task', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	notes: text('notes'),
	/**
	 * A private step belongs to this Task: hidden from the Library, used only inside it. Where
	 * a step sits (and any Library Task inside another) is a task_part row.
	 */
	parentTaskId: text('parent_task_id'),
	restTimerEnabled: integer('rest_timer_enabled', { mode: 'boolean' }).notNull().default(false),
	restTimerSeconds: integer('rest_timer_seconds').notNull().default(90),
	/** Its own words: one row of it ("set"), several, and the clock between two. */
	rowOne: text('row_one').notNull().default('set'),
	rowMany: text('row_many').notNull().default('sets'),
	betweenName: text('between_name').notNull().default('Rest'),
	sortOrder: integer('sort_order').notNull().default(0),
	createdAt: createdAt(),
	areaId: text('area_id').references(() => area.id, { onDelete: 'set null' }),
	/** Archived Tasks keep their history but are hidden from the Library and pickers. */
	archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
	/** Deleted, and gone for good once this passes; until then it can be put back. */
	deleteAfter: integer('delete_after', { mode: 'timestamp' })
});

export const tag = sqliteTable('tag', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	/** The grouping it is a member of (settings.groupings); null is the first one. */
	grouping: text('grouping')
});

/** level: the id of a level of the tag's grouping. */
export const taskTag = sqliteTable(
	'task_tag',
	{
		taskId: text('task_id')
			.notNull()
			.references(() => task.id, { onDelete: 'cascade' }),
		tagId: text('tag_id')
			.notNull()
			.references(() => tag.id, { onDelete: 'cascade' }),
		level: integer('level').notNull().default(2)
	},
	(t) => [primaryKey({ columns: [t.taskId, t.tagId] })]
);

import { metricTypes } from '../../metric-types';
export { metricTypes, type MetricType } from '../../metric-types';

export const metric = sqliteTable('metric', {
	id: id(),
	taskId: text('task_id')
		.notNull()
		.references(() => task.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	type: text('type', { enum: metricTypes }).notNull(),
	/** Free text chosen by the user: kg, lb, min, pages... */
	unit: text('unit'),
	/** Options for the "choice" type. Logs store an option's id, so a rename keeps past values. */
	choices: text('choices', { mode: 'json' }).$type<ChoiceOption[]>(),
	/** Repeating metrics are logged once per Entry (e.g. once per gym set). */
	repeats: integer('repeats', { mode: 'boolean' }).notNull().default(false),
	sortOrder: integer('sort_order').notNull().default(0),
	/** Where a new log's value comes from: last time, the target, or blank. */
	prefill: text('prefill', { enum: ['last', 'target', 'blank'] }).notNull().default('last'),
	/** In a row it is written after a ×: "60 kg × 8". */
	times: integer('times', { mode: 'boolean' }).notNull().default(false),
	/** Which way is better, for the tone of a change. Null: more. */
	better: text('better', { enum: ['more', 'less'] }),
	/** A number logged again the same day: added to what is there (coffees) or put in its place (weight). */
	sameDay: text('same_day', { enum: SAME_DAY }).notNull().default('add'),
	/** Plus and minus step on the log screen; null uses the type's default. */
	step: real('step'),
	/** A required field must be filled before Finish. */
	required: integer('required', { mode: 'boolean' }).notNull().default(false),
	/** Shown on quick logs (shortcuts, links, reminder buttons). Others keep their prefill. */
	quick: integer('quick', { mode: 'boolean' }).notNull().default(true),
	/** Text field with several lines of Markdown: a note box on the log screen. */
	long: integer('long', { mode: 'boolean' }).notNull().default(false),
	/** Choice field: a log can pick several options, each with the minutes spent on it (the focus timer's parts). */
	several: integer('several', { mode: 'boolean' }).notNull().default(false),
	/** What a new log of a long text field starts with. */
	starter: text('starter'),
	/** Long text field: one prompt shows each day and is saved with the answer. */
	prompts: text('prompts', { mode: 'json' }).$type<string[]>(),
	promptOrder: text('prompt_order', { enum: ['order', 'random'] }).notNull().default('order'),
	/** Choice field: a number per option id, so Stats can average it (mood 1 to 5). */
	scores: text('scores', { mode: 'json' }).$type<Scores>(),
	/** Numbers an edit replaced, each with the last day it applied, so past days keep theirs. */
	earlierScores: text('earlier_scores', { mode: 'json' }).$type<EarlierScores[]>(),
	/** Removed from its Task after it was logged: hidden from new logs, kept for History and Stats. */
	archived: integer('archived', { mode: 'boolean' }).notNull().default(false)
});

/**
 * A Task inside a Task: the same kind of position as a Slot, one level down. The child is a
 * Library Task (reused under any number of Tasks) or a private step of this Task. Sets on a
 * Task with parts and no per-set fields are rounds: a Circuit with 3 sets logs its parts 3 times.
 * Targets are by the child's Metric ids, shared by every habit that uses the parent.
 */
export const taskPart = sqliteTable(
	'task_part',
	{
		id: id(),
		taskId: text('task_id')
			.notNull()
			.references(() => task.id, { onDelete: 'cascade' }),
		childTaskId: text('child_task_id')
			.notNull()
			.references(() => task.id, { onDelete: 'cascade' }),
		sets: integer('sets'),
		targets: text('targets', { mode: 'json' }).$type<Record<string, number>>(),
		minTargets: text('min_targets', { mode: 'json' }).$type<Record<string, number>>(),
		stretchTargets: text('stretch_targets', { mode: 'json' }).$type<Record<string, number>>(),
		sortOrder: integer('sort_order').notNull().default(0),
		/** Removed after it was logged: hidden from new logs, kept so past logs still show it. */
		archived: integer('archived', { mode: 'boolean' }).notNull().default(false)
	},
	(t) => [index('task_part_task_idx').on(t.taskId), index('task_part_child_idx').on(t.childTaskId)]
);

/** A top-level group with a color and icon, for Habits and Tasks: Fitness, Learning... */
export const area = sqliteTable('area', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	color: text('color').notNull().default('#2563eb'),
	icon: text('icon').notNull().default(''),
	sortOrder: integer('sort_order').notNull().default(0)
});

/** A saved filter for a smart Collection. Every part that is set must match. */
export interface CollectionFilter {
	tags: string[];
	areaId: string | null;
	text: string;
}

/** A named group of Tasks: hand-picked, or a saved filter. One level of nesting. */
export const collection = sqliteTable('collection', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	parentId: text('parent_id'),
	/** Null for a hand-picked Collection. */
	filter: text('filter', { mode: 'json' }).$type<CollectionFilter>(),
	sortOrder: integer('sort_order').notNull().default(0)
});

export const collectionTask = sqliteTable(
	'collection_task',
	{
		collectionId: text('collection_id')
			.notNull()
			.references(() => collection.id, { onDelete: 'cascade' }),
		taskId: text('task_id')
			.notNull()
			.references(() => task.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.collectionId, t.taskId] })]
);

// ---------- Habits ----------

export const habit = sqliteTable('habit', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	direction: text('direction', { enum: ['build', 'break'] }).notNull(),
	/** Build habits: 'habit' days are done, skipped or missed; a 'track' habit only keeps what is logged (engine/scoring.ts). */
	scoring: text('scoring', { enum: SCORINGS }).notNull().default('habit'),
	notes: text('notes'),
	/** When tracking began: the start of a break habit's first run. */
	startDate: text('start_date').notNull(),
	/** The Schedule (see src/lib/engine/schedule.ts); null for break habits. */
	schedule: text('schedule', { mode: 'json' }),
	archived: integer('archived', { mode: 'boolean' }).notNull().default(false),
	/** As a Task's. */
	deleteAfter: integer('delete_after', { mode: 'timestamp' }),
	sortOrder: integer('sort_order').notNull().default(0),
	createdAt: createdAt(),
	cue: text('cue', { mode: 'json' }).$type<Cue>(),
	/** Existing habits keep the strict rule; new ones default to never miss twice (see forms). */
	streakRule: text('streak_rule', { mode: 'json' })
		.notNull()
		.$type<StreakRule>()
		.default({ kind: 'strict' }),
	/** Does a done at the Minimum level keep the streak alive? */
	minimumCounts: integer('minimum_counts', { mode: 'boolean' }).notNull().default(true),
	levels: text('levels', { mode: 'json' }).$type<Levels>(),
	/** Today's button for it (src/lib/log/usual.ts): Same as last, Log, Minimum or Done (its targets); null is the usual (Log, or a step for one number to reach). */
	logButton: text('log_button', { enum: LOG_BUTTONS }),
	/** Push a reminder at the cue time. */
	remind: integer('remind', { mode: 'boolean' }).notNull().default(false),
	/** Its own time, words and buttons (src/lib/reminder.ts); null follows the cue. */
	reminder: text('reminder', { mode: 'json' }).$type<Reminder>(),
	ifThen: text('if_then', { mode: 'json' }).$type<IfThen>(),
	/** Break habit: what counts as a slip, in the person's words ("Opening the app outside my 20 minutes"). */
	slipMeans: text('slip_means'),
	/** Break habit: feelings a slip can be logged with, user-editable. A slip stores the feeling's id. */
	triggers: text('triggers', { mode: 'json' }).$type<ChoiceOption[]>(),
	/** "I get to train today": shown on the card. */
	reframe: text('reframe'),
	bundle: text('bundle', { mode: 'json' }).$type<Bundle>(),
	/** Checklist for the day before a due Occurrence (environment design). */
	prep: text('prep', { mode: 'json' }).$type<string[]>(),
	reward: text('reward', { mode: 'json' }).$type<Reward>(),
	cost: text('cost', { mode: 'json' }).$type<Cost>(),
	/** Reduce mode for break habits; null means quit entirely. */
	limit: text('limit', { mode: 'json' }).$type<Limit>(),
	progression: text('progression', { mode: 'json' }).$type<Progression>(),
	/** Hits toward the next progression count from after this date. */
	progressionFrom: text('progression_from'),
	areaId: text('area_id').references(() => area.id, { onDelete: 'set null' }),
	/** A due day that ends with no log: counted as missed, or ignored (a gentler habit). */
	unlogged: text('unlogged', { enum: ['missed', 'ignore'] }).notNull().default('missed'),
	/** Every day up to this one has been checked for due days nobody logged. Null: never yet. */
	settledThrough: text('settled_through'),
	/**
	 * Schedules from before an edit that applied from a later day on, oldest first: each one
	 * still decides which days up to its `until` were due (see engine/unlogged.ts).
	 */
	earlierSchedules: text('earlier_schedules', { mode: 'json' }).$type<EarlierSchedule[]>(),
	/**
	 * The group this habit sits in: another build habit whose Schedule is a group. Groups can
	 * sit in groups. Deleting a group moves what was inside it to the top level.
	 */
	parentId: text('parent_id').references((): AnySQLiteColumn => habit.id, { onDelete: 'set null' }),
	/**
	 * Where it sat before a move, oldest first: each entry still decides which group or routine
	 * it counted in up to its `until` (see engine/tree.ts), as moves apply from that day on.
	 */
	earlierParents: text('earlier_parents', { mode: 'json' }).$type<EarlierParent[]>(),
	/**
	 * Its Area before a change, oldest first: each entry still decides which Area its days counted
	 * in up to its `until` (see engine/dated.ts), as an Area change applies from that day on.
	 */
	earlierAreas: text('earlier_areas', { mode: 'json' }).$type<EarlierArea[]>(),
	/** The days it was in the archive, oldest first: nothing was due then (see engine/pause.ts). */
	away: text('away', { mode: 'json' }).$type<Away[]>(),
	/** What the Share page last sent (its name, description and questions), so the next version starts from it. */
	shared: text('shared', { mode: 'json' }).$type<ShareForm>(),
	/** Kept from keys without private access (core/private.ts): to them it, what is inside it and its logs aren't there. */
	private: integer('private', { mode: 'boolean' }).notNull().default(false)
});

/** A pause for one Habit, or for all of them when habitId is null. Dates are inclusive. */
export const pause = sqliteTable('pause', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	habitId: text('habit_id').references(() => habit.id, { onDelete: 'cascade' }),
	start: text('start').notNull(),
	end: text('end').notNull(),
	note: text('note'),
	createdAt: createdAt()
});

/** Prep items ticked off, per habit and the date of the Occurrence they prepare for. */
export const prepTick = sqliteTable(
	'prep_tick',
	{
		habitId: text('habit_id')
			.notNull()
			.references(() => habit.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		item: text('item').notNull()
	},
	(t) => [primaryKey({ columns: [t.habitId, t.date, t.item] })]
);

/** "I am a runner." Habits vote for an Identity each time they are done. */
export const identity = sqliteTable('identity', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	statement: text('statement').notNull(),
	sortOrder: integer('sort_order').notNull().default(0),
	createdAt: createdAt()
});

export const habitIdentity = sqliteTable(
	'habit_identity',
	{
		habitId: text('habit_id')
			.notNull()
			.references(() => habit.id, { onDelete: 'cascade' }),
		identityId: text('identity_id')
			.notNull()
			.references(() => identity.id, { onDelete: 'cascade' })
	},
	(t) => [primaryKey({ columns: [t.habitId, t.identityId] })]
);

export const variant = sqliteTable('variant', {
	id: id(),
	habitId: text('habit_id')
		.notNull()
		.references(() => habit.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	sortOrder: integer('sort_order').notNull().default(0),
	/** Removed after something was logged on it: past days keep their plan, nothing new uses it. */
	archived: integer('archived', { mode: 'boolean' }).notNull().default(false)
});

/** A Slot is fixed to a Task, or open with a Fill rule (see src/lib/engine/fill.ts). */
export const slot = sqliteTable('slot', {
	id: id(),
	variantId: text('variant_id')
		.notNull()
		.references(() => variant.id, { onDelete: 'cascade' }),
	taskId: text('task_id').references(() => task.id, { onDelete: 'set null' }),
	fillRule: text('fill_rule', { mode: 'json' }),
	/** Target number of sets, for Tasks logged per set. */
	sets: integer('sets'),
	/** Targets per Metric id, e.g. { "<weight id>": 60, "<reps id>": 8 }. */
	targets: text('targets', { mode: 'json' }).$type<Record<string, number>>(),
	/** Targets for the Minimum and Stretch levels; `targets` is the Target level. */
	minTargets: text('min_targets', { mode: 'json' }).$type<Record<string, number>>(),
	stretchTargets: text('stretch_targets', { mode: 'json' }).$type<Record<string, number>>(),
	/** Sets at the Minimum and Stretch levels; null asks for the Target's `sets`. */
	minSets: integer('min_sets'),
	stretchSets: integer('stretch_sets'),
	/**
	 * The lowest level this Slot is part of (engine/levels.ts): 'minimum' (every level), 'target' (not a Minimum day)
	 * or 'stretch' (only a Stretch day). Null goes by its numbers: in the Minimum when it has a Minimum of its own.
	 */
	fromLevel: text('from_level', { enum: ['minimum', 'target', 'stretch'] }),
	/** Its own time of day, "HH:MM" (engine/moments.ts): a habit with several is done at each. Null goes by the habit's cue. */
	time: text('time'),
	sortOrder: integer('sort_order').notNull().default(0)
});

// ---------- What happens ----------

export const occurrence = sqliteTable('occurrence', {
	id: id(),
	habitId: text('habit_id')
		.notNull()
		.references(() => habit.id, { onDelete: 'cascade' }),
	variantId: text('variant_id').references(() => variant.id, { onDelete: 'set null' }),
	/** Calendar date, YYYY-MM-DD, in the user's time zone. */
	date: text('date').notNull(),
	status: text('status', { enum: ['due', 'done', 'skipped', 'missed'] }).notNull(),
	/** The Tasks picked for open Slots: { slotId: taskId }. */
	picks: text('picks', { mode: 'json' }).$type<Record<string, string>>(),
	notes: text('notes'),
	finishedAt: integer('finished_at', { mode: 'timestamp' }),
	/** Which level was reached; null means Target. */
	level: text('level', { enum: ['minimum', 'target', 'stretch'] }).$type<Level>(),
	/** Logged on a day the schedule had nothing due. A rotation that skips ahead keeps its plan. */
	extra: integer('extra', { mode: 'boolean' }).notNull().default(false),
	/**
	 * The targets each Slot had, kept when they changed later (Raise, an edit), so a log is
	 * always judged against what it aimed for. Null: the Slots' targets now still apply.
	 */
	goals: text('goals', { mode: 'json' }).$type<Record<string, SlotGoals>>(),
	/** Slots taken out of the plan while this log, still open, had values in them: it keeps them. */
	kept: text('kept', { mode: 'json' }).$type<Record<string, SlotGoals>>(),
	/** A group's day: how many habits inside it were done, of how many that counted. */
	rollup: text('rollup', { mode: 'json' }).$type<{ done: number; total: number }>()
},
	// One row per habit per day, its id worked out from both (src/lib/server/ids.ts). The rekey
	// (src/lib/server/rekey.ts) makes this index once the days are merged, not a migration: a
	// database with two rows for one day couldn't take it before.
	(t) => [uniqueIndex('occurrence_habit_date').on(t.habitId, t.date)]
);

/**
 * An id a day had before it got the id worked out from its habit and date, or the id of a row
 * merged into another for the same day. Links, queued saves and notification buttons that still
 * carry the old id reach the day through it.
 */
export const occurrenceAlias = sqliteTable('occurrence_alias', {
	oldId: text('old_id').primaryKey(),
	newId: text('new_id').notNull()
});

/**
 * A row that was a second row for a habit's day, merged into the first by the rekey: the row as it
 * was and the Entries that stayed with it because the kept day had its own at their places.
 * Nothing is lost; the day shows the merged row.
 */
export const rekeyMerged = sqliteTable('rekey_merged', {
	oldId: text('old_id').primaryKey(),
	newId: text('new_id').notNull(),
	habitId: text('habit_id').notNull(),
	date: text('date').notNull(),
	row: text('row', { mode: 'json' }).notNull().$type<Record<string, unknown>>(),
	entries: text('entries', { mode: 'json' }).notNull().$type<Record<string, unknown>[]>(),
	mergedAt: integer('merged_at', { mode: 'timestamp_ms' }).notNull()
});

/**
 * One Slot as it was when its Variant's Slots changed later: its Task, sets, and Target,
 * Minimum and Stretch values by Metric id. A log keeps every Slot its Variant had then, so it
 * is judged and shown by that plan; `sortOrder` is the Slot's place (absent in older rows).
 */
export interface SlotGoals {
	sortOrder?: number;
	taskId: string | null;
	sets: number | null;
	targets: Record<string, number> | null;
	minTargets: Record<string, number> | null;
	stretchTargets: Record<string, number> | null;
	/** Absent in rows kept before levels had their own sets: the Target's then. */
	minSets?: number | null;
	stretchSets?: number | null;
	/** Absent in rows kept before a Slot named its lowest level: it went by its numbers then. */
	fromLevel?: 'minimum' | 'target' | 'stretch' | null;
	/** Absent in rows kept before a Slot had a time of its own. */
	time?: string | null;
}

/** One row of Metric values for one Task, e.g. one gym set. */
export const entry = sqliteTable(
	'entry',
	{
		id: id(),
		occurrenceId: text('occurrence_id')
			.notNull()
			.references(() => occurrence.id, { onDelete: 'cascade' }),
		taskId: text('task_id')
			.notNull()
			.references(() => task.id, { onDelete: 'cascade' }),
		/** { metricId: value } */
		values: text('values', { mode: 'json' }).notNull().$type<Record<string, unknown>>(),
		sortOrder: integer('sort_order').notNull().default(0),
		/**
		 * Where in the log it sits: the Slot id, then each part id from the top down, with the
		 * round of a repeating parent ("slot#2/part"). See engine/parts.ts. Null on Entries from
		 * before paths, which are placed by their Task and order.
		 */
		path: text('path')
	},
	// A day's Entries are read by its id, and deleting a day finds them the same way.
	(t) => [index('entry_occurrence_idx').on(t.occurrenceId)]
);

export const slip = sqliteTable('slip', {
	id: id(),
	habitId: text('habit_id')
		.notNull()
		.references(() => habit.id, { onDelete: 'cascade' }),
	date: text('date').notNull(),
	count: real('count').notNull().default(1),
	notes: text('notes'),
	createdAt: createdAt(),
	/** Slip context, all optional: HH:MM, where, the feeling (its id in the habit's triggers), and who was there. */
	time: text('time'),
	place: text('place'),
	feeling: text('feeling'),
	withWhom: text('with_whom')
});

/** A craving resisted on a break habit, usually by doing the if-then replacement. */
/**
 * One free Markdown note per day: not a habit, no streak. Private, like every note: never
 * part of templates or any sharing feature.
 */
export const dayNote = sqliteTable(
	'day_note',
	{
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		/** YYYY-MM-DD in the user's time zone. */
		date: text('date').notNull(),
		text: text('text').notNull(),
		updatedAt: integer('updated_at', { mode: 'timestamp' })
			.notNull()
			.$defaultFn(() => new Date())
	},
	(t) => [primaryKey({ columns: [t.accountId, t.date] })]
);

export const craving = sqliteTable('craving', {
	id: id(),
	habitId: text('habit_id')
		.notNull()
		.references(() => habit.id, { onDelete: 'cascade' }),
	date: text('date').notNull(),
	time: text('time'),
	createdAt: createdAt()
});

// ---------- Reminders ----------

/** A browser that agreed to receive push reminders. */
export const pushSubscription = sqliteTable('push_subscription', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	endpoint: text('endpoint').notNull().unique(),
	p256dh: text('p256dh').notNull(),
	auth: text('auth').notNull(),
	/** The sign-in it was last heard from on, as auth_session has it. Null for one from before this was kept. */
	signIn: text('sign_in'),
	createdAt: createdAt()
});

/** One reminder per Habit per day, and again when its time is moved past the moment it went out. */
export const reminderSent = sqliteTable(
	'reminder_sent',
	{
		habitId: text('habit_id')
			.notNull()
			.references(() => habit.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		/** HH:MM to send it again, set by Snooze on the notification. */
		againAt: text('again_at'),
		/** When it last went out (ISO). Null in rows from before it was recorded: those count as sent. */
		sentAt: text('sent_at')
	},
	(t) => [primaryKey({ columns: [t.habitId, t.date] })]
);

/** Server-wide values, such as the push keys generated on first start. */
export const appValue = sqliteTable('app_value', {
	key: text('key').primaryKey(),
	value: text('value').notNull()
});

// ---------- Integrations ----------

/**
 * What a change that rewrites past days replaced, so its Undo puts back exactly that. Kept for a
 * day; only what nothing touched since is put back.
 */
export const undoSnapshot = sqliteTable(
	'undo_snapshot',
	{
		id: id(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		data: text('data', { mode: 'json' }).notNull(),
		createdAt: createdAt()
	},
	(t) => [index('undo_snapshot_account_idx').on(t.accountId)]
);

/**
 * A key for Shortcuts, quick-log links, the MCP server and scripts. Only a hash of the secret
 * is kept, so a key is shown once. Scopes and habits limit what it can do
 * (src/lib/server/core/tokens.ts).
 */
export const apiToken = sqliteTable('api_token', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	name: text('name').notNull(),
	/** sha256 of the secret. */
	hash: text('hash').notNull().unique(),
	/** The first characters of the secret, so keys can be told apart. */
	hint: text('hint').notNull(),
	scopes: text('scopes', { mode: 'json' }).notNull().$type<string[]>(),
	/** Only these habits; null means every habit. */
	habitIds: text('habit_ids', { mode: 'json' }).$type<string[]>(),
	createdAt: createdAt(),
	lastUsedAt: integer('last_used_at', { mode: 'timestamp' })
});

/**
 * A computer that syncs through this server (src/lib/server/sync/device-keys.ts). Not one of the keys above: it opens
 * nothing but the sync files, and those open nothing there. Only a hash of it is kept.
 */
export const deviceKey = sqliteTable('device_key', {
	id: id(),
	accountId: text('account_id')
		.notNull()
		.references(() => account.id, { onDelete: 'cascade' }),
	/** What the computer calls itself. */
	name: text('name').notNull(),
	/** sha256 of the secret. */
	hash: text('hash').notNull().unique(),
	/** The ids it writes sync files under. More than one once its database was copied or put back. */
	devices: text('devices', { mode: 'json' }).notNull().$type<string[]>(),
	createdAt: createdAt(),
	lastUsedAt: integer('last_used_at', { mode: 'timestamp' })
});

/**
 * Taps whose effect adds up (a +1), by the id the device made when it was tapped, with the answer
 * the first one got. A save sent again because no answer came is answered from here and counts
 * once (src/lib/server/ops.ts). Kept 90 days; never synced.
 */
export const opApplied = sqliteTable(
	'op_applied',
	{
		id: text('id').primaryKey(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		appliedAt: integer('applied_at', { mode: 'timestamp_ms' }).notNull(),
		result: text('result', { mode: 'json' }).$type<unknown>()
	},
	(t) => [index('op_applied_at').on(t.appliedAt)]
);

/**
 * Append-only log of what happened (a habit done, a value logged, a slip), whoever did it:
 * the app, a key, a quick-log link or the MCP server. Webhooks and feeds will read from it.
 * habitId has no foreign key on purpose: history outlives a deleted habit.
 */
export const event = sqliteTable(
	'event',
	{
		seq: integer('seq').primaryKey({ autoIncrement: true }),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		at: integer('at', { mode: 'timestamp_ms' }).notNull(),
		type: text('type').notNull(),
		/** Version of this event type's data. */
		v: integer('v').notNull().default(1),
		habitId: text('habit_id'),
		/** The day it is about, YYYY-MM-DD. */
		date: text('date'),
		/** app, key, link, mcp, reminder or import. */
		source: text('source').notNull(),
		tokenId: text('token_id'),
		data: text('data', { mode: 'json' }).notNull().$type<Record<string, unknown>>(),
		/** What names it on every device: `seq` counts up on each. */
		uid: text('uid').$defaultFn(() => randomUUID()),
		/** When it was, among those of other devices (src/lib/sync/hlc.ts). Null until this device has sent it, and where nothing syncs. */
		hlc: text('hlc')
	},
	(t) => [index('event_account_seq').on(t.accountId, t.seq), uniqueIndex('event_account_uid').on(t.accountId, t.uid), index('event_habit_date').on(t.habitId, t.date)]
);

// ---------- Bulk editing ----------

/**
 * One bulk change (src/lib/server/bulk): what was asked, a one-line summary, and how to undo
 * it. The events the change wrote carry its id as `batch`, so Undo reverts the whole batch.
 * Undo state only: not part of exports, and an import clears it.
 */
export const bulkBatch = sqliteTable(
	'bulk_batch',
	{
		id: id(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		/** The bulk action's name, from src/lib/bulk/catalog.ts. */
		action: text('action').notNull(),
		/** The action's input and the ids it ran on. */
		request: text('request', { mode: 'json' }).notNull().$type<Record<string, unknown>>(),
		summary: text('summary').notNull(),
		/** What Undo puts back (src/lib/server/bulk/undo.ts). */
		undo: text('undo', { mode: 'json' }).notNull().$type<unknown[]>(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull(),
		undoneAt: integer('undone_at', { mode: 'timestamp_ms' })
	},
	(t) => [index('bulk_batch_account_idx').on(t.accountId, t.createdAt)]
);

/**
 * A template someone saved to their own Gallery from the Share page: the same file a download
 * gives (src/lib/template.ts), kept here so it can be added again, or by another account on
 * this server later. It holds keys, never ids of this account's rows.
 */
export const savedTemplate = sqliteTable(
	'saved_template',
	{
		id: id(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		name: text('name').notNull(),
		file: text('file', { mode: 'json' }).notNull().$type<unknown>(),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [index('saved_template_account_idx').on(t.accountId, t.createdAt)]
);

/**
 * The focus timer's clock, one for each account (src/lib/focus/clock.ts Held), so every device draws the same one from
 * the first paint: the clock as its device keeps it (a private habit's names left out), the device it runs on and what
 * kind it is ("On your phone"), and when it last changed there. Null: nothing on it. Never synced.
 */
export const focusClock = sqliteTable('focus_clock', {
	accountId: text('account_id')
		.primaryKey()
		.references(() => account.id, { onDelete: 'cascade' }),
	clock: text('clock', { mode: 'json' }).$type<unknown>(),
	device: text('device').notNull(),
	kind: text('kind').notNull(),
	at: integer('at').notNull()
});

/**
 * Focus time: a stretch of the focus timer that went to no habit (src/lib/focus/clock.ts, an aim of null). It shows in
 * History under its day, never on Today, and can be given to a habit there or deleted. Its id is the round's (Clock.op),
 * so a round sent twice keeps one. `date` is the user's day it ended on, `end` when (ms), `minutes` what it counted
 * (pauses left out); `why` how it ended: a round that ran out, Stop, Skip to break, a picked phase, or a switch.
 */
export const focusTime = sqliteTable(
	'focus_time',
	{
		id: id(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		date: text('date').notNull(),
		end: integer('end').notNull(),
		minutes: integer('minutes').notNull(),
		why: text('why', { enum: ['round', 'stop', 'break', 'mode', 'switch'] }).notNull(),
		createdAt: createdAt()
	},
	(t) => [index('focus_time_account_date_idx').on(t.accountId, t.date)]
);

/**
 * A to-do: something to do once, which is no habit (src/lib/todos.ts says what shows where). It stands on Today's To-dos
 * card and never counts in the day, a streak or a statistic. `date` is the day it is for, or to do by (`dueBy`); with
 * none it stays on the card until it is done, or waits under Someday (`someday`). `time` is of that day, and reminds. `since` is the day it was put
 * on the card (written, or brought back), `keptOn` the day it was kept when the card asked, `doneOn` the user's day it was ticked. `list`: it
 * holds things to tick (todoItem), and can be used again. `repeat`: it comes back on its next day once it is done
 * (src/lib/todos.ts Repeat); it is still no habit, so nothing is missed and nothing is counted.
 */
export const todo = sqliteTable(
	'todo',
	{
		id: id(),
		accountId: text('account_id')
			.notNull()
			.references(() => account.id, { onDelete: 'cascade' }),
		text: text('text').notNull(),
		date: text('date'),
		dueBy: integer('due_by', { mode: 'boolean' }).notNull().default(false),
		time: text('time'),
		someday: integer('someday', { mode: 'boolean' }).notNull().default(false),
		since: text('since').notNull(),
		keptOn: text('kept_on'),
		list: integer('list', { mode: 'boolean' }).notNull().default(false),
		repeat: text('repeat', { mode: 'json' }).$type<Repeat>(),
		doneOn: text('done_on'),
		/** The date and time a reminder went out for, so each goes out once and a moved one goes out again. */
		reminded: text('reminded'),
		createdAt: integer('created_at', { mode: 'timestamp_ms' }).notNull()
	},
	(t) => [index('todo_account_done_idx').on(t.accountId, t.doneOn)]
);

/** A line of a to-do that is a list. */
export const todoItem = sqliteTable(
	'todo_item',
	{
		id: id(),
		todoId: text('todo_id')
			.notNull()
			.references(() => todo.id, { onDelete: 'cascade' }),
		text: text('text').notNull(),
		done: integer('done', { mode: 'boolean' }).notNull().default(false),
		sortOrder: integer('sort_order').notNull().default(0)
	},
	(t) => [index('todo_item_todo_idx').on(t.todoId)]
);
