// Hints and tours for the stats screens. Each hint says one thing in two to four ways (one line each, verb first);
// {kind} holes are filled from src/lib/examples.ts. See src/lib/hints.ts.
import type { HintPool, TourPool } from './types';

export const STATS_HINTS = {
	/** Above the cards of a board or a habit's tab: the words under a title are its controls. Retired by the first word picked. */
	'stats-words': [
		'Press a dashed word under a card’s title to change what it shows.',
		'Use the words under each title as controls: press one and pick another.',
		'Change a card where it stands: press its dashed words, and Undo stays in the band.'
	],
	/** The same place, once that one is done with: a mark opens its logs. Retired by the first mark pressed. */
	'stats-drill': [
		'Press a bar, a point or a day to see the logs behind it.',
		'Press a mark on a chart to open the logs it was worked out from.',
		'Press a day or a bar to list the logs that made it.'
	],
	/** Under the board tabs while only the boards Stats started with are there. Retired by a new, renamed or moved board. */
	'stats-boards-menu': [
		'Start a new board from ⋯ beside the tabs: from a template, a copy of this one, or empty.',
		'Rename, copy, move or delete this board from ⋯ next to its tabs.',
		'Move a board by dragging its tab, or with Move… in the ⋯ beside the tabs; the same ⋯ holds the rest.'
	],
	/** Under Add a card's heading until a card is added. */
	'stats-add-card': [
		'Press Add to put a card on as it is, or Change first to adjust it before it goes on.',
		'Look under From your habits for cards made from what you log, or in the Gallery for the common ones.',
		'Pick a ready card, start from a question, or choose Build your own to set every part.'
	],
	/** At the top of the builder for a new card, until a card is saved from it. */
	'stats-builder': [
		'Go from the top: what it reads, what one log counts as, how logs combine, then the card type.',
		'Pick what it reads first, such as a field like {field}; the preview fills in as you choose.',
		'Read the line under each choice to see what it does to this card.'
	],
	/** Inside Compare and goals while no goal is set, until a card with a goal is saved. */
	'stats-goal': [
		'Type a goal to draw it on the chart; Goal progress then turns up among the card types.',
		'Give a goal and an Up to, and the card aims for a range instead of one number.',
		'Set a goal to see how close each week or month comes to it, or leave it empty for none.'
	],
	/** On a habit's tab, in the cards' hint place once the words hint is done with. Retired by picking Today's number. */
	'stats-tab-today': [
		'Pick which number Today shows for this habit in the On Today line above the cards.',
		'Choose under On Today which of these numbers Today shows for this habit.',
		'Put one of this habit’s numbers on Today with the On Today line, or Show on Today in a card’s ⋯.'
	],
	/** Last in the cards' hint place on a board and a habit's tab: Insights is in the title line's ⋯. Retired by opening it. */
	'stats-insights': [
		'Ask whether something is going up or down, or which days go best, from ⋯ › Insights.',
		'Open Insights from ⋯ beside New card to ask your logs a question in plain words.',
		'Find Insights in ⋯ next to New card: before and after a date, weekdays, and what goes together.'
	],
	/** Under Insights' title until the first question is changed. */
	'insights-ask': [
		'Pick a question, then what it is about; the answer below changes with each pick.',
		'Choose what to ask about, such as a habit or a field like {field}, and read the answer under it.',
		'Change the question or the range above, and the answer says how sure it can be and why.'
	],
	/** The same place next: the numbers behind an answer. Retired by opening them. */
	'insights-numbers': [
		'Open The numbers behind it to see the tests an answer comes from.',
		'Look under The numbers behind it for the exact figures and the methods used.',
		'Press The numbers behind it for the same figures the assistant gets, tests and all.'
	]
} as const satisfies HintPool;

export const STATS_TOURS = {
	/** The first visit to a Stats page with nothing on it yet: no logs, no boards, or an empty board. */
	'stats-tour': {
		title: 'Stats in four steps',
		steps: [
			{
				lines: [
					'A board is a page of cards. Its tab is above; its range and Filter apply to every card on it.',
					'Boards hold cards: pick one by its tab, and its range and Filter change every card on it.'
				]
			},
			{
				lines: [
					'A card asks one question of your logs, such as {cardQuestion}, and draws the answer.',
					'Each card reads your logs one way, such as {cardQuestion}, and shows it as a number or a chart.'
				]
			},
			{
				lines: [
					'The dashed words under a card’s title are its controls: press one to change what it reads.',
					'Change a card where it stands: its dashed words, or its ⋯ for the card type and size.'
				]
			},
			{
				lines: [
					'Press New card and start from From your habits: cards made from what you log, ready to add.',
					'New card offers cards from your habits, a Gallery, questions to start from, and Build your own.'
				]
			}
		]
	}
} as const satisfies TourPool;
