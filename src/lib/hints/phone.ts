// Hints for the pages as a phone draws them, where what a wider screen has in place waits in the ⋯, a sheet or a row's
// own tap. Each hint says one thing in two to four ways (one line each, verb first). See src/lib/hints.ts.
import type { HintPool } from './types';

export const PHONE_HINTS = {
	/** Today: a row's name and its button do two things. Gone at the first row opened. */
	'phone-row': [
		'Tap a habit’s name for all it has and can do; the circle or button at its end logs it.',
		'Press the circle or button at a row’s end to log it; tap the rest of the row for everything else.',
		'Tap a row to skip it, change its number or open the habit; its circle or button logs it.'
	],
	/** Today, Habits, the Library and History: the view's sentence is in the ⋯. Gone at the first pick from any word. */
	'phone-view': [
		'Press ⋯ at the top for what this page shows, as a sentence: each underlined word opens its choices.',
		'Change what shows here from the ⋯ at the top: press an underlined word in its sentence.',
		'Open the ⋯ at the top to sort, group or filter this page, or to switch between your views.'
	],
	/** The same, once a word was picked, while the page has no view of its own. Gone at New view or Keep as new view. */
	'phone-keep': [
		'Press Keep as new view in the band to save a change as a view of its own.',
		'Press the view’s name, first in the ⋯’s sentence, for your views, a new one and what this page opens with.'
	],
	/** Habits: a long list. Gone when either is pressed. */
	'phone-arrange': [
		'Press ⋯ › Arrange to move, rename or archive habits, and ⋯ › Select to change several together.',
		'Use Arrange, in the ⋯ at the top, to put habits in your order; Select, beside it, changes many at once.'
	],
	/** Stats: a card's title opens its sheet. Gone at the first card opened. */
	'phone-card': [
		'Tap a card’s title for what it shows, its logs, its table and every setting.',
		'Tap a card’s title to change what it counts, or to see the logs behind it.'
	],
	/** A log done in sets. Gone at the first set logged. */
	'phone-log': [
		'Press a set’s circle to log it as it stands; tap its number first to change it.',
		'Tap a set’s number to change it, then press its circle to log it; ⋯ holds the level and the plan.'
	],
	/** Identities, while no sentence has a habit. */
	'phone-identity': [
		'Tap a sentence to give it the habits that show it.',
		'Give each sentence its habits: tap it, then Add a habit.'
	]
} as const satisfies HintPool;
