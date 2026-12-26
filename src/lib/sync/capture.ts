// Recording the user's edits, by triggers in the database itself, so no writer in the app has to know
// about sync and none can be forgotten: a form, a key, the seed script. A trigger writes down the row
// as it was before the change; what changed, and whether anything did, is worked out later (stamper.ts).
import type { Capture, SyncDb } from './types';
import { BOOKKEEPING, KNOWN, PENDING, q, SELF, type Table, type Tables } from './tables';

/** The time a change is recorded with, in ms. */
export const NOW_SQL = "CAST(unixepoch('subsec') * 1000 AS INTEGER)";

const PREFIX = 'sync_on_';
/** Stands in sync_log for every row there is: all of it was taken out, for other data to be put in. */
export const ALL = '*';
/** What sync_ctl.capture says: nothing is recorded, what a person does is, or what the app works out is. */
const [OFF, SAID, WORKED] = [0, 1, 2];
const MODE = '(SELECT capture FROM sync_ctl)';
const ON = `${MODE} > ${OFF}`;

/**
 * What the database itself is doing, seen from the row it does it to. A parent that is already gone
 * when its row is deleted means the row went with it: `gone` is the parent's table. And a link cleared
 * because the row it pointed at is gone was cleared by the database, not by a person: `gone` is the
 * link's column.
 */
const parentGone = (table: string, col: string) => `NOT EXISTS (SELECT 1 FROM ${q(table)} WHERE id = OLD.${q(col)})`;
const when = (cases: [string, string][]) => (cases.length ? `CASE ${cases.map(([test, then]) => `WHEN ${test} THEN '${then}'`).join(' ')} END` : 'NULL');

interface Watched {
	name: string;
	/** The columns that name the row. A folded row is named by the row it is part of, then its own id. */
	key: string[];
	cols: string[];
	parents: { col: string; table: string; onDelete: string }[];
	archive?: { col: string; only?: string };
	/** Rows are only ever added, unless the whole account goes. */
	grows?: boolean;
}

function triggersOf(w: Watched, now: string): string[] {
	const pk = (row: 'OLD' | 'NEW') => `json_array(${w.key.map((c) => `${row}.${q(c)}`).join(', ')})`;
	const before = `json_object(${w.cols.map((c) => `'${c}', OLD.${q(c)}`).join(', ')})`;
	const log = (row: 'OLD' | 'NEW', op: string, was: string, gone: string) =>
		`INSERT INTO sync_log (tbl, pk, op, before, gone, worked, basis, at) VALUES ('${w.name}', ${pk(row)}, '${op}', ${was}, ${gone}, ${MODE} = ${WORKED}, (SELECT basis FROM sync_ctl), ${now});`;
	const differs = (cols: string[]) => cols.map((c) => `OLD.${q(c)} IS NOT NEW.${q(c)}`).join(' OR ');
	const deleted = when(w.parents.filter((p) => p.onDelete === 'cascade').map((p) => [`OLD.${q(p.col)} IS NOT NULL AND ${parentGone(p.table, p.col)}`, p.table]));
	const cleared = when(w.parents.filter((p) => p.onDelete === 'set null').map((p) => [`NEW.${q(p.col)} IS NULL AND OLD.${q(p.col)} IS NOT NULL AND ${parentGone(p.table, p.col)}`, p.col]));
	const make = (kind: string, event: string, test: string, body: string, when = 'AFTER') =>
		`CREATE TRIGGER ${PREFIX}${w.name}_${kind} ${when} ${event} ON ${q(w.name)} WHEN ${ON}${test && ` AND (${test})`} BEGIN ${body} END`;
	const rest = w.cols.filter((c) => !w.key.includes(c));
	// Archived instead of deleted, unless its parent went or nobody else has heard of it yet.
	const a = w.archive;
	const kept = [
		...(a?.only ? [`OLD.${q(a.only)} IS NOT NULL`] : []),
		...w.parents.filter((p) => p.onDelete === 'cascade').map((p) => `NOT ${parentGone(p.table, p.col)}`),
		`NOT EXISTS (SELECT 1 FROM sync_log WHERE tbl = '${w.name}' AND op = 'ins' AND pk = ${pk('OLD')})`
	];
	const grows = make('keep', 'DELETE', 'EXISTS (SELECT 1 FROM account WHERE id = OLD.account_id)', 'SELECT RAISE(IGNORE);', 'BEFORE');
	const archive = a ? `UPDATE ${q(w.name)} SET ${q(a.col)} = 1 WHERE ${w.key.map((c) => `${q(c)} = OLD.${q(c)}`).join(' AND ')}; SELECT RAISE(IGNORE);` : '';
	return [
		make('ins', 'INSERT', '', log('NEW', 'ins', 'NULL', 'NULL')),
		w.grows ? grows : make('del', 'DELETE', '', log('OLD', 'del', before, deleted)),
		...(a ? [make('keep', 'DELETE', kept.join(' AND '), archive, 'BEFORE')] : []),
		// A row given another key is another row.
		...(w.key.length ? [make('key', 'UPDATE', differs(w.key), log('OLD', 'del', before, 'NULL') + log('NEW', 'ins', 'NULL', 'NULL'))] : []),
		...(rest.length ? [make('upd', 'UPDATE', `${w.key.length ? `NOT (${differs(w.key)}) AND ` : ''}(${differs(rest)})`, log('NEW', 'upd', before, cleared))] : [])
	];
}

