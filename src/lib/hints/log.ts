// Hints and tours for the log screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const LOG_HINTS = {
	/** The log screen: only Done logs a row (Log.svelte, under the title). */
	'log-rows': [
		'Press Done under the open row to log it. Changing a number alone logs nothing.',
		'Log each row with its own Done button; changing a number logs nothing until then.',
		'Log a row with Done, and untick it to take it back. A changed number logs nothing by itself.'
	],
	/**
	 * The log screen: values filled in are suggestions until touched; finishing keeps them in each Task with something
	 * logged (src/lib/prefill.ts). Said without the button's name: a quick log's is Save.
	 */
	'log-suggestions': [
		'Change any value filled in from last time or the target; when you finish, the rest are kept in each Task you logged.',
		'Touch a suggested value to keep it now; finishing keeps the rest wherever something is logged.',
		'Keep a suggested value by touching it; the others are kept when you finish, in each Task with something logged.'
	],
	/** The log screen: ⋯ beside a Task swaps it for this day only. */
	'log-swap': [
		'Use ⋯ beside a Task to pick a different one for this day only; the plan stays as it is.',
		'Swap a Task for another this time from the ⋯ beside it; Undo swaps back.',
		'Press Keep in the plan after a swap from ⋯ to make it stick; otherwise it lasts this day only.'
	],
	/** The log screen: Change the plan is from now on; Add set and Remove set are this log's. */
	'log-plan': [
		'Use Change the plan, under the title, to keep new numbers, names or order from now on.',
		'Use Add set and Remove set for this log only; Change the plan, under the title, changes the next logs too.',
		'Turn on Change the plan, under the title, to rename, reorder or retarget for next time.'
	],
	/** The log screen: Focus on this, under the time field the focus timer adds to. */
	'log-timer': [
		'Press Focus on this under the time field: each round of the focus timer adds its minutes here.',
		'Leave the page while the focus timer runs if you like: its tab on the bar keeps count, and each round still adds here.',
		'Time this in rounds with breaks: Focus on this opens the timer, and its minutes land in this field.'
	],
	/** Today: a break habit's Resisted and its ⋯. */
	'log-resisted': [
		'Press Resisted when an urge passes; ⋯ logs a slip, with when, where and how it felt.',
		'Count the urges you let pass too: press Resisted. Slips go in through ⋯.',
		'Use ⋯ beside Resisted to log a slip, an urge from earlier, or to change what is logged.'
	],
	/** Today: the slip form. */
	'log-slip-details': [
		'Fill in only Count and Date if you like; the rest helps spot what sets it off.',
		'Add what you remember; after a few slips the row shows which ones come up most.',
		'Leave time, place, company, feeling and the note empty if you like. Patterns show on the row over time.'
	],
	/** Today: a tracker's button, Log (or Done, with nothing to fill in). */
	'log-tracker': [
		'Press the button on a tracker’s row whenever there is something to note: trackers have no due days.',
		'Log a tracker as often as you like, with no streak to keep up; the row shows the last value.',
		'Log a tracker from its row whenever there is something to note; nothing is ever missed.'
	],
	/** Today: Log (or Done, with nothing to fill in) on a habit that isn't due that day. */
	'log-extra': [
		'Press Log or Done beside a habit that isn’t due to log it anyway, as an extra day.',
		'Log a habit you did on a day off from here; the extra day counts as done.',
		'Log a habit off its days from here: an extra log is kept and counts as a day done, as any log does.'
	],
	/** Today: a habit with one number to reach, counted with + (place it where Today's row hints go). */
	'log-amount': [
		'Press + to count one step toward the target; Add an amount, in ⋯, takes any number.',
		'Use Add an amount in ⋯ for any other amount; + adds one step each press.',
		'Count one step with +, or add any amount to the total from ⋯.'
	],
	/** A routine's log. */
	'log-routine': [
		'Press Done to mark the open habit and move to the next; ⋯ beside the title marks or skips the rest.',
		'Open a habit with Tasks to log it in full; it comes back here when you finish.',
		'Mark each habit in turn with Done, or the rest at once from ⋯ beside the title.'
	]
} as const satisfies HintPool;

export const LOG_TOURS = {
	/** A first log of a habit with rows (sets, laps, rounds). */
	'log-first': {
		title: 'Your first log',
		steps: [
			{
				lines: [
					'Each Task is a card, and one is open at a time. Press another to do it now.',
					'The open Task shows its numbers; press any other Task to do that one next.'
				]
			},
			{
				lines: [
					'Press Done under the open row to log it. Changing a number alone logs nothing.',
					'A row counts once its Done is pressed; a number you change carries on to the rows still to do.'
				]
			},
			{
				lines: [
					'Touch a number filled in from last time or the target to keep it; Finish keeps the rest in each Task you logged.',
					'Change a suggested value to keep it now; a Task left alone while you log others is named above Finish, with Keep them.'
				]
			},
			{
				lines: [
					'Use ⋯ beside a Task to swap it for this day only; the plan stays as it is.',
					'Swap a Task for another this time from the ⋯ beside it; Undo in the band swaps back.'
				]
			},
			{
				lines: [
					'Press Finish to save the log, or Ctrl+Enter. Until then it saves as you go, so leaving is safe.',
					'Finish, or Ctrl+Enter, saves the log. Leave whenever you like: what you did is kept.'
				]
			}
		]
	}
} as const satisfies TourPool;
