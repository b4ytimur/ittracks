// Examples for placeholders and hints. A field never shows one fixed example, which reads as the right answer and
// assumes one kind of life: each kind has a pool that spans body, mind, home, money, work, people and learning, and the
// one shown turns between visits (src/lib/turn.svelte.ts). Words are neutral: no one body, diet, vice or culture, and
// nothing a person must want. A pool keeps at least four, so a turn always shows something new.

export const EXAMPLES = {
	/** A habit to build, by name. */
	habit: ['Read 10 pages', 'Walk after lunch', 'Stretch for 5 minutes', 'Practise an instrument', 'Drink water', 'Tidy one corner', 'Learn new words', 'Write three lines', 'Call someone', 'Sit quietly for a minute'],
	/** A short list of habit names, as one might type a few at once. */
	habitShort: ['Read', 'Walk', 'Stretch', 'Practise', 'Water', 'Tidy', 'Words', 'Write', 'Call home', 'Breathe'],
	/** A habit to break, by name. */
	breakHabit: ['Phone in bed', 'Late-night snacks', 'Impulse buys', 'Hitting snooze', 'Endless scrolling', 'Checking mail after work', 'Skipping lunch'],
	/** What a break habit's urge sounds like ("When I …"). */
	urge: ['reach for my phone', 'open a shopping app', 'feel restless', 'want a snack out of boredom', 'press snooze', 'start to scroll'],
	/** What to do instead when the urge comes. */
	instead: ['take three slow breaths', 'drink a glass of water', 'step outside for a minute', 'write the urge down', 'stand up and stretch', 'put the phone in another room'],
	/** Something one tracks without a target. */
	tracker: ['Weight', 'Mood', 'Hours slept', 'Money spent', 'Steps', 'Screen time', 'Energy'],
	/** A Library Task, by name. */
	task: ['Reading', 'Brisk walk', 'Squats', 'Vocabulary', 'Scales', 'Plank', 'Journaling', 'Budget check', 'Laundry', 'Sketching'],
	/** A Task name to search for or type in a picker. */
	taskSearch: ['walk', 'read', 'stretch', 'write', 'plank', 'tidy'],
	/** A Collection of Tasks. */
	collection: ['Morning', 'Warm-up', 'Quick wins', 'Weekend', 'Focus', 'Wind-down'],
	/** A tick-box step inside a Task. */
	step: ['Fill the bottle', 'Open the book', 'Set a timer', 'Lay out what you need', 'Put the phone away', 'Open the window'],
	/** What a habit is stacked after, its cue ("After …"). */
	after: ['morning coffee', 'brushing teeth', 'lunch', 'getting home', 'dinner', 'a shower', 'opening the laptop', 'the first meeting'],
	/** Where a habit happens. */
	place: ['at my desk', 'in the kitchen', 'in the park', 'on the bus', 'in the living room', 'on the balcony'],
	/** Getting ready the day before. */
	prep: ['Lay out clothes', 'Put the book on the pillow', 'Fill the water bottle', 'Pack the bag', 'Write tomorrow’s first step', 'Charge the headphones'],
	/** A small reward right after. */
	reward: ['a favourite song', 'a cup of tea', 'five minutes outside', 'a tick on the calendar', 'a short stretch', 'a message to a friend'],
	/** A bigger reward for a streak. */
	treat: ['new headphones', 'a day trip', 'a book you want', 'a nice dinner out', 'a concert ticket', 'a new plant'],
	/** What a person wants to hear when it is done. */
	cheer: ['Nice. One more vote for you.', 'Done. That counts.', 'Good work today.', 'Small steps add up.', 'Kept your word to yourself.'],
	/** Who a person wants to be. */
	identity: ['I am a reader', 'I move every day', 'I keep my word to myself', 'I am a learner', 'I take care of my home', 'I make things', 'I look after my money'],
	/** How the habit feels, for a build habit. */
	reframeBuild: ['I get to do this today', 'This is time for me', 'Future me says thanks', 'Five minutes is enough to start'],
	/** What counts as a slip, for a break habit. */
	slipMeans: ['Opening the app outside my 20 minutes', 'Anything sweet after dinner', 'Buying something I didn’t plan', 'Snoozing the alarm more than once', 'Checking email before 9'],
	/** How the habit feels, for a break habit. */
	reframeBreak: ['I am free of this', 'I choose what I do next', 'This urge will pass', 'I don’t need it right now'],
	/** A field a Task logs. */
	field: ['Minutes', 'Pages', 'Reps', 'Distance', 'Glasses', 'Score', 'Steps', 'Words'],
	/** A unit, any word. */
	unit: ['min', 'pages', 'km', 'glasses', 'reps', 'points', 'words'],
	/** A unit for money or another count that has none. */
	unitFree: ['€', 'points', 'kcal', 'cups', '$', 'stars'],
	/** A number to log. */
	amount: ['10', '25', '3', '250', '8', '45'],
	/** A life area. */
	area: ['Health', 'Learning', 'Home', 'Work', 'Money', 'Mind', 'People', 'Creative'],
	/** A grouping of tags, and one of its members. */
	grouping: ['Muscle groups', 'Skills', 'Rooms', 'Subjects', 'Instruments', 'Projects'],
	member: ['core', 'listening', 'kitchen', 'grammar', 'legs', 'chords'],
	/** A tag's level. */
	level: ['main, also, a little', 'high, medium, low', 'lead, support'],
	/** A measure, a formula over fields. */
	measure: ['Volume', 'Pace', 'Pages per minute', 'Total time', 'Average score'],
	formula: ['[Weight] * [Reps]', '[Distance] / [Time] * 60', '[Pages] / [Minutes]', '[Sets] * [Minutes]'],
	/** A Stats board. */
	board: ['This year', 'Fitness', 'Reading', 'Mood and sleep', 'Money', 'Focus'],
	/** A part of the day. */
	part: ['Morning', 'Midday', 'Afternoon', 'Evening', 'Wind-down'],
	/** A choice field's option. */
	option: ['Great', 'Good', 'Okay', 'Low', 'Rough'],
	/** A journal prompt. */
	prompt: ['What went well today?', 'What did you learn?', 'What would you do differently?', 'What are you grateful for?', 'What made you smile?'],
	/** A vacation's note. */
	vacation: ['Trip', 'Visiting family', 'Sick days', 'Holiday', 'Moving house'],
	/** A key's name, by what will use it. */
	keyName: ['Phone shortcut', 'Assistant', 'Backup script', 'NFC tag', 'Home screen widget'],
	/** Where a slip happened, and how it felt. */
	slipPlace: ['At home', 'At work', 'Out with friends', 'Travelling', 'In bed'],
	feeling: ['Bored', 'Stressed', 'Tired', 'Lonely', 'Celebrating', 'Anxious'],
	/** One free line for the day. */
	dayNote: ['Anything about today.', 'One line about today is enough.', 'How did today go?', 'Something to remember from today.'],
	/** A kind of unit, whose units convert into each other. Never a starter kind (src/lib/units.ts STARTER_KINDS): every account has those already. */
	unitKind: ['Volume', 'Pages', 'Money', 'Laps', 'Servings', 'Energy'],
	/** What one member of a grouping is called. */
	groupingOne: ['muscle group', 'skill', 'room', 'subject', 'instrument', 'project'],
	/** A Task type someone may save. */
	taskType: ['Swimming', 'Reading', 'Strength', 'Practice', 'Cleaning', 'Language'],
	/** What a template needs, for its Equipment line. */
	equipment: ['Mat, timer', 'Notebook, pen', 'Water bottle', 'Headphones', 'Resistance band', 'A book'],
	/** A template's question to the person adding it. */
	question: ['Your starting weight', 'Minutes a day to start with', 'Pages a day to start with', 'Glasses a day to aim for', 'Your usual pace'],
	/** A whole habit said in one line, as the box on an empty Today reads it. */
	say: ['Read 10 pages every evening', 'Walk 20 minutes on weekdays', 'Drink 8 glasses of water a day', 'Stretch 3 times a week', 'Practise guitar 15 minutes daily', 'Journal every night', 'Less phone in bed', 'Track my weight'],
	/** A to-do in one line, with or without when, as the To-dos box reads it. */
	todo: ['call the dentist mon 15:00', 'return the parcel by friday', 'new bulb for the hall', 'water the plants every sunday', 'renew the passport 1 march', 'Shopping: milk, bread'],
	/** A Variant's name. */
	variant: ['Day A', 'Short', 'Easy', 'Weekend', 'Full', 'Indoors'],
	/** A note on a log. */
	logNote: ['How it went, in a line.', 'Anything worth remembering.', 'What helped, or what got in the way.', 'What to try next time.'],
	/** A template's description for the person adding it. */
	templateAbout: ['Who it is for and how it works', 'What it builds, week by week', 'Why it works, in two lines', 'What a first week looks like'],
	/** A search across the Gallery. */
	gallerySearch: ['reading', 'walking', 'sleep', 'water', 'journal', 'stretch'],

	// ---- More for the habit screens (keep each block's own) ----
	/** A day short of its target, as its line reads: "3 of 4 pages". */
	shortOf: ['3 of 4 pages', '20 of 30 minutes', '5 of 6 glasses', '2 of 3 rounds', '7 of 10 words'],
	/** A plan in phases, said in a line. */
	phasePlan: ['twice a week for a month, then three times a week', '10 minutes a day for two weeks, then 20', 'an easy Variant for a week, then the full one', 'every other day at first, then every day'],
	/** Slips a day before someone started, for a habit to break. */
	slipsADay: ['2', '3', '4', '5', '6'],
	/** Two Variants of one habit, as a pair. */
	variantPair: ['Easy and Hard', 'Short and Long', 'At home and Outside', 'Weekday and Weekend', 'Light and Full'],
	//
	//

	// ---- More for the Task and Library screens (keep each block's own) ----
	/** A Choice's options, a few that go together, joined with " · ". */
	optionSet: ['Great · Okay · Low', 'Easy · Medium · Hard', 'Yes · Partly · No', 'At home · Outside · Elsewhere', 'Alone · With others', 'Calm · Busy · Rushed'],
	/** What a Number field holds, and what a Count counts. */
	numberThing: ['distance', 'money', 'temperature', 'weight', 'height', 'a score'],
	countThing: ['pages', 'glasses', 'reps', 'steps', 'words', 'laps'],
	/** A unit for a Number field, and for a Count. */
	unitNumber: ['km', 'kg', '€', '°C', 'cm', 'mi'],
	unitCount: ['pages', 'reps', 'glasses', 'words', 'laps', 'cups'],
	/** A Choice's numbers, as a scale. */
	scoreScale: ['Great 5 to Low 1', 'Easy 1 to Hard 3', 'energy 1 to 5', 'Yes 1, No 0'],
	/** A number that adds up over a day, and one that a second log replaces. */
	addsUp: ['glasses of water', 'pages read', 'minutes outside', 'cups of tea', 'steps'],
	replaces: ['a resting pulse', 'a sleep score', 'a room temperature', 'a weigh-in', 'a mood rating'],
	/** A long text field's starter text. */
	starter: ['## Wins\n\n## Lessons', '## What happened\n\n## What I noticed', '## Today\n\n## Tomorrow', '## Grateful for\n\n## Next step', '## Done\n\n## Still open'],
	/** A Task's own words for one row, several, and the clock between two, joined with " · ". */
	rowWords: ['set · sets · Rest', 'lap · laps · Breathe', 'round · rounds · Break', 'page · pages · Pause', 'take · takes · Break'],
	/** What a Task's How to can hold. */
	howTo: ['steps to follow, a link, what to watch for', 'what to have ready, a link to a guide', 'a reminder of how, a short checklist', 'form cues, a link to a video, a warm-up'],
	/** What Tasks inside another one can be. */
	partsOf: ['the stations of a circuit', 'the pieces of a practice session', 'the chapters of a study block', 'the rooms of a cleaning round'],

	// ---- More for the log screens (keep each block's own) ----
	/** Who a slip happened with ("Such as …"). */
	slipWith: ['alone', 'friends', 'family', 'colleagues', 'a partner', 'a group'],
	/** A note on a slip. */
	slipNote: ['What led up to it.', 'What might help next time.', 'How it felt after.', 'Anything worth remembering.'],
	//
	//

	// ---- More for views and lists (keep each block's own) ----
	/** A saved view's name, by when or what it is for. */
	viewName: ['Mornings', 'Weekdays', 'Just the essentials', 'Evenings', 'Focus', 'Weekend', 'Quick look'],
	//
	//

	// ---- More for Settings (keep each block's own) ----
	/** One level of a grouping, for a box that holds one. */
	levelName: ['main', 'also', 'a little', 'lead', 'support', 'focus', 'some', 'warm-up'],
	/** A unit in a kind of your own. */
	unitOwn: ['cups', 'laps', 'sessions', 'chapters', 'points', 'rounds'],
	/** An Area's icon: one symbol or two letters. */
	areaIcon: ['★', 'A', '♪', '✓', '◆', 'Hm'],
	/** The one line a quick-log link answers with. */
	quickAnswer: ['Read: 12 of 20 pages', 'Walk: done', 'Stretch: 10 of 15 minutes', 'Water: 6 of 8 glasses', 'Practice: 25 of 30 minutes'],
	/** A shortcut's name, said as one would say it. */
	linkName: ['Log reading', 'Log a walk', 'Log practice', 'Log water', 'Log a stretch'],
	/** A measure's line among a Task's records. */
	recordLine: ['Best score', 'Longest session', 'Most pages in a log', 'Most in one session', 'Fastest time'],
	/** What a script with a key can do. */
	scriptUse: ['A backup each night', 'A weekly CSV for a spreadsheet', 'Your logs in a notebook', 'A dashboard of your own', 'A copy to another drive'],

	// ---- More for Stats (keep each block's own) ----
	/** A question one Stats card asks of the logs. */
	cardQuestion: ['days done this week', 'minutes per week', 'pages so far', 'the latest score', 'how often it was done', 'which weekdays it happens on', 'glasses per day'],
	//
	//

	// ---- More for starting out, templates and the Gallery (keep each block's own) ----
	/** The start of a line said in the box: what, and how much (src/lib/say/read.ts reads each). */
	sayHow: ['Read 10 pages', 'Walk 20 minutes', 'Drink 2 l of water', 'Practise 15 minutes', 'Write 300 words', 'Stretch 10 minutes', 'Learn 5 words'],
	/** How often or which days, as said in the box. */
	sayWhen: ['on weekdays', '3 times a week', 'every other day', 'on Mondays and Thursdays', 'on weekends', 'twice a week', 'a day'],
	/** A time or a part of the day, as said in the box. */
	sayAt: ['in the morning', 'at 7:30', 'in the evening', 'after lunch', 'before bed', 'at 18:00'],
	/** Something to stop or cut down, as said in the box. */
	sayStop: ['Less phone in bed', 'Stop hitting snooze', 'No impulse buys', 'Stop leaving dishes overnight', 'Quit endless scrolling', 'No shopping when bored'],
	/** Something to keep a log of, as said in the box. */
	sayTrack: ['Track my mood', 'Track hours slept', 'Track money spent', 'Track my weight', 'Track screen time', 'Track my energy'],
	/** A Gallery group a shared template goes in (src/lib/gallery/wants.ts). */
	templateCategory: ['Gym', 'Cardio', 'Learning', 'Health', 'Mind', 'Routine'],
	/** A unit a field can change to, for a bulk unit change. */
	unitTo: ['lb', 'kg', 'mi', 'km', 'h', 'min'],
} as const satisfies Record<string, readonly string[]>;

