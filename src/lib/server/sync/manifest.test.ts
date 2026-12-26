// The database and the manifest say the same things. A migration that adds a table or a column fails
// here until src/lib/sync/manifest.ts says how it syncs, so nothing is left out without anyone knowing.
import Database from 'better-sqlite3';
import { readdirSync, readFileSync } from 'node:fs';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeAll, describe, expect, it } from 'vitest';
import { MANIFEST, MIN_READER, SETTINGS, type FoldedSpec, type RowsSpec } from '#lib/sync/manifest.ts';
import type { StatsSettings } from '#lib/stats/model.ts';
import type { ViewSettings } from '#lib/views.ts';
import { rekeyOccurrences } from '../rekey';
import type { Settings } from '../settings';

interface Column {
	name: string;
	type: string;
	notnull: number;
	dflt_value: string | null;
	pk: number;
}
const HOW = 'Say how it syncs in src/lib/sync/manifest.ts (its header explains how to choose).';
const sqlite = new Database(':memory:');
const columns = (table: string) => sqlite.pragma(`table_info("${table}")`) as Column[];
const links = (table: string) => sqlite.pragma(`foreign_key_list("${table}")`) as { from: string; table: string; to: string; on_delete: string }[];
/** The columns each unique index of a table is on, besides its primary key. */
const uniques = (table: string) =>
	(sqlite.pragma(`index_list("${table}")`) as { name: string; unique: number; origin: string }[])
		.filter((i) => i.unique && i.origin !== 'pk')
		.map((i) => (sqlite.pragma(`index_info("${i.name}")`) as { name: string }[]).map((c) => c.name));
