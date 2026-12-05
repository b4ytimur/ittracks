// Starting points for a new Task: which Metrics it logs and whether it rests between sets.
import { z } from 'zod';
import { metricTypes } from './metric-types';
import { noteDefaults } from './forms';
import { effectiveUnit, withShownUnits, type UnitTable } from './units';

export const taskTypeSchema = z.object({
	key: z.string().min(1).max(60),
	name: z.string().trim().min(1, 'Give it a name').max(40),
	description: z.string().max(200),
	restTimerEnabled: z.boolean(),
	/** Its own words; "entry", "entries" and "Pause" when left out. */
	words: z.object({ rowOne: z.string().trim().min(1).max(20), rowMany: z.string().trim().min(1).max(20), betweenName: z.string().trim().min(1).max(20) }).optional(),
	metrics: z
		.array(
			z.object({
				name: z.string().trim().min(1).max(120),
				type: z.enum(metricTypes),
				unit: z.string().max(20),
				repeats: z.boolean(),
				step: z.number().positive().nullable(),
				/** In a row it is written after a ×. */
				times: z.boolean().optional(),
				/** Less is better. */
				better: z.literal('less').optional(),
				/** A second log the same day replaces it (a weigh-in) instead of adding to it. */
				sameDay: z.literal('replace').optional(),
				/** A Choice's options, in order, each with its number when Stats charts it. */
				choices: z
					.array(z.object({ name: z.string().trim().min(1).max(40), score: z.number().min(-1000).max(1000).optional() }))
					.max(50)
					.optional(),
				/** A Text field with several lines, what it starts with, and its prompts. */
				long: z.boolean().optional(),
				starter: z.string().max(2000).optional(),
				prompts: z.array(z.string().trim().min(1).max(200)).max(100).optional(),
				promptOrder: z.enum(['order', 'random']).optional(),
				/** What a new log starts with, when not the usual. */
				prefill: z.enum(['last', 'target', 'blank']).optional(),
				required: z.boolean().optional(),
				/** Left off quick logs. */
				quick: z.boolean().optional()
			})
		)
		.max(20)
});
export type TaskType = z.infer<typeof taskTypeSchema>;
export type TaskTypeMetric = TaskType['metrics'][number];

/** The starting points that belong to no one kind of tracking. The rest come in packs (packs.ts). */
export const PLAIN_TASK_TYPES: TaskType[] = [
	{ key: 'count', name: 'Count', description: 'One number, like glasses of water or pages', restTimerEnabled: false, metrics: [{ name: 'Count', type: 'count', unit: '', repeats: false, step: 1 }] },
	{ key: 'timed', name: 'Timed', description: 'Just minutes, with the built-in timer', restTimerEnabled: false, metrics: [{ name: 'Minutes', type: 'duration', unit: 'min', repeats: false, step: 5 }] },
	{ key: 'check', name: 'Yes or no', description: 'Nothing to fill in, just done', restTimerEnabled: false, metrics: [] }
];

/** Default plus and minus step for a Metric with no step of its own: its unit's. */
export function defaultStep(type: string, unit: string | null, units: UnitTable): number {
	if (type === 'number') return units.stepOf(unit) ?? 1;
	if (type === 'duration') return units.stepOf(effectiveUnit({ type, unit })) ?? 5;
	return 1;
}

/** Metrics for a type, with fresh ids and the account's units filled in. Options get fresh ids too, with their numbers. */
export function metricsFromType(t: TaskType, units: UnitTable, newId: () => string = () => crypto.randomUUID()) {
	return t.metrics.map((m) => {
		const unit = withShownUnits(m.unit, units);
		const choices = (m.choices ?? []).map((c) => ({ id: newId(), name: c.name, score: c.score }));
		return {
			id: newId(),
			name: m.name,
			type: m.type,
			unit,
			repeats: m.repeats,
			choices: choices.map(({ id, name }) => ({ id, name })),
			prefill: m.prefill ?? ((m.type === 'text' || m.type === 'checkbox' ? 'blank' : 'last') as 'last' | 'target' | 'blank'),
			step: m.step,
			required: m.required ?? false,
			quick: m.quick ?? true,
			...noteDefaults(),
			times: !!m.times,
			better: m.better ?? null,
			sameDay: m.sameDay ?? ('add' as const),
			long: m.long ?? false,
			starter: m.starter ?? '',
			prompts: m.prompts ? [...m.prompts] : [],
			promptOrder: m.promptOrder ?? ('order' as const),
			scores: Object.fromEntries(choices.flatMap((c) => (typeof c.score === 'number' ? [[c.id, c.score]] : [])))
		};
	});
}

