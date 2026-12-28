// Writes to any table that syncs, made from the manifest and the database alone. A table that joins the
// manifest is in the simulation from then on, with no code of its own.
import type Database from 'better-sqlite3';
import { MANIFEST, type RowsSpec } from '#lib/sync/manifest.ts';
import { ACCOUNT, DATES } from './world';

type Values = Record<string, unknown>;
interface Column {
	name: string;
	type: string;
	notnull: number;
}
const DAYS = 'occurrence';
/** Tables whose rows can hold anything their columns can. Days and settings have ops of their own. */
export const ANY = Object.entries(MANIFEST).flatMap(([name, s]) => (s.sync === 'rows' && name !== DAYS && !s.doc ? [name] : []));
const specOf = (table: string) => MANIFEST[table] as RowsSpec;

/** These tables and all that their rows point at. */
export function withParents(tables: string[]): string[] {
	const out = new Set<string>();
	const add = (t: string) => {
		if (out.has(t)) return;
		out.add(t);
		for (const p of specOf(t).parents ?? []) add(p.table);
	};
	tables.forEach(add);
	return [...out].filter((t) => t !== DAYS);
}

export const all = (s: Database.Database, sql: string, ...args: unknown[]) => s.prepare(sql).all(...args) as Values[];
export const insert = (s: Database.Database, table: string, row: Values) =>
	s.prepare(`INSERT INTO "${table}" (${Object.keys(row).map((c) => `"${c}"`).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`).run(...Object.values(row));
const keyOf = (table: string) => [...specOf(table).key, ...(specOf(table).account ? ['account_id'] : [])];
const where = (table: string) => keyOf(table).map((c) => `"${c}" = ?`).join(' AND ');
const argsOf = (table: string, row: Values) => keyOf(table).map((c) => row[c]);
export const find = (s: Database.Database, table: string, row: Values) => all(s, `SELECT * FROM "${table}" WHERE ${where(table)}`, ...argsOf(table, row))[0];
/** The nth row there is, in one order on every device. */
export const nth = (s: Database.Database, table: string, n: number) => {
	const rows = all(s, `SELECT * FROM "${table}" ORDER BY ${keyOf(table).map((c) => `"${c}"`).join(', ')}`);
	return rows[n % Math.max(1, rows.length)] as Values | undefined;
};

/** A value a column takes, picked by `v`; undefined when there is none, because it needs a row that isn't there. */
function valueOf(s: Database.Database, table: string, c: Column, v: number): unknown {
	const link = specOf(table).parents?.find((p) => p.col === c.name);
	// A step's Task isn't a step itself.
	if (link?.by === 'app') return v % 3 ? (all(s, `SELECT id FROM "${table}" WHERE "${c.name}" IS NULL ORDER BY id`)[v % 5]?.id ?? null) : null;
	if (link) return !c.notnull && v % 3 === 0 ? null : (nth(s, link.table, v)?.id ?? (c.notnull ? undefined : null));
	if (c.name === specOf(table).trash) return null;
	if (!c.notnull && v % 4 === 0) return null;
	return c.type === 'INTEGER' ? v : c.type === 'REAL' ? v / 4 : c.name === 'date' ? DATES[v % DATES.length] : `${c.name} ${v}`;
}
const columns = (s: Database.Database, table: string) => {
	const spec = specOf(table);
	const local = new Set([...Object.keys(spec.local ?? {}), 'account_id', spec.clock]);
	return (s.pragma(`table_info("${table}")`) as Column[]).filter((c) => !local.has(c.name));
};

/** Puts a row in, or writes all of one that is there, as a form does. `id` names it where people don't. */
export function put(s: Database.Database, table: string, id: string, v: number): void {
	const spec = specOf(table);
	const row: Values = spec.account ? { account_id: ACCOUNT } : {};
	columns(s, table).forEach((c, i) => (row[c.name] = ['id', 'uid'].includes(c.name) ? id : valueOf(s, table, c, spec.key.includes(c.name) ? (v + i) % 3 : v + i)));
	if (Object.values(row).includes(undefined)) return;
	if (!find(s, table, row)) insert(s, table, row);
	else for (const c of Object.keys(row)) if (!fixed(table).includes(c)) set(s, table, row, c, row[c]);
}
/** Columns that never change once a row is there. */
const fixed = (table: string) => [...keyOf(table), ...(specOf(table).ident ?? []), ...(specOf(table).parents ?? []).filter((p) => p.by === 'app').map((p) => p.col)];
const set = (s: Database.Database, table: string, row: Values, col: string, value: unknown) => s.prepare(`UPDATE "${table}" SET "${col}" = ? WHERE ${where(table)}`).run(value, ...argsOf(table, row));

/** Changes one column of a row. */
export function edit(s: Database.Database, table: string, n: number, col: number, v: number): void {
	const row = nth(s, table, n);
	const cols = columns(s, table).filter((c) => !fixed(table).includes(c.name));
	if (!row || !cols.length) return;
	const c = cols[col % cols.length];
	const value = valueOf(s, table, c, v);
	if (value !== undefined) set(s, table, row, c.name, value);
}

/** Deletes a row, and with a Task its steps, as the app does. */
export function drop(s: Database.Database, table: string, row: Values): void {
	s.prepare(`DELETE FROM "${table}" WHERE ${where(table)}`).run(...argsOf(table, row));
	for (const p of specOf(table).parents ?? []) if (p.by === 'app') s.prepare(`DELETE FROM "${table}" WHERE "${p.col}" = ?`).run(row.id);
}

/**
 * Puts a row back as it was, if what it belongs to is there. A link to a row that isn't is left empty, and a line of
 * the log gets a number of its own: another may have the one it had.
 */
export function putBack(s: Database.Database, table: string, row: Values): boolean {
	const now = { ...row };
	if (specOf(table).existence === 'grow-only') for (const c of Object.keys(specOf(table).local ?? {})) delete now[c];
	for (const p of specOf(table).parents ?? []) {
		if (now[p.col] === null || find(s, p.table, { id: now[p.col], account_id: ACCOUNT })) continue;
		if (p.onDelete === 'cascade') return false;
		now[p.col] = null;
	}
	if (find(s, table, now)) return false;
	insert(s, table, now);
	return true;
}
