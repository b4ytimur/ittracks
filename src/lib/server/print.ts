// Reads what a page to print holds (#lib/print/print.ts): the same logs and values an export or an AI tool reads, for the
// habits picked, with what each log was planned with, so a Task that was left out shows as left out.
import { and, eq, inArray } from 'drizzle-orm';
import { describeAsks, describeSchedule } from '#lib/describe.ts';
import { isTracker } from '#lib/engine/scoring.ts';
import type { Position } from '#lib/engine/parts.ts';
import { isPartial, progressText } from '#lib/engine/progress.ts';
import { rollupText } from '#lib/engine/rollup.ts';
import { partOf, type Asked, type PrintLog, type PrintPart } from '#lib/print/print.ts';
import { NOTE } from '#lib/row-note.ts';
import { chunks, IDS } from './chunks';
import type { Actor } from './core/actor';
import { listLogs, listValues, setWords, type LogRow, type ValueRow } from './core/read';
import { db } from './db';
import { metric, occurrence, task } from './db/schema';
import { positionsFor } from './positions';
import { progressForIds } from './progress';
import { listHabits } from './repo/habits';

type Habit = ReturnType<typeof listHabits>[number];
const kindOf = (h: Habit): Asked['kind'] => (h.direction === 'break' ? 'break' : isTracker(h) ? 'track' : 'build');
const saysOf = (h: Habit, parent?: Habit): string => (h.direction === 'break' ? '' : isTracker(h) ? describeAsks(h.schedule) : describeSchedule(h.schedule, parent));

/** The parts of the page, in the order the habits are given. `actor`: what it may not see isn't in it. */
export function loadPrint(actor: Actor, habits: Habit[], ask: { from: string; to: string; notes: boolean }): PrintPart[] {
	if (!habits.length) return [];
	const which = { from: ask.from, to: ask.to, habits: habits.map((h) => h.id), all: true };
	const logs = (listLogs(actor, which).rows as LogRow[]).filter((l) => l.kind !== 'craving');
	const rows = (listValues(actor, which) as { rows: ValueRow[] }).rows;
	const [onSets, values] = [true, false].map((note) => rows.filter((v) => (v.fieldId === NOTE) === note));
	/** A log's note, then those on its sets. */
	const setNotes = Map.groupBy(onSets, (v) => v.ref);
	const notesOf = (l: LogRow) => [l.notes, ...(setNotes.get(l.ref) ?? []).map((v) => `${v.task}, ${setWords(v)}: ${v.value}`)].filter(Boolean).join('; ');
	const ids = logs.filter((l) => l.kind === 'log').map((l) => l.ref.slice('log:'.length));

	const occs = chunks(ids, IDS).flatMap((of) => db.select().from(occurrence).where(inArray(occurrence.id, of)).all());
	const places = positionsFor(occs);
	const taskIds = [...new Set([...places.values()].flat().map((p) => p.taskId))];
	const names = new Map(chunks(taskIds, IDS).flatMap((of) => db.select({ id: task.id, name: task.name }).from(task).where(inArray(task.id, of)).all()).map((t) => [t.id, t.name]));
	const withFields = new Set(chunks(taskIds, IDS).flatMap((of) => db.select({ id: metric.taskId }).from(metric).where(and(inArray(metric.taskId, of), eq(metric.archived, false))).all()).map((m) => m.id));
	/** A place by the Tasks it is inside, as the values name theirs: "Circuit › Push-ups". */
	const nameAt = (p: Position, all: Map<string, Position>): string => {
		const up = p.parent === null ? undefined : all.get(p.parent);
		return `${up ? `${nameAt(up, all)} › ` : ''}${names.get(p.taskId) ?? ''}`;
	};
	const ticksOf = (id: string) => {
		const all = places.get(id) ?? [];
		const byPath = new Map(all.map((p) => [p.path, p]));
		return [...new Set(all.filter((p) => !p.kids && !withFields.has(p.taskId)).map((p) => nameAt(p, byPath)))];
	};
	const progress = progressForIds(ids);
	const logged = new Set(values.map((v) => v.ref));
	const shortOf = (o: (typeof occs)[number]) => {
		const p = progress.get(o.id);
		if (o.rollup) return o.rollup.done && o.rollup.done < o.rollup.total ? rollupText(o.rollup) : null;
		// A miss nobody logged anything on is only missed.
		return p && isPartial(p) && (o.status !== 'missed' || logged.has(`log:${o.id}`)) ? progressText(p) : null;
	};
	const more = new Map(occs.map((o) => [`log:${o.id}`, { ticks: ticksOf(o.id), short: o.status === 'skipped' ? null : shortOf(o) }]));

	const fields = [...new Set(values.map((v) => v.fieldId))].filter((id) => id !== 'done');
	const order = new Map(chunks(fields, IDS).flatMap((of) => db.select({ id: metric.id, at: metric.sortOrder }).from(metric).where(inArray(metric.id, of)).all()).map((m) => [m.id, m.at]));
	const logsOf = Map.groupBy(logs, (l) => l.habitId);
	const valuesOf = Map.groupBy(values, (v) => v.habitId);
	const of = new Map(listHabits(actor.accountId, { archived: true }).map((h) => [h.id, h]));
	return habits.map((h) => {
		const its = (logsOf.get(h.id) ?? []).map((l): PrintLog => ({ ...l, kind: l.kind === 'slip' ? 'slip' : 'log', pieces: l.summary?.split(' | '), notes: ask.notes ? notesOf(l) : null, ...more.get(l.ref) }));
		return partOf({ id: h.id, name: h.name, says: saysOf(h, of.get(h.parentId ?? '')), kind: kindOf(h) }, its, valuesOf.get(h.id) ?? [], (id) => order.get(id) ?? 0);
	});
}
