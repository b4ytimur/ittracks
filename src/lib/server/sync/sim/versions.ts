// Two versions of the app for the simulation: today's, and one from before a made-up migration that adds
// tables, columns and settings of every kind the manifest knows.
import type Database from 'better-sqlite3';
import { MANIFEST, SETTINGS, type SettingRule, type SyncManifest, type TableSpec } from '#lib/sync/manifest.ts';
import { q, tablesOf, type Tables } from '#lib/sync/tables.ts';
import type { Version } from '#lib/sync/types.ts';
import { readSettings } from './settings';

export interface AppVersion extends Version {
	tables: Tables;
}

const ADDED = {
	tables: ['pause', 'collection_task'],
	// With and without a value to start with; on a day, on a link, and in the Library.
	columns: { habit: ['if_then', 'minimum_counts'], task: ['row_one'], task_tag: ['level'], metric: ['quick'], slip: ['feeling'], occurrence: ['kept'] } as Record<string, string[]>,
	settings: ['theme', 'themes', 'detail']
};
const isNew = (table: string, column: string) => !!ADDED.columns[table]?.includes(column);
const without = <T>(o: Record<string, T>, names: string[]) => Object.fromEntries(Object.entries(o).filter(([k]) => !names.includes(k)));

const before: SyncManifest = Object.fromEntries(
	Object.entries(MANIFEST).flatMap(([name, spec]): [string, TableSpec][] => {
		if (ADDED.tables.includes(name)) return [];
		if (spec.sync !== 'rows') return [[name, spec]];
		const old = (cells: string[]) => cells.filter((c) => !isNew(name, c));
		return [[name, { ...spec, cells: old(spec.cells), ...(spec.facts && { facts: old(spec.facts) }), ...(spec.doc && { doc: { ...spec.doc, rules: without<SettingRule>(SETTINGS, ADDED.settings) } }) }]];
	})
);

export const NEW: AppVersion = { schema: 5, minReader: 0, tables: tablesOf(MANIFEST, { settings: readSettings }) };
export const OLD: AppVersion = { schema: 4, minReader: 0, tables: tablesOf(before, { settings: (raw) => without(readSettings(raw), ADDED.settings) }) };

const columnsOf = (s: Database.Database, table: string) => s.pragma(`table_info(${q(table)})`) as { name: string; type: string; notnull: number; dflt_value: string | null }[];
export const isOld = (s: Database.Database) => !columnsOf(s, ADDED.tables[0]).length;

/** Takes a database back to before the migration. Resolves to the statements that bring it forward again. */
export function takeBack(s: Database.Database): string[] {
	const forward: string[] = [];
	for (const [table, names] of Object.entries(ADDED.columns))
		for (const c of columnsOf(s, table).filter((c) => names.includes(c.name))) {
			forward.push(`ALTER TABLE ${q(table)} ADD COLUMN ${q(c.name)} ${c.type}${c.dflt_value === null ? '' : ` DEFAULT ${c.dflt_value}`}${c.notnull ? ' NOT NULL' : ''}`);
			s.exec(`ALTER TABLE ${q(table)} DROP COLUMN ${q(c.name)}`);
		}
	for (const table of ADDED.tables) {
		forward.push(...(s.prepare("SELECT sql FROM sqlite_master WHERE tbl_name = ? AND sql IS NOT NULL ORDER BY type = 'index'").pluck().all(table) as string[]));
		s.exec(`DROP TABLE ${q(table)}`);
	}
	return forward;
}