/** The fields of a Task, as the editor has them. */
type FieldsOf = {
	restTimerEnabled: boolean;
	rowOne: string;
	rowMany: string;
	betweenName: string;
	metrics: {
		name: string;
		type: TaskTypeMetric['type'];
		unit: string;
		repeats: boolean;
		step: number | null;
		times?: boolean;
		better?: 'more' | 'less' | null;
		sameDay?: 'add' | 'replace';
		choices: { id: string; name: string }[];
		scores: Record<string, number>;
		long?: boolean;
		starter?: string;
		prompts?: string[];
		promptOrder?: 'order' | 'random';
		prefill?: 'last' | 'target' | 'blank';
		required?: boolean;
		quick?: boolean;
	}[];
};

/**
 * A Task's fields as a type of its own, keeping what a new Task needs to start the same: names, types, units, rows,
 * options with their numbers, and the text settings. Only what differs from a new field's defaults is kept. A word
 * left empty falls back to a new Task's own, so the type never holds an empty one.
 */
export function typeFromTask(name: string, f: FieldsOf): Omit<TaskType, 'key' | 'description'> {
	const fallback = { rowOne: 'entry', rowMany: 'entries', betweenName: 'Pause' };
	const word = (k: keyof typeof fallback) => f[k].trim() || fallback[k];
	return {
		name: name.trim(),
		restTimerEnabled: f.restTimerEnabled,
		words: { rowOne: word('rowOne'), rowMany: word('rowMany'), betweenName: word('betweenName') },
		metrics: f.metrics.map((m) => {
			const choices = m.type === 'choice' ? m.choices.filter((c) => c.name.trim()) : [];
			const text = m.type === 'text' && m.long;
			const usual = m.type === 'text' || m.type === 'checkbox' ? 'blank' : 'last';
			return {
				name: m.name.trim(),
				type: m.type,
				unit: m.unit,
				repeats: m.repeats,
				step: m.step,
				...(m.times ? { times: true } : {}),
				...(m.better === 'less' ? { better: 'less' as const } : {}),
				...(m.sameDay === 'replace' ? { sameDay: 'replace' as const } : {}),
				...(choices.length ? { choices: choices.map((c) => ({ name: c.name.trim(), ...(typeof m.scores[c.id] === 'number' ? { score: m.scores[c.id] } : {}) })) } : {}),
				...(text ? { long: true } : {}),
				...(text && m.starter ? { starter: m.starter } : {}),
				...(text && m.prompts?.length ? { prompts: [...m.prompts], promptOrder: m.promptOrder ?? 'order' } : {}),
				...(m.prefill && m.prefill !== usual ? { prefill: m.prefill } : {}),
				...(m.required ? { required: true } : {}),
				...(m.quick === false ? { quick: false } : {})
			};
		})
	};
}

/** What a type's fields say, for its description when none was written: their names, or that it is just done. */
export const fieldsSaid = (t: Pick<TaskType, 'metrics'>) => t.metrics.map((m) => m.name).join(', ') || 'Just done';

/**
 * The key for a type of one's own called `name`: from its letters in any script, so two names never meet on an empty
 * key. A type with the same name (any case) keeps its key and is replaced; another name that comes out the same gets
 * a number.
 */
export function typeKeyFor(name: string, own: readonly Pick<TaskType, 'key' | 'name'>[]): string {
	const same = own.find((t) => t.name.trim().toLowerCase() === name.trim().toLowerCase());
	if (same) return same.key;
	const slug = name.trim().toLowerCase().normalize('NFKC').replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'type';
	const base = `user-${slug}`;
	let key = base;
	for (let n = 2; own.some((t) => t.key === key); n++) key = `${base}-${n}`;
	return key;
}

/** A type as it can be saved again: a word that was stored empty goes back to a new Task's own. */
export function cleanType(t: TaskType): TaskType {
	if (!t.words || Object.values(t.words).every((w) => w.trim())) return t;
	const fallback = { rowOne: 'entry', rowMany: 'entries', betweenName: 'Pause' };
	const words = Object.fromEntries(Object.entries(t.words).map(([k, w]) => [k, w.trim() || fallback[k as keyof typeof fallback]])) as NonNullable<TaskType['words']>;
	return { ...t, words };
}

/** Fields copied from another Task: new ids for each field and option, each option keeping its number. */
export function freshFields<M extends { id: string; choices: { id: string; name: string }[]; scores: Record<string, number> }>(metrics: readonly M[], newId: () => string = () => crypto.randomUUID()): M[] {
	return metrics.map((m) => {
		const ids = new Map(m.choices.map((c) => [c.id, newId()]));
		return {
			...structuredClone(m),
			id: newId(),
			choices: m.choices.map((c) => ({ ...c, id: ids.get(c.id)! })),
			scores: Object.fromEntries(Object.entries(m.scores).flatMap(([k, v]) => (ids.has(k) ? [[ids.get(k)!, v]] : [])))
		};
	});
}
