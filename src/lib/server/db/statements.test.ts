import Database from 'better-sqlite3';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { withStatements } from './statements';

let sqlite: Database.Database;
beforeEach(() => {
	sqlite = new Database(':memory:');
	sqlite.exec("CREATE TABLE t (id INTEGER PRIMARY KEY, name TEXT); INSERT INTO t VALUES (1, 'a'), (2, 'b')");
});
afterEach(() => sqlite.close());

const ONE = 'SELECT id, name FROM t WHERE id = ?';

describe('withStatements', () => {
	it('hands out the same statement for the same SQL', () => {
		const c = withStatements(sqlite);
		expect(c.prepare(ONE)).toBe(c.prepare(ONE));
		expect(c.prepare(ONE).get(2)).toEqual({ id: 2, name: 'b' });
		expect(c.prepare('SELECT name FROM t')).not.toBe(c.prepare(ONE));
	});

	it('answers with rows again after someone asked for bare values', () => {
		const c = withStatements(sqlite);
		expect(c.prepare(ONE).raw().get(1)).toEqual([1, 'a']);
		expect(c.prepare(ONE).get(1)).toEqual({ id: 1, name: 'a' });
	});

	it('lets go of the one used longest ago', () => {
		const c = withStatements(sqlite, 2);
		const [a, b] = [c.prepare('SELECT 1'), c.prepare('SELECT 2')];
		c.prepare('SELECT 1');
		c.prepare('SELECT 3');
		expect(c.prepare('SELECT 1')).toBe(a);
		expect(c.prepare('SELECT 2')).not.toBe(b);
	});

	it('is the connection in everything else, transactions included', () => {
		const c = withStatements(sqlite);
		const add = c.prepare('INSERT INTO t (name) VALUES (?)');
		expect(() =>
			c.transaction(() => {
				add.run('c');
				expect(c.inTransaction).toBe(true);
				throw new Error('taken back');
			})()
		).toThrow('taken back');
		add.run('d');
		expect(sqlite.prepare('SELECT name FROM t ORDER BY id').pluck().all()).toEqual(['a', 'b', 'd']);
	});

	it('keeps up with a table that changes', () => {
		const c = withStatements(sqlite);
		expect(c.prepare('SELECT * FROM t WHERE id = 1').get()).toEqual({ id: 1, name: 'a' });
		sqlite.exec('ALTER TABLE t ADD COLUMN more TEXT');
		expect(c.prepare('SELECT * FROM t WHERE id = 1').get()).toEqual({ id: 1, name: 'a', more: null });
	});
});
