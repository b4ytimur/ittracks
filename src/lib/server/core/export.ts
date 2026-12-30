// Full export and import. The JSON export holds everything an account has (habits, Tasks,
// logs, slips, notes, settings, the event log) and restores into any ittracks server: it is
// the backup format and the way to move between self-hosting and a hosted server. The CSV
// zip is for spreadsheets and notebooks: tidy tables with a README that explains each column.
// Keys, logins and push subscriptions are never exported: they belong to one server.
import { randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { eq, getTableColumns, inArray, type SQL } from 'drizzle-orm';
import type { SQLiteColumn, SQLiteTable } from 'drizzle-orm/sqlite-core';
import { z } from 'zod';
import { db } from '../db';
import { getConfig } from '../config';
import * as s from '../db/schema';
import { upgradeRows } from '../db/upgrade';
import { getSettings, getViews } from '../settings';
import { replacesAll } from '../worked-out';
import { zip } from '#lib/zip.js';
import { describeSchedule } from '#lib/describe.ts';
import type { ScheduleForm } from '#lib/forms.ts';
import { ActionError, requireScope, type Actor } from './actor';

/** A full export holds every habit, so a key that can't see them all can't make one. */
function fullExport(actor: Actor) {
	if (actor.habitIds) throw new ActionError('forbidden', 'A full export needs a key that may see every habit.');
	if (actor.hidden?.size) throw new ActionError('forbidden', 'A full export holds private habits too, so it needs a key with private access.');
}
import { emit } from './events';
import { toldTo } from './told';
import { viewsSeen } from './views-seen';
import { readStats } from '#lib/stats/model.ts';
import { listLogs, listValues, withPartRows, type LogRow, type ValueRow } from './read';
import { depthOf } from '#lib/engine/tree.ts';
import { PATH_RE } from '#lib/engine/parts.ts';
import { planRekey, type RekeyDay, type RekeyEntry, type RekeyPlan } from '#lib/rekey.ts';
import { occurrenceIdOf } from '../ids';
import { activeOptions } from '#lib/options.ts';
import { withoutNote } from '#lib/row-note.ts';

export const EXPORT_FORMAT = 'ittracks-export';
export const EXPORT_VERSION = 1;

/** Tables in the order they can be inserted (parents before children). */
const TABLES = {
	settings: s.settings,
	area: s.area,
	tag: s.tag,
	task: s.task,
	taskTag: s.taskTag,
	metric: s.metric,
	taskPart: s.taskPart,
	collection: s.collection,
	collectionTask: s.collectionTask,
	identity: s.identity,
	habit: s.habit,
	habitIdentity: s.habitIdentity,
	variant: s.variant,
	slot: s.slot,
	pause: s.pause,
	prepTick: s.prepTick,
	occurrence: s.occurrence,
	entry: s.entry,
	slip: s.slip,
	craving: s.craving,
	dayNote: s.dayNote,
	focusTime: s.focusTime,
	todo: s.todo,
	todoItem: s.todoItem,
	event: s.event,
	savedTemplate: s.savedTemplate
} as const;
type TableName = keyof typeof TABLES;
type Rows = Partial<Record<TableName, Record<string, unknown>[]>>;

/** The tables that don't say whose their rows are: by the column that names what they belong to. */
const BELONGS: Partial<Record<TableName, [SQLiteColumn, 'task' | 'collection' | 'habit' | 'variant' | 'occurrence' | 'todo']>> = {
	taskTag: [s.taskTag.taskId, 'task'],
	metric: [s.metric.taskId, 'task'],
	taskPart: [s.taskPart.taskId, 'task'],
	collectionTask: [s.collectionTask.collectionId, 'collection'],
	habitIdentity: [s.habitIdentity.habitId, 'habit'],
	variant: [s.variant.habitId, 'habit'],
	slot: [s.slot.variantId, 'variant'],
	prepTick: [s.prepTick.habitId, 'habit'],
	occurrence: [s.occurrence.habitId, 'habit'],
	entry: [s.entry.occurrenceId, 'occurrence'],
	slip: [s.slip.habitId, 'habit'],
	craving: [s.craving.habitId, 'habit'],
	todoItem: [s.todoItem.todoId, 'todo']
};
/** Which rows of a table are an account's. */
function rowsOfAccount(name: TableName, accountId: string): SQL {
	const by = BELONGS[name];
	if (!by) return eq((TABLES[name] as typeof s.habit).accountId, accountId);
	const [col, owner] = by;
	return inArray(col, db.select({ id: TABLES[owner].id }).from(TABLES[owner]).where(rowsOfAccount(owner, accountId)));
}

/** The newest migration this server knows, so an export from a newer server isn't half-read. */
function schemaTag(): { tag: string; idx: number } {
	try {
		const j = JSON.parse(readFileSync(join(getConfig().migrationsDir, 'meta', '_journal.json'), 'utf8')) as { entries: { idx: number; tag: string }[] };
		const last = j.entries.at(-1)!;
		return { tag: last.tag, idx: last.idx };
	} catch {
		return { tag: 'unknown', idx: -1 };
	}
}

/** Every row of an account, table by table. */
function accountRows(accountId: string): Rows {
	const by = (_t: SQLiteTable, rows: { r: object }[]) => rows.map((x) => ({ ...x.r }) as Record<string, unknown>);
	const habitOf = eq(s.habit.accountId, accountId);
	const taskOf = eq(s.task.accountId, accountId);
	return {
		settings: db.select().from(s.settings).where(eq(s.settings.accountId, accountId)).all(),
		area: db.select().from(s.area).where(eq(s.area.accountId, accountId)).all(),
		tag: db.select().from(s.tag).where(eq(s.tag.accountId, accountId)).all(),
		task: db.select().from(s.task).where(taskOf).all(),
		taskTag: by(s.taskTag, db.select({ r: s.taskTag }).from(s.taskTag).innerJoin(s.task, eq(s.taskTag.taskId, s.task.id)).where(taskOf).all()),
		metric: by(s.metric, db.select({ r: s.metric }).from(s.metric).innerJoin(s.task, eq(s.metric.taskId, s.task.id)).where(taskOf).all()),
		taskPart: by(s.taskPart, db.select({ r: s.taskPart }).from(s.taskPart).innerJoin(s.task, eq(s.taskPart.taskId, s.task.id)).where(taskOf).all()),
		collection: db.select().from(s.collection).where(eq(s.collection.accountId, accountId)).all(),
		collectionTask: by(
			s.collectionTask,
			db.select({ r: s.collectionTask }).from(s.collectionTask).innerJoin(s.collection, eq(s.collectionTask.collectionId, s.collection.id)).where(eq(s.collection.accountId, accountId)).all()
		),
		identity: db.select().from(s.identity).where(eq(s.identity.accountId, accountId)).all(),
		habit: db.select().from(s.habit).where(habitOf).all(),
		habitIdentity: by(s.habitIdentity, db.select({ r: s.habitIdentity }).from(s.habitIdentity).innerJoin(s.habit, eq(s.habitIdentity.habitId, s.habit.id)).where(habitOf).all()),
		variant: by(s.variant, db.select({ r: s.variant }).from(s.variant).innerJoin(s.habit, eq(s.variant.habitId, s.habit.id)).where(habitOf).all()),
		slot: by(
			s.slot,
			db.select({ r: s.slot }).from(s.slot).innerJoin(s.variant, eq(s.slot.variantId, s.variant.id)).innerJoin(s.habit, eq(s.variant.habitId, s.habit.id)).where(habitOf).all()
		),
		pause: db.select().from(s.pause).where(eq(s.pause.accountId, accountId)).all(),
		prepTick: by(s.prepTick, db.select({ r: s.prepTick }).from(s.prepTick).innerJoin(s.habit, eq(s.prepTick.habitId, s.habit.id)).where(habitOf).all()),
		occurrence: by(s.occurrence, db.select({ r: s.occurrence }).from(s.occurrence).innerJoin(s.habit, eq(s.occurrence.habitId, s.habit.id)).where(habitOf).all()),
		entry: by(
			s.entry,
			db
				.select({ r: s.entry })
				.from(s.entry)
				.innerJoin(s.occurrence, eq(s.entry.occurrenceId, s.occurrence.id))
				.innerJoin(s.habit, eq(s.occurrence.habitId, s.habit.id))
				.where(habitOf)
				.all()
		),
		slip: by(s.slip, db.select({ r: s.slip }).from(s.slip).innerJoin(s.habit, eq(s.slip.habitId, s.habit.id)).where(habitOf).all()),
		craving: by(s.craving, db.select({ r: s.craving }).from(s.craving).innerJoin(s.habit, eq(s.craving.habitId, s.habit.id)).where(habitOf).all()),
		dayNote: db.select().from(s.dayNote).where(eq(s.dayNote.accountId, accountId)).all(),
		focusTime: db.select().from(s.focusTime).where(eq(s.focusTime.accountId, accountId)).all(),
		todo: db.select().from(s.todo).where(eq(s.todo.accountId, accountId)).all(),
		todoItem: by(s.todoItem, db.select({ r: s.todoItem }).from(s.todoItem).innerJoin(s.todo, eq(s.todoItem.todoId, s.todo.id)).where(eq(s.todo.accountId, accountId)).all()),
		event: db.select().from(s.event).where(eq(s.event.accountId, accountId)).all(),
		savedTemplate: db.select().from(s.savedTemplate).where(eq(s.savedTemplate.accountId, accountId)).all()
	};
}

/** Notes, journal entries and text field values taken out, for an export without the notes scope. */
function withoutNotes(rows: Rows): Rows {
	const text = new Set((rows.metric ?? []).filter((m) => m.type === 'text').map((m) => m.id as string));
	const drop = (xs: Record<string, unknown>[] | undefined) => (xs ?? []).map((r) => ({ ...r, notes: null }));
	return {
		...rows,
		task: drop(rows.task),
		habit: drop(rows.habit),
		occurrence: drop(rows.occurrence),
		slip: drop(rows.slip),
		pause: drop(rows.pause),
		dayNote: [],
		// What someone has to do is theirs to say, as a note is.
		todo: [],
		todoItem: [],
		entry: (rows.entry ?? []).map((e) => ({ ...e, values: Object.fromEntries(Object.entries(withoutNote(e.values as Record<string, unknown>)).filter(([k]) => !text.has(k))) }))
	};
}

/**
 * The rows for a key without private access: a private habit deleted for good left its events, cards in Stats and views.
 * Only the cards that count nothing any more and the views kept to it go, so what is restored from the file has all that still works.
 */
function asTold(actor: Actor, rows: Rows): Rows {
	const told = toldTo(actor);
	if (!told) return rows;
	const event = (rows.event ?? []).flatMap((e) => {
		const data = told.data(e as typeof s.event.$inferSelect);
		return data ? [{ ...e, data }] : [];
	});
	const there = <T,>(byHabit: Record<string, T>) => Object.fromEntries(Object.entries(byHabit).filter(([h]) => told.habits.has(h)));
	const settings = (rows.settings ?? []).map((r) => {
		let data = r.data as typeof s.settings.$inferSelect.data;
		if (data.views) data = { ...data, views: viewsSeen(actor, getViews(actor.accountId)).views };
		if (!data.stats) return { ...r, data };
		const st = readStats(data.stats);
		const boards = st.boards.map((b) => ({ ...b, cards: b.cards.filter((c) => !c.filter.habits.length || c.filter.habits.some((h) => told.habits.has(h))) }));
		return { ...r, data: { ...data, stats: { ...st, boards, habitCards: there(st.habitCards), headlines: there(st.headlines) } } };
	});
	return { ...rows, event, settings };
}

export interface ExportFile {
	format: typeof EXPORT_FORMAT;
	version: number;
	exportedAt: string;
	schema: string;
	app: 'ittracks';
	account: { username: string };
	includesNotes: boolean;
	counts: Record<string, number>;
	tables: Rows;
}

/** Everything as one JSON document. */
export function exportJson(actor: Actor): ExportFile {
	requireScope(actor, 'export');
	fullExport(actor);
	const account = db.select({ username: s.account.username }).from(s.account).where(eq(s.account.id, actor.accountId)).get();
	const notes = actor.scopes.has('notes');
	const raw = asTold(actor, accountRows(actor.accountId));
	const tables = notes ? raw : withoutNotes(raw);
	// The account's own id is replaced by the importing account's, so it is left out.
	for (const rows of Object.values(tables)) for (const r of rows ?? []) delete r.accountId;
	return {
		format: EXPORT_FORMAT,
		version: EXPORT_VERSION,
		exportedAt: new Date().toISOString(),
		schema: schemaTag().tag,
		app: 'ittracks',
		account: { username: account?.username ?? '' },
		includesNotes: notes,
		counts: Object.fromEntries(Object.entries(tables).map(([k, v]) => [k, v?.length ?? 0])),
		tables
	};
}

// ---------- CSV ----------

const cell = (v: unknown) => {
	let c = v === null || v === undefined ? '' : typeof v === 'object' ? JSON.stringify(v) : String(v);
	// A cell a spreadsheet would run as a formula gets a leading ' unless it is a plain number.
	if (/^[=+\-@\t\r]/.test(c) && !/^[-+]?\d+(\.\d+)?$/.test(c)) c = `'${c}`;
	return /[",\n\r]/.test(c) ? `"${c.replace(/"/g, '""')}"` : c;
};
const csvOf = (cols: string[], rows: Record<string, unknown>[]) => [cols.join(','), ...rows.map((r) => cols.map((c) => cell(r[c])).join(','))].join('\n') + '\n';

const README = (notes: boolean, username: string, today: string) => `# ittracks export (CSV)

Account: ${username}. Exported ${today}. ${notes ? 'Notes and text fields are included.' : 'Notes, journal entries and text field values are left out.'}

Every table is "tidy": one row per thing, one column per property, ready for a spreadsheet,
pandas (\`pd.read_csv\`), R or an AI assistant. Dates are YYYY-MM-DD in your own time zone and
day start. To restore an account, use the JSON export instead: these files can't be imported.

## values.csv — one row per logged value

| column | meaning |
| --- | --- |
| ref | The habit-day this value belongs to, as \`log:<id>\`; the same in logs.csv, so the two join |
| date, weekday | The day it counts for |
| habit | Habit name |
| status | done, missed, skipped or due (still open) |
| variant | Which version of the habit (e.g. Day A) |
| level | minimum, target or stretch, when finished |
| task | The Task; a step or a Task inside another shows where it sits, as \`Circuit › Push-ups\` |
| set | 1, 2, 3… for a value logged per set; empty for one logged once per log |
| round | The round of a Circuit (a Task whose parts repeat) it was logged in; empty outside rounds |
| field | The field's name; \`Note\` for a note on a set; \`Done\` for a ticked step or Yes/no Task; \`What: Anki\` for the time one part of a log had |
| type | number, count, duration, checkbox, choice, text, tick, or part (a share of the log's time: leave these out when you add up the time field) |
| unit | kg, min, pages…; durations without a unit are minutes |
| value | The value |
| score | A choice's number (mood 5 to 1), when it has one |
| kind | \`drop\` or \`pause\` for a row that hangs on its set (a drop set, a few more after a short pause): the same set number, not a set of its own. \`warmup\` for a warm-up: the number of the set after it, not a set either, and never added up |
| superset | \`A1\`, \`A2\` for sets of two Tasks done in turns: the superset in that log, then the place in it |
| failure | \`true\` for a set that went to failure |

## logs.csv — one row per habit and day, plus slips and resisted cravings

ref, kind (log, slip, craving), date, weekday, habit, status, variant, level, progress
("3 of 6 glasses"), summary (readable, e.g. "Bench press: 80 kg × 8, 8, 7"), count, time,
feeling, place${notes ? ', notes' : ''}.

## habits.csv and fields.csv

habits.csv: id, name, direction (build or break), area, schedule (in words), start_date, archived, group_id (the group or routine the habit sits in; a group's days, and a routine's on days the habits inside are due, are worked out from them).
fields.csv: one row per field of each Task: task_id, task, field_id, field, type, unit, per_set,
options. Ids match the JSON export and the app's links.
`;

/** Tidy CSV tables in a zip, with a README describing every column. */
export function exportCsvZip(actor: Actor): { body: Uint8Array; today: string } {
	requireScope(actor, 'export');
	requireScope(actor, 'read');
	fullExport(actor);
	const notes = actor.scopes.has('notes');
	const values = listValues(actor, { from: '1970-01-01', all: true }) as unknown as { rows: ValueRow[]; to: string };
	const logs = listLogs(actor, { from: '1970-01-01', all: true }) as unknown as { rows: LogRow[] };
	const habits = db.select().from(s.habit).where(eq(s.habit.accountId, actor.accountId)).all();
	const areas = new Map(db.select().from(s.area).where(eq(s.area.accountId, actor.accountId)).all().map((a) => [a.id, a.name]));
	const tasks = db.select().from(s.task).where(eq(s.task.accountId, actor.accountId)).all();
	const metrics = tasks.length ? db.select().from(s.metric).where(inArray(s.metric.taskId, tasks.map((t) => t.id))).all() : [];
	const taskName = new Map(tasks.map((t) => [t.id, t.name]));
	const username = db.select({ u: s.account.username }).from(s.account).where(eq(s.account.id, actor.accountId)).get()?.u ?? '';
	const today = values.to;
	const variantsOf = new Map<string, { id: string; name: string }[]>();
	const variants = habits.length ? db.select({ id: s.variant.id, name: s.variant.name, habitId: s.variant.habitId }).from(s.variant).where(inArray(s.variant.habitId, habits.map((h) => h.id))).all() : [];
	for (const v of variants)
		variantsOf.set(v.habitId, [...(variantsOf.get(v.habitId) ?? []), { id: v.id, name: v.name }]);
	const files = [
		{ name: 'ittracks-export/README.md', text: README(notes, username, today) },
		{
			name: 'ittracks-export/values.csv',
			text: csvOf(['ref', 'date', 'weekday', 'habit', 'status', 'variant', 'level', 'task', 'set', 'round', 'field', 'type', 'unit', 'value', 'score', 'kind', 'superset', 'failure'], withPartRows(values.rows) as unknown as Record<string, unknown>[])
		},
		{
			name: 'ittracks-export/logs.csv',
			text: csvOf(
				['ref', 'kind', 'date', 'weekday', 'habit', 'status', 'variant', 'level', 'progress', 'summary', 'count', 'time', 'feeling', 'place', ...(notes ? ['notes'] : [])],
				logs.rows as unknown as Record<string, unknown>[]
			)
		},
		{
			name: 'ittracks-export/habits.csv',
			// Variant names in the words, so phases and rotations say which Variant runs when.
			text: csvOf(
				['id', 'name', 'direction', 'scoring', 'area', 'schedule', 'start_date', 'archived', 'group_id'],
				habits.map((h) => ({
					id: h.id,
					name: h.name,
					direction: h.direction,
					scoring: h.scoring,
					area: h.areaId ? areas.get(h.areaId) : '',
					schedule:
						h.direction === 'build'
							? describeSchedule(
									h.schedule as ScheduleForm | null,
									undefined,
									variantsOf.get(h.id)
								)
							: '',
					start_date: h.startDate,
					archived: h.archived,
					group_id: h.parentId ?? ''
				}))
			)
		},
		{
			name: 'ittracks-export/fields.csv',
			text: csvOf(
				['task_id', 'task', 'field_id', 'field', 'type', 'unit', 'per_set', 'options'],
				metrics.map((m) => ({
					task_id: m.taskId,
					task: taskName.get(m.taskId),
					field_id: m.id,
					field: m.name,
					type: m.type,
					unit: m.unit || (m.type === 'duration' ? 'min' : ''),
					per_set: m.repeats,
					options: activeOptions(m.choices).map((o) => o.name).join(' | ')
				}))
			)
		}
	];
	return { body: zip(files), today };
}

// ---------- import ----------

const exportFile = z.object({
	format: z.literal(EXPORT_FORMAT),
	version: z.number().int(),
	exportedAt: z.string().optional(),
	schema: z.string().optional(),
	account: z.object({ username: z.string() }).partial().optional(),
	includesNotes: z.boolean().optional(),
	tables: z.record(z.string(), z.array(z.record(z.string(), z.unknown())))
});

export interface ImportPreview {
	username: string;
	exportedAt: string | null;
	includesNotes: boolean;
	counts: Record<string, number>;
	/** Present when the file can't be imported. */
	error?: string;
}

/** Check a file and say what it holds, without changing anything. */
export function readExport(raw: unknown): { file: z.infer<typeof exportFile>; preview: ImportPreview } | { error: string } {
	const parsed = exportFile.safeParse(raw);
	if (!parsed.success) return { error: 'This is not an ittracks export file. (A habit template goes to Habits → Import instead.)' };
	const f = parsed.data;
	if (f.version > EXPORT_VERSION) return { error: 'This export was made by a newer version of ittracks. Update this server first.' };
	const mine = schemaTag();
	const theirs = f.schema?.match(/^(\d{4})_/);
	if (theirs && mine.idx >= 0 && Number(theirs[1]) > mine.idx) return { error: 'This export was made by a newer version of ittracks. Update this server first.' };
	const unknown = Object.keys(f.tables).filter((k) => !(k in TABLES));
	if (unknown.length) return { error: `This export has tables this server doesn't know (${unknown.join(', ')}). Update this server first.` };
	return {
		file: f,
		preview: {
			username: f.account?.username ?? '',
			exportedAt: f.exportedAt ?? null,
			includesNotes: f.includesNotes ?? true,
			counts: Object.fromEntries(Object.entries(f.tables).map(([k, v]) => [k, v.length]))
		}
	};
}

/** Tables whose rows have their own id, which an import may need to renumber. */
const WITH_ID: TableName[] = ['area', 'tag', 'task', 'metric', 'taskPart', 'collection', 'identity', 'habit', 'variant', 'slot', 'pause', 'occurrence', 'entry', 'slip', 'craving', 'focusTime', 'todo', 'todoItem', 'savedTemplate'];

/**
 * Columns that point at another row, and the table that row is in. An import may only point
 * at rows the file brings itself, so a crafted file can't attach logs to, or read through,
 * another account's habits and Tasks. `loose` columns have no foreign key and can dangle in a
 * real export (an event of a deleted habit): they are cleared instead of refused.
 */
const REFS: Partial<Record<TableName, Record<string, { to: TableName; loose?: boolean }>>> = {
	task: { areaId: { to: 'area' }, parentTaskId: { to: 'task', loose: true } },
	taskTag: { taskId: { to: 'task' }, tagId: { to: 'tag' } },
	metric: { taskId: { to: 'task' } },
	taskPart: { taskId: { to: 'task' }, childTaskId: { to: 'task' } },
	collection: { parentId: { to: 'collection', loose: true } },
	collectionTask: { collectionId: { to: 'collection' }, taskId: { to: 'task' } },
	habit: { areaId: { to: 'area' }, parentId: { to: 'habit', loose: true } },
	habitIdentity: { habitId: { to: 'habit' }, identityId: { to: 'identity' } },
	variant: { habitId: { to: 'habit' } },
	slot: { variantId: { to: 'variant' }, taskId: { to: 'task' } },
	pause: { habitId: { to: 'habit' } },
	prepTick: { habitId: { to: 'habit' } },
	occurrence: { habitId: { to: 'habit' }, variantId: { to: 'variant' } },
	entry: { occurrenceId: { to: 'occurrence' }, taskId: { to: 'task' } },
	slip: { habitId: { to: 'habit' } },
	craving: { habitId: { to: 'habit' } },
	todoItem: { todoId: { to: 'todo' } },
	event: { habitId: { to: 'habit', loose: true } }
};

/** Habit rows ordered so each group comes before the habits inside it. */
function parentsFirst(rows: Record<string, unknown>[]): Record<string, unknown>[] {
	const nodes = rows.map((r) => ({ id: String(r.id ?? ''), parentId: r.parentId ? String(r.parentId) : null }));
	const depth = new Map(nodes.map((n) => [n.id, depthOf(nodes, n.id)]));
	return [...rows].sort((a, b) => depth.get(String(a.id ?? ''))! - depth.get(String(b.id ?? ''))!);
}

/** Check (and where loose, clear) a row's pointers against the ids the file brings. */
function checkRefs(name: TableName, row: Record<string, unknown>, i: number, known: Map<TableName, Set<string>>) {
	for (const [col, ref] of Object.entries(REFS[name] ?? {})) {
		const v = row[col];
		if (v === null || v === undefined || known.get(ref.to)?.has(String(v))) continue;
		if (ref.loose) row[col] = null;
		else throw new ActionError('invalid', `Row ${i + 1} of ${name} points at a ${ref.to} that isn't in the file. Nothing was changed.`);
	}
	// A Slot's pick for the day must be one of the file's own Slots and Tasks.
	if (name === 'occurrence' && row.picks && typeof row.picks === 'object')
		row.picks = Object.fromEntries(
			Object.entries(row.picks as Record<string, unknown>).filter(([slotId, taskId]) => known.get('slot')?.has(slotId) && known.get('task')?.has(String(taskId)))
		);
	// A path is ids and round numbers only; anything else is dropped, and the Entry is placed by its Task.
	if (name === 'entry' && row.path != null && (typeof row.path !== 'string' || !PATH_RE.test(row.path))) row.path = null;
	// Keys belong to one server and are never exported.
	if (name === 'event') row.tokenId = null;
}

/** An Entry's path with each id in it renumbered. */
const remapPath = (path: unknown, ids: Map<string, string>) =>
	typeof path === 'string'
		? path
				.split('/')
				.map((seg) => {
					const [id, r] = seg.split('#');
					return (ids.get(id) ?? id) + (r ? `#${r}` : '');
				})
				.join('/')
		: path;

/**
 * An export from before Tasks had parts lists steps only as Tasks with a parent: they become
 * parts, as the migration did (a step's part takes its id).
 */
function partsFromSteps(tasks: Record<string, unknown>[]): Record<string, unknown>[] {
	const ids = new Set(tasks.map((t) => String(t.id ?? '')));
	return tasks
		.filter((t) => t.parentTaskId && ids.has(String(t.parentTaskId)))
		.map((t) => ({ id: t.id, taskId: t.parentTaskId, childTaskId: t.id, sortOrder: t.sortOrder ?? 0, archived: t.archived ?? false }));
}

/** Replace every string (and object key) that is an old id with its new one, all the way down. */
function remap(v: unknown, ids: Map<string, string>): unknown {
	if (typeof v === 'string') return ids.get(v) ?? v;
	if (Array.isArray(v)) return v.map((x) => remap(x, ids));
	if (v && typeof v === 'object' && !(v instanceof Date))
		return Object.fromEntries(Object.entries(v).map(([k, x]) => [ids.get(k) ?? k, remap(x, ids)]));
	return v;
}

/**
 * A file's days under the ids worked out from their habits and dates, one row per day (src/lib/rekey.ts),
 * with their Entries and the events that name them following. Returns the rows merged away.
 */
function rekeyRows(rows: Rows): RekeyPlan<RekeyDay & Record<string, unknown>, RekeyEntry & Record<string, unknown>> {
	const days = (rows.occurrence ?? []).map((d) => ({ ...d, id: String(d.id ?? ''), habitId: String(d.habitId ?? ''), date: String(d.date ?? '') }) as RekeyDay & Record<string, unknown>);
	const entries = (rows.entry ?? []).map((e) => ({ ...e, sortOrder: Number(e.sortOrder ?? 0) }) as RekeyEntry & Record<string, unknown>);
	const plan = planRekey(days, entries, occurrenceIdOf);
	rows.occurrence = plan.days;
	rows.entry = plan.entries;
	if (plan.alias.size) rows.event = (rows.event ?? []).map((e) => remap(e, plan.alias) as Record<string, unknown>);
	return plan;
}

/** The id of an event from before events had one: what migration 0038 gave it. */
export const olderEventId = (e: { at: string | number; seq: number }) => `${new Date(e.at).getTime()}-${e.seq}`;

/** A row from the file, shaped for its table: known columns only, dates as dates. */
function rowFor(table: SQLiteTable, raw: Record<string, unknown>, accountId: string, o: { keepSeq?: boolean } = {}): Record<string, unknown> {
	const cols = getTableColumns(table);
	const out: Record<string, unknown> = {};
	for (const [key, col] of Object.entries(cols)) {
		if (key === 'accountId') {
			out.accountId = accountId;
			continue;
		}
		if (table === s.event && ((key === 'seq' && !o.keepSeq) || key === 'hlc')) continue;
		if (!(key in raw)) continue;
		let v = raw[key];
		// A delete still waiting stays waiting, with its Put back, until its time. One whose time has passed since the
		// backup was made comes back archived: restoring never deletes anything at once.
		if (key === 'deleteAfter') {
			const at = v === null || v === undefined ? null : new Date(v as string | number);
			out.deleteAfter = at && !Number.isNaN(at.getTime()) && at.getTime() > Date.now() ? at : null;
			continue;
		}
		if (col.columnType === 'SQLiteTimestamp' && v !== null && v !== undefined) {
			const d = new Date(v as string | number);
			v = Number.isNaN(d.getTime()) ? null : d;
		} else if (col.columnType === 'SQLiteBoolean' && v !== null && v !== undefined) v = v === true || v === 1 || v === 'true';
		out[key] = v;
	}
	if (table === s.event && typeof raw.uid !== 'string' && raw.seq !== undefined) out.uid = olderEventId(raw as { at: string; seq: number });
	// Before migration 0029 a habit's One-tap Done was `quickDone`; it is now the Target button.
	if (table === s.habit && !('logButton' in raw) && raw.quickDone === true) out.logButton = 'target';
	return out;
}

/**
 * Replace everything in this account with an export: the account keeps its login, keys and
 * devices, and everything else comes from the file. All or nothing: any failure leaves the
 * account as it was. Ids are kept, so links and Shortcuts keep working after a move, unless
 * another account on this server already uses them; then every id is renumbered.
 */
export const importReplace = replacesAll((actor: Actor, raw: unknown): { counts: Record<string, number>; renumbered: boolean } => {
	if (actor.source !== 'app') throw new ActionError('forbidden', 'Importing replaces everything, so it can only be done in the app.');
	const r = readExport(raw);
	if ('error' in r) throw new ActionError('invalid', r.error);
	const tables = { ...(r.file.tables as Rows) };
	if (!tables.taskPart) tables.taskPart = partsFromSteps(tables.task ?? []);
	const accountId = actor.accountId;
	const counts: Record<string, number> = {};
	let renumbered = false;
	db.transaction((tx) => {
		// A habit would take its logs with it. Children go first, each by itself: while this device syncs, what goes
		// with its parent comes back with it, and the file may have the habit but not what was logged since.
		for (const name of (Object.keys(TABLES) as TableName[]).reverse()) tx.delete(TABLES[name]).where(rowsOfAccount(name, accountId)).run();
		for (const t of [s.bulkBatch, s.undoSnapshot] as const) tx.delete(t).where(eq(t.accountId, accountId)).run();

		// Ids another account here already has would clash: then every id gets a new one.
		const ids = new Map<string, string>();
		const all = WITH_ID.flatMap((name) => (tables[name] ?? []).map((x) => String(x.id ?? '')));
		for (const name of WITH_ID) {
			const t = TABLES[name] as SQLiteTable & { id: typeof s.habit.id };
			const theirs = (tables[name] ?? []).map((x) => String(x.id ?? '')).filter(Boolean);
			for (let i = 0; i < theirs.length && !renumbered; i += 500)
				if (tx.select({ id: t.id }).from(t).where(inArray(t.id, theirs.slice(i, i + 500))).get()) renumbered = true;
		}
		if (renumbered) for (const id of all) if (id && !ids.has(id)) ids.set(id, randomUUID());
		const rowsOf: Rows = Object.fromEntries(
			Object.entries(tables).map(([name, rows]) => [
				name,
				renumbered ? (rows ?? []).map((r) => ({ ...(remap(r, ids) as Record<string, unknown>), ...(name === 'entry' ? { path: remapPath(r.path, ids) } : {}) })) : (rows ?? [])
			])
		);
		// Each day under the id worked out from its habit and date, one row per day, as the rekey does at boot.
		const days = rekeyRows(rowsOf);

		const known = new Map<TableName, Set<string>>(WITH_ID.map((name) => [name, new Set((rowsOf[name] ?? []).map((x) => String(x.id ?? '')).filter(Boolean))]));
		// The event log keeps its numbers, so a reader that went as far as one (events after: N) isn't sent it all again.
		// Numbers another account here already has would clash: then the events are numbered anew, after every other.
		const seqs = (rowsOf.event ?? []).map((e) => Number(e.seq)).filter((n) => Number.isInteger(n) && n > 0);
		let keepSeq = !renumbered && seqs.length === (rowsOf.event ?? []).length && new Set(seqs).size === seqs.length;
		for (let i = 0; keepSeq && i < seqs.length; i += 500) if (tx.select({ seq: s.event.seq }).from(s.event).where(inArray(s.event.seq, seqs.slice(i, i + 500))).get()) keepSeq = false;
		for (const [name, table] of Object.entries(TABLES) as [TableName, SQLiteTable][]) {
			// A group goes in before the habits inside it, so their link to it holds.
			const rows = name === 'habit' ? parentsFirst(rowsOf[name] ?? []) : (rowsOf[name] ?? []);
			counts[name] = (tables[name] ?? []).length;
			for (let i = 0; i < rows.length; i++) {
				const row = rowFor(table, rows[i], accountId, { keepSeq });
				checkRefs(name, row, i, known);
				try {
					const put = tx.insert(table).values(row as never);
					// While this device syncs, its event log only grows: the events the file has too are still there.
					(table === s.event ? put.onConflictDoNothing({ target: [s.event.accountId, s.event.uid] }) : put).run();
				} catch (e) {
					throw new ActionError('invalid', `Row ${i + 1} of ${name} could not be restored (${(e as Error).message}). Nothing was changed.`);
				}
			}
		}
		for (const m of days.merged)
			tx.insert(s.rekeyMerged).values({ oldId: m.from, newId: m.into, habitId: String(m.day.habitId), date: String(m.day.date), row: m.day, entries: m.entries, mergedAt: new Date() }).onConflictDoNothing().run();
		// An export from an older version brings older shapes (choice options as words, no days in the archive).
		upgradeRows(tx);
	});
	emit(actor, 'data.imported', { data: { counts, renumbered } });
	return { counts, renumbered };
});

/** Settings sanity after an import: the time zone of this browser wins over the file's. */
export function keepTimeZone(accountId: string, tz: string | undefined) {
	if (!tz) return;
	const cur = getSettings(accountId);
	if (cur.timeZone !== tz) db.update(s.settings).set({ data: { ...cur, timeZone: tz } }).where(eq(s.settings.accountId, accountId)).run();
}
