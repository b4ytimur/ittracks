// What syncs, as data: every table and column of the database, and the rule each one follows. The
// engine has no list of its own, so a new table or column syncs by a line here and no code.
//
// ADDING A TABLE OR COLUMN: manifest.test.ts fails until it is here. Ask what a second computer
// should show. The user's own words and choices: `cells`. Something the app works out from them:
// `derived`. Something about this one computer (a sign-in, a cursor, what was sent): `local`, with why.

/** How a row comes to exist and stops existing, when devices disagree. */
export type Existence =
	/** Things a person makes. A delete beats edits made elsewhere; only putting the row back brings it back. */
	| 'delete-wins'
	/** One row per natural key (a day's note, a link). Whatever came last wins, so a later edit brings it back. */
	| 'last-wins'
	/** Rows every device works out itself. Only what a person did to one travels; it is never deleted, only emptied. */
	| 'derived'
	/** What happened, one row each time. Rows are only added: a delete does nothing while this device syncs. */
	| 'grow-only';

export interface Parent {
	/** The column that points at the parent's id. */
	col: string;
	table: string;
	/** What the database does to this row when the parent goes. */
	onDelete: 'cascade' | 'set null';
	/** The database has no rule for it: the app deletes the parent, then these rows. */
	by?: 'app';
}

/** A table whose rows sync one by one. */
export interface RowsSpec {
	sync: 'rows';
	existence: Existence;
	/** The columns that name a row, without the account's. Empty: one row per account. */
	key: string[];
	/** The table has an account_id. It never travels: each device fills in its own account's. */
	account?: true;
	/** Columns that compete one by one: of two edits, the last one stands. */
	cells: string[];
	/** Columns written and read together, which compete as one, so no device sees half of one edit and half of another. */
	groups?: Record<`$${string}`, string[]>;
	/** Columns that say which row it is, sent with every change so a device without the row can make it. */
	ident?: string[];
	/** A column that holds one JSON value with many things in it, and how it is cut into cells (doc.ts). All of them are facts. */
	doc?: { col: string; rules: Record<string, SettingRule> };
	/** Cells that are what a person did. A row with none is only worked out, and isn't sent. (existence: derived) */
	facts?: string[];
	/** Worked out from the rest on each device, with what a new row starts with where the database has no default. */
	derived?: Record<string, string | number | null>;
	/** What a column in a group holds while nobody has said anything. A group with only such values says nothing. */
	starts?: Record<string, string | number>;
	/** Values the app works out in a column that also holds what a person said, and the value each one stands for. */
	judged?: Record<string, Record<string, string>>;
	/** Kept to this device, and why. */
	local?: Record<string, string>;
	/** Of those, the ones that say something about the row and not about the device: one that joins takes them over with the rows. */
	inherits?: string[];
	parents?: Parent[];
	/** A column that holds the clock each row was put in with, for the app to put the rows of several devices in one order. (existence: grow-only) */
	clock?: string;
	/** The column with the time a trashed row goes for good, in seconds. Until then, and on a device that hasn't let it go yet, clearing it brings the row back everywhere. */
	trash?: string;
	/**
	 * Archived where the app would delete it, because a log made on another device may need it. The app
	 * only knows of its own logs. `only`: just the rows whose this column is set.
	 */
	archive?: { col: string; only?: string };
}

/** A table whose rows travel as one cell of the row they belong to: a save replaces all of them. */
export interface FoldedSpec {
	sync: 'folded';
	into: string;
	/** The column that points at that row. */
	via: string;
	cell: `$${string}`;
	cols: string[];
	/** The rows' own ids are made on each device. */
	id: string;
	parents?: Parent[];
}

export type TableSpec =
	| RowsSpec
	| FoldedSpec
	/** Never leaves this device, and why. `emptied`: it is about the rows here, so it goes when the device joins a group and takes that one's rows instead. */
	| { sync: 'local'; why: string; emptied?: true };
export type SyncManifest = Record<string, TableSpec>;

