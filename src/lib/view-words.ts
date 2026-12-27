// The words of a view's sentence (TS.1): "Default shows everything, by time, short rows with streaks, done at
// the end." Each word is one select over the view's state; picking an option gives the next state. Pure, so the
// sentence reads the same on the page, in the band and in tests.
import { DONE_MODES, STATS, onPhone, pickedOnPhone, type StatKey, type ViewState } from './views';

export interface WordOption {
	value: string;
	/** As it stands in the sentence. */
	label: string;
	/** What the band says after it is picked, after the view's name ("now has open rows"). */
	said: string;
	/** A new view kept from this change is called this (TS.10). */
	name: string;
	/** A line under the option in its menu, where the words need it. */
	note?: string;
	/** A choice that can't be made yet: its label says why, and it opens the place that makes it possible. */
	href?: string;
	/** One of several that can be on together (an Area, a line): whether it is on now. Without it, the option whose
	 * value is the word's is the one ticked. */
	checked?: boolean;
	/** Something to do, never ticked ("with every line"). */
	act?: boolean;
	/** The name over it and the ones of its kind in the word's menu ("Collections"). Without it a line parts the kinds. */
	group?: string;
}
export interface Word {
	key: string;
	/** What the word is, for screen readers. */
	what: string;
	value: string;
	/** The word as shown, when it says more than its option (", breaking first"). */
	shown?: string;
	before?: string;
	after: string;
	options: WordOption[];
	pick: (value: string) => ViewState;
	/** Set when the choice is kept for the account, not the view: the page saves it and says so. */
	set?: (value: string) => void;
	/** Nothing to choose here: the word is said, not pressed. */
	fixed?: boolean;
}

const cap = (s: string) => s[0].toUpperCase() + s.slice(1);
const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''));
const opt = (value: string, label: string, said: string, name = cap(label), note?: string): WordOption => ({ value, label, said, name, note });
/** A choice that needs something first: its words say what, and it opens where that is set. Never picked. */
const need = (value: string, label: string, href: string): WordOption => ({ value, label, said: '', name: cap(label), href });
/** Notes in a word's menu, as the design has them. */
const NOTES: Record<string, string> = {
	'scope:now': 'This part of the day, what is late, and anything without a time.',
	'scope:due': 'Breaking and limiting stay out; trackers and done habits stay.',
	'scope:nowdue': 'What to build in this part of the day, what is late, and anything without a time.',
	'scope:done': 'What is done or skipped today, to look back on.',
	time: 'What is next leads. A habit set after another follows it.',
	mine: 'Drag ⠿ to move. Shared with Habits.',
	risk: 'What was missed last time leads, then by time.',
	names: 'The name and its button.',
	short: 'One line: its time and one number.',
	open: 'When, where, the Minimum and a treat.',
	full: 'All the habit has.',
	last: 'What its main field logged last, and the change in a week.',
	collapse: 'Under a Done heading.',
	hide: 'The count still says how many.'
};
const noted = (o: WordOption): WordOption => ({ ...o, note: o.note ?? NOTES[o.value] });

type Named = { id: string; name: string };
/** Where a choice that needs something first sends you. */
export const NEEDS = {
	parts: '/settings?g=day#parts',
	areas: '/habits',
	identities: '/identities'
} as const;

/** One Area on or off in a view's list of Areas. '' is "without an Area". */
const flip = (ids: string[], id: string) => (ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]);
/** The Areas a view is kept to, in words: "in Fitness and Focus", "without an Area". An Area deleted since reads as "an Area". */
export function inAreas(areas: Named[], ids: string[]): string {
	const names = ids.filter((id) => id !== '').map((id) => areas.find((a) => a.id === id)?.name ?? 'an Area');
	const none = ids.includes('');
	return names.length ? `in ${and(names)}${none ? ' or without an Area' : ''}` : none ? 'without an Area' : '';
}

