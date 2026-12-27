// What the card builder needs to know about an account, without the logs themselves:
// habits, Tasks, fields and tags. Built on the server, sent to the page, and used for the
// builder's pickers and for the context the stats rules read.
import { ADDS_UP, PER_LOG_FOR, RANGES, isCustom, measureOf, perLogOf, type CustomMeasure, type Source, type StatCard } from './model';
import { formulaProblem } from './formula';

export interface Catalog {
	habits: { id: string; name: string; direction: 'build' | 'break'; archived: boolean; areaId: string | null; hasCost: boolean; logged: number }[];
	tasks: { id: string; name: string; areaId: string | null; tags: string[]; /** The measures it has the fields for, by id. */ measures: string[]; targets: boolean; logged: number }[];
	metrics: { id: string; taskId: string; name: string; type: string; unit: string | null; repeats: boolean; targets: boolean; scored?: boolean; /** A time field: the Choice whose options share it out (lib/parts.ts), by name. */ parts?: string; /** The kind its unit is in, or the unit itself. */ dim?: string }[];
	tags: string[];
	groupings: { id: string; name: string; one: string }[];
	areas: { id: string; name: string; icon: string; color: string }[];
	identities: { id: string; name: string }[];
}

/** What the stats rules need to know about the habits, Tasks and fields a card reads. */
export interface StatCtx {
	/** Types of the fields a field card reads. */
	fieldTypes: string[];
	/** Every field read is logged per set. */
	repeats: boolean;
	/** Every field read is a Choice with a number per option (mood 5 to 1). */
	scored: boolean;
	/** Every field read is time a Choice shares out, by its name ("What"). */
	parts: string | null;
	/** The fields read have units that can't be added together. */
	mixedUnits: boolean;
	/** A Task here has the fields the card's measure reads. */
	measureFits: boolean;
	/** The field (or Task) read has Slot targets. */
	targets: boolean;
	buildHabits: boolean;
	breakHabits: boolean;
	/** A habit with a daily cost is in scope. */
	cost: boolean;
	/** Whole features switched off app-wide (views). */
	hidden: string[];
	/** Every habit or Task the card names is archived. */
	archived: boolean;
	/** What is wrong with the custom measure it uses, if anything. */
	measureProblem: string | null;
}

export const emptyCtx = (): StatCtx => ({
	fieldTypes: [],
	repeats: false,
	scored: false,
	parts: null,
	mixedUnits: false,
	measureFits: true,
	targets: true,
	buildHabits: true,
	breakHabits: true,
	cost: true,
	hidden: [],
	archived: false,
	measureProblem: null
});

/** The fields a field card reads, from the catalog. */
export function cardFields(card: StatCard, c: Catalog) {
	if (card.what.metrics.length) return c.metrics.filter((m) => card.what.metrics.includes(m.id));
	if (card.what.name) {
		const n = card.what.name.trim().toLowerCase();
		const tags = card.filter.tags.map((t) => t.toLowerCase());
		return c.metrics.filter((m) => {
			if (m.name.trim().toLowerCase() !== n) return false;
			const t = c.tasks.find((x) => x.id === m.taskId);
			return !!t && (!tags.length || t.tags.some((x) => tags.includes(x.toLowerCase())));
		});
	}
	return [];
}

/** The name of the Choice that shares out the time of the fields a card reads: null when a field has none, "part" when it isn't the same for all. */
function partsWord(fields: Catalog['metrics']): string | null {
	const names = [...new Set(fields.map((m) => m.parts?.trim() ?? ''))];
	return !names.length || names.includes('') ? null : names.length === 1 ? names[0] : 'part';
}

/** What a breakdown is cut by when nothing is picked: the options of a Choice, the parts of a time, or else habits. */
export function breakdownSplit(card: StatCard, c: Catalog): StatCard['split'] {
	const fields = card.what.source === 'field' ? cardFields(card, c) : [];
	return fields[0]?.type === 'choice' || partsWord(fields) ? 'option' : 'habit';
}

export function statCtx(card: StatCard, c: Catalog, opts: { hidden?: string[]; measures?: CustomMeasure[] } = {}): StatCtx {
	const habits = c.habits.filter((h) => !card.filter.habits.length || card.filter.habits.includes(h.id));
	const fields = cardFields(card, c);
	const tasks = card.what.taskId
		? c.tasks.filter((t) => t.id === card.what.taskId)
		: card.what.source === 'field'
			? c.tasks.filter((t) => fields.some((m) => m.taskId === t.id))
			: c.tasks;
	const dims = new Set(fields.map((m) => m.dim ?? m.unit ?? ''));
	const types = [...new Set(fields.map((m) => m.type))];
	const m = measureOf(card.perLog, opts.measures ?? []);
	const named = [...card.filter.habits.map((id) => c.habits.find((h) => h.id === id)), card.what.taskId ? c.tasks.find((t) => t.id === card.what.taskId) : undefined];
	return {
		fieldTypes: types,
		repeats: fields.length > 0 && fields.every((f) => f.repeats),
		scored: fields.length > 0 && fields.every((f) => f.scored),
		parts: partsWord(fields),
		mixedUnits: dims.size > 1 || types.length > 1,
		measureFits: !m || tasks.some((t) => t.measures.includes(m.id)),
		targets: card.what.source === 'field' ? fields.some((f) => f.targets) : tasks.some((t) => t.targets),
		buildHabits: habits.some((h) => h.direction === 'build'),
		breakHabits: habits.some((h) => h.direction === 'break'),
		cost: habits.some((h) => h.hasCost),
		hidden: opts.hidden ?? [],
		archived: named.some(Boolean) && named.filter(Boolean).every((x) => 'archived' in x! && (x as { archived: boolean }).archived),
		measureProblem: isCustom(card.perLog) ? (m ? formulaProblem(m.formula) : 'This measure was deleted') : null
	};
}

