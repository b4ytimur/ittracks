// Hints and tours for the settings screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const SETTINGS_HINTS = {
	'settings-daystart': [
		'Set a later start if your day often runs past midnight; logs before it count for the day before.',
		'Pick the hour your day really ends: a log at 01:00 then counts for the evening before.',
		'Move the start past midnight to keep late logs on the day they belong to.'
	],
	'settings-parts-first': [
		'Add a part such as {part}; a habit set for it reminds you when it starts.',
		'Name a stretch of your day, such as {part}, and set habits for it instead of a clock time.',
		'Press one of the parts below, or Add a part for one like {part}; habits can follow it instead of a clock.'
	],
	'settings-vacation-past': [
		'Pick past dates too: a vacation over days already gone takes their misses back.',
		'Add a vacation for days you were away, even after the fact; paused days never break a streak.',
		'Cover the days you were off, past or coming; every habit rests and no streak breaks.'
	],
	'settings-areas': [
		'Press an Area’s name to rename it, and its ⠿ to move it; its ⋯ opens Colour and icon.',
		'Drag an Area’s ⠿ or tap it for its moves, press its name to rename it, or add one such as {area} at the end.',
		'Change an Area where it stands: its name, its place, or from its ⋯ its colour and icon, or Delete with Undo.'
	],
	/** Units: a kind of your own. Each kind's own line already says what = and ± are, so this says what it doesn't. */
	'settings-units-step': [
		'Press Add a kind for units of your own, such as {unitKind}: name the kind and its first unit, then Add a unit for more.',
		'Make a kind such as {unitKind} with Add a kind, then its units with Add a unit.',
		'Start a kind of your own with Add a kind when none of these fits what you count, such as {unitKind}.'
	],
	'settings-groupings-start': [
		'Make a grouping such as {grouping}, add members such as {member}, then tag a Task with one.',
		'Add members such as {member}; each Task’s page gives it members, each at a level.',
		'Start a grouping like {grouping}: its members tag Tasks, and a level says how much.'
	],
	'settings-groupings-weights': [
		'Read a level’s number as how much a log counts toward its member on Stats: 1 in full, 0.5 half, 0 none.',
		'Set how much each level counts when a Stats card splits by the grouping; 1 is all of it.',
		'Weigh each level: 1 counts a log in full for that member, 0.5 half, 0 not at all.'
	],
	'settings-measure-first': [
		'Write field names in square brackets, such as {formula}; a Stats card can count by it then.',
		'Use your fields in square brackets with + − * /, as in {formula}.',
		'Press Add a measure and combine the fields your Tasks log; {formula} is one way.'
	],
	'settings-packs-first': [
		'Tick a pack to copy in its units, groupings, measures and Task types; they are yours after.',
		'Take a pack to start with a ready set; unticking it takes out only what nothing uses.',
		'Open What it brings under a pack to see each part before you tick it.'
	],
	'settings-shortcuts': [
		'Add a habit here to log it from the app icon: long-press the icon on a phone or in the dock.',
		'Pick up to four habits; each shows when you long-press the installed app’s icon.',
		'Put the habits you log most here, and long-press the app icon to reach them.'
	],
	'identities-habits': [
		'Press + Habit under a sentence to give it the habits that stand for it.',
		'Give each sentence its habits with + Habit; doing one counts for it here.',
		'Pick the habits that stand for a sentence with + Habit under it.'
	]
} as const satisfies HintPool;

export const SETTINGS_TOURS = {
	'settings-tour': {
		title: 'Settings',
		steps: [
			{
				lines: [
					'Press a line to open it, change it and leave it; most save by themselves, with Undo in the band below.',
					'Open a line where it stands and leave its box to save it; Undo in the band puts it back.',
					'Press a line to open it; leaving a box saves it, and only a few, such as a new password, have a button of their own.'
				]
			},
			{
				lines: ['Type in Find a setting to search every line by its name and what it does.', 'Use Find a setting when you know the word but not the group.']
			},
			{
				lines: [
					'Open What you track for the building blocks: Areas, units, groupings, measures, Task types and packs.',
					'Build what your habits and Tasks use under What you track: Areas, units, groupings and more.'
				],
				go: { href: '/settings?g=track', label: 'What you track' }
			},
			{
				lines: [
					'Look under Set where they act for what is changed on its own page, such as views and Identities.',
					'Find views, Stats boards and Identities under Set where they act: each is changed where it shows.'
				],
				go: { href: '/settings?g=elsewhere', label: 'Set where they act' }
			}
		]
	}
} as const satisfies TourPool;