/** One choice of a filter word: the state it gives, and, for one of several that can be on together, whether it is on. */
type Choice = { value: string; label: string; state: Partial<ViewState>; name: string; checked?: boolean; act?: boolean } & Pick<WordOption, 'note' | 'group'>;
/** The Area choices of a filter word, each on or off by itself, then "in every Area" while any is on. */
function areaChoices(s: ViewState, areas: Named[], value: (id: string) => string): Choice[] {
	if (!areas.length && !s.areas.length) return [];
	return [
		...areas.map((a) => ({ value: value(a.id), label: `in ${a.name}`, state: { areas: flip(s.areas, a.id) }, name: a.name, checked: s.areas.includes(a.id) })),
		{ value: value('-'), label: 'without an Area', state: { areas: flip(s.areas, '') }, name: 'Without an Area', checked: s.areas.includes('') },
		...(s.areas.length ? [{ value: value(''), label: 'in every Area', state: { areas: [] as string[] }, name: 'Every Area', act: true }] : [])
	];
}

const SCOPES = {
	all: 'everything',
	/** Everything but the To-dos card. */
	habits: 'habits only',
	now: 'what fits now',
	due: 'only what to build',
	/** What fits now goes with what to build: both narrow the habits to build, so they are one choice too. */
	nowdue: 'only what to build that fits now',
	brk: 'only breaking',
	done: 'only what is done'
} as const;
type Scope = keyof typeof SCOPES;
const scopeOf = (s: ViewState): Scope[] => {
	const on: Scope[] = [];
	if (s.fits && s.direction === 'build') on.push('nowdue');
	else if (s.fits) on.push('now');
	else if (s.direction === 'build') on.push('due');
	if (s.direction === 'break') on.push('brk');
	if (s.status === 'done') on.push('done');
	return on.length ? on : [s.todos ? 'all' : 'habits'];
};
const scopeState = (k: Scope): Partial<ViewState> => ({
	fits: k === 'now' || k === 'nowdue',
	status: k === 'done' ? 'done' : 'all',
	direction: k === 'due' || k === 'nowdue' ? 'build' : k === 'brk' ? 'break' : 'all',
	todos: k !== 'habits'
});

export interface TodayCtx {
	areas: Named[];
	identities: string[];
	/** Parts of the day are set: "what fits now" and "by part of day" can be said. */
	parts: boolean;
	/** There is something to break or limit. */
	breaking: boolean;
	/** To-dos are switched on: "habits only" leaves them out. */
	todos?: boolean;
	/** Identities are switched on: with none yet, "by Identity" says where to say one. */
	identitiesOn?: boolean;
}

/** Today's "what" in words: its scope, then any Area or identity it is kept to. */
const todayLabel = (s: ViewState, c: TodayCtx) =>
	[and(scopeOf(s).map((k) => SCOPES[k])), inAreas(c.areas, s.areas), s.identity ? `for “${s.identity}”` : ''].filter(Boolean).join(' ');

/** What Today's view shows: its scope, then any Area or identity it is kept to. Each Area is on or off by itself. */
export function whatWord(s: ViewState, c: TodayCtx): Word {
	const scope = scopeOf(s);
	const label = todayLabel(s, c);
	const pure = scope.length === 1 && !s.areas.length && !s.identity;
	const scopes = (Object.keys(SCOPES) as Scope[]).filter((k) => ((k !== 'now' && k !== 'nowdue') || c.parts) && ((k !== 'due' && k !== 'nowdue' && k !== 'brk') || c.breaking) && (k !== 'habits' || c.todos || !s.todos));
	// Break habits have no part of the day, so what fits now can't narrow them: their choice says so, where it could.
	const why = (k: Scope) => (k === 'brk' && c.parts ? 'Break habits have no part of the day, so what fits now can’t narrow them.' : undefined);
	const areas = areaChoices(s, c.areas, (id) => `area:${id}`);
	const said = (next: ViewState) => (next.areas.length || !s.areas.length ? `now shows ${todayLabel(next, c)}` : 'now shows every Area');
	return {
		key: 'what',
		what: 'What it shows',
		value: pure ? `scope:${scope[0]}` : '_',
		shown: label,
		after: ',',
		options: [
			...(pure ? [] : [opt('_', label, `now shows ${label}`)]),
			...scopes.map((k) => opt(`scope:${k}`, todayLabel({ ...s, ...scopeState(k) }, c), `now shows ${todayLabel({ ...s, ...scopeState(k) }, c)}`, undefined, why(k))),
			...(c.parts ? [] : [need('scope:now', 'what fits now: set parts of the day first', NEEDS.parts)]),
			...areas.map((a) => ({ ...opt(a.value, a.label, said({ ...s, ...a.state }), a.name), checked: a.checked, act: a.act })),
			...c.identities.map((i) => opt(`who:${i}`, `${SCOPES[scope[0]]} for “${i}”`, `now shows only “${i}”`, i)),
			...(s.identity ? [opt('who:', `${SCOPES[scope[0]]} for every identity`, 'now shows every identity', 'Every identity')] : [])
		],
		pick: (v) => {
			const [k, x] = v.split(/:(.*)/s);
			if (k === 'scope') return { ...s, ...scopeState(x as Scope) };
			if (k === 'area') return { ...s, ...(areas.find((a) => a.value === v)?.state ?? {}) };
			if (k === 'who') return { ...s, identity: x || null };
			return s;
		}
	};
}

