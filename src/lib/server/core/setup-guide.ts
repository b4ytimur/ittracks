// What an assistant reads before it sets something up, one topic at a time, so the tool list it
// carries in every chat stays short. The shapes come from the same Zod schemas the editors and
// the setup action check against, so the guide can't drift from what is accepted.
import { z } from 'zod';
import { habitForm, taskForm } from '#lib/forms.ts';
import { templateFile } from '#lib/template.ts';
import { metricTypes } from '#lib/metric-types.ts';
import { viewChange } from '../views';
import { settingsFields } from '../settings-patch';
import { statsChange } from '../stats-change';
import { customMeasure, statCard } from '#lib/stats/model.ts';
import { taskTypeSchema } from '#lib/task-types.ts';

const schema = (s: z.ZodTypeAny) => {
	const { $schema: _s, ...rest } = z.toJSONSchema(s, { io: 'input', unrepresentable: 'any' }) as Record<string, unknown>;
	void _s;
	return rest;
};

const OVERVIEW = {
	words: {
		Habit: 'Something to build (done or not each due day) or to break (log slips; the run resets). Has a schedule, Variants, a cue, a streak rule, optional Levels (Minimum / Target / Stretch).',
		Tracker: 'A build habit with scoring "track": it only keeps what you log (weight, mood, sleep, money spent). Nothing is done or missed, so it has no streak, targets, Levels or misses and never counts toward a day or a group; it can be logged any day, and its schedule only says when to ask (reminders). It shows under Tracking on Today with its last value. Switch with edit_habit set: { scoring: "habit" or "track" }; what was logged stays.',
		Variant: 'A named version of a build habit, such as Workout A and Workout B. The schedule says which Variant is due on a day. A habit with one way of doing it has one Variant.',
		Slot: 'One line of a Variant: a Task with sets and targets (per field), or an auto-fill rule that picks a Task from the Library by its Tags. With Levels, minTargets and stretchTargets per field, and minSets and stretchSets (that level\'s sets; none asks for sets), and fromLevel, the lowest level it is part of: "minimum" (every day, at its Minimum numbers or else its Target\'s), "target" (not on a Minimum day) or "stretch" (an extra only a Stretch day has). Without fromLevel it goes by its numbers: once any Slot has a Minimum number, minSets or fromLevel "minimum", the Minimum is only those Slots. time ("20:00") makes a habit one done several times a day: a Slot per time, the same Task in each if you like, and a Slot without one goes by the habit\'s cue time. Each time is then logged, counted and reminded by itself, and the day is done once all of them are.',
		Task: 'A reusable thing you do, kept in the Library (Bench press, Spanish lesson, Water). Its fields say what is logged.',
		Field: `What a Task logs (called metrics in the forms). Types: ${metricTypes.join(', ')}. perSet (repeats: true) means once per set or row, such as weight and reps; otherwise once per log, such as minutes. A choice field has options (and optional scores per option for charts). sameDay says what a second quick log the same day does to a number logged once per log: add (glasses of water, the default) or replace (a weigh-in); log_value's mode overrides it.`,
		Part: 'What sits inside a Task: a step (a tick box) or another Library Task with its own sets and targets. A Task with parts and no per-set fields repeats in rounds (a circuit).',
		Schedule: 'When a build habit is due: weekly (fixed weekdays), frequency (N times a week or month), interval (every N days), rotation (Variants take turns, with rest days, or a cycle stepping by week), phases (schedules one after another: a program), group, follow (inside a routine).',
		Group: 'A habit whose days come from the habits inside it (schedule kind group); it is never logged itself.',
		Routine: 'A build habit with its own schedule and no Tasks of its own, with habits inside it that follow it (schedule kind follow). Done on it marks the habits inside.',
		Program: 'A habit with a phases schedule (a 4-week ramp-up, then maintain), often with habits inside. It travels as a template.',
		Template: 'A portable JSON file of one habit, the habits inside it and the Tasks they use, with local keys instead of ids. The Gallery has ready-made ones; any habit can be kept as one (save_template).',
		Area: 'A life area a habit or Task belongs to (Health, Learning). Named; a new name is added.',
		Measure: 'A formula over the fields you log, such as [Weight] * [Reps] or [Distance] / [Time] * 60 (Settings → Measures). Stats cards count logs by it, and a Task\'s records can list it.',
		Stats: 'The Stats page: boards of cards. A card is one number or chart (what it reads, how one log becomes a number, how a bucket combines, the range and the look). Each habit also has a Stats tab of cards, and can show one number on Today.',
		Grouping: 'Groupings hold tags (members, such as chest or legs in Muscle groups) with levels that say how much (high, medium, low). A Task carries tags at a level.',
		'Task type': 'What a new Task can start from: its fields, whether a timer runs between rows, and what a row is called. add_task takes type: its name.',
		'Starter pack': 'Copies units, groupings, measures and Task types in (gym, running, study…).',
		Identity: 'A sentence a habit votes for, such as "I am a runner".',
		Pause: 'Days a habit rests (not due, never a miss). A vacation pauses every habit.',
		Collection: 'A named group of Library Tasks: hand-picked, or a saved filter (tags, Area, text).',
		View: 'What a page (Today, Habits, Library, History) shows and in what order: a filter, sort and grouping, saved under a name. Each page is on one view; Default is a view too. A Today view also keeps its own words: rows (how much a row says), num (its one number), done (where finished habits go), first (Breaking first), hide (kinds of line it leaves out) and fits (only what fits the part of the day). Hidden features apply app-wide.'
	},
	workflow: [
		'1. Learn what exists: describe (habits, Tasks, fields), and the stats tools when advice should rest on the user\'s own data.',
		'2. Recommend: offer the user a few concrete options (schedule, size of the first step, Minimum level, cue) and let them choose. Prefer small starts.',
		'3. Draft the change: setup_read for a habit or Task to change (its form), or for templates to start from; this guide\'s topics for the shapes.',
		'4. Preview: call setup without apply. Read summary, warnings, and after. Show the user what will exist, in plain words, not JSON.',
		'5. Only when the user says yes: call setup again with the same changes, apply: true and the check. Then say what changed; setup_undo with the undo id takes it all back for a day.'
	],
	changes: {
		add_template: '{ template } or { from: "<slug or id>", answers: { "<question key>": value } }, plus reuse (default true: a Task named like one in the Library uses that one), remind, and start ("YYYY-MM-DD": when its rotations, intervals and phases start; before today puts it where the plan is now). It takes the starter packs the template names that the account lacks. Best for anything new with new Tasks, several Variants, habits inside, or phases. Topic "template".',
		add_habit: '{ habit }: a new habit using Tasks already in the Library (by name), or none (a plain yes/no habit). Topic "habit".',
		edit_habit: '{ habit: "<id or name>", set: { only the fields that change }, scheduleApplies, logsFollow }. Read the form with setup_read first. scheduleApplies is for the schedule: "today" (default: past days keep their plan) or "past". logsFollow is for the Variants\' Slots: a finished log keeps the Slots it had, so a Slot added later can\'t be logged there; "today" brings the Slots as they are after the change to today\'s log, "all" to every log (what is logged stays, and so does done or missed). The preview warns when finished logs keep their Slots. set may be {} to only bring the Slots to those logs.',
		slot: '{ habit, variant?, slot?, set?, at?, delete?, logsFollow? }: one Slot, without sending the Variants. set alone adds a Slot ({ taskId: "<Task name>", sets, targets, minTargets, stretchTargets, minSets, stretchSets, fromLevel, time }) at a place counting from 1 (at; default last). slot picks one by its Task (name or id), its id, or its place from 1; with set, only what is sent changes: targets, minTargets and stretchTargets are merged by field name ({ "Reps": 12 }; null takes a field\'s number away), sets, minSets, stretchSets, fromLevel, time, taskId and fillRule are replaced (another taskId drops the old numbers unless new ones come with it); with delete: true it is taken out (logs keep what was logged in it). variant (name or id) only when the habit has more than one. It answers and warns as edit_habit does, and takes logsFollow the same way.',
		add_task: '{ task }: a new Library Task. Topic "task".',
		edit_task: '{ task: "<id or name>", set, units: { "<field>": "convert" or "relabel" } }. units only when the preview says a field with values changes unit.',
		progression: '{ habit, answer: "raise" or "not_yet", tasks? }: answers Today\'s raise suggestion (today lists them under raise). raise: Target and Stretch go up in every Slot by the habit\'s progression, logs before keep what they aimed for. tasks (names) raises only those and leaves the others. not_yet: the targets stay and the count starts again today.',
		archive: '{ habit or task, archived: false to bring it back }. Archiving keeps every log.',
		save_template: '{ habit, name?, description?, set? }: keep it, with the habits inside it and its Tasks, in My templates in the Gallery. set is what the Share page adds, and what is left out stays usual: category, daysPerWeek, minutesPerDay, equipment, includeArea, includePool (the Tasks its Slots pick from), includeHowTo, includeNote (its own note; off), suggestReminder, and the questions whoever adds it answers: askDays (daysLabel), askTime (timeLabel) and numbers: [{ label, fields: ["Weight" or "Squat: Weight"], default, unit, scale, leave: [Variants it leaves as they are] }].',
		view: '{ change: one view change }: a saved view (filter, sort, grouping, and for Today the rows, number and done items) on Today, Habits, Library or History, which view a page is on or opens with, the Today and Habits layout, hidden features, the start page, or a view template. Topic "views"; setup_read ref "views" shows them and every option.',
		settings: '{ set: { only the settings that change }, renames?, unitRenames? }: day start, parts of the day, logging past days, the day note, new habits, focusGoal (minutes of focus a day), theme, scheme, units, groupings, Task types. A list is replaced whole. Two are kept for each habit, by name, and only the ones given change: logGuides { "<habit>": { open: "start" (Start on top of its log) or "right" (right away), rest: seconds after each set } } leads through its log one set at a time, logLayouts { "<habit>": "all" } keeps its whole log open; null takes either off. Topic "account".',
		measure: '{ set: { name, formula, unit, per, combine } } adds one; { measure: "<name>", set } changes it; { measure, delete: true } deletes it (or turns it off while cards count by it). A turned-off measure no longer holds its name: set may add a new one with it, and the name then finds the new one (the turned-off one by its id). Topic "stats".',
		stats: '{ change: one Stats change }: boards, cards on a board or a habit\'s Stats tab, the number on Today. Topic "stats".',
		area: '{ area: "<name>", set: { name, color, icon } } adds or changes one; delete: true; or { order: [names] }.',
		identity: '{ identity: "<sentence>" } adds one; with statement: rewords it; delete: true; or { order }.',
		tag: '{ tag, grouping } adds a tag to a grouping or moves it; name renames it; delete: true removes one no Task has.',
		pause: '{ habit?, from, to, note } pauses a habit, or every habit (a vacation) without habit; remove: true ends the pause that covers from.',
		delete: '{ habit or task }: deleted for good a day later (setup_undo works only until then). Prefer archive, which keeps every log.',
		pin: '{ habit, pinned, logs? } or { order: [habits] }: a home screen shortcut; for a habit to break, logs says what a tap does: slip (the usual) or resisted, a craving resisted. The menu holds four; setup_read ref "settings" lists them as shortcuts, and pinned ones off the menu (archived, deleted, or past the four) under shortcutsWaiting.',
		pack: '{ pack, remove? }: copy a starter pack in, or take it out.',
		collection: '{ collection?, set: { name, parent, tasks | filter }, delete? }: a Library Collection.',
		remove_template: '{ template }: take a template out of My templates.',
		key: 'add_habit, add_task and add_template take key: your own name for what they make, so a later change in the same request can use it (a Slot\'s taskId, a parentId).'
	},
	refs: 'In add_habit, edit_habit, the Slot changes, add_task and edit_task, ids can be written as short keys ("A", "push") for new things, and Tasks, fields, habits, Areas and Variants can be named instead of using ids. A key on one change (key: "press") lets a later change in the same request use what it made. Everything in one request applies together or not at all.',
	topics: { habit: 'The habit form', task: 'The Task form', schedule: 'Every schedule kind with examples', template: 'The template file', views: 'View changes', account: 'Settings, Areas, identities, tags, pauses, packs, Collections, deleting', stats: 'Measures, Stats boards and cards', examples: 'Worked requests for common goals' }
};

