// Everything a database shares, as a database of its own: what a new device starts from. It holds the
// rows as they are, also what the app worked out, so the new device shows what the other one did.
//
// Only what the manifest syncs is copied into it, so a password, a key or a sign-in can't be in it, nor
// can what a later table holds before someone has said that it syncs.
import Database from 'better-sqlite3';
import { drizzle } from 'drizzle-orm/better-sqlite3';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { cut, join, type Doc } from '#lib/sync/doc.ts';
import { MANIFEST } from '#lib/sync/manifest.ts';
import { KNOWN, PENDING, q, rawOf, type Tables } from '#lib/sync/tables.ts';
import * as schema from '../db/schema';
import { upgradeRows } from '../db/upgrade';

type Sqlite = Database.Database;
type Row = Record<string, string | number | null>;

const ACCOUNT = 'account_id';
const MIGRATIONS = '__drizzle_migrations';

/** The tables that are copied row by row, and their columns. */
function shared(tables: Tables): { name: string; cols: string[] }[] {
	return [...tables.values()].flatMap(({ name, spec, cols, doc, folded }) => [
		...(doc ? [] : [{ name, cols: [...cols, ...(spec.account ? [ACCOUNT] : []), ...(spec.clock ? [spec.clock] : []), ...Object.keys(spec.derived ?? {}), ...(spec.inherits ?? [])] }]),
		...(folded ? [{ name: folded.name, cols: [folded.id, folded.via, ...folded.cols] }] : [])
	]);
}
/** The tables that hold one JSON value, some of which stays on its device. */
const docs = (tables: Tables) => [...tables.values()].flatMap(({ name, doc }) => (doc ? [{ name, doc }] : []));

const columnsOf = (s: Sqlite, table: string) => (s.pragma(`table_info(${q(table)})`) as { name: string }[]).map((c) => c.name);

/** Copies every row. `account`: the account they belong to from now on. */
function copy(from: Sqlite, to: Sqlite, table: string, cols: string[], account?: string) {
	const put = to.prepare(`INSERT INTO ${q(table)} (${cols.map(q).join(', ')}) VALUES (${cols.map(() => '?').join(', ')})`);
	const mine = account !== undefined && cols.includes(ACCOUNT);
	const all = from.prepare(`SELECT ${cols.map((c) => (mine && c === ACCOUNT ? '?' : q(c))).join(', ')} FROM ${q(table)}`).raw();
	for (const row of all.iterate(...(mine ? [account] : []))) put.run(row);
}

const readDoc = (s: Sqlite, table: string, doc: Doc): Record<string, unknown> => {
	const row = s.prepare(`SELECT ${q(doc.col)} FROM ${q(table)}`).get() as Row | undefined;
	return row ? rawOf(doc, row) : {};
};
function writeDoc(s: Sqlite, table: string, doc: Doc, account: string, raw: Record<string, unknown>) {
	s.prepare(`INSERT INTO ${q(table)} (${ACCOUNT}, ${q(doc.col)}) VALUES (?, ?)`).run(account, JSON.stringify(raw));
}

/** What `sqlite` shares. Called with nothing left to stamp, inside the engine's transaction. */
export function takeSnapshot(sqlite: Sqlite, tables: Tables): Uint8Array {
	const to = new Database(':memory:');
	try {
		to.pragma('foreign_keys = OFF');
		to.transaction(() => {
			const made = (type: string) => sqlite.prepare("SELECT sql FROM sqlite_master WHERE type = ? AND sql IS NOT NULL AND name NOT LIKE 'sqlite\\_%' ESCAPE '\\'").pluck().all(type) as string[];
			// Every table, empty where it isn't shared, and which migrations made them: a later version can bring it up to date.
			made('table').forEach((sql) => to.exec(sql));
			copy(sqlite, to, MIGRATIONS, columnsOf(sqlite, MIGRATIONS));
			for (const t of shared(tables)) copy(sqlite, to, t.name, t.cols);
			for (const t of KNOWN) copy(sqlite, to, t, columnsOf(sqlite, t));
			for (const { name, doc } of docs(tables)) writeDoc(to, name, doc, '', join(doc, {}, cut(doc, readDoc(sqlite, name, doc))));
			made('index').forEach((sql) => to.exec(sql));
		})();
		return to.serialize();
	} finally {
		to.close();
	}
}

/**
 * Puts a snapshot in place of what `sqlite` shared until now, under its own account. Keys, sign-ins and
 * settings of this device stay. `upgrade` brings a snapshot from an older version up to date first.
 */
export function putSnapshot(sqlite: Sqlite, tables: Tables, accountId: string, bytes: Uint8Array, upgrade: (from: Sqlite) => void) {
	const from = new Database(Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength));
	try {
		from.pragma('foreign_keys = OFF');
		upgrade(from);
		// Rows may come in any order. The check comes at the end of the transaction.
		sqlite.pragma('defer_foreign_keys = ON');
		const kept = docs(tables).map(({ name, doc }) => ({ name, doc, mine: readDoc(sqlite, name, doc) }));
		const about = Object.entries(MANIFEST).flatMap(([name, spec]) => (spec.sync === 'local' && spec.emptied ? [name] : []));
		for (const name of [...PENDING, ...KNOWN, ...about, ...shared(tables).map((t) => t.name), ...kept.map((t) => t.name)]) sqlite.exec(`DELETE FROM ${q(name)}`);
		for (const t of shared(tables)) copy(from, sqlite, t.name, t.cols, accountId);
		for (const t of KNOWN) copy(from, sqlite, t, columnsOf(from, t));
		for (const { name, doc, mine } of kept) writeDoc(sqlite, name, doc, accountId, join(doc, mine, cut(doc, readDoc(from, name, doc))));
	} finally {
		from.close();
	}
}

/** Runs the migrations a snapshot hasn't seen, and what the server does after them on its own database. */
export function upgradeSnapshot(from: Sqlite, migrationsDir: string) {
	const db = drizzle(from, { schema });
	migrate(db, { migrationsFolder: migrationsDir });
	db.transaction((tx) => upgradeRows(tx));
}