const BY = {
	time: { label: 'by time', state: { group: 'none', sort: 'cue' } },
	part: { label: 'by part of day', state: { group: 'part' } },
	area: { label: 'by Area', state: { group: 'area' } },
	identity: { label: 'by Identity', state: { group: 'identity' } },
	mine: { label: 'in my order', state: { group: 'none', sort: 'manual' } },
	name: { label: 'by name', state: { group: 'none', sort: 'name' } },
	risk: { label: 'at risk first', state: { group: 'none', sort: 'streak' } }
} as const satisfies Record<string, { label: string; state: Partial<ViewState> }>;
type By = keyof typeof BY;
/** The orders, in one list or inside each group. */
const ORDERS = { time: 'cue', mine: 'manual', name: 'name', risk: 'streak' } as const;
type Order = keyof typeof ORDERS;
const orderOf = (s: ViewState): Order => (Object.keys(ORDERS) as Order[]).find((k) => ORDERS[k] === s.sort) ?? 'time';
/** Today is grouped: by part of day, by Area or by Identity. */
const grouped = (s: ViewState) => s.group === 'part' || s.group === 'area' || s.group === 'identity';
const byOf = (s: ViewState): By => (grouped(s) ? (s.group as By) : orderOf(s));
/** Today's sentence reads "in my order", in one list or inside each group: the order you see is yours, so each habit has its grip (MO). */
export const inMyOrder = (s: ViewState) => s.sort === 'manual';

/** ", breaking first" after the arrangement, and the one item that flips it: never ticked, its words say what a press does. */
const breakingSaid = (s: ViewState, c: TodayCtx) => (s.first && c.breaking ? ', breaking first' : '');
const breakingItem = (s: ViewState, c: TodayCtx): WordOption[] =>
	c.breaking ? [s.first ? opt('breaking:first', 'breaking after the day', 'now puts breaking after the day', 'Breaking last') : opt('breaking:first', 'breaking first', 'now puts breaking first', 'Breaking first')] : [];

/** How Today's view is arranged: Layout, Sort and Group as one word (TS.3). Grouped, the order inside the groups is the next word. */
export function byWord(s: ViewState, c: TodayCtx): Word {
	const by = byOf(s);
	const inGroups = grouped(s);
	const keys = (Object.keys(BY) as By[]).filter((k) => (k !== 'part' || c.parts) && (k !== 'area' || c.areas.length) && (k !== 'identity' || c.identities.length) || k === by);
	// What can't be chosen yet says why, and opens where it is set, instead of going missing.
	const needs = [
		...(c.parts || by === 'part' ? [] : [need('need:part', 'by part of day: set parts of the day first', NEEDS.parts)]),
		...(c.areas.length || by === 'area' ? [] : [need('need:area', 'by Area: add an Area on Habits first', NEEDS.areas)]),
		...(c.identities.length || by === 'identity' || !c.identitiesOn ? [] : [need('need:identity', 'by Identity: say who you want to be first', NEEDS.identities)])
	];
	return {
		key: 'by',
		what: 'How it is arranged',
		value: by,
		shown: BY[by].label + (inGroups ? '' : breakingSaid(s, c)),
		after: inGroups ? '' : ',',
		options: [
			...keys.map((k) => opt(k, BY[k].label, `is now ${BY[k].label}`)),
			...needs,
			// Where Breaking stands, after the arrangements: one item whose words flip, so it never shows a tick.
			...(inGroups ? [] : breakingItem(s, c))
		],
		pick: (v) => (v === 'breaking:first' ? { ...s, first: !s.first } : { ...s, ...BY[v as By].state })
	};
}