/**
 * The oldest version, by its newest migration, that can use what this one sends. A new table, column or setting
 * needs nothing: an older version uses the rest, and keeps this for when it is updated. Raise it to the migration
 * that has a value mean something an older version would get wrong, such as a new kind of schedule, or that puts
 * another column in a group; older versions then wait for the update with everything from this one.
 */
export const MIN_READER = 0;

const inHabit: Parent = { col: 'habit_id', table: 'habit', onDelete: 'cascade' };
const inTask: Parent = { col: 'task_id', table: 'task', onDelete: 'cascade' };
const inArea: Parent = { col: 'area_id', table: 'area', onDelete: 'set null' };

/** How one setting is cut into cells. */
export type SettingRule =
	/** One cell: of two changes, the last one stands. */
	| 'whole'
	/** An object with one cell per key (a habit, a page). */
	| 'keys'
	/** A list of things with a name of their own, under `items`: one cell each, and one for their order. */
	| { items: string }
	/** Its parts have rules of their own. */
	| { parts: Record<string, SettingRule> }
	/** Kept to this device, and why. */
	| { local: string };

const byId: SettingRule = { items: 'id' };

/**
 * Every setting. A new one fails the type check in server/sync/manifest.test.ts until it is here. A rule
 * never changes once sync has shipped: cells are named by where they are.
 */
export const SETTINGS = {
	timeZone: { local: 'where this device is' },
	dayStart: 'whole',
	weightUnit: 'whole',
	units: byId,
	groupings: byId,
	taskTypes: { items: 'key' },
	themes: byId,
	theme: 'whole',
	scheme: 'whole',
	ranges: 'whole',
	pinned: 'whole',
	iconTaps: 'keys',
	privateQuiet: 'whole',
	focusGoal: 'whole',
	packs: 'whole',
	hints: 'whole',
	areasSeeded: 'whole',
	pastDays: 'whole',
	nudgeYesterday: 'whole',
	dayNote: 'whole',
	guidedSetup: 'whole',
	showAllSections: 'whole',
	groupByArea: 'whole',
	newLines: 'keys',
	detail: 'keys',
	logLayouts: 'keys',
	logGuides: 'keys',
	views: {
		parts: {
			template: 'whole',
			startPage: 'whole',
			hidden: 'whole',
			open: 'keys',
			active: 'keys',
			defaults: 'keys',
			last: 'keys',
			own: 'keys',
			saved: byId,
			habits: 'keys',
			history: 'keys',
			today: {
				parts: { sections: 'whole', done: 'whole', widgets: 'whole', lines: 'whole', timeAware: 'whole', headline: 'whole', headlineFor: 'keys', order: 'whole', folded: 'whole', days: 'whole' }
			}
		}
	},
	stats: {
		parts: {
			boards: byId,
			measures: byId,
			habitCards: 'keys',
			headlines: 'keys',
			open: 'whole',
			last: { local: 'the board this device was on' },
			seeded: 'whole',
			muscle: 'whole',
			e1rm: 'whole',
			e1rmMaxReps: 'whole',
			offered: 'whole'
		}
	}
} as const satisfies Record<string, SettingRule>;

