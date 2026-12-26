// Merging changes into this device's rows: each cell keeps the later write, each row its latest `ins`
// and `del`, and rows.ts puts the result where the app sees it. Taking a maximum gives the same result in
// any order and any number of times, so nothing here depends on how or when files arrive.
import { canon } from './canon';
import { later, parseHlc } from './hlc';
import { BACK, DEL, FINAL, INS, type Row, type Rows } from './rows';
import { isDocCell } from './doc';
import { hasCell, type Table, type Tables } from './tables';
import type { Change, Hlc, SqlValue } from './types';

/** A change this device can't make sense of. The whole file is put aside, and nothing of it is applied. */
export class Invalid extends Error {}

const isKey = (t: Table, key: unknown): key is SqlValue[] => Array.isArray(key) && key.length === t.spec.key.length && key.every((k) => typeof k === 'string' || typeof k === 'number');
const isValue = (v: unknown) => v === null || typeof v === 'string' || (typeof v === 'number' && Number.isFinite(v));
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

/** Which version of the app wrote changes, seen from this one. parked: a newer one, before this one was updated. */
export type Writer = 'same' | 'older' | 'newer' | 'parked';

/**
 * Whether a change is one the manifest knows, cell by cell, so nothing else ever reaches the database. Null
 * where it doesn't know the table. Only another version may have a table or a column this one doesn't, or lack one.
 */
function check(tables: Tables, c: Change, by: Writer): Table | null {
	const t = tables.get(c.table);
	const bad = (what: string): never => {
		throw new Invalid(`${c.table}: ${what}`);
	};
	if (!parseHlc(c.hlc)) bad('no clock');
	if (!t) return by === 'same' ? bad('not a table that syncs') : null;
	if (!isKey(t, c.key)) bad('not a key');
	const derived = t.spec.existence === 'derived';
	const ops = derived ? ['upd'] : t.spec.existence === 'grow-only' ? ['ins', 'upd'] : ['ins', 'upd', 'del', 'back'];
	if (!ops.includes(c.op)) bad(`can't ${c.op}`);
	for (const [cell, value] of Object.entries(c.cells ?? {})) {
		const cols = t.cells.get(cell);
		if (t.doc) isDocCell(cell, value) || bad(`${cell} isn't a setting`);
		else if (!cols) by !== 'same' || bad(`no cell ${cell}`);
		else if (cell === t.folded?.cell) {
			const known = (x: unknown) => isObject(x) && Object.entries(x).every(([k, v]) => t.folded!.cols.includes(k) && isValue(v));
			if (value !== null && !(Array.isArray(value) && value.every(known))) bad(`${cell} isn't a list of rows`);
		} else if (cell.startsWith('$')) {
			if (value === null && t.spec.starts) continue;
			if (!isObject(value) || !Object.entries(value).every(([k, v]) => cols.includes(k) && isValue(v))) bad(`${cell} isn't its columns`);
		} else if (!isValue(value)) bad(`${cell} isn't a value`);
	}
	if (c.op === 'ins' && by === 'same') for (const cell of t.cells.keys()) if (!(cell in (c.cells ?? {}))) bad(`without ${cell}`);
	if (derived) for (const col of t.spec.ident ?? []) if (typeof c.ident?.[col] !== 'string') bad(`without ${col}`);
	return t;
}

/**
 * Merges changes and settles every row they touch. Runs inside the caller's transaction, uncaptured.
 * Resolves to what is left of them: what a newer version knows and this one doesn't.
 */
export function merge(tables: Tables, rows: Rows, changes: Change[], by: Writer = 'same'): Change[] {
	const unknown: Change[] = [];
	for (const c of changes) {
		const t = check(tables, c, by);
		if (!t) {
			unknown.push(c);
			continue;
		}
		const r = rows.get(t, c.key);
		if (c.ident) rows.identify(r, Object.fromEntries((t.spec.ident ?? []).map((k) => [k, c.ident![k]])));
		// A new row of another version may lack a cell. Everyone has that one start as it does in the database.
		const cells = c.op === 'ins' && by !== 'same' ? { ...rows.unset(t), ...c.cells } : (c.cells ?? {});
		const others = Object.entries(cells).filter(([cell]) => !hasCell(t, cell));
		if (others.length) unknown.push({ hlc: c.hlc, table: c.table, op: 'upd', key: c.key, cells: Object.fromEntries(others), ...(c.ident && { ident: c.ident }) });
		// Cells first: they are compared with the clocks from before this change.
		for (const [cell, value] of Object.entries(cells)) {
			if (hasCell(t, cell)) {
				if (!wins(rows, r, cell, c.hlc, value, by)) continue;
				r.next.set(cell, value);
			} else if (t.spec.existence !== 'last-wins' || rows.clockOf(r, cell) >= c.hlc) continue;
			// Where any later write brings a row back, so does one to a cell only another version has: its clock is kept.
			if (c.op !== 'ins') rows.setClock(r, cell, c.hlc);
		}
		if (c.op === 'ins' && later(r.clocks.get(INS), c.hlc) === c.hlc) rows.setInserted(r, c.hlc);
		const clock = c.op === 'del' ? (c.final ? FINAL : DEL) : c.op === 'back' ? BACK : null;
		if (clock && later(r.clocks.get(clock), c.hlc) === c.hlc) rows.setClock(r, clock, c.hlc);
		rows.news(r);
	}
	rows.settleAll();
	return by === 'older' ? [] : unknown;
}

/** The later write. Two at one clock (a copied database) go by the value itself, the same way everywhere. */
function wins(rows: Rows, r: Row, cell: string, hlc: Hlc, value: unknown, by: Writer): boolean {
	const cur = rows.clockOf(r, cell);
	if (hlc !== cur) return hlc > cur;
	// The rest of a change whose other cells are here: what this one holds until now is the database's guess.
	if (by === 'parked' && !r.next.has(cell)) return true;
	return canon(value ?? null) > canon(rows.values(r)[cell] ?? null);
}