/** Grouped, the order inside each group: "by Area in my order". In my order, each habit has its grip. */
export function orderWord(s: ViewState, c: TodayCtx): Word {
	const now = orderOf(s);
	const group = BY[byOf(s)].label;
	return {
		key: 'order',
		what: 'Its order in each group',
		value: now,
		shown: BY[now].label + breakingSaid(s, c),
		after: ',',
		options: [...(Object.keys(ORDERS) as Order[]).map((k) => opt(k, BY[k].label, `is now ${group} ${BY[k].label}`)), ...breakingItem(s, c)],
		pick: (v) => (v === 'breaking:first' ? { ...s, first: !s.first } : { ...s, sort: ORDERS[v as Order] })
	};
}

/** A habit's own number on Today, picked in the row opened with ›: the next map, and what the band says. '' follows the view again. */
export function ownNumber(all: Record<string, StatKey>, id: string, name: string, v: StatKey | ''): { next: Record<string, StatKey>; said: string } {
	const next = { ...all };
	if (v) next[id] = v;
	else delete next[id];
	return { next, said: `${name} now shows ${v === '' ? "the view's number" : v === 'none' ? 'no number' : STATS[v].toLowerCase()}.` };
}

/** A number picked on a habit's Stats tab, as Today has it ("Pages this week: 42"): its name and what it comes to now. */
export function statsNumber(text: string): { name: string; value: string } {
	const at = text.indexOf(': ');
	return at > 0 ? { name: text.slice(0, at), value: text.slice(at + 2) } : { name: '', value: text };
}

/** One choice in a row's Number menu, as MenuButton takes it. */
type NumberWay = { label: string; value?: string; href?: string; checked?: boolean; onselect?: () => void } | '-';

/**
 * An open row's Number on Today: what its word says, and its menu. `own` is the number the row picked, `usual` the
 * view's (a tracker's last value), and `picked` the number picked on its Stats tab ("Pages this week: 42"), which stands
 * in for the view's while it has one, with the way to that tab to pick another. The word says what the row shows.
 */
export function numberMenu(habitId: string, own: StatKey | undefined, usual: StatKey, picked: string | null | undefined, set: (v: StatKey | '') => void): { shown: string; items: NumberWay[] } {
	const p = picked ? statsNumber(picked) : null;
	const first: NumberWay[] = p
		? [
				{ label: `Its Stats number${p.name ? `: ${p.name}` : ''}`, value: p.value, checked: !own, onselect: () => set('') },
				{ label: 'Pick another on its Stats tab', href: `/habits/${habitId}/stats` }
			]
		: [{ label: "This view's", value: STATS[usual], checked: !own, onselect: () => set('') }];
	return {
		shown: own ? STATS[own].toLowerCase() : p ? 'its Stats number' : STATS[usual].toLowerCase(),
		items: [...first, '-', ...(Object.keys(STATS) as StatKey[]).map((k) => ({ label: STATS[k], checked: own === k, onselect: () => set(k) }))]
	};
}

const ROWS_SAID = { names: 'names only', short: 'short rows', open: 'open rows', full: 'every line' } as const;
const NUMS = { streak: 'streaks', consistency: 'consistency', week: 'this week’s count', total: 'times done', last: 'the last value', none: '' } as const satisfies Record<StatKey, string>;
const DONE_SAID: Record<keyof typeof DONE_MODES, [string, string]> = {
	bottom: ['at the end', 'now puts done habits at the end'],
	collapse: ['folded', 'now folds done habits away'],
	keep: ['where it was', 'now leaves done habits where they were'],
	hide: ['hidden', 'now hides done habits']
};

