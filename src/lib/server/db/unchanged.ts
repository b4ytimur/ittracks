// What was worked out from the database, kept while nothing in it changes. Most pages are opened to look, again and
// again, and each time every habit was settled and every log counted anew to say the same.
import { randomUUID } from 'node:crypto';
import type Database from 'better-sqlite3';
import { connection } from './index';

type Arg = string | number | boolean | null | undefined;

/** What a connection's data stands at: any write moves it on, its own (total_changes) or another connection's (data_version). */
interface Watch {
	own: Database.Statement;
	others: Database.Statement;
}
const watches = new WeakMap<Database.Database, Watch>();
/** Writes that were taken back, by connection: SQLite goes on counting them, though the data stands as before. */
const undone = new WeakMap<Database.Database, number>();
function watch(sqlite: Database.Database): Watch {
	let w = watches.get(sqlite);
	if (!w) watches.set(sqlite, (w = { own: sqlite.prepare('SELECT total_changes()').pluck(), others: sqlite.prepare('PRAGMA data_version').pluck() }));
	return w;
}
function standing(sqlite: Database.Database): string {
	const w = watch(sqlite);
	return `${(w.own.get() as number) - (undone.get(sqlite) ?? 0)}.${w.others.get()}`;
}

/** What the data stands at now: the same word while nothing in it changes, for as long as this server runs. */
const RUN = randomUUID().slice(0, 8);
export const dataStands = (): string => `${RUN}.${standing(connection().sqlite)}`;

/**
 * Runs `run` and takes back all it wrote, also when it throws. What is kept (whileUnchanged) stays, as nothing changed.
 * Not inside another transaction: only the outermost knows what was taken back in the end.
 */
export function takenBack<T>(run: () => T): T {
	const { sqlite } = connection();
	if (sqlite.inTransaction) throw new Error('takenBack runs on its own, not inside a transaction.');
	const own = watch(sqlite).own;
	const before = own.get() as number;
	sqlite.exec('BEGIN');
	try {
		return run();
	} finally {
		sqlite.exec('ROLLBACK');
		undone.set(sqlite, (undone.get(sqlite) ?? 0) + (own.get() as number) - before);
	}
}

/** T, if it is data all the way down. A function anywhere in it makes that part `never`, and so a type error at the caller. */
type Data<T> = T extends (...args: never[]) => unknown
	? never
	: T extends Date
		? T
		: T extends ReadonlyMap<infer K, infer V>
			? ReadonlyMap<Data<K>, Data<V>>
			: T extends ReadonlySet<infer V>
				? ReadonlySet<Data<V>>
				: T extends object
					? { [K in keyof T]: Data<T[K]> }
					: T;

/**
 * Keeps what `run` answers for the same arguments until the database changes. For functions that only follow from the
 * database and their arguments: what depends on the clock takes the day or the time as one. One that writes as it goes
 * (settling the days gone by) is kept once a run of it had nothing left to write.
 *
 * Each caller gets its own copy, to change as it likes, so the answer must be data, without functions. Inside a
 * transaction nothing is kept or handed out, since what is read there may be taken back.
 *
 * `most`: how many answers are kept; one more, and the oldest goes. Fewer for a function whose answers are big.
 */
export function whileUnchanged<A extends Arg[], T>(run: (...args: A) => T & Data<T>, most = 40): (...args: A) => T {
	const by = new WeakMap<Database.Database, { at: string; kept: Map<string, T> }>();
	return (...args) => {
		const { sqlite } = connection();
		if (sqlite.inTransaction) return run(...args);
		const at = standing(sqlite);
		let mine = by.get(sqlite);
		if (mine?.at !== at) by.set(sqlite, (mine = { at, kept: new Map() }));
		const key = JSON.stringify(args.map((a) => a ?? null));
		if (mine.kept.has(key)) return structuredClone(mine.kept.get(key) as T);
		const out = run(...args);
		if (standing(sqlite) !== at) return out;
		if (mine.kept.size >= most) mine.kept.delete(mine.kept.keys().next().value!);
		mine.kept.set(key, structuredClone(out));
		return out;
	};
}
