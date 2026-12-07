// Hints and tours for the habit screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const HABIT_HINTS = {
	// The full editor of a new habit: how its lines work.
	'habit-lines': [
		'Press a line to open it and change it. Save habit at the end keeps it all.',
		'Open each line where it stands; nothing is kept until you press Save habit.',
		'Open any line to change it; the + buttons further down add more to this habit.'
	],
	// A held line, above its Save.
	'habit-held': [
		'Press its Save to keep this change: it counts past days again, and what you logged stays.',
		'Save this to judge earlier days again; your logs stay as they are, and Undo takes it back.',
		'Press Save when you are ready: this counts past days again, so it waits for you.'
	],
	// More than one Variant, and the days bring up only one of them.
	'habit-variants-days': [
		'Pick which Variant comes up on which day under Days.',
		'Set under Days when each Variant is due, or pick Rotate through Variants so they take turns.',
		'Give a second Variant days of its own under Days.'
	],
	// A rotation's order, its own list of turns (ScheduleFields): + Turn lets a Variant come more than once. True of any
	// rotation, by Variant or by week, with one turn or many. Retired once a turn is added.
	'habit-rotation-order': [
		'Press + Turn for another turn in the order: a Variant can come more than once in each round.',
		'Add turns with + Turn; the same Variant can take two or more turns in one round.',
		'Use + Turn when a Variant should come up more than once before the round starts again.'
	],
	// A Slot with number fields and no target yet.
	'habit-targets': [
		'Leave a target empty to log freely. With one, the day is done once you reach it.',
		'Fill in a target for what a done day reaches, or leave it empty so anything you log counts.',
		'Set a number to aim for, or leave it empty and just log.'
	],
	// Levels on, numbers to log, and no Minimum numbers.
	'habit-levels-numbers': [
		'Give a Task a Minimum under What you do, so a short day can count.',
		'Set a Minimum number on a Task to make the easy version count.',
		'Press Change on a Task under What you do to fill in its Minimum column.'
	],
	// A habit with no Tasks, and no group or routine anywhere yet.
	'habit-holds': [
		'Put habits inside this one to make it a routine; they follow its days.',
		'Make this a routine by putting other habits inside it; Done on it marks them done.',
		'Hold other habits here, as this one has no Tasks: put some inside, or make a new one inside it.'
	],
	// The section headings, while their order is as it came.
	'habit-sections': [
		'Drag a heading by its grip, or tap the grip for Move up and Move down, to order sections on every habit of this kind.',
		'Move a heading by its grip to put these sections in your own order.',
		'Tap a heading’s grip to move a section up or down. Every habit of this kind follows.'
	],
	// A + was used on a new habit for a line it doesn't start with. The fold below is named by kind.
	'habit-start-with': [
		'Pick lines in the fold just below to have them on every new one of this kind.',
		'Start every new one of this kind with the lines you add often: pick them in the fold below.',
		'Open the fold below and press the lines each new one of this kind should start with.'
	],
	// Raise targets is left out: nothing to raise yet.
	'habit-raise-target': [
		'Set a number target on a Task to get raise suggestions.',
		'Add a target to a Task under What you do; Raise targets needs one to raise.',
		'Give a Task a target, and Today can suggest raising it once you keep reaching it.'
	],

	// ----- Step by step: one line per step -----
	'habit-guided-what': [
		'Name it the way you would say it, such as {habit}. Tasks below are optional.',
		'Add a Task for each thing you log, such as {task}; with none, you just tick it off.',
		'Pick Track for something you only keep a log of, such as {tracker}.'
	],
	'habit-guided-break': [
		'Name what you want to stop, such as {breakHabit}. The counter starts on Counting from.',
		'Pick the day it starts counting from; it then shows the days since the last slip.',
		'Name the habit to stop; slips and resisted cravings are logged from Today.'
	],
	'habit-guided-days': [
		'Pick the days it is due. A quick button covers most plans.',
		'Choose every day, some weekdays, or a number a week: the days set when it shows on Today.',
		'Set the days it is due; on a day it isn’t, it can still be logged as an extra.'
	],
	'habit-guided-when': [
		'Tie it to something you already do, such as after {after}. It is easier to start.',
		'Add a time or a place, such as {place}, to make it easier to start. All of it is optional.',
		'Stack it after a habit you keep, or set a reminder for its time.'
	],
	'habit-guided-instead': [
		'Decide now what you will do when the urge comes, such as {instead}.',
		'Name the urge and what you will do instead, so the choice is made before it comes.',
		'Keep the feelings you may log with a slip; Today shows which come up most.'
	],
	'habit-guided-limit': [
		'Quit outright, or allow up to a limit that can drop over time.',
		'Set a limit per day or week to cut down, and lower it bit by bit.',
		'Allow up to a limit to cut down; Lower the limit over time then brings it down each week or month.'
	],
	// The Check step: what comes after saving, true to the kind of habit. A habit to build has Start small right below.
	'habit-next-build': [
		'Add a reminder from its page once it is saved, for a nudge at its time.',
		'Find Levels, Identity, Treat and more as + buttons on its page once it is saved.',
		'Log it from Today on its days; its page keeps every setting to change later.'
	],
	'habit-next-track': [
		'Log a value whenever you like: a tracker has nothing done or missed, so it has no streak.',
		'Find it on Today under Tracking, with its last value.',
		'Add a reminder on its page to be asked for a value on its days.'
	],
	'habit-next-group': [
		'Put habits inside from its page, or make new ones already inside it.',
		'Log the habits inside it, not the group: it is due when one of them is, and has no log of its own.',
		'Use Put inside on its page for habits you have, or + New habit inside for new ones.'
	],
	'habit-next-break': [
		'Log a slip or a resisted craving from Today; a slip starts the counter again.',
		'Change its cost, feelings and Instead line on its page at any time.',
		'See on Today the days since the last slip, or the days within the limit.'
	]
} as const satisfies HintPool;

export const HABIT_TOURS = {
	// The first visit to a habit's page.
	'habit-page': {
		title: 'A habit’s page',
		steps: [
			{
				lines: [
					'Each line says what it is set to. Press one to open it where it stands.',
					'Lines read as sentences; press any of them to change it right there.'
				]
			},
			{
				lines: [
					'Most changes save by themselves, with Undo in the band.',
					'There is no Edit mode: a change is kept as you make it, and the band offers Undo.'
				]
			},
			{
				lines: [
					'A change that counts past days again waits for its own Save, marked not saved.',
					'Lines that would judge past days again wait for Save, and say what saving does.'
				]
			},
			{
				lines: [
					'The + buttons near the end add more: a reminder, Levels, a treat and so on.',
					'Add what this habit lacks with the + buttons below the sections.'
				]
			},
			{
				lines: ['Chain and Stats, in the tabs, show how it has gone.', 'Its tabs show the chain of days and its Stats.']
			}
		]
	}
} as const satisfies TourPool;