/** Today's sentence, word by word. */
export function todayWords(s: ViewState, c: TodayCtx): Word[] {
	const rows: Word = {
		key: 'rows',
		what: 'How rows look',
		value: s.rows,
		after: s.rows === 'names' ? ',' : '',
		options: (Object.keys(ROWS_SAID) as (keyof typeof ROWS_SAID)[]).map((k) => opt(k, ROWS_SAID[k], `now has ${ROWS_SAID[k]}`)),
		pick: (v) => ({ ...s, rows: v as ViewState['rows'] })
	};
	const num: Word = {
		key: 'num',
		what: 'The number on a row',
		value: s.num,
		after: ',',
		options: (Object.keys(NUMS) as (keyof typeof NUMS)[]).map((k) => (k === 'none' ? opt(k, 'without a number', 'now shows no number on its rows', 'No number') : opt(k, `with ${NUMS[k]}`, `now shows ${NUMS[k]} on its rows`, cap(NUMS[k])))),
		pick: (v) => ({ ...s, num: v as ViewState['num'] })
	};
	const done: Word = {
		key: 'done',
		what: 'Where done habits go',
		value: s.done,
		before: 'done',
		after: '.',
		options: (Object.keys(DONE_SAID) as (keyof typeof DONE_MODES)[]).map((k) => opt(k, DONE_SAID[k][0], DONE_SAID[k][1], `Done ${DONE_SAID[k][0]}`)),
		pick: (v) => ({ ...s, done: v as ViewState['done'] })
	};
	return [whatWord(s, c), byWord(s, c), ...(grouped(s) ? [orderWord(s, c)] : []), rows, ...(s.rows === 'names' ? [] : [num]), done].map((w) => ({ ...w, options: w.options.map(noted) }));
}

/** In my order on a phone: the grips come with Arrange, beside the sentence. */
const PHONE_MINE = 'Arrange, under this, moves them. Shared with Habits.';
/**
 * Today's sentence on a phone: every word a wider screen has, read as the phone draws the view (onPhone). What it shows
 * is the view's; a word of its look picked there is the phone's own, and the band says so.
 */
export const phoneWords = (s: ViewState, c: TodayCtx): Word[] =>
	todayWords(onPhone(s), c).map((w) => ({
		...w,
		options: w.key === 'what' ? w.options : w.options.map((o) => ({ ...o, said: `${o.said} on a phone`, note: o.value === 'mine' ? PHONE_MINE : o.note })),
		pick: (v) => pickedOnPhone(s, w.pick(v))
	}));

/** The shown words of a sentence, as one line of text ("everything, by time, short rows with streaks, done at the end."). */
export const sentence = (words: Word[]) =>
	words
		.map((w) => [w.before, (w.shown ?? w.options.find((o) => o.value === w.value)?.label ?? '') + w.after].filter(Boolean).join(' '))
		.join(' ');

// ----- The same sentence on Habits, Library and History (TS.12) -----

/** A word whose choice is kept for the account, not the view: the page saves it and says so. */
const accountWord = (w: Omit<Word, 'pick'> & { set: (value: string) => void }, s: ViewState): Word => ({ ...w, pick: () => s });

/** Filters as one word: the scope, then the Areas, an identity or a habit it is kept to. `label` says any state in words. */
function filterWord(s: ViewState, scopes: (Choice & { on: boolean })[], more: Choice[], label: (x: ViewState) => string): Word {
	const scope = scopes.find((x) => x.on) ?? scopes[0];
	const shown = label(s);
	const pure = shown === scope.label;
	const next = (o: Choice): ViewState => ({ ...s, ...o.state });
	const all = [...scopes.map((x) => ({ ...x, value: `scope:${x.value}` })), ...more.map((x) => ({ ...x, value: `more:${x.value}` }))];
	return {
		key: 'what',
		what: 'What it shows',
		value: pure ? `scope:${scope.value}` : '_',
		shown,
		after: ',',
		options: [
			...(pure ? [] : [opt('_', shown, `now shows ${shown}`)]),
			// The scope that is on already reads as the whole line above while more is on: listed once.
			...scopes.filter((x) => pure || label(next(x)) !== shown).map((x) => opt(`scope:${x.value}`, label(next(x)), `now shows ${label(next(x))}`)),
			// One of several that can be on together says itself ("in Fitness", ticked); one of a kind says the whole line.
			...more.map((o) => ({ ...opt(`more:${o.value}`, o.checked === undefined && !o.act ? `${scope.label} ${o.label}` : o.label, `now shows ${label(next(o))}`, o.name, o.note), checked: o.checked, act: o.act, group: o.group }))
		],
		pick: (v) => {
			const o = all.find((x) => x.value === v);
			return o ? next(o) : s;
		}
	};
}

