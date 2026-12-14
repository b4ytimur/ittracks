// What Settings offers to start from, and what it says before you take it: ready parts of the day, measures to begin a
// formula with, what a pack brings, the lines a new habit can start with, and an Area's icon cut where a symbol ends.
// Pure, so the Settings lines and their tests read the same.
import type { DayRange } from '#lib/engine/day.ts';
import { AREA_ICON_MAX, AREA_ICON_UNITS, symbolsOf } from '#lib/settings/areas.ts';
import { PAST_DAYS_CHOICES, type PastDays } from '#lib/engine/backfill.ts';
import type { Grouping } from '#lib/groupings.ts';
import { PACKS, type Pack } from '#lib/packs.ts';
import { overlappingRanges } from '#lib/rules/settings.ts';
import type { CustomMeasure } from '#lib/stats/model.ts';
import { fieldsOf, compile, FormulaError } from '#lib/stats/formula.ts';
import type { UnitKind } from '#lib/units.ts';
import type { FeatureKey } from '#lib/views.ts';

const same = (a: string, b: string) => a.trim().toLowerCase() === b.trim().toLowerCase();

// ----- Parts of the day -----

/** Parts most days have, each a few hours long. Renamed or moved after, as any part is. */
export const PART_PRESETS: DayRange[] = [
	{ name: 'Morning', start: '06:00', end: '10:00' },
	{ name: 'Midday', start: '11:00', end: '14:00' },
	{ name: 'Afternoon', start: '14:00', end: '17:00' },
	{ name: 'Evening', start: '18:00', end: '22:00' },
	{ name: 'Night', start: '22:00', end: '00:00' }
];

/** The ready parts that can still be added: no part has the name, and none shares a minute with it. */
export const partPresets = (ranges: readonly DayRange[]): DayRange[] => PART_PRESETS.filter((p) => !ranges.some((r) => same(r.name, p.name)) && !overlappingRanges([...ranges, p]));

const minutes = (hhmm: string) => Number(hhmm.slice(0, 2)) * 60 + Number(hhmm.slice(3, 5));

/**
 * The parts in the order of the day, by when each starts, counted from when the day starts: with the day starting at
 * 04:00, a part from 02:00 is the last of the day. Parts that start together keep their order.
 */
export function inDayOrder<R extends DayRange>(ranges: readonly R[], dayStart: string | null = null): R[] {
	const from = dayStart ? minutes(dayStart) : 0;
	const at = (r: R) => (minutes(r.start) - from + 1440) % 1440;
	return [...ranges].sort((a, b) => at(a) - at(b));
}

/** A part of the day as Settings shows it: `was` is its saved name, and `key` stays with it wherever it moves. */
export type PartRow = DayRange & { was: string; key: number };

/**
 * The saved parts as rows, in the order of the day. Each keeps the key of the row it was (by its name, or the name it was
 * saved under), so the field being typed in moves with its part when a save puts it in another place; `fresh` keys the rest.
 */
export function partRows(ranges: readonly DayRange[], dayStart: string | null, had: readonly PartRow[], fresh: () => number): PartRow[] {
	const taken = new Set<number>();
	const keyOf = (r: DayRange) => {
		const k = (had.find((x) => !taken.has(x.key) && x.name.trim() === r.name) ?? had.find((x) => !taken.has(x.key) && x.was === r.name))?.key ?? fresh();
		taken.add(k);
		return k;
	};
	return inDayOrder(ranges, dayStart).map((r) => ({ ...r, was: r.name, key: keyOf(r) }));
}

/** The parts in the order of the day, a new one in its place. */
export const withPart = (ranges: readonly DayRange[], p: DayRange, dayStart: string | null = null): DayRange[] => inDayOrder([...ranges, p], dayStart);

// ----- Logging past days -----

/** A number of days back that isn't one of the choices, such as 14. */
export const customPast = (v: PastDays): v is number => typeof v === 'number' && !PAST_DAYS_CHOICES.some((c) => c.value === v);

/** Days back as typed: a whole number from 1 to 3650, or null when it isn't one. */
export function readDays(text: string): number | null {
	const n = Number(text.trim());
	return Number.isInteger(n) && n >= 1 && n <= 3650 ? n : null;
}

// ----- Measures -----

type Start = Omit<CustomMeasure, 'id'>;

/** Measures that read fields many Tasks have, worded for no one kind of tracking. */
const PLAIN_STARTS: Start[] = [
	{ name: 'Pages per minute', formula: '[Pages] / [Minutes]', per: 'log', combine: 'sum', unit: 'pages/min', read: 'shown', over: 'avg' },
	{ name: 'Total minutes', formula: '[Minutes]', per: 'log', combine: 'sum', unit: 'min', read: 'shown' },
	{ name: 'Average score', formula: '[Score]', per: 'log', combine: 'sum', unit: '', read: 'shown', over: 'avg' }
];

/**
 * What a new measure can start from: the packs' measures and a few plain ones, each one the account hasn't got by its
 * name. Those whose fields some Task has come first.
 */
