import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it } from 'vitest';
import { connection, copyInMemory, onConnection, openDb, sqlite, type Conn } from './index';

let dir: string;
let file: Conn;
beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'copy-'));
	file = openDb(join(dir, 'a.db'));
	file.sqlite.exec('CREATE TABLE t (n INTEGER PRIMARY KEY, of INTEGER REFERENCES t (n)); INSERT INTO t VALUES (1, NULL)');
});
afterEach(() => {
	file.close();
	rmSync(dir, { recursive: true });
});
const count = (c: Conn) => c.sqlite.prepare('SELECT count(*) FROM t').pluck().get();

it('a copy in memory has all that was written, and what is written to it stays there', () => {
	const copy = copyInMemory(file);
	expect(count(copy)).toBe(1);
	copy.sqlite.exec('INSERT INTO t VALUES (2, 1)');
	expect(() => copy.sqlite.exec('INSERT INTO t VALUES (3, 9)')).toThrow('FOREIGN KEY');
	expect([count(copy), count(file)]).toEqual([2, 1]);
	copy.close();
	expect(count(file)).toBe(1);
	expect(file.sqlite.pragma('journal_mode', { simple: true })).toBe('wal');
});

it('another connection is the current one only while something runs on it', () => {
	const here = connection();
	expect(onConnection(file, () => sqlite.prepare('SELECT count(*) FROM t').pluck().get())).toBe(1);
	expect(connection()).toBe(here);
	const fails = () =>
		onConnection(file, () => {
			throw new Error('no');
		});
	expect(fails).toThrow('no');
	expect(connection()).toBe(here);
});