const HABIT_WORDS = { schedule: 'schedule', cue: 'time', area: 'Area', consistency: 'consistency', last: 'last done' } as const;
type HabitLine = keyof typeof HABIT_WORDS;
const HABIT_KEYS = Object.keys(HABIT_WORDS) as HabitLine[];
const linesLabel = (ls: HabitLine[]) =>
	ls.length === HABIT_KEYS.length ? 'with every line' : ls.length ? `with ${and(HABIT_KEYS.filter((l) => ls.includes(l)).map((l) => HABIT_WORDS[l]))}` : 'with names only';

export interface HabitsCtx {
	areas: Named[];
	identities: string[];
	/** The lines on each habit, kept for the account. */
	lines: HabitLine[];
	setLines: (lines: HabitLine[], said: string) => void;
	/** To-dos are switched on: "habits only" leaves them out. */
	todos?: boolean;
	/** Identities are switched on: with none yet, "by Identity" says where to say one. */
	identitiesOn?: boolean;
}

const HABIT_SORT = { manual: 'in my order', name: 'by name', consistency: 'by consistency', created: 'newest first' } as const;
/** Habits' sentence reads "in my order" (its own sort word, whatever the grouping): the order you see is yours, so each habit has its grip (MO). */
export const habitsInMyOrder = (s: ViewState) => !(s.sort in HABIT_SORT) || s.sort === 'manual';

/** Habits: "Default shows every habit, by Area in my order, with schedule and time." */
export function habitsWords(s: ViewState, c: HabitsCtx): Word[] {
	const SCOPE = { all: 'every habit', build: 'the habits to build', break: 'the habits to break' } as const;
	const label = (x: ViewState) =>
		[SCOPE[x.direction], inAreas(c.areas, x.areas), x.identity ? `for “${x.identity}”` : '', x.archived ? 'and the archived' : ''].filter(Boolean).join(' ');
	const what = filterWord(
		s,
		(Object.keys(SCOPE) as (keyof typeof SCOPE)[]).map((k) => ({ value: k, label: SCOPE[k], state: { direction: k }, name: cap(SCOPE[k]), on: s.direction === k })),
		[
			...areaChoices(s, c.areas, (id) => `a:${id}`),
			...c.identities.map((i) => ({ value: `i:${i}`, label: `for “${i}”`, state: { identity: i }, name: i })),
			...(s.identity ? [{ value: 'i:', label: 'for every identity', state: { identity: null }, name: 'Every identity' }] : []),
			{ value: 'x:arch', label: s.archived ? 'without the archived' : 'and the archived', state: { archived: !s.archived }, name: s.archived ? 'Without archived' : 'With archived' }
		],
		label
	);
	const GROUP = { area: 'by Area', direction: 'by build and break', identity: 'by Identity', none: 'in one list' } as const;
	const group: Word = {
		key: 'group',
		what: 'How it is grouped',
		value: s.group in GROUP ? s.group : 'none',
		after: '',
		options: [
			// By Area is always there: grouped by Area, New Area ends the list, so the first one is made there.
			...(Object.keys(GROUP) as (keyof typeof GROUP)[])
				.filter((k) => k !== 'identity' || c.identities.length || k === s.group)
				.map((k) => opt(k, GROUP[k], `is now ${GROUP[k]}`, cap(GROUP[k]), k === 'area' && !c.areas.length ? 'New Area at the end adds one.' : undefined)),
			...(c.identities.length || s.group === 'identity' || !c.identitiesOn ? [] : [need('need:identity', 'by Identity: say who you want to be first', NEEDS.identities)])
		],
		pick: (v) => ({ ...s, group: v })
	};
	const sort: Word = {
		key: 'sort',
		what: 'Its order',
		value: s.sort in HABIT_SORT ? s.sort : 'manual',
		after: ',',
		options: (Object.keys(HABIT_SORT) as (keyof typeof HABIT_SORT)[]).map((k) => opt(k, HABIT_SORT[k], `is now ${HABIT_SORT[k]}`, cap(HABIT_SORT[k]), k === 'manual' ? 'Drag ⠿ to move. Shared with Today.' : undefined)),
		pick: (v) => ({ ...s, sort: v })
	};
	// Each line is on or off by itself; "every line" and "names only" set them all at once.
	const all = c.lines.length === HABIT_KEYS.length;
	const lines = accountWord(
		{
			key: 'lines',
			what: 'The lines on each habit',
			value: '',
			shown: linesLabel(c.lines),
			after: '.',
			options: [
				...HABIT_KEYS.map((l) => ({ ...opt(`line:${l}`, HABIT_WORDS[l], ''), checked: c.lines.includes(l) })),
				...(all ? [] : [{ ...opt('set:all', 'with every line', ''), act: true }]),
				...(c.lines.length ? [{ ...opt('set:none', 'with names only', ''), act: true }] : [])
			],
			set: (v) => {
				const ls = v === 'set:all' ? [...HABIT_KEYS] : v === 'set:none' ? [] : HABIT_KEYS.filter((l) => (`line:${l}` === v ? !c.lines.includes(l) : c.lines.includes(l)));
				c.setLines(ls, `Each habit now shows ${linesLabel(ls).replace(/^with /, '')}.`);
			}
		},
		s
	);
	return [what, group, sort, lines];
}