/** What is watched for a table: its rows, and those of the table folded into it. */
function watched(t: Table): Watched[] {
	const all: Watched[] = [{ name: t.name, key: t.spec.key, cols: t.cols, parents: t.spec.parents ?? [], archive: t.spec.archive, grows: t.spec.existence === 'grow-only' }];
	const f = t.folded;
	if (f) all.push({ name: f.name, key: [f.via, f.id], cols: [f.id, f.via, ...f.cols], parents: f.parents ?? [] });
	return all;
}

export function createCapture(db: SyncDb, tables: Tables, now = NOW_SQL): Capture {
	const as = <T>(mode: number, fn: () => T): T =>
		db.transaction(() => {
			const was = db.all<{ capture: number }>('SELECT capture FROM sync_ctl')[0].capture;
			if (was === mode) return fn();
			db.run('UPDATE sync_ctl SET capture = ?', [mode]);
			const out = fn();
			// When fn throws, undoing the transaction puts this back too.
			db.run('UPDATE sync_ctl SET capture = ?', [was]);
			return out;
		});
	const remove = () =>
		db.transaction(() => {
			for (const t of db.all<{ name: string }>("SELECT name FROM sqlite_master WHERE type = 'trigger' AND substr(name, 1, ?) = ?", [PREFIX.length, PREFIX])) db.run(`DROP TRIGGER ${q(t.name)}`);
		});
	return {
		remove,
		install: () =>
			db.transaction(() => {
				for (const sql of BOOKKEEPING.split(/;\s*\n/)) if (sql.trim()) db.run(sql);
				remove();
				for (const t of tables.values()) for (const w of watched(t)) for (const sql of triggersOf(w, now)) db.run(sql);
			}),
		uninstall: () =>
			db.transaction(() => {
				remove();
				for (const t of [...PENDING, ...KNOWN, ...SELF]) db.run(`DROP TABLE IF EXISTS ${t}`);
			}),
		uncaptured: (fn) => as(OFF, fn),
		workedOut: (fn) => as(WORKED, fn),
		said: (fn) => as(SAID, fn),
		carried: (from, fn) =>
			db.transaction(() => {
				db.run('UPDATE sync_ctl SET basis = ?', [JSON.stringify(from)]);
				const out = fn();
				db.run('UPDATE sync_ctl SET basis = NULL');
				return out;
			}),
		replaced: (fn) =>
			as(SAID, () => {
				db.run(`INSERT INTO sync_log (tbl, pk, op, worked, at) VALUES (?, '[]', 'del', 0, ${now})`, [ALL]);
				return fn();
			})
	};
}
