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
	/** The log screen: values filled in are suggestions until touched or finished. */
	'log-suggestions': [
		'Change any value filled in from last time or the target; each counts once touched, or when you press Finish.',
		'Change the suggested numbers that differ from what you did; Finish keeps the rest.',
		'Touch a suggested value to save it now, or press Finish to keep them all.'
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
	/** The log screen: a time field's timer. */
	'log-timer': [
		'Start the timer under a time field; Stop puts the minutes in.',
		'Leave the page while the timer runs if you like: it keeps going, and Stop fills in the time.',
		'Pick Stopwatch, a countdown or a focus block, then Start. Stop logs the minutes.'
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
	/** Today: a tracker's Log. */
	'log-tracker': [
		'Press Log on a tracker whenever there is something to note: trackers have no due days.',
		'Keep a value with Log, with no streak to keep up; the row shows the last one.',
		'Add a value to a tracker with Log, as often as you like.'
	],
	/** Today: Log on a habit that isn't due that day. */
	'log-extra': [
		'Press Log beside a habit that isn’t due to log it anyway, as an extra day.',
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
					'Numbers filled in come from last time or the target. They count once touched, or when you finish.',
					'Filled-in values are suggestions until you change one or press Finish.'
				]
			},
			{
				lines: [
					'Use ⋯ beside a Task to swap it for this day only. Change the plan, under the title, is for next time too.',
					'Swap a Task for this day from its ⋯; change it for good with Change the plan, under the title.'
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
