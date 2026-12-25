// better-sqlite3 as the sync engine's database. Statements are kept, since a merge runs the same few
// thousands of times.
import Database from 'better-sqlite3';
import type { SqlParam, SyncDb } from '#lib/sync/types.ts';

export function syncDb(sqlite: Database.Database): SyncDb {
	const kept = new Map<string, Database.Statement>();
	const prepare = (sql: string) => {
		const had = kept.get(sql);
		if (had) return had;
		const made = sqlite.prepare(sql);
		kept.set(sql, made);
		return made;
	};
	return {
		run: (sql, params: SqlParam[] = []) => {
			const s = prepare(sql);
			// A pragma can answer with a row, which `run` refuses.
			return s.reader ? (s.all(...params), { changes: 0 }) : { changes: s.run(...params).changes };
		},
		all: <T>(sql: string, params: SqlParam[] = []) => prepare(sql).all(...params) as T[],
		// The write lock is taken at the start, so a merge never fails halfway for another connection.
		transaction: (fn) => sqlite.transaction(fn).immediate(),
		refused: (e) => e instanceof Database.SqliteError && e.code.startsWith('SQLITE_CONSTRAINT')
	};
}
