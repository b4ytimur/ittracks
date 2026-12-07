// One row per habit per day, with the day's id worked out from the habit and the date. Given a set
// of days and their Entries, says what they become: every day under its own id, and two rows for
// one day merged into one that keeps every fact. Pure: the database's rekey and an import both run
// it, each on its own rows.

/** The columns the merge reads; every other column is carried over from the kept row. */
export interface RekeyDay {
	id: string;
	habitId: string;
	date: string;
	status: 'due' | 'done' | 'skipped' | 'missed';
	level: 'minimum' | 'target' | 'stretch' | null;
	notes: string | null;
	finishedAt: unknown;
	extra: boolean;
	variantId?: string | null;
	picks?: unknown;
	goals?: unknown;
	kept?: unknown;
	rollup?: unknown;
}
export interface RekeyEntry {
	id: string;
	occurrenceId: string;
	taskId: string;
	path: string | null;
	sortOrder: number;
}

/** A row merged into another day's row, with the Entries the kept row already had in their place. */
export interface Merged<D, E> {
	from: string;
	into: string;
	day: D;
	entries: E[];
}

export interface RekeyPlan<D, E> {
	/** Every day, under its id, merged where there were several. */
	days: D[];
	/** Every Entry still in a day, pointing at its day's id. */
	entries: E[];
	/** The rows merged away. */
	merged: Merged<D, E>[];
	/** Each id that is no longer a day's id, and the id of the day it is now. */
	alias: Map<string, string>;
	/** The habit-and-dates whose rows change: their old rows go, `days` and `entries` hold what replaces them. */
	touched: Set<string>;
}

/** Which row of several for one day is kept: the one with the strongest fact. */
const STATUS_RANK: Record<RekeyDay['status'], number> = { done: 3, skipped: 2, missed: 1, due: 0 };
/** Of several done rows, the highest level is the day's. Null means Target. */
const LEVEL_RANK = (l: RekeyDay['level']) => (l === 'stretch' ? 2 : l === 'minimum' ? 0 : 1);
/** Columns taken from the first row that has them, when the kept row has none. */
const FILL = ['variantId', 'picks', 'goals', 'kept', 'rollup', 'finishedAt'] as const;

const keyOf = (d: { habitId: string; date: string }) => `${d.habitId}|${d.date}`;
/** Entries are united by where they sit: their path, or their Task when they have none. */
const placeOf = (e: RekeyEntry) => e.path ?? `task:${e.taskId}`;
const has = (v: unknown) => v !== null && v !== undefined;

/**
 * @param days    every day to consider (a whole database, or an import's rows)
 * @param entries the Entries of those days
 * @param idOf    a day's id from its habit and date
 */
export function planRekey<D extends RekeyDay, E extends RekeyEntry>(days: D[], entries: E[], idOf: (habitId: string, date: string) => string): RekeyPlan<D, E> {
	const byDay = new Map<string, D[]>();
	for (const d of days) {
		const k = keyOf(d);
		const list = byDay.get(k);
		if (list) list.push(d);
		else byDay.set(k, [d]);
	}
	const entriesOf = new Map<string, E[]>();
	for (const e of entries) {
		const list = entriesOf.get(e.occurrenceId);
		if (list) list.push(e);
		else entriesOf.set(e.occurrenceId, [e]);
	}
	const count = (id: string) => entriesOf.get(id)?.length ?? 0;

	const plan: RekeyPlan<D, E> = { days: [], entries: [], merged: [], alias: new Map(), touched: new Set() };
	for (const [k, rows] of byDay) {
		const id = idOf(rows[0].habitId, rows[0].date);
		if (rows.length === 1 && rows[0].id === id) {
			plan.days.push(rows[0]);
			plan.entries.push(...(entriesOf.get(id) ?? []));
			continue;
		}
		plan.touched.add(k);
		const ranked = [...rows].sort(
			(a, b) => STATUS_RANK[b.status] - STATUS_RANK[a.status] || Number(has(b.finishedAt)) - Number(has(a.finishedAt)) || count(b.id) - count(a.id) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
		);
		const [keep, ...rest] = ranked;
		const day = { ...keep, id } as D;
		if (rest.length) {
			for (const col of FILL) if (!has(day[col])) (day as RekeyDay)[col] = rest.find((r) => has(r[col]))?.[col] as never;
			if (day.status === 'done') day.level = ranked.filter((r) => r.status === 'done').reduce((best, r) => (LEVEL_RANK(r.level) > LEVEL_RANK(best) ? r.level : best), keep.level);
			const notes = [...new Set(ranked.map((r) => r.notes?.trim()).filter((n): n is string => !!n))];
			if (notes.length > 1) day.notes = notes.join('\n\n');
			else if (!keep.notes?.trim()) day.notes = rest.find((r) => r.notes?.trim())?.notes ?? keep.notes;
			day.extra = ranked.every((r) => r.extra);
		}
		plan.days.push(day);

		// The kept row's Entries stay where they are; another row's go after them, at places the
		// kept day doesn't have yet. The rest stay with the merged row.
		const taken = new Set<string>();
		let next = 0;
		for (const r of ranked) {
			const mine = [...(entriesOf.get(r.id) ?? [])].sort((a, b) => a.sortOrder - b.sortOrder);
			const places = new Set(mine.map(placeOf));
			const left: E[] = [];
			for (const e of mine) {
				if (r !== keep && taken.has(placeOf(e))) {
					left.push(e);
					continue;
				}
				const sortOrder = r === keep ? e.sortOrder : next++;
				plan.entries.push({ ...e, occurrenceId: id, sortOrder });
				if (r === keep) next = Math.max(next, e.sortOrder + 1);
			}
			for (const p of places) taken.add(p);
			if (r !== keep) plan.merged.push({ from: r.id, into: id, day: r, entries: left });
			if (r.id !== id) plan.alias.set(r.id, id);
		}
	}
	return plan;
}
