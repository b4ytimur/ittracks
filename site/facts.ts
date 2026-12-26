// What the page says about the app. The numbers a small import can give come from the app itself; facts.test.ts holds the
// rest against the app, so a change there that makes the page wrong fails the tests.
import { COLOURS, KEYS } from '../src/lib/themes/model.ts';
import { PRESETS } from '../src/lib/themes/presets.ts';

/** Stats card types (src/lib/stats/model.ts, CHARTS). */
export const WAYS_TO_DRAW = 11;
export const THEMES = PRESETS.length;
export const PICKED_COLOURS = KEYS.length;
export const OTHER_COLOURS = COLOURS.length - KEYS.length;

const WORDS = ['no', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'];
export const inWords = (n: number) => WORDS[n] ?? String(n);

/** The features the page switches off, by their key in the app (src/lib/views.ts, FEATURES). */
export const FEATURES = [
	{ key: 'levels', name: 'Levels', about: 'A minimum for bad days, a stretch for good ones' },
	{ key: 'rewards', name: 'Rewards', about: 'Treats and jars' },
	{ key: 'identities', name: 'Identities', about: '“I am a runner”, and what votes for it' },
	{ key: 'journal', name: 'Journal', about: 'Notes and prompts, by day' },
	{ key: 'todos', name: 'To-dos', about: 'What is done once' }
] as const;

/** What the page tracks, each with the kinds of field it needs (src/lib/metric-types.ts): between them, every kind there is. */
export const TRACKED = [
	{ say: 'weight and reps', kinds: ['number', 'count'] },
	{ say: 'minutes', kinds: ['duration'] },
	{ say: 'your mood', kinds: ['choice'] },
	{ say: 'glasses of water', kinds: ['count'] },
	{ say: 'only that you did it', kinds: ['checkbox'] },
	{ say: 'a few lines', kinds: ['text'] }
] as const;

/** The words of Today's sentence the page uses (src/lib/view-words.ts). */
export const SCOPES = ['what fits now', 'everything', 'only breaking'] as const;
export const ORDERS = ['by time', 'in my order', 'by name'] as const;
export const ROWS = ['short rows', 'names only', 'open rows'] as const;

/** Example measures, in the app's own formula language (src/lib/stats/formula.ts), over twelve weeks. */
export const MEASURES = [
	{ word: 'pages per hour', name: 'Pages per hour', of: 'Read · per week', formula: '[Pages] / [Minutes] * 60', unit: 'pages per hour', weeks: [22, 24, 23, 27, 26, 29, 28, 31, 30, 33, 32, 34], said: 'It was 22 in October.' },
	{ word: 'my best lift', name: 'Estimated best lift', of: 'Squat · per week', formula: '[Weight] * (1 + [Reps] / 30)', unit: 'kg', weeks: [88, 90, 90, 92.5, 91, 94, 95, 95, 97, 96, 99, 101], said: 'From sets of 5; you never lifted it.' },
	{ word: 'my pace', name: 'Pace', of: 'Run · per week', formula: '[Time] / [Distance]', unit: 'min per km', weeks: [6.6, 6.5, 6.5, 6.3, 6.4, 6.2, 6.1, 6.1, 6, 6, 5.9, 5.8], said: 'Less is better here, and it knows.' }
];
