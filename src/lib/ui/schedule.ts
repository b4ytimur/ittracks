// What the schedule editor does to a schedule, as pure functions: a new schedule of a kind,
// keeping it in step with the habit's Variants, and phases. The habit page and every phase use
// the same ScheduleFields component, and both go through these.
import type { PhaseForm, PlainScheduleForm, ScheduleForm } from '#lib/forms.ts';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { dueOn, phaseSpans, type Done, type Phases, type Schedule } from '#lib/engine/schedule.ts';

export type PlainKind = PlainScheduleForm['kind'];
export const plainKinds: PlainKind[] = ['weekly', 'frequency', 'interval', 'rotation'];
export const isPlainKind = (k: string): k is PlainKind => (plainKinds as string[]).includes(k);

type Variant = { id: string };

/**
 * A schedule of `kind`, starting from `from` where it can: the same Variant, the same start.
 * Anything it can't carry over takes the editor's defaults (Mon, Wed, Fri; 3 a week; every day).
 */
export function plainOfKind(kind: PlainKind, from: PlainScheduleForm | null, variants: Variant[], start: ISODate): PlainScheduleForm {
	const first = variants[0]?.id ?? '';
	const one = from && 'variantId' in from ? from.variantId : from?.kind === 'weekly' ? (Object.values(from.days)[0] ?? first) : from?.kind === 'rotation' ? from.order[0]?.variantId : first;
	const begin = from && 'start' in from ? from.start : start;
	switch (kind) {
		case 'weekly':
			return { kind, days: Object.fromEntries([0, 2, 4].map((d) => [String(d), one || first])) };
		case 'frequency':
			return { kind, times: 3, period: 'week', variantId: one || first };
		case 'interval':
			return { kind, every: 1, start: begin, variantId: one || first };
		case 'rotation':
			// Mon, Wed, Fri are ready for a rotation by week; a rotation by Variant saves no weekdays.
			return { kind, step: 'variant', onMiss: 'wait', weekdays: [0, 2, 4], start: begin, order: variants.map((v) => ({ variantId: v.id, restDays: 1 })) };
	}
}

/**
 * The schedule with only Variants the habit has. A rotation keeps its own order, a Variant there more than once
 * included (A, B, A, C): only the turns of Variants that are gone go, and it never has none.
 */
export function fitVariants(s: PlainScheduleForm, variants: Variant[]): PlainScheduleForm {
	const ids = new Set(variants.map((v) => v.id));
	const first = variants[0]?.id ?? '';
	switch (s.kind) {
		case 'weekly':
			return { ...s, days: Object.fromEntries(Object.entries(s.days).filter(([, v]) => ids.has(v))) };
		case 'frequency':
		case 'interval':
			return ids.has(s.variantId) ? s : { ...s, variantId: first };
		case 'rotation': {
			const kept = s.order.filter((o) => ids.has(o.variantId));
			return { ...s, order: kept.length ? kept : [{ variantId: first, restDays: s.order[0]?.restDays ?? 1 }] };
		}
	}
}

/** The schedule as it is saved: only Variants the habit has, and weekdays only on a rotation by week. */
export function savedPlain(s: PlainScheduleForm, variants: Variant[]): PlainScheduleForm {
	const fit = fitVariants(s, variants);
	return fit.kind === 'rotation' ? { ...fit, weekdays: fit.step === 'week' ? [...fit.weekdays].sort() : [] } : fit;
}

/** One turn of a rotation: a Variant, and the rest days after it (a rotation by week has no rest days). */
export type Turn = { variantId: string; restDays: number };

/** The habit's Variants that take no turn in the order: they never come up there. */
export const idleVariants = <V extends Variant>(order: readonly Turn[], variants: readonly V[]): V[] => variants.filter((v) => !order.some((o) => o.variantId === v.id));

/**
 * A turn to add at the end of the order: a Variant that takes no turn yet, else the one after the last turn's in the
 * habit's list, so A, B goes on with A. It rests as long as the last turn does.
 */
export function nextTurn(order: readonly Turn[], variants: readonly Variant[]): Turn {
	const last = order.at(-1);
	const idle = idleVariants(order, variants)[0];
	const at = variants.findIndex((v) => v.id === last?.variantId);
	const id = idle?.id ?? variants[(at + 1) % Math.max(variants.length, 1)]?.id ?? '';
	return { variantId: id, restDays: last?.restDays ?? 1 };
}

