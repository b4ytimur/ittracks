import Database from 'better-sqlite3';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { connection, openDb, setConnection, type Conn } from './index';
import { whileUnchanged } from './unchanged';

let dir: string;
let before: Conn;
beforeEach(() => {
	before = connection();
	dir = mkdtempSync(join(tmpdir(), 'unchanged-'));
	setConnection(openDb(join(dir, 'a.db')));
	connection().sqlite.exec('CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (1)');
});
afterEach(() => {
	connection().close();
	setConnection(before);
	rmSync(dir, { recursive: true });
});

const sum = () => connection().sqlite.prepare('SELECT sum(n) FROM t').pluck().get() as number;
const add = (n: number) => connection().sqlite.prepare('INSERT INTO t VALUES (?)').run(n);

/** The same function, and how often it really ran. */
function counted<A extends unknown[], T>(run: (...args: A) => T) {
	let times = 0;
	return { run: (...args: A) => (times++, run(...args)), times: () => times };
}

describe('whileUnchanged', () => {
	it('works it out once, until something is written', () => {
		const f = counted(() => ({ sum: sum() }));
		const kept = whileUnchanged(f.run);
		expect([kept(), kept()]).toEqual([{ sum: 1 }, { sum: 1 }]);
		expect(f.times()).toBe(1);
		add(2);
		expect([kept(), kept()]).toEqual([{ sum: 3 }, { sum: 3 }]);
		expect(f.times()).toBe(2);
	});

	it('sees what another connection wrote', () => {
		const f = counted(sum);
		const kept = whileUnchanged(f.run);
		expect(kept()).toBe(1);
		const other = new Database(join(dir, 'a.db'));
		other.exec('INSERT INTO t VALUES (10)');
		other.close();
		expect(kept()).toBe(11);
	});

	it('keeps an answer for each set of arguments, up to a number of them', () => {
		const f = counted((a: string, b?: number) => `${a}${b ?? '-'}`);
		const kept = whileUnchanged(f.run, 2);
		expect([kept('x', 1), kept('x'), kept('x', 1), kept('x')]).toEqual(['x1', 'x-', 'x1', 'x-']);
		expect(f.times()).toBe(2);
		kept('y');
		expect(kept('x', 1)).toBe('x1');
		expect(f.times()).toBe(4);
	});

	it('gives every caller a copy of its own', () => {
		const f = counted(() => ({ list: [1, 2], by: new Map([['a', 1]]) }));
		const kept = whileUnchanged(f.run);
		for (let i = 0; i < 3; i++) {
			const mine = kept();
			expect(mine).toEqual({ list: [1, 2], by: new Map([['a', 1]]) });
			mine.list.push(3);
			mine.by.clear();
		}
		expect(f.times()).toBe(1);
	});

	it('runs again after a run that wrote', () => {
		const f = counted(() => (sum() < 3 ? add(1) : null, sum()));
		const kept = whileUnchanged(f.run);
		expect([kept(), kept(), kept(), kept()]).toEqual([2, 3, 3, 3]);
		expect(f.times()).toBe(3);
	});

	it('keeps nothing of a transaction, which may be taken back', () => {
		const f = counted(sum);
		const kept = whileUnchanged(f.run);
		expect(kept()).toBe(1);
		expect(() =>
			connection().sqlite.transaction(() => {
				add(5);
				expect(kept()).toBe(6);
				throw new Error('taken back');
			})()
		).toThrow('taken back');
		expect(kept()).toBe(1);
	});

	it('keeps each database apart', () => {
		const f = counted(sum);
		const kept = whileUnchanged(f.run);
		expect(kept()).toBe(1);
		const first = connection();
		const second = openDb(':memory:');
		second.sqlite.exec('CREATE TABLE t (n INTEGER); INSERT INTO t VALUES (7)');
		setConnection(second);
		expect(kept()).toBe(7);
		second.close();
		setConnection(first);
		expect(kept()).toBe(1);
	});
});
