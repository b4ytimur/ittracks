// The manifest, ready to use: for each table that syncs, its columns, cells and parents worked out
// once, and the children to follow when a row comes or goes.
import { cut, type Doc } from './doc';
import type { Cells, SqlValue } from './types';
import type { FoldedSpec, Parent, RowsSpec, SyncManifest } from './manifest';

export interface ParentLink extends Parent {
	/** The cell the column is in; null when it is part of the key or the ident. */
	cell: string | null;
}

export interface Table {
	name: string;
	spec: RowsSpec;
	/** Every column that syncs, key first. */
	cols: string[];
	/** The columns of each cell, by cell name. A folded table's cell has none. */
	cells: Map<string, string[]>;
	/** Its cells are cut from one JSON value instead, so each row has its own. */
	doc: Doc | null;
	/** A table folded into this one. `links`: the other rows each of its rows can't be without. */
	folded: (FoldedSpec & { name: string; links: ParentLink[] }) | null;
	parents: ParentLink[];
	/** Tables whose rows point at this one's. `folded`: it is the table folded into that one that does. */
	children: { table: Table; link: ParentLink; folded: boolean }[];
	facts: Set<string>;
}
export type Tables = Map<string, Table>;

export const q = (name: string) => `"${name}"`;

/**
 * Works out the tables a manifest syncs. Parents that aren't among them are left to the database. `read`:
 * for a table that holds a JSON value, how the app reads it (doc.ts).
 */
export function tablesOf(manifest: SyncManifest, read: Record<string, Doc['read']> = {}): Tables {
	const out: Tables = new Map();
	for (const [name, spec] of Object.entries(manifest)) {
		if (spec.sync !== 'rows') continue;
		const cells = new Map<string, string[]>([...spec.cells.map((c): [string, string[]] => [c, [c]]), ...Object.entries(spec.groups ?? {})]);
		const cellOf = (col: string) => [...cells].find(([, cols]) => cols.includes(col))?.[0] ?? null;
		const folds = Object.entries(manifest).filter((e): e is [string, FoldedSpec] => e[1]?.sync === 'folded' && e[1].into === name);
		if (folds.length > 1) throw new Error(`${name}: only one table can be folded into another`);
		const synced = (parents: Parent[] = []) => parents.filter((p) => manifest[p.table]?.sync === 'rows');
		const folded = folds.length ? { ...folds[0][1], name: folds[0][0], links: synced(folds[0][1].parents).flatMap((p) => (p.col === folds[0][1].via ? [] : [{ ...p, cell: folds[0][1].cell }])) } : null;
		if (folded) cells.set(folded.cell, []);
		out.set(name, {
			name,
			spec,
			cols: [...new Set([...spec.key, ...(spec.ident ?? []), ...[...cells.values()].flat(), ...(spec.doc ? [spec.doc.col] : [])])],
			cells,
			doc: spec.doc ? { ...spec.doc, read: read[name] ?? ((raw) => raw) } : null,
			folded,
			parents: synced(spec.parents).map((p) => ({ ...p, cell: cellOf(p.col) })),
			children: [],
			facts: new Set(spec.facts ?? [])
		});
	}
	for (const table of out.values()) {
		for (const link of table.parents) out.get(link.table)!.children.push({ table, link, folded: false });
		for (const link of table.folded?.links ?? []) out.get(link.table)!.children.push({ table, link, folded: true });
	}
	return out;
}

/** Whether a table has a cell by this name. The ones of a JSON value are paths, and any path is one. */
export const hasCell = (t: Table, cell: string) => t.cells.has(cell) || (t.doc !== null && cell.startsWith('['));
/** The cells of a row, by name: of a JSON value, the ones that any of these have. */
export const cellsOf = (t: Table, ...from: (Cells | null)[]): string[] => (t.doc ? [...new Set(from.flatMap((c) => Object.keys(c ?? {})))] : [...t.cells.keys()]);
/** Whether a cell is something a person did (existence: derived). */
export const isFact = (t: Table, cell: string) => t.doc !== null || t.facts.has(cell);
/** Whether these cells hold anything a person did. */
export const said = (t: Table, cells: Cells) => cellsOf(t, cells).some((c) => isFact(t, c) && (cells[c] ?? null) !== null);

/** A row's key as text: what names it in the engine's own tables. */
export const pkOf = (key: SqlValue[]) => JSON.stringify(key);
/** A row, across tables. */
export const refOf = (table: string, key: SqlValue[]) => `${table}:${pkOf(key)}`;

/** The JSON value a row holds. */
export function rawOf(doc: Doc, row: Record<string, SqlValue>): Record<string, unknown> {
	const raw = JSON.parse(row[doc.col] as string) as unknown;
	return typeof raw === 'object' && raw !== null && !Array.isArray(raw) ? (raw as Record<string, unknown>) : {};
}

/** The columns of a row as its cells. `folded` are the rows of the folded table, as they are stored. */
export function toCells(t: Table, row: Record<string, SqlValue>, folded: Record<string, SqlValue>[]): Cells {
	if (t.doc) return cut(t.doc, rawOf(t.doc, row));
	const out: Cells = {};
	for (const [cell, cols] of t.cells) {
		if (t.folded?.cell === cell) out[cell] = inOneOrder(t.folded, folded);
		else out[cell] = cell.startsWith('$') ? group(t, cols, row) : (row[cols[0]] ?? null);
	}
	return out;
}