export type ExampleKind = keyof typeof EXAMPLES;

/** Levels go together: the least that still counts, the usual and the best, of one habit. */
export const LEVEL_EXAMPLES = [
	['1 page', '10 pages', '30 pages'],
	['2 minutes', '15 minutes', '45 minutes'],
	['Put on the shoes', 'A 20-minute walk', 'A 5 km walk'],
	['One line', 'Half a page', 'A full page'],
	['One glass', '6 glasses', '8 glasses'],
	['One stretch', '10 minutes', '20 minutes']
] as const;

/** A small, stable string hash (FNV-1a), so a salt picks its own place in a pool. */
export function hash(s: string): number {
	let h = 0x811c9dc5;
	for (let i = 0; i < s.length; i++) {
		h ^= s.charCodeAt(i);
		h = Math.imul(h, 0x01000193);
	}
	return h >>> 0;
}

/** The one at this turn. The same turn and salt always pick the same, so the server and the browser agree. */
export function pick<T>(pool: readonly T[], turn: number, salt = ''): T {
	const n = pool.length;
	return pool[(((Math.trunc(turn) + hash(salt)) % n) + n) % n];
}

/** One example of a kind at this turn. */
export const example = (kind: ExampleKind, turn: number, salt = ''): string => pick(EXAMPLES[kind], turn, salt + kind);

/** `count` different examples of a kind, starting at this turn's. */
export function examples(kind: ExampleKind, turn: number, count: number, salt = ''): string[] {
	const pool: readonly string[] = EXAMPLES[kind];
	const first = pool.indexOf(example(kind, turn, salt));
	return Array.from({ length: Math.min(count, pool.length) }, (_, i) => pool[(first + i) % pool.length]);
}

/** Words with {kind} holes, each filled with this turn's example: "After {after}" → "After lunch". */
export const fill = (text: string, turn: number, salt = ''): string =>
	text.replace(/\{(\w+)\}/g, (all, k: string) => (k in EXAMPLES ? example(k as ExampleKind, turn, salt) : all));