export interface LibraryCtx {
	/** There are Areas. */
	areas: boolean;
	/** The Areas by name, to say and pick the ones the list is kept to, each on or off by itself. */
	areaList?: Named[];
	/** The Collections by name, to say the one the list is kept to. */
	collections?: Named[];
	/** The page shows the archived Tasks while the view says so: "and the archived" can be said and picked. */
	archived?: boolean;
	/** The page has no column of Areas, Collections and tags beside its list, as on a phone: the words pick a Collection and
	 *  the tags too, and each says how many Tasks it holds. By id, a tag by its name. */
	column?: { tags: string[]; count: (kind: 'area' | 'collection' | 'tag', id: string) => number };
}

/** The Collections and tags as choices, for a page without its column: one Collection, and every tag that is on must match. */
function columnChoices(s: ViewState, c: LibraryCtx): { areas: (id: string) => Partial<Choice>; more: Choice[] } {
	const { column } = c;
	if (!column) return { areas: () => ({}), more: [] };
	const holds = (kind: 'area' | 'collection' | 'tag', id: string) => ((n) => `${n} ${n === 1 ? 'Task' : 'Tasks'}`)(column.count(kind, id));
	return {
		areas: (id) => ({ group: 'Areas', ...(id && id !== '-' ? { note: holds('area', id) } : {}) }),
		more: [
			...(c.collections ?? []).map((x) => ({ value: `c:${x.id}`, label: `in ${x.name}`, state: { collection: s.collection === x.id ? null : x.id }, name: x.name, checked: s.collection === x.id, note: holds('collection', x.id), group: 'Collections' })),
			...column.tags.map((t) => ({ value: `t:${t}`, label: `tagged ${t}`, state: { tags: flip(s.tags, t) }, name: t, checked: s.tags.includes(t), note: holds('tag', t), group: 'Tags, all must match' }))
		]
	};
}

