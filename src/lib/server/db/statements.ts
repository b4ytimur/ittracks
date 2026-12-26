// Prepared statements kept between uses. Drizzle prepares the SQL of every query it runs, and Today asks a few hundred,
// most of them the same words with other values: preparing them took longer than running them.
import type Database from 'better-sqlite3';

/** Far more than the app's own queries; ones with a list of values differ by its length, so there is an end to it. */
const MOST = 1000;

/**
 * The same connection, whose `prepare` hands out the statement it made before for the same SQL. For Drizzle only: it
 * runs a statement and is done with it. Code that keeps one open (iterate) or sets one up its own way uses the connection.
 */
export function withStatements(sqlite: Database.Database, most = MOST): Database.Database {
	const kept = new Map<string, Database.Statement>();
	return Object.create(sqlite, {
		prepare: {
			value(sql: string) {
				let made = kept.get(sql);
				if (made) {
					// The last used goes last, so the first is the one to let go of.
					kept.delete(sql);
					// Drizzle asks some for bare values (`raw`); the next to use it may not.
					if (made.reader) made.raw(false);
				} else {
					made = sqlite.prepare(sql);
					if (kept.size >= most) kept.delete(kept.keys().next().value!);
				}
				kept.set(sql, made);
				return made;
			}
		}
	}) as Database.Database;
}