export function measureStarts(have: readonly { id: string; name: string }[], fields: readonly string[]): Start[] {
	const known = new Set(fields.map((f) => f.toLowerCase()));
	const reads = (m: Start) => {
		const f = compile(m.formula);
		return !(f instanceof FormulaError) && fieldsOf(f).length > 0 && fieldsOf(f).every((n) => known.has(n.trim().toLowerCase()));
	};
	const packs = PACKS.flatMap((p) => p.measures).filter((m, i, all) => all.findIndex((x) => x.id === m.id) === i && !have.some((x) => x.id === m.id));
	const all: Start[] = [...packs.map(({ id: _, off: __, ...m }) => m), ...PLAIN_STARTS].filter((m) => !have.some((x) => same(x.name, m.name)));
	return [...all.filter(reads), ...all.filter((m) => !reads(m))];
}

// ----- Packs -----

export type Brought = { name: string; detail?: string; have: 'new' | 'yours' | 'adds' };

export interface Have {
	units: readonly Pick<UnitKind, 'id' | 'name' | 'off'>[];
	groupings: readonly Pick<Grouping, 'name'>[];
	measures: readonly { id: string; name: string }[];
	taskTypes: readonly { key: string; name: string }[];
}

/** What a pack brings, part by part, and which of it the account has already: its own is kept, a kind gets the units it lacks. */
export function packContents(p: Pack, have: Have): { label: string; items: Brought[] }[] {
	const parts: { label: string; items: Brought[] }[] = [
		{ label: 'Units', items: p.kinds.map((k) => ({ name: k.name, detail: k.units.map((u) => u.name).join(', '), have: have.units.some((x) => !x.off && (x.id === k.id || same(x.name, k.name))) ? 'adds' : 'new' })) },
		{ label: 'Groupings', items: p.groupings.map((g) => ({ name: g.name, detail: g.members.join(', '), have: have.groupings.some((x) => same(x.name, g.name)) ? 'yours' : 'new' })) },
		{ label: 'Measures', items: p.measures.map((m) => ({ name: m.name, have: have.measures.some((x) => x.id === m.id) ? 'yours' : 'new' })) },
		{ label: 'Task types', items: p.types.map((t) => ({ name: t.name, detail: t.metrics.map((m) => m.name).join(', ') || undefined, have: have.taskTypes.some((x) => x.key === t.key) ? 'yours' : 'new' })) },
		{ label: 'Stats boards', items: (p.boards ?? []).map((b) => ({ name: b.name, detail: b.blurb, have: 'new' as const })) }
	];
	return parts.filter((x) => x.items.length);
}

// ----- New habits -----

/** Each kind of habit, as a new one is called. */
export const NEW_KINDS = { build: 'habit', group: 'group', track: 'tracker', break: 'habit you break' } as const;
export type NewKind = keyof typeof NEW_KINDS;

/** The lines a new habit can start with, in the words its page uses for them. */
export const NEW_LINE_WORDS: Record<string, string> = {
	when: 'When and where',
	remind: 'Reminder',
	instead: 'Instead',
	levels: 'Levels',
	streak: 'Streak and days you don’t log',
	quick: 'Today’s button',
	raise: 'Raise targets',
	cost: 'Cost',
	identity: 'Identity',
	treat: 'Treat',
	reward: 'Celebrate and jar',
	prep: 'The day before',
	reframe: 'Reframe',
	notes: 'Notes',
	inside: 'Inside a group or routine'
};
/** A line that belongs to a feature leaves with it (Settings › Features). */
const LINE_FEATURE: Record<string, FeatureKey> = { levels: 'levels', raise: 'progression', cost: 'cost', identity: 'identities', treat: 'rewards', reward: 'rewards', prep: 'prep', reframe: 'reframe', instead: 'ifThen' };

/** The lines a new one of this kind can start with, without those of a feature that is off. */
export const newLineChoices = (lines: readonly string[], hidden: readonly FeatureKey[]): string[] => lines.filter((id) => NEW_LINE_WORDS[id] && !(LINE_FEATURE[id] && hidden.includes(LINE_FEATURE[id])));

// ----- Areas -----

/**
 * An Area's icon: at most `max` symbols or letters, cut only where a symbol ends, so none is left half there. The first is
 * always kept whole, however many code units it takes; the ones after only while they fit in AREA_ICON_UNITS.
 */
export function iconFit(text: string, max = AREA_ICON_MAX): string {
	let out = '';
	for (const [i, p] of symbolsOf(text.trim()).slice(0, max).entries()) {
		if (i && out.length + p.length > AREA_ICON_UNITS) break;
		out += p;
	}
	return out;
}

/** A part that is gone, back under its name: at its ready times when they are free, or the first free two hours from 06:00. */
export function partBack(ranges: readonly DayRange[], name: string): DayRange | null {
	const ready = PART_PRESETS.find((p) => same(p.name, name));
	if (ready && !overlappingRanges([...ranges, ready])) return { ...ready, name };
	const hh = (h: number) => `${String(h % 24).padStart(2, '0')}:00`;
	for (let h = 6; h < 30; h++) {
		const p = { name, start: hh(h), end: hh(h + 2) };
		if (!overlappingRanges([...ranges, p])) return p;
	}
	return null;
}
