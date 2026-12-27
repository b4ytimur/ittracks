// What of a line read back can be changed before it starts, and what each can be instead: its kind, how much, how often,
// when, and its Area. The box draws them as words of a sentence, or on a phone as a row each.
import { amountWords, daysWords, KIND_WORDS, kindOf, partWords, type Days, type Kind, type Said } from './read';

/** A line read back, with what was changed by hand. */
export type SaidHere = Said & { areaId: string | null };

export interface Choice {
	key: string;
	/** As a word of the sentence: "in the evening". */
	said: string;
	/** On a line of its own: "In the evening". */
	alone: string;
	change: Partial<SaidHere>;
}
export interface SaidPart {
	id: 'kind' | 'amount' | 'days' | 'part' | 'area';
	name: string;
	now: Choice;
	choices: Choice[];
}

const DAYS: Days[] = [
	{ kind: 'every', every: 1 },
	{ kind: 'days', days: [0, 1, 2, 3, 4] },
	{ kind: 'days', days: [5, 6] },
	{ kind: 'every', every: 2 },
	...[1, 2, 3, 4, 5].map((times): Days => ({ kind: 'times', times, period: 'week' })),
	{ kind: 'times', times: 1, period: 'month' }
];
const TIMES: Pick<Said, 'part' | 'time' | 'more'>[] = [
	{ part: null, time: null },
	{ part: 'Morning', time: null },
	{ part: 'Afternoon', time: null },
	{ part: 'Evening', time: null },
	{ part: 'Night', time: null }
];

const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
/** A choice known by its words. */
const worded = (said: string, change: Partial<SaidHere>): Choice => ({ key: said, said, alone: upper(said), change });
/** The part as it is now, which comes first when it isn't one of the usual ones ("on Mondays", "at 07:30"). */
function part(id: SaidPart['id'], name: string, now: Choice, usual: Choice[]): SaidPart {
	const at = usual.find((c) => c.key === now.key);
	return { id, name, now: at ?? now, choices: at ? usual : [now, ...usual] };
}

/** The parts of `read`, in the order they are said. `said` is the same line before anything was changed by hand. */
export function saidParts(read: SaidHere, said: Said, areas: { id: string; name: string }[]): SaidPart[] {
	const kind = kindOf(read);
	// A tracker keeps no amount, so its amount goes from the line too; the amount brings it back.
	const kinds = (Object.keys(KIND_WORDS) as Kind[]).map((k): Choice => ({ key: k, said: KIND_WORDS[k], alone: `Something ${KIND_WORDS[k]}`, change: { stop: k === 'stop', track: k === 'track', ...(k === 'track' ? { amount: null } : {}) } }));
	const amount = (s: Pick<Said, 'amount' | 'unit'>) => worded(amountWords({ ...s, more: read.more }), { amount: s.amount, unit: s.unit });
	const days = (d: Days) => worded(daysWords(d), { days: d });
	// A tracker asks once a day.
	const time = (t: Pick<Said, 'part' | 'time' | 'more'>) => worded(partWords(kind === 'track' ? { ...t, more: undefined } : t), { part: t.part, time: t.time, more: t.more });
	const area = (a: { id: string; name: string } | null): Choice => ({ key: a?.id ?? '', said: a ? `in ${a.name}` : 'no Area', alone: a?.name ?? 'None', change: { areaId: a?.id ?? null } });
	return [
		part('kind', 'What kind', kinds.find((c) => c.key === kind)!, kinds),
		...(kind === 'do' && said.amount !== null ? [part('amount', 'How much', amount(read), [amount(said), amount({ amount: null, unit: null })])] : []),
		...(kind === 'stop' ? [] : [part('days', 'How often', days(read.days), DAYS.map(days)), part('part', 'When', time(read), TIMES.map(time))]),
		...(areas.length ? [part('area', 'Area', area(areas.find((a) => a.id === read.areaId) ?? null), [area(null), ...areas.map(area)])] : [])
	];
}