/** Per-log measures that make sense for a card's source and fields (for the builder's picker). */
export function perLogChoices(card: StatCard, c: Catalog, measures: CustomMeasure[]): string[] {
	const src: Source = card.what.source;
	if (src === 'field') {
		const fields = cardFields(card, c);
		const t = fields[0]?.type;
		if (t === 'checkbox') return ['ticked'];
		if (t === 'choice') return fields.every((f) => f.scored) ? ['option', 'score'] : ['option'];
		if (t === 'text') return ['present'];
		return fields.length && fields.every((f) => f.repeats) ? ['sum', 'best', 'avg', 'sets'] : ['value'];
	}
	if (src === 'task') return [...measures.filter((m) => !m.off || perLogOf(m) === card.perLog).map(perLogOf), ...PER_LOG_FOR.task];
	return PER_LOG_FOR[src];
}

export { ADDS_UP };

const OVER_WORD: Record<string, string> = { sum: '', avg: 'average', median: 'median', min: 'lowest', max: 'best', last: 'latest', count: 'logs', days: 'days' };
const BUCKET_WORD: Record<string, string> = { day: 'per day', week: 'per week', month: 'per month', quarter: 'per quarter', year: 'per year', session: 'per session', all: '', auto: '' };

/** A title made from what the card reads, for cards nobody named. */
/** The words a preset range goes by inside a card's title ("Minutes this week"), or null for the page's range or a start date. */
const rangeWords = (r: string): string | null => (r in RANGES ? RANGES[r as keyof typeof RANGES].toLowerCase() : null);

/**
 * A title that names its range ("Minutes this week") follows a new range: the words change, or go when the card now follows
 * the page or a start date. A title that doesn't name its range stays as it is.
 */
export function titleForRange(title: string, from: string, to: string): string {
	const was = rangeWords(from);
	if (!was || from === to) return title;
	const i = title.toLowerCase().lastIndexOf(was);
	if (i < 0) return title;
	const now = rangeWords(to);
	const [before, after] = [title.slice(0, i), title.slice(i + was.length)];
	return now ? `${before}${now}${after}` : `${before.trimEnd()}${after}`.replace(/\s+,/, ',').trim() || title;
}

export function autoTitle(card: StatCard, c: Catalog, measures: CustomMeasure[]): string {
	const src = card.what.source;
	let subject: string;
	if (src === 'field') {
		const fs = cardFields(card, c);
		const task = (id: string) => c.tasks.find((t) => t.id === id)?.name;
		subject = card.what.name
			? card.what.name
			: fs.length === 1
				? `${task(fs[0].taskId) ?? ''}: ${fs[0].name.toLowerCase()}`
				: fs.map((f) => f.name).join(', ') || 'Fields';
	} else if (src === 'task') {
		const t = card.what.taskId ? c.tasks.find((x) => x.id === card.what.taskId)?.name : null;
		const m = isCustom(card.perLog) ? (measureOf(card.perLog, measures)?.name ?? 'Measure') : ({ sets: 'Sets', pctTarget: '% of target', targetMet: 'Target met' } as Record<string, string>)[card.perLog] ?? 'Tasks';
		subject = t ? `${t}: ${m.toLowerCase()}` : m;
	} else {
		subject = (
			{
				outcomes: card.perLog === 'rate' ? 'Consistency' : card.perLog === 'targetMet' ? 'Target met' : 'Done',
				slips: 'Slips',
				cravings: 'Cravings resisted',
				money: 'Money saved'
			} as Record<string, string>
		)[src];
	}
	const over = ADDS_UP.includes(card.overTime) || src === 'outcomes' ? '' : OVER_WORD[card.overTime];
	const parts = [over ? `${subject}, ${over}` : subject];
	const bucket = ['bars', 'line'].includes(card.look.chart) ? BUCKET_WORD[card.bucket] : '';
	if (bucket) parts.push(bucket);
	if (card.split !== 'none') parts.push(`by ${({ tag: (c.groupings.find((g) => g.id === card.grouping) ?? c.groupings[0])?.one ?? 'tag', part: 'part of the day', set: 'set number', option: partsWord(src === 'field' ? cardFields(card, c) : [])?.toLowerCase() ?? 'option' } as Record<string, string>)[card.split] ?? card.split}`);
	const t = parts.join(' ');
	return t.length > 60 ? `${t.slice(0, 57)}…` : t;
}