/** A Variant added to the habit takes a turn at the end of its rotation, unless it already has one. */
export function withTurn(s: PlainScheduleForm, id: string): PlainScheduleForm {
	if (s.kind !== 'rotation' || s.order.some((o) => o.variantId === id)) return s;
	return { ...s, order: [...s.order, { variantId: id, restDays: s.order.at(-1)?.restDays ?? 1 }] };
}

/**
 * A rotation picked again after another kind of days: each Variant added to the habit since it was set aside takes a
 * turn at its end, as one added while it stands does (withTurn). `had` is the habit's Variants then, so one left out of
 * the order on purpose stays out.
 */
export function rejoined(s: PlainScheduleForm, had: readonly string[], variants: readonly Variant[]): PlainScheduleForm {
	return variants.filter((v) => !had.includes(v.id)).reduce((next, v) => withTurn(next, v.id), s);
}

/** A phase row in the editor: a phase with a key the list can keep track of. */
export type PhaseRow = PhaseForm & { key: string };

/**
 * Adding a phase: it runs on with no end, after the others. The phase before it gets a length
 * if it had none (1 week), since a phase after one with no end would never come. It starts as
 * a copy of the phase before it, so changing one thing (the Variant, the times) is one step.
 */
export function addPhase(rows: PhaseRow[], key: string, fallback: PlainScheduleForm): PhaseRow[] {
	const last = rows.at(-1);
	const before = rows.map((r, i) => (i === rows.length - 1 && r.length === null ? { ...r, length: 1, unit: 'week' as const } : r));
	return [...before, { key, length: null, unit: last?.unit ?? 'week', schedule: structuredClone(last?.schedule ?? fallback) }];
}

/**
 * Removing a phase, the other way round from adding one: when the last phase ran on with no
 * end, the phase before it now does. The only phase is never removed.
 */
export function removePhase(rows: PhaseRow[], key: string): PhaseRow[] {
	if (rows.length < 2) return rows;
	const i = rows.findIndex((r) => r.key === key);
	if (i < 0) return rows;
	const left = rows.filter((r) => r.key !== key);
	return i === rows.length - 1 && rows[i].length === null ? left.map((r, j) => (j === left.length - 1 ? { ...r, length: null } : r)) : left;
}

/** The first and last day of each phase row, from `start` (null: it has no end, or never comes). */
export function phaseDates(start: ISODate, rows: PhaseForm[]): { from: ISODate | null; to: ISODate | null }[] {
	const spans = phaseSpans({ kind: 'phases', start, phases: rows } as Phases);
	return rows.map((_, i) => {
		const s = spans.find((x) => x.index === i);
		return s ? { from: s.from, to: s.to } : { from: null, to: null };
	});
}

/** A new Variant's name: the first letter no Variant has (archived ones too), then "Variant 27" and on. */
export function nextVariantName(names: readonly string[]): string {
	const taken = new Set(names.map((n) => n.trim().toUpperCase()));
	for (let i = 0; i < 26; i++) {
		const letter = String.fromCharCode(65 + i);
		if (!taken.has(letter)) return letter;
	}
	let n = 27;
	while (taken.has(`VARIANT ${n}`)) n++;
	return `Variant ${n}`;
}

/** Whether the days a schedule brings up depend on what was logged: a rotation that waits or skips, N times a week. */
export function dependsOnLogs(s: ScheduleForm | PlainScheduleForm | null): boolean {
	if (!s) return false;
	if (s.kind === 'phases') return s.phases.some((p) => dependsOnLogs(p.schedule));
	return s.kind === 'frequency' || (s.kind === 'rotation' && s.step === 'variant');
}

/**
 * The next days a schedule brings up from `from`, each as if it were done: what the plan looks like ahead, before a
 * save. `past` is what was done or skipped before `from`, for a rotation that waits for a log. Null where it has no days of its own to show: N times a week (any days), a group, following a routine.
 */
export function nextDays(s: ScheduleForm | null, from: ISODate, count = 3, look = 62, past: Done[] = []): { date: ISODate; variantId: string }[] | null {
	if (!s || s.kind === 'group' || s.kind === 'follow' || s.kind === 'frequency') return null;
	if (s.kind === 'phases' && s.phases.some((p) => p.schedule.kind === 'frequency')) return null;
	const history: Done[] = past.filter((d) => d.date < from);
	const out: { date: ISODate; variantId: string }[] = [];
	for (let i = 0; i < look && out.length < count; i++) {
		const date = addDays(from, i);
		const variantId = dueOn(s as Schedule, history, date);
		if (!variantId) continue;
		out.push({ date, variantId });
		history.push({ date, variantId, status: 'done' });
	}
	return out;
}