/** Library: "Default shows every Task tagged core, by Area, by name." Search is set on the page and said here, as are tags and Collections where they stand in its column. */
export function libraryWords(s: ViewState, c: LibraryCtx): Word[] {
	const column = columnChoices(s, c);
	const label = (x: ViewState) => {
		const coll = x.collection ? c.collections?.find((y) => y.id === x.collection)?.name : undefined;
		return [
			'every Task',
			inAreas(c.areaList ?? [], x.areas),
			x.collection ? (coll ? `in the Collection ${coll}` : 'in a Collection') : '',
			x.tags.length ? `tagged ${and(x.tags)}` : '',
			x.query.trim() ? `matching “${x.query.trim()}”` : '',
			c.archived && x.archived ? 'and the archived' : ''
		]
			.filter(Boolean)
			.join(' ');
	};
	const what = filterWord(
		s,
		[{ value: 'all', label: 'every Task', state: { areas: [], tags: [], collection: null, query: '' }, name: 'Every Task', on: true }],
		[
			...areaChoices(s, c.areaList ?? [], (id) => `a:${id}`).map((x) => ({ ...x, ...column.areas(x.value.slice(2)) })),
			...column.more,
			...(c.archived ? [{ value: 'x:arch', label: s.archived ? 'without the archived' : 'and the archived', state: { archived: !s.archived }, name: s.archived ? 'Without archived' : 'With archived' }] : [])
		],
		label
	);
	const GROUP = { area: 'by Area', none: 'in one list' } as const;
	const SORT = { name: 'by name', recent: 'newest first', used: 'most logged first', logged: 'last logged first' } as const;
	return [
		// With nothing to pick, the first word is said, not pressed.
		{ ...what, fixed: what.options.length < 2 },
		{
			key: 'group',
			what: 'How it is grouped',
			value: s.group in GROUP ? s.group : 'none',
			after: ',',
			options: (Object.keys(GROUP) as (keyof typeof GROUP)[]).map((k) => opt(k, GROUP[k], `is now ${GROUP[k]}`, cap(GROUP[k]), k === 'area' && !c.areas ? 'New Area at the end adds one.' : undefined)),
			pick: (v) => ({ ...s, group: v })
		},
		{
			key: 'sort',
			what: 'Its order',
			value: s.sort in SORT ? s.sort : 'name',
			after: '.',
			options: (Object.keys(SORT) as (keyof typeof SORT)[]).map((k) => opt(k, SORT[k], `is now ${SORT[k]}`)),
			pick: (v) => ({ ...s, sort: v })
		}
	];
}

export interface HistoryCtx {
	areas: Named[];
	habits: Named[];
	values: boolean;
	setValues: (on: boolean) => void;
}

/** History: "Default shows every day, newest first, without values." */
export function historyWords(s: ViewState, c: HistoryCtx): Word[] {
	const STATUS = { all: 'every day', done: 'what was done', skipped: 'what was skipped', missed: 'what was missed', slip: 'only slips' } as const;
	const statusOf = (x: ViewState) => (x.status in STATUS ? (x.status as keyof typeof STATUS) : 'all');
	const habitName = (x: ViewState) => c.habits.find((h) => h.id === x.habit)?.name;
	const label = (x: ViewState) => [STATUS[statusOf(x)], habitName(x) ? `for ${habitName(x)}` : '', inAreas(c.areas, x.areas)].filter(Boolean).join(' ');
	const what = filterWord(
		s,
		(Object.keys(STATUS) as (keyof typeof STATUS)[]).map((k) => ({ value: k, label: STATUS[k], state: { status: k }, name: cap(STATUS[k]), on: statusOf(s) === k })),
		[
			...c.habits.map((h) => ({ value: `h:${h.id}`, label: `for ${h.name}`, state: { habit: h.id }, name: h.name })),
			...(s.habit ? [{ value: 'h:', label: 'for every habit', state: { habit: null }, name: 'Every habit' }] : []),
			...areaChoices(s, c.areas, (id) => `a:${id}`)
		],
		label
	);
	const SORT = { newest: 'newest first', oldest: 'oldest first' } as const;
	return [
		what,
		{
			key: 'sort',
			what: 'Its order',
			value: s.sort in SORT ? s.sort : 'newest',
			after: ',',
			options: (Object.keys(SORT) as (keyof typeof SORT)[]).map((k) => opt(k, SORT[k], `is now ${SORT[k]}`)),
			pick: (v) => ({ ...s, sort: v })
		},
		accountWord(
			{
				key: 'values',
				what: 'What a log shows',
				value: c.values ? 'on' : 'off',
				after: '.',
				options: [opt('off', 'without values', 'shows logs without their values'), opt('on', 'with values', 'shows what each log holds')],
				set: (v) => c.setValues(v === 'on')
			},
			s
		)
	];
}