/** A group of columns as one value. Null when it says nothing. */
function group(t: Table, cols: string[], row: Record<string, SqlValue>): Record<string, SqlValue> | null {
	const { starts, judged } = t.spec;
	const value = Object.fromEntries(cols.map((c) => [c, judged?.[c]?.[row[c] as string] ?? row[c] ?? null]));
	return starts && cols.every((c) => value[c] === (starts[c] ?? null)) ? null : value;
}

/** A folded table's rows as one value: in one order on every device, without their ids. Null when there are none. */
export function inOneOrder(f: FoldedSpec, rows: Record<string, SqlValue>[]): Record<string, SqlValue>[] | null {
	if (!rows.length) return null;
	const keyed = rows.map((r) => {
		const value = Object.fromEntries(f.cols.map((c) => [c, r[c] ?? null]));
		return { value, sort: f.cols.map((c) => value[c]) };
	});
	return keyed.sort((a, b) => compare(a.sort, b.sort)).map((k) => k.value);
}

/** Nulls, then numbers, then text, as SQLite orders them. */
function compare(a: SqlValue[], b: SqlValue[]): number {
	const kind = (v: SqlValue) => (v === null ? 0 : typeof v === 'number' ? 1 : 2);
	for (let i = 0; i < a.length; i++) {
		const [x, y] = [a[i], b[i]];
		if (x === y) continue;
		if (kind(x) !== kind(y)) return kind(x) - kind(y);
		return (x as string) < (y as string) ? -1 : 1;
	}
	return 0;
}

/** The value of one column inside a cell's value. */
export const colIn = (cell: string, col: string, value: unknown): SqlValue => ((cell.startsWith('$') ? (value as Record<string, SqlValue> | null)?.[col] : (value as SqlValue)) ?? null);

/**
 * The engine's own tables. They exist only where sync is on.
 *
 * Together, sync_clock and the app's tables hold a register for every cell: its value and when it was
 * last set. sync_shadow holds the values that can't be in the app's tables right now: those of a deleted
 * row, of a row whose parent is deleted or hasn't arrived, of a link to one, and what a person said where the
 * app has since worked out something else (a Done that falls short). sync_wait says which rows they wait for.
 * sync_parked holds what came from a newer version of the app and this one has no place for.
 *
 * KNOWN: what goes with the data, wherever it is copied. PENDING: what this device hasn't sent yet. SELF: what is
 * this device's alone.
 */
export const KNOWN = ['sync_clock', 'sync_shadow', 'sync_wait', 'sync_applied', 'sync_parked'];
export const PENDING = ['sync_log', 'sync_ready', 'sync_outbox'];
export const SELF = ['sync_ctl', 'sync_meta'];
export const BOOKKEEPING = `
CREATE TABLE IF NOT EXISTS sync_ctl (id INTEGER PRIMARY KEY CHECK (id = 1), capture INTEGER NOT NULL DEFAULT 0, basis TEXT);
INSERT OR IGNORE INTO sync_ctl (id) VALUES (1);
-- What the triggers saw: the row before each change. basis: the rows it was carried over from, if it was.
CREATE TABLE IF NOT EXISTS sync_log (n INTEGER PRIMARY KEY AUTOINCREMENT, tbl TEXT NOT NULL, pk TEXT NOT NULL,
	op TEXT NOT NULL CHECK (op IN ('ins', 'upd', 'del')), before TEXT, gone TEXT, worked INTEGER NOT NULL, basis TEXT, at INTEGER NOT NULL);
-- Changes with their clocks, waiting to be sealed into a segment.
CREATE TABLE IF NOT EXISTS sync_ready (n INTEGER PRIMARY KEY AUTOINCREMENT, rec TEXT NOT NULL);
-- Sealed segments the store hasn't taken yet, kept byte for byte.
CREATE TABLE IF NOT EXISTS sync_outbox (seq INTEGER PRIMARY KEY, name TEXT NOT NULL, bytes BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS sync_clock (tbl TEXT NOT NULL, pk TEXT NOT NULL, cell TEXT NOT NULL, hlc TEXT NOT NULL,
	PRIMARY KEY (tbl, pk, cell)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_shadow (tbl TEXT NOT NULL, pk TEXT NOT NULL, cell TEXT NOT NULL, value TEXT NOT NULL,
	PRIMARY KEY (tbl, pk, cell)) WITHOUT ROWID;
CREATE TABLE IF NOT EXISTS sync_wait (tbl TEXT NOT NULL, pk TEXT NOT NULL, cell TEXT NOT NULL, ref TEXT NOT NULL,
	PRIMARY KEY (tbl, pk, cell, ref)) WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS sync_wait_ref ON sync_wait (ref);
-- Every segment in this database, our own among them, and since when.
CREATE TABLE IF NOT EXISTS sync_applied (device TEXT NOT NULL, seq INTEGER NOT NULL, hash8 TEXT NOT NULL, at INTEGER NOT NULL,
	PRIMARY KEY (device, seq, hash8)) WITHOUT ROWID;
-- Changes from a newer version, less what this one could use: merged when the app is updated.
CREATE TABLE IF NOT EXISTS sync_parked (n INTEGER PRIMARY KEY AUTOINCREMENT, rec TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sync_meta (key TEXT PRIMARY KEY, value TEXT NOT NULL) WITHOUT ROWID;
`;