const SCHEDULES = {
	weekdays: '0 = Monday … 6 = Sunday.',
	dates: 'start may be left out or "today".',
	variants: 'Variants are named by key, id or name. A habit with one Variant may leave variantId out, and weekly days may be a list of weekdays.',
	kinds: {
		weekly: { example: { kind: 'weekly', days: { '0': 'A', '2': 'B', '4': 'A' } }, about: 'Fixed weekdays, each with its Variant.' },
		weeklyOne: { example: { kind: 'weekly', days: [0, 2, 4] }, about: 'Fixed weekdays, one Variant.' },
		frequency: { example: { kind: 'frequency', times: 3, period: 'week' }, about: 'N times a week or month, any days.' },
		interval: { example: { kind: 'interval', every: 1 }, about: 'Every N days from start; every: 1 is daily.' },
		rotation: {
			example: { kind: 'rotation', step: 'variant', order: [{ variantId: 'A', restDays: 1 }, { variantId: 'B', restDays: 2 }], onMiss: 'wait', weekdays: [] },
			about: 'Variants take turns: after A rest 1 day, then B, rest 2 days, then A again. weekdays is not used here (leave []): only a rotation by week keeps to weekdays. onMiss: wait (the missed Variant comes again) or skip (move on).'
		},
		cycle: { example: { kind: 'rotation', step: 'week', order: [{ variantId: 'Set A' }, { variantId: 'Set B' }], weekdays: [0, 3] }, about: 'Set A one week, Set B the next, on the given weekdays.' },
		phases: {
			example: { kind: 'phases', phases: [{ length: 2, unit: 'week', schedule: { kind: 'frequency', times: 2, period: 'week', variantId: 'Easy' } }, { length: null, unit: 'week', schedule: { kind: 'frequency', times: 3, period: 'week', variantId: 'Full' } }] },
			about: 'A program: each phase runs a schedule for its length; the last may have length null (no end).'
		},
		group: { example: { kind: 'group', target: null, minimum: null }, about: 'Due when a habit inside is due; done when all (target null) or target of them are done. Put habits in it with their parentId.' },
		follow: {
			example: { kind: 'follow', variantId: 'Main', on: null },
			about: 'For a habit inside a routine (parentId = the routine): due whenever the routine is, or only on the routine\'s Variants listed in on. map pairs routine Variant -> this habit\'s Variant.'
		},
		routineRule: { example: { rollup: { target: 2, minimum: 1 } }, about: 'Any own schedule of a routine may add rollup: done when target habits inside are done (null: all).' }
	}
};

