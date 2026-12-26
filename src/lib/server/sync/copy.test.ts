// Reading the data in a copy of the database, on the side.
import { cpSync, mkdtempSync, readFileSync, readdirSync, rmSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAccount } from '../auth';
import { connection, db, openDb, setConnection, type Conn } from '../db';
import { habit } from '../db/schema';
import { createCapture } from '#lib/sync/capture.ts';
import { readCopy } from './copy';
import { syncDb } from './sync-db';
import { TABLES } from './tables';

const OURS = './drizzle';
let dir: string;
let here: Conn;

/** Migrations of a version after this one, which has something to say about every habit. */
function laterVersion(): string {
	const to = join(dir, 'later');
	cpSync(OURS, to, { recursive: true });
	const file = join(to, 'meta', '_journal.json');
	const journal = JSON.parse(readFileSync(file, 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
	const last = journal.entries.at(-1)!;
	journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1, tag: '9999_later' });
	writeFileSync(file, JSON.stringify(journal));
	writeFileSync(join(to, '9999_later.sql'), "UPDATE habit SET name = name || ' (updated)';--> statement-breakpoint\nALTER TABLE habit DROP COLUMN reward;--> statement-breakpoint\nALTER TABLE habit ADD reward text;");
	return to;
}
async function person(name: string, habitName: string) {
	const accountId = await createAccount(name, 'correct horse battery');
	db.insert(habit).values({ id: `h-${name}`, accountId, name: habitName, direction: 'build', startDate: '2026-12-01' }).run();
}
async function copyOf(name: string, migrations = OURS, people = [['me', 'Read']]): Promise<string> {
	const file = join(dir, name);
	const conn = openDb(file);
	setConnection(conn);
	migrate(conn.db, { migrationsFolder: migrations });
	createCapture(syncDb(conn.sqlite), TABLES).install();
	for (const [who, what] of people) await person(who, what);
	setConnection(here);
	conn.close();
	return file;
}
const namesIn = (read: unknown) => (read as { tables: { habit: { name: string }[] } }).tables.habit.map((h) => h.name);

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'ittracks-copies-'));
	// Where it is read on the side too: nothing of that stays.
	vi.stubEnv('TMPDIR', dir);
	here = openDb(':memory:');
	setConnection(here);
});
afterEach(() => {
	vi.unstubAllEnvs();
	setConnection(null);
	here.close();
	rmSync(dir, { recursive: true, force: true });
});

describe('a copy of the database', () => {
	it('is read as an export of it, and stays as it is', async () => {
		const copy = await copyOf('copy.db');
		const made = new Date('2026-12-20T08:00:00Z');
		utimesSync(copy, made, made);
		const [bytes, files] = [readFileSync(copy), readdirSync(dir)];
		const read = readCopy(copy, OURS);
		expect(namesIn(read)).toEqual(['Read']);
		// It says when the copy was made, not when it was read.
		expect(read).toMatchObject({ exportedAt: made.toISOString() });
		expect(readFileSync(copy).equals(bytes)).toBe(true);
		expect(readdirSync(dir)).toEqual(files);
		expect(connection()).toBe(here);
	});
	it('from an older version, made while it recorded, is read as this one would have it', async () => {
		const [copy, later] = [await copyOf('copy.db'), laterVersion()];
		const [bytes, files] = [readFileSync(copy), readdirSync(dir)];
		expect(namesIn(readCopy(copy, later))).toEqual(['Read (updated)']);
		expect(readFileSync(copy).equals(bytes)).toBe(true);
		expect(readdirSync(dir)).toEqual(files);
	});
	it('from a newer version, of more than one person or of nobody is not read', async () => {
		const newer = await copyOf('newer.db', laterVersion());
		const two = await copyOf('two.db', OURS, [['me', 'Read'], ['you', 'Run']]);
		const nobody = await copyOf('nobody.db', OURS, []);
		const why = (file: string) => {
			try {
				return readCopy(file, OURS);
			} catch (e) {
				return (e as Error).message;
			}
		};
		expect([newer, two, nobody].map(why)).toEqual(['That copy was made by a newer ittracks. Update this one first.', 'More than one person has data in that copy.', 'There is nothing in that copy.']);
		writeFileSync(join(dir, 'other.db'), 'not a database at all, whatever its name says');
		expect(() => readCopy(join(dir, 'other.db'), OURS)).toThrow();
		expect(connection()).toBe(here);
	});
});
