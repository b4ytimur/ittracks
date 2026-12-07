// Hints and tours for the views screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const VIEWS_HINTS = {
	/** Under a page's sentence: its words open their choices. Gone at the first pick from any word. */
	'views-sentence': [
		'Press an underlined word to change what this page shows; Undo is in the band below.',
		'Open any underlined word for its choices. Your pick is saved to this view at once.',
		'Change what shows here by pressing a word in the line above; nothing needs saving.',
		'Pick a different word in the line above to sort, group or filter this page.'
	],
	/** Under the sentence once a word was picked, while the page has no view of its own. Gone at New view or Keep as new view. */
	'views-keep': [
		'Press Keep as new view in the band to save a change as a view of its own.',
		'Press the view’s name, first in the line, to make a new view or choose what this page opens with.',
		'Keep a layout for some days only: make it a new view from the view’s name and switch back any time.'
	],
	/** Today: › after a name opens the row. Gone when a row is opened. */
	'views-open-row': [
		'Press › after a name to open the row: hide a kind of line here, or give it a number of its own.',
		'Open a row with › to choose which lines this view shows.',
		'Press › beside a habit to see all it has, and to pick the number its row shows.'
	],
	/** Where grips show: drag, tap or keys. Gone at the first move. Today's grips never put inside, so no line names it (views-nest does, on Habits). */
	'views-order': [
		'Drag ⠿ to reorder, or tap it for Move up and Move down.',
		'Move a row by dragging ⠿, or tap ⠿ to pick a move; Today and Habits share this order.',
		'Tap ⠿ for its moves, or hold and drag it; the arrow keys move it too.'
	],
	/** Habits: a group or routine with nothing inside yet. Gone at the first move inside. */
	'views-nest': [
		'Drag a habit to the right under a group or routine to put it inside, or tap ⠿ for Put inside.',
		'Fill a routine: move a habit under it with ⠿ and choose Put inside.',
		'Put a habit inside the one above it by dragging it a little to the right, or with the right arrow on its ⠿.'
	],
	/** Habits: a long list. Gone at the first press of Select. */
	'views-select': [
		'Press Select in the title line to tick several habits and change their Area, pause or archive them together.',
		'Change many at once: press Select, tick them, then pick a change for all of them.',
		'Tick several rows with Select to move them to an Area like {area} in one go.'
	],
	/** History: many days. Gone at the first press of Select days. */
	'views-select-days': [
		'Press Select days in the title line to tick days and skip them together.',
		'Skip several days at once: press Select days, tick them, then Skip.',
		'Tick days with Select days to skip a run of them, such as a trip, in one go.'
	],
	/** Habits side column, with no Areas. */
	'views-areas': [
		'Group habits by an Area such as {area}: open a habit and press + New Area on its Area line.',
		'Add an Area like {area} from any habit’s Area line, then filter and group this list by it.',
		'Pick by Area in the line above: New Area at the end of the list adds one.'
	]
} as const satisfies HintPool;

export const VIEWS_TOURS = {
	/** Today, once the first hint about logging is done with, while Today has no view of its own yet. */
	'views-today': {
		title: 'Today’s view',
		steps: [
			{
				lines: [
					'Press any underlined word in the line above to change what Today shows and how it is sorted.',
					'Read the line above as Today’s view: each underlined word opens its choices.'
				]
			},
			{
				lines: [
					'Press the view’s name, first in the line, for your views, New view, the layout and what Today opens with.',
					'Open the view’s name to switch views, make a new one or start from a template.'
				]
			},
			{
				lines: [
					'Press › after a habit’s name to open its row, hide a kind of line or give it its own number.',
					'Open a row with › to see all a habit has and choose which lines this view shows.'
				]
			},
			{
				lines: [
					'Check the band below after each change: it has Undo and Keep as new view.',
					'Take any change back with Undo in the band, or keep it as a view of its own.'
				]
			}
		]
	}
} as const satisfies TourPool;