export const MANIFEST: SyncManifest = {
	// ---------- Library ----------
	area: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['name', 'color', 'icon', 'sort_order'] },
	tag: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['name', 'grouping'] },
	task: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		account: true,
		cells: ['name', 'notes', 'parent_task_id', 'rest_timer_enabled', 'rest_timer_seconds', 'row_one', 'row_many', 'between_name', 'sort_order', 'created_at', 'area_id', 'archived', 'delete_after'],
		// A step is a Task of its own inside another.
		parents: [inArea, { col: 'parent_task_id', table: 'task', onDelete: 'cascade', by: 'app' }],
		trash: 'delete_after',
		archive: { col: 'archived', only: 'parent_task_id' }
	},
	task_tag: { sync: 'rows', existence: 'last-wins', key: ['task_id', 'tag_id'], cells: ['level'], parents: [inTask, { col: 'tag_id', table: 'tag', onDelete: 'cascade' }] },
	metric: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		cells: [
			...['task_id', 'name', 'type', 'unit', 'choices', 'repeats', 'sort_order', 'prefill', 'times', 'better', 'same_day', 'step', 'required', 'quick', 'long', 'several'],
			...['starter', 'prompts', 'prompt_order', 'archived']
		],
		// A choice's numbers, and the ones an edit replaced with the days they applied.
		groups: { $scores: ['scores', 'earlier_scores'] },
		parents: [inTask],
		archive: { col: 'archived' }
	},
	task_part: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		cells: ['task_id', 'child_task_id', 'sets', 'targets', 'min_targets', 'stretch_targets', 'sort_order', 'archived'],
		parents: [inTask, { col: 'child_task_id', table: 'task', onDelete: 'cascade' }],
		archive: { col: 'archived' }
	},
	collection: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['name', 'parent_id', 'filter', 'sort_order'] },
	collection_task: { sync: 'rows', existence: 'last-wins', key: ['collection_id', 'task_id'], cells: [], parents: [{ col: 'collection_id', table: 'collection', onDelete: 'cascade' }, inTask] },
	saved_template: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['name', 'file', 'created_at'] },

	// ---------- Habits ----------
	habit: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		account: true,
		cells: [
			...['name', 'direction', 'scoring', 'notes', 'delete_after', 'sort_order', 'created_at', 'cue', 'streak_rule', 'minimum_counts', 'levels', 'log_button'],
			...['remind', 'reminder', 'if_then', 'slip_means', 'triggers', 'reframe', 'bundle', 'prep', 'reward', 'cost', 'limit', 'unlogged', 'shared', 'private'],
			...['progression', 'progression_from']
		],
		// Each is written together with what it replaced, so half of one edit and half of another would
		// be a past neither device had.
		groups: {
			$schedule: ['schedule', 'earlier_schedules', 'start_date'],
			$parent: ['parent_id', 'earlier_parents'],
			$area: ['area_id', 'earlier_areas'],
			$archived: ['archived', 'away']
		},
		local: { settled_through: 'how far this device has checked for missed days' },
		inherits: ['settled_through'],
		parents: [{ col: 'parent_id', table: 'habit', onDelete: 'set null' }, inArea],
		trash: 'delete_after'
	},
	variant: { sync: 'rows', existence: 'delete-wins', key: ['id'], cells: ['habit_id', 'name', 'sort_order', 'archived'], parents: [inHabit], archive: { col: 'archived' } },
	slot: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		cells: ['variant_id', 'task_id', 'fill_rule', 'sets', 'targets', 'min_targets', 'stretch_targets', 'min_sets', 'stretch_sets', 'from_level', 'time', 'sort_order'],
		parents: [
			{ col: 'variant_id', table: 'variant', onDelete: 'cascade' },
			{ col: 'task_id', table: 'task', onDelete: 'set null' }
		]
	},
	pause: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['habit_id', 'start', 'end', 'note', 'created_at'], parents: [inHabit] },
	prep_tick: { sync: 'rows', existence: 'last-wins', key: ['habit_id', 'date', 'item'], cells: [], parents: [inHabit] },
	identity: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['statement', 'sort_order', 'created_at'] },
	habit_identity: { sync: 'rows', existence: 'last-wins', key: ['habit_id', 'identity_id'], cells: [], parents: [inHabit, { col: 'identity_id', table: 'identity', onDelete: 'cascade' }] },

	// ---------- What happens ----------
	occurrence: {
		sync: 'rows',
		existence: 'derived',
		// Worked out from the habit and the date (server/ids.ts), so every device gives a day one id.
		key: ['id'],
		ident: ['habit_id', 'date'],
		facts: ['$did', 'notes', 'goals', 'kept', '$entries'],
		// The plan a day was logged against goes with what was logged.
		cells: ['notes', 'goals', 'kept', 'variant_id', 'picks', 'extra'],
		// Done, skipped or neither, when and at which level: what a person said. The app judges the day from it
		// and writes that in the same columns, in writes of its own (Capture.workedOut), which say nothing.
		groups: { $did: ['status', 'finished_at', 'level'] },
		starts: { status: 'due' },
		judged: { status: { missed: 'due' } },
		derived: { rollup: null },
		parents: [inHabit, { col: 'variant_id', table: 'variant', onDelete: 'set null' }]
	},
	entry: {
		sync: 'folded',
		into: 'occurrence',
		via: 'occurrence_id',
		cell: '$entries',
		id: 'id',
		cols: ['path', 'sort_order', 'task_id', 'values'],
		parents: [{ col: 'occurrence_id', table: 'occurrence', onDelete: 'cascade' }, inTask]
	},
	slip: { sync: 'rows', existence: 'delete-wins', key: ['id'], cells: ['habit_id', 'date', 'count', 'notes', 'created_at', 'time', 'place', 'feeling', 'with_whom'], parents: [inHabit] },
	craving: { sync: 'rows', existence: 'delete-wins', key: ['id'], cells: ['habit_id', 'date', 'time', 'created_at'], parents: [inHabit] },
	day_note: { sync: 'rows', existence: 'last-wins', key: ['date'], account: true, cells: ['text', 'updated_at'] },
	// Its id is the timer round's, so a round kept on two devices is one row.
	focus_time: { sync: 'rows', existence: 'delete-wins', key: ['id'], account: true, cells: ['date', 'end', 'minutes', 'why', 'created_at'] },
	todo: {
		sync: 'rows',
		existence: 'delete-wins',
		key: ['id'],
		account: true,
		cells: ['text', 'list', 'done_on', 'created_at'],
		// Moving a to-do writes its day, its time, how it repeats and where it waits together.
		groups: { $when: ['date', 'due_by', 'time', 'someday', 'since', 'kept_on', 'repeat'] },
		local: { reminded: 'the reminder this device sent' }
	},
	// Line by line, so two people in a shop can tick one list.
	todo_item: { sync: 'rows', existence: 'delete-wins', key: ['id'], cells: ['todo_id', 'text', 'done', 'sort_order'], parents: [{ col: 'todo_id', table: 'todo', onDelete: 'cascade' }] },
	event: {
		sync: 'rows',
		existence: 'grow-only',
		key: ['uid'],
		account: true,
		cells: ['at', 'type', 'v', 'habit_id', 'date', 'source', 'data'],
		clock: 'hlc',
		local: { seq: 'counts up on each device', token_id: 'keys belong to one server' },
		inherits: ['seq']
	},

	// ---------- The account ----------
	// Every device fills in what isn't set, so only what someone set travels.
	settings: { sync: 'rows', existence: 'derived', key: [], account: true, cells: [], doc: { col: 'data', rules: SETTINGS } },
	// Private habits sync, so what hides them does too: without it they would show on the next computer.
	private_lock: {
		sync: 'rows',
		existence: 'last-wins',
		key: [],
		account: true,
		cells: [],
		groups: { $passcode: ['passcode_hash', 'recovery_hash', 'created_at'] },
		local: { wrong_tries: 'wrong tries at this device', wait_until: 'the wait after them' }
	},
	account: { sync: 'local', why: 'each device has its own account row, and its password' },
	auth_session: { sync: 'local', why: 'sign-ins on this device' },
	private_shown: { sync: 'local', why: 'private habits shown on one sign-in here', emptied: true },
	api_token: { sync: 'local', why: 'keys reach one server' },
	device_key: { sync: 'local', why: 'computers that sync through this server' },
	push_subscription: { sync: 'local', why: 'browsers this server sends to' },
	reminder_sent: { sync: 'local', why: 'what this device sent', emptied: true },
	focus_clock: { sync: 'local', why: 'the timer running now, shared by the browsers of one server' },
	app_value: { sync: 'local', why: 'values of this server, such as its push keys and backup plan' },
	op_applied: { sync: 'local', why: 'saves this server already took' },
	undo_snapshot: { sync: 'local', why: 'Undo stays on the device that made the change', emptied: true },
	bulk_batch: { sync: 'local', why: 'Undo stays on the device that made the change', emptied: true },
	occurrence_alias: { sync: 'local', why: 'old links and queued saves of this device', emptied: true },
	rekey_merged: { sync: 'local', why: 'what this device merged once', emptied: true }
};