export const EXAMPLES = [
	{
		goal: 'Learn Spanish: 15 minutes a day, at least 5 on a bad day, plus new words.',
		changes: [
			{
				op: 'add_template',
				template: {
					habit: {
						name: 'Spanish',
						direction: 'build',
						schedule: { kind: 'interval', every: 1, start: 'today', variantId: 'a' },
						variants: [{ key: 'a', name: 'Daily', slots: [{ task: 'study', targets: { mins: 15, words: 10 }, minTargets: { mins: 5 } }] }],
						levels: { enabled: true, minimum: '5 minutes', target: '15 minutes', stretch: '30 minutes' },
						cue: { time: '08:00', after: 'Coffee' }
					},
					tasks: [
						{
							key: 'study',
							name: 'Spanish study',
							metrics: [
								{ key: 'mins', name: 'Minutes', type: 'duration', unit: 'min' },
								{ key: 'words', name: 'New words', type: 'count' },
								{ key: 'what', name: 'What', type: 'choice', choices: ['App', 'Podcast', 'Book', 'Tutor'] }
							]
						}
					]
				}
			}
		]
	},
	{
		goal: 'Gym A/B: two workouts taking turns with a rest day between, weight and reps per set.',
		changes: [
			{
				op: 'add_template',
				template: {
					habit: {
						name: 'Gym',
						direction: 'build',
						schedule: { kind: 'rotation', step: 'variant', order: [{ variantId: 'A', restDays: 1 }, { variantId: 'B', restDays: 1 }], onMiss: 'wait', weekdays: [] },
						variants: [
							{ key: 'A', name: 'Workout A', slots: [{ task: 'squat', sets: 3, targets: { w: 60, r: 8 } }, { task: 'bench', sets: 3, targets: { w: 40, r: 8 } }] },
							{ key: 'B', name: 'Workout B', slots: [{ task: 'squat', sets: 3, targets: { w: 60, r: 8 } }, { task: 'row', sets: 3, targets: { w: 40, r: 10 } }] }
						]
					},
					tasks: [
						{ key: 'squat', name: 'Squat', restTimerEnabled: true, tags: [{ name: 'legs', level: 1 }], metrics: [{ key: 'w', name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { key: 'r', name: 'Reps', type: 'count', repeats: true, times: true }] },
						{ key: 'bench', name: 'Bench press', restTimerEnabled: true, tags: [{ name: 'chest', level: 1 }, { name: 'triceps', level: 2 }], metrics: [{ key: 'w', name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { key: 'r', name: 'Reps', type: 'count', repeats: true, times: true }] },
						{ key: 'row', name: 'Barbell row', restTimerEnabled: true, tags: [{ name: 'back', level: 1 }], metrics: [{ key: 'w', name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { key: 'r', name: 'Reps', type: 'count', repeats: true, times: true }] }
					]
				}
			}
		],
		note: 'Field keys are per Task here (w, r), so two Tasks may reuse them. With reuse (the default) a Task named like one in the Library uses that one.'
	},
	{
		goal: 'Quit smoking, cutting down from 10 a day by 1 each week.',
		changes: [{ op: 'add_habit', habit: { name: 'No smoking', direction: 'break', limit: { max: 10, period: 'day', taper: { by: 1, every: 'week', floor: 0 } }, cost: { amount: 0.5, unit: '€' } } }]
	},
	{
		goal: 'Drink less: up to 3 a day, only on weekends and not after 22:00.',
		changes: [{ op: 'add_habit', habit: { name: 'Drinks', direction: 'break', slipMeans: 'Any drink with alcohol', limit: { max: 3, period: 'day', days: [5, 6], hours: { from: null, to: '22:00' } } } }],
		note: 'limit.days: the weekdays any are allowed on (0 = Monday); on the others none are. limit.hours: when any are allowed, from or to alone or both. Leave either out for every day or all day.'
	},
	{
		goal: 'Keep track of my weight every morning, without a streak or a goal.',
		changes: [
			{ op: 'add_task', key: 'weigh', task: { name: 'Weigh-in', metrics: [{ name: 'Weight', type: 'number', unit: 'kg', sameDay: 'replace' }] } },
			{ op: 'add_habit', habit: { name: 'Weight', scoring: 'track', schedule: { kind: 'interval', every: 1 }, cue: { time: '07:30' }, variants: [{ name: 'Weigh-in', slots: [{ taskId: 'weigh' }] }] } }
		],
		note: 'A tracker has no targets. sameDay: replace makes a second weigh-in the same day replace the first instead of adding to it.'
	},
	{
		goal: 'A morning routine with three habits inside, done when at least two are done.',
		changes: [
			{ op: 'add_habit', key: 'morning', habit: { name: 'Morning routine', schedule: { kind: 'interval', every: 1, rollup: { target: 2, minimum: 1 } } } },
			{ op: 'add_habit', habit: { name: 'Make the bed', parentId: 'morning', schedule: { kind: 'follow', on: null } } },
			{ op: 'add_habit', habit: { name: 'Stretch 5 minutes', parentId: 'morning', schedule: { kind: 'follow', on: null } } },
			{ op: 'add_habit', habit: { name: 'Glass of water', parentId: 'morning', schedule: { kind: 'follow', on: null } } }
		]
	},
	{
		goal: 'Run three times a week instead of every day, from today on.',
		changes: [{ op: 'edit_habit', habit: 'Running', set: { schedule: { kind: 'frequency', times: 3, period: 'week' } } }],
		note: 'A habit with more than one Variant needs variantId. The past keeps its old plan unless scheduleApplies is "past".'
	},
	{
		goal: 'Run 6 km instead of 5, with 2 km as the Minimum on bad days, and have today\'s run count by it.',
		changes: [{ op: 'slot', habit: 'Running', slot: 'Run', set: { targets: { Distance: 6 }, minTargets: { Distance: 2 } }, logsFollow: 'today' }],
		note: 'One Slot, only the numbers that change: the rest of the habit, and the Slot\'s other fields, stay as they are.'
	},
	{
		goal: 'A measure for running speed in km/h from the Distance and Time of each run.',
		changes: [{ op: 'measure', set: { name: 'Speed', formula: '[Distance] / [Time] * 60', per: 'log', combine: 'avg', unit: 'km/h' } }],
		note: 'Field names go in square brackets. per: set works it out on each set and combines (sum, max, avg); per: log once per log.'
	},
	{
		goal: 'A Running board on Stats with kilometres per week, and this week\'s kilometres on Today.',
		changes: [
			{ op: 'stats', change: { op: 'board.add', name: 'Running' } },
			{ op: 'stats', change: { op: 'card.save', where: { board: 'Running' }, card: { title: 'Km per week', source: 'field', fields: ['Distance'], combine: 'sum', bucket: 'week', chart: 'bars', range: '12m' } } },
			{ op: 'stats', change: { op: 'headline', habit: 'Running', card: { title: 'Km this week', source: 'field', fields: ['Distance'], combine: 'sum', range: 'week' } } }
		],
		note: 'A card takes the fields series takes (source, fields, task, measure, combine, bucket, split, habits, tags) plus title, chart, size, range, goal, previous and rolling.'
	},
	{
		goal: 'The day starts at 4 in the morning, with a morning and an evening part of the day, and a week off over the holidays.',
		changes: [
			{ op: 'settings', set: { dayStart: '04:00', ranges: [{ name: 'Morning', start: '06:00', end: '10:00' }, { name: 'Evening', start: '18:00', end: '22:00' }] } },
			{ op: 'pause', from: '2026-12-24', to: '2026-12-31', note: 'Holidays' }
		]
	},
	{
		goal: 'Add a choice of what kind of run (Easy, Tempo, Long) to the Run Task, which logs Distance and Time.',
		changes: [
			{
				op: 'edit_task',
				task: 'Run',
				set: { metrics: [{ name: 'Distance', type: 'number', unit: 'km' }, { name: 'Time', type: 'duration', unit: 'min' }, { name: 'Kind', type: 'choice', choices: ['Easy', 'Tempo', 'Long'] }] }
			}
		],
		note: 'metrics is replaced whole, so send every field the Task keeps. A field named like one it has keeps its id and its logged values.'
	}
];

const TOPICS = {
	overview: () => OVERVIEW,
	habit: () => ({
		about: 'The habit editor\'s form. add_habit fills what you leave out; edit_habit replaces only the fields in set. Variant and Slot ids may be short keys; Slot taskId may be a Task name; targets may be keyed by field name; parentId, cue.afterHabitId and ifThen.habitId may be habit names; areaId may be an Area name; identityIds may be statements ("I am a runner"); triggers (a break habit\'s feelings) may be plain words.',
		schema: schema(habitForm)
	}),
	task: () => ({
		about: 'The Task editor\'s form (the Library). Field (metric) ids may be left out or short keys; a field named like one the Task has keeps its id (and its logs). Choice options may be plain words; scores may be keyed by option name. parts may be step names, or {taskId: "<Task name>", sets, targets}. tags may be names.',
		schema: schema(taskForm)
	}),
	schedule: () => SCHEDULES,
	template: () => ({
		about: 'A template file. Keys (task, metric and Variant keys) are local to the file. format, version and name may be left out. Slots point at the file\'s tasks by key; targets are keyed by the Task\'s metric keys. children are habits inside the habit, each with a key and a parent key (null: inside the file\'s habit). questions are asked when it is added (answers on add_template).',
		schema: schema(templateFile)
	}),
	views: () => ({
		about: 'One view change per setup change ({ op: "view", change }). save makes a named view on a page (state: filter, sort, group, and for Today rows, num, done, first, hide and fits; fields left out are blank) and puts the page on it; update changes a view (by name or id; "default" is the page default); select puts a page on a view; delete removes one; open sets what a page opens with ("last", "default" or a view); patch changes the layout (today, habits, history, hidden features, startPage), only the keys sent; template switches the view template: the sentence of Default on Today and the defaults of the other pages take its words (keep: true keeps your own changes). To start a new Today view from a template, save one with the Today words of that template, as the views list does. Areas, a habit and an identity in state may be named. setup_read ref "views" lists the views now and every allowed sort, group, rows, num and done value.',
		example: { op: 'view', change: { op: 'save', page: 'today', name: 'Gym days', state: { areas: ['Fitness'], sort: 'cue', group: 'part' } } },
		schema: schema(viewChange)
	}),
	account: () => ({
		about: 'Changes to the account rather than to one habit or Task. setup_read ref "settings" shows them all now, in the shapes these take. settings: set holds only the keys that change and is checked like the Settings page (a list is replaced whole, so send every unit kind, grouping or type it keeps); renames moves habits from a part of the day to its new name ({ "old": "new" }); unitRenames carries fields written in a unit to its new name. Task types (taskTypes) are your own types; the plain ones are always there.',
		changes: OVERVIEW.changes,
		examples: [
			{ op: 'settings', set: { pastDays: 3, dayNote: true } },
			{ op: 'settings', set: { logGuides: { 'Upper body': { open: 'start', rest: 90 } } } },
			{ op: 'area', area: 'Health', set: { color: '#16a34a', icon: '★' } },
			{ op: 'identity', identity: 'I am a runner' },
			{ op: 'tag', tag: 'glutes', grouping: 'Muscle groups' },
			{ op: 'pause', habit: 'Running', from: '2026-12-01', to: '2026-12-07', note: 'Sick' },
			{ op: 'collection', set: { name: 'Leg day', tasks: ['Squat', 'Lunge'] } },
			{ op: 'add_task', task: { name: 'Deadlift', type: 'Strength' } }
		],
		settings: schema(settingsFields),
		taskType: schema(taskTypeSchema)
	}),
	stats: () => ({
		about: 'Stats changes, one per setup change ({ op: "stats", change }). Boards and cards may be named instead of ids; habits by name. board.add { name, template? } (setup_read ref "stats" lists templates); board.patch { board, name?, range?, filter? }; board.delete / board.move { board, dir: -1 or 1 }; card.save { where: { board } or { habit } (a habit\'s Stats tab), card, index? }: a card with an id it has replaces it; card.delete { where, card }; card.order { where, ids }; habit.reset { habit }: its tab back to automatic cards; headline { habit, card or null }: the number on Today (picked last, it takes the place of the one picked in the habit\'s row); open { value: "last" or a board }. A card takes the fields series takes (source, fields, task, measure, combine, bucket, split, habits, tags; a measure may be named) plus title, chart, size, range ("page" follows the board), goal, goalMax, previous, rolling (0, 7, 30), running, stacked, top; or the stored card shape (cardSchema). Measures are their own change ({ op: "measure" }). analysis_options lists sources, measures, combines, buckets and splits.',
		examples: EXAMPLES.filter((e) => e.changes.some((c) => c.op === 'stats' || c.op === 'measure')),
		measureSchema: schema(customMeasure),
		cardSchema: schema(statCard),
		changeSchema: schema(statsChange)
	}),
	examples: () => ({ examples: EXAMPLES })
};
export type GuideTopic = keyof typeof TOPICS;
export const GUIDE_TOPICS = Object.keys(TOPICS) as [GuideTopic, ...GuideTopic[]];

/**
 * A format's pattern written once, under `formats`, instead of on every field that has it (a
 * UUID's is 150 characters and the habit form has dozens of ids). Only patterns that repeat move;
 * a field whose pattern differs from the one listed keeps its own.
 */
export function patternsOnce<T>(topic: T): T & { formats?: Record<string, string> } {
	const seen = new Map<string, number>();
	const each = (v: unknown, fn: (o: Record<string, unknown>) => void) => {
		if (Array.isArray(v)) v.forEach((x) => each(x, fn));
		else if (v && typeof v === 'object') {
			fn(v as Record<string, unknown>);
			Object.values(v).forEach((x) => each(x, fn));
		}
	};
	const key = (o: Record<string, unknown>) => (typeof o.format === 'string' && typeof o.pattern === 'string' ? `${o.format}\n${o.pattern}` : null);
	each(topic, (o) => {
		const k = key(o);
		if (k) seen.set(k, (seen.get(k) ?? 0) + 1);
	});
	const formats: Record<string, string> = {};
	for (const [k, n] of seen) {
		const [f, pattern] = k.split('\n');
		if (n > 1 && !(f in formats)) formats[f] = pattern;
	}
	if (!Object.keys(formats).length) return topic as T & { formats?: Record<string, string> };
	const walk = (v: unknown): unknown => {
		if (Array.isArray(v)) return v.map(walk);
		if (!v || typeof v !== 'object') return v;
		const o = v as Record<string, unknown>;
		const moved = typeof o.format === 'string' && formats[o.format] === o.pattern;
		return Object.fromEntries(Object.entries(o).flatMap(([k, x]) => (moved && k === 'pattern' ? [] : [[k, walk(x)]])));
	};
	return { ...(walk(topic) as T), formats: { about: 'Every string field with one of these formats is checked against its pattern, written here once.', ...formats } };
}

export const setupGuide = (topic: GuideTopic = 'overview') => patternsOnce({ topic, ...TOPICS[topic]() });
