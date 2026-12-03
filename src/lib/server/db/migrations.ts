// What boot checks about migrations before it runs them. Drizzle's migrator applies every bundled
// migration newer than the newest one the database recorded, and compares nothing else, so three
// checks come first: a database from a newer ittracks is refused (it would be read half-wrong), a
// recorded migration that differs from the bundled one is refused (it would leave a mixed schema),
// and a copy is taken before any pending migration runs.
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type Database from 'better-sqlite3';

export interface JournalEntry {
	idx: number;
	tag: string;
	/** Drizzle's folderMillis: what __drizzle_migrations.created_at records. */
	when: number;
	/** sha256 of the SQL file, as Drizzle records it. */
	hash: string;
}

/** The bundled migrations, in order. */
export function readJournal(dir: string): JournalEntry[] {
	const journal = JSON.parse(readFileSync(join(dir, 'meta', '_journal.json'), 'utf8')) as { entries: { idx: number; tag: string; when: number }[] };
	return journal.entries.map((e) => ({
		idx: e.idx,
		tag: e.tag,
		when: e.when,
		hash: createHash('sha256').update(readFileSync(join(dir, `${e.tag}.sql`)).toString()).digest('hex')
	}));
}

export interface MigrationState {
	/** Migrations the database recorded. */
	applied: number;
	/** The bundled journal index of the newest recorded migration; -1 for a new database. */
	from: number;
	/** The bundled journal index of the newest bundled migration. */
	to: number;
	/** Bundled migrations the database hasn't run yet. */
	pending: JournalEntry[];
	/** The database recorded a migration newer than any bundled one: it comes from a newer ittracks. */
	newer: boolean;
	/** A recorded migration whose bundled twin differs or is missing, by its time; null when none. */
	edited: number | null;
}

/** Compares what the database recorded with the bundled journal. Reads only. */
export function migrationState(sqlite: Database.Database, journal: JournalEntry[]): MigrationState {
	const table = sqlite.prepare("select 1 from sqlite_master where type = 'table' and name = '__drizzle_migrations'").get();
	const rows = table
		? (sqlite.prepare('select hash, created_at as at from __drizzle_migrations order by created_at').all() as { hash: string; at: number | string }[])
		: [];
	const byWhen = new Map(journal.map((e) => [e.when, e]));
	const last = journal.at(-1);
	const newest = rows.length ? Number(rows.at(-1)!.at) : null;
	const newer = newest !== null && (!last || newest > last.when);
	let edited: number | null = null;
	for (const r of rows) {
		const at = Number(r.at);
		if (last && at > last.when) continue; // newer than this build: the downgrade guard's case
		if (byWhen.get(at)?.hash !== r.hash) {
			edited = at;
			break;
		}
	}
	const fromEntry = newest === null ? null : [...journal].reverse().find((e) => e.when <= newest);
	return {
		applied: rows.length,
		from: fromEntry?.idx ?? -1,
		to: last?.idx ?? -1,
		pending: journal.filter((e) => newest === null || e.when > newest),
		newer,
		edited
	};
}

const pad = (n: number) => String(n).padStart(4, '0');
const stamp = (at: Date) => `${at.toISOString().slice(0, 19).replace(/:/g, '-')}Z`;

/** A pre-update copy's name: zero-padded schema numbers, so name order is schema order. */
export const preUpdateName = (from: number, to: number, at: Date) => `ittracks-s${pad(from)}-to-s${pad(to)}-${stamp(at)}.db`;
const PRE_UPDATE = /^ittracks-s\d{4}-to-s\d{4}-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z\.db$/;

/** Pre-update copies to delete: all but the newest `keep`, never the one last.json names. */
export function prunePreUpdate(files: string[], keep: number, named: string | null): string[] {
	const copies = files.filter((f) => PRE_UPDATE.test(f)).sort();
	return copies.slice(0, Math.max(0, copies.length - keep)).filter((f) => f !== named);
}