const pkOf = (table: string) => columns(table).filter((c) => c.pk).map((c) => c.name);
/** Its primary key is this device's own, so the key it syncs by is another. */
const ownPk = (table: string, spec: RowsSpec) => pkOf(table).some((c) => c in (spec.local ?? {}));
const tables = () =>
	(sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name NOT LIKE '\\_\\_drizzle%' ESCAPE '\\'").all() as { name: string }[]).map((t) => t.name);

beforeAll(() => {
	const db = drizzle(sqlite);
	migrate(db, { migrationsFolder: './drizzle' });
	// Boot makes this index, not a migration.
	db.transaction((tx) => rekeyOccurrences(tx as never));
});

const rows = Object.entries(MANIFEST).filter((e): e is [string, RowsSpec] => e[1].sync === 'rows');
const folded = Object.entries(MANIFEST).filter((e): e is [string, FoldedSpec] => e[1].sync === 'folded');

describe('the manifest', () => {
	it('has every table, and no other', () => {
		expect(tables().filter((t) => !(t in MANIFEST)), `New tables. ${HOW}`).toEqual([]);
		expect(Object.keys(MANIFEST).filter((t) => !tables().includes(t)), 'Tables that are gone.').toEqual([]);
	});

	it.each(rows)('has every column of %s, once', (table, spec) => {
		const said = [
			...spec.key,
			...(spec.account ? ['account_id'] : []),
			...(spec.ident ?? []),
			...spec.cells,
			...Object.values(spec.groups ?? {}).flat(),
			...(spec.doc ? [spec.doc.col] : []),
			...Object.keys(spec.derived ?? {}),
			...(spec.clock ? [spec.clock] : []),
			...Object.keys(spec.local ?? {})
		];
		const named = [spec.trash, spec.archive?.col, spec.archive?.only].filter((c) => c !== undefined);
		expect(spec.cells).toEqual(expect.arrayContaining(named));
		const there = columns(table).map((c) => c.name);
		expect(there.filter((c) => !said.includes(c)), `New columns in ${table}. ${HOW}`).toEqual([]);
		expect([...said].sort(), `Columns said twice, or gone from ${table}.`).toEqual([...there].sort());
	});
	it.each(folded)('has every column of %s, once', (table, spec) => {
		expect([spec.id, spec.via, ...spec.cols].sort(), HOW).toEqual(columns(table).map((c) => c.name).sort());
	});

	it.each(rows)('names the rows of %s as the database does', (table, spec) => {
		const names = ownPk(table, spec) ? uniques(table).flat() : pkOf(table);
		// A table with an id of its own is named by it alone; one with the account in its key has that too.
		expect([[...spec.key].sort(), [...spec.key, 'account_id'].sort()]).toContainEqual(names.sort());
	});

	it.each([...rows, ...folded])('has the links of %s, and what happens to it when they go', (table, spec) => {
		// Links the app keeps itself (`by: 'app'`) are none the database knows.
		const said = (spec.parents ?? []).filter((p) => !p.by).map((p) => `${p.col} ${p.table} ${p.onDelete}`).sort();
		const there = links(table)
			.filter((l) => l.table !== 'account')
			.map((l) => `${l.from} ${l.table} ${l.on_delete.toLowerCase()}`)
			.sort();
		expect(said).toEqual(there);
		// The triggers find a parent by its id.
		expect(links(table).filter((l) => l.to !== 'id' && l.table !== 'account')).toEqual([]);
	});

	it.each(rows)('can make a row of %s from what travels', (table, spec) => {
		const travels = new Set([...spec.key, 'account_id', ...(spec.ident ?? []), ...spec.cells, ...Object.values(spec.groups ?? {}).flat(), ...(spec.doc ? [spec.doc.col] : [])]);
		const stuck = columns(table).filter((c) => c.notnull && c.dflt_value === null && !travels.has(c.name) && (spec.derived?.[c.name] ?? null) === null && !(c.pk && c.type === 'INTEGER'));
		expect(stuck.map((c) => c.name), 'Needs a value to start with (`derived`), or a default in the database.').toEqual([]);
		// Two devices may each make a row that a rule across rows would refuse to have together.
		expect(ownPk(table, spec) ? [] : uniques(table), 'A table that syncs may be unique only by its key, or by what its id is worked out from.').toEqual(spec.ident ? [spec.ident] : []);
	});

	it('changes what is sent as one value only with a MIN_READER that says so', () => {
		const shapes = [
			...rows.flatMap(([table, spec]) => Object.entries(spec.groups ?? {}).map(([group, cols]) => [`${table}.${group}`, cols.join(' ')])),
			...folded.map(([, spec]) => [`${spec.into}.${spec.cell}`, spec.cols.join(' ')])
		];
		expect({ MIN_READER, ...Object.fromEntries(shapes) }, 'An older version takes none of a value that has a column it does not know. Raise MIN_READER to the migration that adds or drops it, and say it here.').toEqual({
			MIN_READER: 0,
			'metric.$scores': 'scores earlier_scores',
			'habit.$schedule': 'schedule earlier_schedules start_date',
			'habit.$parent': 'parent_id earlier_parents',
			'habit.$area': 'area_id earlier_areas',
			'habit.$archived': 'archived away',
			'occurrence.$did': 'status finished_at level',
			'todo.$when': 'date due_by time someday since kept_on repeat',
			'private_lock.$passcode': 'passcode_hash recovery_hash created_at',
			'occurrence.$entries': 'path sort_order task_id values'
		});
	});

	it('gives every group of columns and folded table a name of its own', () => {
		for (const [table, spec] of rows) {
			const cells = [...spec.cells, ...Object.keys(spec.groups ?? {}), ...folded.filter(([, f]) => f.into === table).map(([, f]) => f.cell)];
			expect(new Set(cells).size).toBe(cells.length);
			for (const f of spec.facts ?? []) expect(cells).toContain(f);
		}
	});
});

describe('migrations', () => {
	/** What a migration writes into rows that are there: its tables and columns. A table made again under another name is copied, not written. */
	const writes = (sql: string) => [
		...[...sql.matchAll(/\bUPDATE\s+[`"]?(\w+)[`"]?\s+SET\s+([^;]*)/gi)].flatMap(([, table, set]) => [...set.split(/\bWHERE\b/i)[0].matchAll(/[`"]?(\w+)[`"]?\s*=/g)].map(([, col]) => `${table}.${col}`)),
		...[...sql.matchAll(/\bINSERT\s+(?:OR\s+\w+\s+)?INTO\s+[`"]?(\w+)/gi)].map(([, table]) => table).filter((t) => !t.startsWith('__new_'))
	];
	it('are read for what they write', () => {
		expect(writes('UPDATE `habit` SET `a` = 1, "b" = `c` WHERE `d` = 2;INSERT OR IGNORE INTO task (id) SELECT 1;\nINSERT INTO `__new_task` SELECT 1')).toEqual(['habit.a', 'habit.b', 'task']);
	});
	it('never fill in what syncs', () => {
		// Everything from before anyone could sync.
		const last = '0038';
		const travels = new Set([...rows, ...folded].flatMap(([table, spec]) => [table, ...(spec.sync === 'rows' ? [...spec.cells, ...Object.values(spec.groups ?? {}).flat()] : spec.cols).map((c) => `${table}.${c}`)]));
		const files = readdirSync('drizzle').filter((f) => f.endsWith('.sql') && f.slice(0, 4) > last);
		const filled = files.flatMap((f) => writes(readFileSync(`drizzle/${f}`, 'utf8')).filter((w) => travels.has(w)).map((w) => `${f}: ${w}`));
		expect(filled, "Each device would fill it from its own data, and rows from a device that isn't updated yet come without it. Let the app read an empty value as what it stands for.").toEqual([]);
	});
});

// Settings are one JSON value, so the database can't tell. These fail the type check instead: a name
// that shows up in an error here is a setting without a rule, or a rule without a setting.
type Missing<Has, Rules> = Exclude<keyof Has, keyof Rules> | Exclude<keyof Rules, keyof Has>;
const none = <T extends never>(..._: T[]) => true;

describe('the rules for settings', () => {
	it('cover every setting (checked by the type check)', () => {
		expect(none<Missing<Required<Settings>, typeof SETTINGS>>()).toBe(true);
		expect(none<Missing<Required<ViewSettings>, typeof SETTINGS.views.parts>>()).toBe(true);
		expect(none<Missing<Required<ViewSettings['today']>, typeof SETTINGS.views.parts.today.parts>>()).toBe(true);
		expect(none<Missing<Required<StatsSettings>, typeof SETTINGS.stats.parts>>()).toBe(true);
	});
});
