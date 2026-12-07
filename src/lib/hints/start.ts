// Hints and tours for the start screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const START_HINTS = {
	/** Under the box's read-back: its words are menus. */
	'start-say-words': [
		'Press an underlined word to change it before you start; press the name to fix it.',
		'Open any underlined word for a short list: what kind, how much, how often, when.',
		'Press the word that is off, or rewrite the line, until it reads right.'
	],
	/** Above a template's questions, on its page and on import. */
	'template-questions': [
		'Change any answer and the sentence above follows; each starts with a suggestion.',
		'Answer what fits you, then add. Everything can still be changed on the habit’s page.',
		'Set the days, the time or the starting numbers here; the rest comes as the template has it.'
	],
	/** Beside "Make separate Tasks", when a template's Task is one you have. */
	'template-reuse': [
		'Leave this off to keep all the logs of your own Task in one place.',
		'Tick this for a separate Task with no history; yours keeps what you logged on it.',
		'Tick this only if this habit should log apart from the Task you have.'
	],
	/** Under a template's Tasks, on its page and on import: they can be renamed or left out before adding. */
	'template-tasks': [
		'Press a Task’s name to rename it, or press Leave out on one you don’t want; the rest comes as the template has it.',
		'Rename a Task by pressing its name; Leave out drops it from what is added, and Put back brings it back.',
		'Leave out a Task you won’t do, before adding; the sentence and the list above follow.'
	],
	/** On the Gallery, while none of your own is kept there. */
	'gallery-yours': [
		'Keep one of your habits here: open it, then ⋯ › Keep as a template.',
		'Keep a habit from its ⋯ › Keep as a template; it shows at the top here, ready to add again.',
		'Use Share as a template, in a habit’s ⋯, to keep it here with questions to answer when it is added.'
	],
	/** Under the file field on import. */
	'import-file': [
		'Pick a file that ends in .ittracks.json, or paste its text; nothing is added until you press Add.',
		'Take a whole backup to Settings › Restore instead; this page adds one template.',
		'Pick or paste a template to see what it adds and its questions before anything changes.'
	],
	/** On the Select bar, the first time. */
	'bulk-first': [
		'Tick rows, pick a change, and each row says what it will do before you apply.',
		'Tick rows, then pick a change; nothing happens until Apply, and Undo puts it all back.',
		'Tick what to change; rows a change can’t apply to say why and stay as they are.'
	]
} as const satisfies HintPool;

export const START_TOURS = {
	/** An empty Today, the first time: what a habit is, the box, Tasks and the Gallery. */
	'start-tour': {
		title: 'Getting started',
		steps: [
			{
				lines: [
					'Make a habit for something to do, to keep track of or to stop; Today lists what is due each day.',
					'Add habits for what Today should ask about: something to do, a number to log, or something to stop.'
				]
			},
			{
				lines: ['Write one the way you would say it, such as “{say}”, then press Start tracking.', 'Say what, and if you like how much and how often, such as “{say}”.']
			},
			{
				lines: [
					'Press an underlined word in the line it reads back to change it before you start.',
					'Check the line under the box: it is what was understood, and each underlined word can be changed.'
				]
			},
			{
				lines: [
					'Log an amount on its Task: one is made in the Library for any amount you say, such as pages or minutes.',
					'Find what you log in the Library: an amount you say, such as pages or minutes, becomes a Task there.'
				],
				go: { href: '/library', label: 'Open the Library' }
			},
			{
				lines: ['Browse the Gallery for ready-made habits and plans; Add takes one as it comes, with Undo.', 'Start from the Gallery instead: ready-made habits and plans, each added with Undo.'],
				go: { href: '/gallery', label: 'Open the Gallery' }
			}
		]
	}
} as const satisfies TourPool;

/**
 * The box's line while nothing is written: what it reads, in a few ways, with examples from the pools. Each wording
 * names one thing it understands (src/lib/say/read.ts); the one shown turns between visits, as a hint does.
 */
export const SAY_LINES = [
	'Say what, how much and how often, such as “{sayHow} {sayWhen}”.',
	'Add a time or a part of the day if you like, such as “{sayHow} {sayAt}”.',
	'Start with “less”, “stop”, “quit” or “no” for something to cut out, such as “{sayStop}”.',
	'Start with “track” for a number to keep a log of, such as “{sayTrack}”.',
	'Name the days, or say “3 times a week” or “every other day”. English and German both work.',
	'Write it as you would say it, such as “{say}”. Words it doesn’t read stay in the name.'
] as const;

/** The Gallery's line under its title, in a few ways. */
export const GALLERY_LINES = [
	'Ready-made habits: Add takes one as it comes, with Undo.',
	'Open one to answer its questions before adding it; Add on a row takes the suggestions.',
	'Habits set up by others and by you, ready to add and change after.',
	'Add one as it comes, or open it first to fit it to you.'
] as const;

/**
 * The line under Today's title while there are no habits yet, in place of "0 of 0 done" (asked of Today's title line).
 * Each is one verb-first sentence pointing at the ways in below; how to word a habit is the box's own line (SAY_LINES).
 */
export const EMPTY_TODAY_LINES = [
	'Say a habit in the box below to start.',
	'Write a habit below, or open the Gallery.',
	'Start below: say a habit in a line, or pick a ready-made one.',
	'Add a ready-made habit below in one press, or say your own.'
] as const;
