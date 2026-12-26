// What the parts of the sync engine say to each other. The engine is one box: changes captured from
// the database go out through a log of files, files from other devices come in and are merged. What
// varies is passed in: the database (SyncDb), where files are kept (BlobStore), how they are sealed
// (Codec), the clock and the table data (SyncManifest). Nothing here knows Node, Drizzle or a page.
import type { FileName } from './names';

export type SqlValue = string | number | null;
/** What a statement takes: a value, or the bytes of a file. */
export type SqlParam = SqlValue | Uint8Array;

/** The database, as the engine needs it: synchronous, and never awaited inside a transaction. */
export interface SyncDb {
	run(sql: string, params?: SqlParam[]): { changes: number };
	all<T = Record<string, SqlValue>>(sql: string, params?: SqlParam[]): T[];
	/** Nests: an inner one that throws undoes only itself. */
	transaction<T>(fn: () => T): T;
	/** Whether an error is the database refusing a value (a constraint), and not something wrong with the database. */
	refused(e: unknown): boolean;
}

/** A hybrid logical clock reading: `<ms, 12 hex><counter, 4 hex>-<device, 32 hex>`. Text order is clock order. */
export type Hlc = string;

/** Values by cell name. A cell is what competes as one: a column, a group of columns (`$schedule`) or a folded table (`$entries`). */
export type Cells = Record<string, unknown>;

/** One change to one row, as it travels. */
export interface Change {
	hlc: Hlc;
	table: string;
	/**
	 * ins: a new row, with every cell. upd: the cells that changed. del: the row was deleted. back: a deleted
	 * row was put back; it comes as it is now, with what other devices changed on it since.
	 */
	op: 'ins' | 'upd' | 'del' | 'back';
	/** The row's key, without the account. */
	key: SqlValue[];
	cells?: Cells;
	/** On a del: the row's time in the trash was up. It stays gone unless someone takes it out of the trash. */
	final?: true;
	/** For rows a device works out itself: what a device without the row needs to make it. */
	ident?: Record<string, SqlValue>;
}

/** A row of the app's, by its table and its key there. */
export interface RowName {
	table: string;
	key: SqlValue[];
}

/** Turns the app's own writes into rows of `sync_log`, by triggers in the database. */
export interface Capture {
	/** Makes the engine's tables and the triggers, replacing any triggers there were. Nothing is recorded until sync begins. */
	install(): void;
	/** Takes the triggers away, for an update of the database's tables. Nothing is recorded until `install`. */
	remove(): void;
	/** Takes away everything the engine keeps in the database. */
	uninstall(): void;
	/** Runs writes that are not the user's (merges, migrations) without recording them, in one transaction. */
	uncaptured<T>(fn: () => T): T;
	/** Runs writes the app works out from the rest (a day judged missed), in one transaction. They are never sent, and what a person said stays on record beside them. */
	workedOut<T>(fn: () => T): T;
	/** Runs writes as the user's, in one transaction. */
	said<T>(fn: () => T): T;
	/**
	 * Runs writes that every device makes alike from the rows of `from`, once something is due (a to-do that repeats
	 * comes back), in one transaction. They are sent, but count as made right after what those rows held: whatever a
	 * person did since stands, also where this device hasn't heard of it.
	 */
	carried<T>(from: RowName[], fn: () => T): T;
	/** Runs writes that take everything out and put other data in, in one transaction. What isn't there after it is said to be gone, also what waited for a row that is back. */
	replaced<T>(fn: () => T): T;
}

/** A row that changed, for the app to work out what follows from it. */
export interface News {
	table: string;
	key: SqlValue[];
	/** Its cells that changed. */
	cells: string[];
	/** Of a row each device works out itself: which one it is, also when it isn't there. */
	ident: Record<string, SqlValue>;
	/** The columns its table held before; null where it had no such row. */
	was: Record<string, SqlValue> | null;
}

/** Rows of `table` that belong to one row of another: `col` points at `id`. */
export interface Scope {
	table: string;
	col: string;
	id: string;
	/** Which of them, by their ident. */
	only(ident: Record<string, SqlValue>): boolean;
}

/** What the app works out itself. Run inside the engine's transactions; the same data has to give the same result on every device. */
export interface Deriver<S extends Scope = Scope> {
	/** Rows that a person changed here, before they are sent: fills in what has to go with them. Its writes count as the person's. */
	complete?(rows: Pick<News, 'table' | 'key'>[]): void;
	/** What to work out again after this news, or all there is. The rows in it are put back to what people said. */
	scope(news: News[] | 'all'): S[];
	/** Works it out. */
	run(scopes: S[]): void;
}

/** Where files are kept. Every name has one writer, the device in it, and a written file never changes. Throws when it can't be reached at all, or says no. */
export interface BlobStore {
	list(prefix: string): Promise<string[]>;
	/** 'unavailable' when the file isn't there or can't be read yet. */
	get(name: string): Promise<Uint8Array | 'unavailable'>;
	/** A reader sees the whole file or none of it. The same file put again changes nothing. */
	put(name: string, bytes: Uint8Array): Promise<void>;
	remove(name: string): Promise<void>;
	/** Where an app keeps the files that reads them too: its newest migration, once it has said. */
	reads?(): number | null;
}

/** How a file's body is sealed. `header` is the file's plain first line, which the seal covers. */
export interface Codec {
	readonly name: 'none' | 'aead';
	seal(header: Uint8Array, inner: Uint8Array): Promise<Uint8Array>;
	/** Throws when the body isn't what was sealed, or opens to more than `maxBytes`. */
	open(header: Uint8Array, body: Uint8Array, maxBytes: number): Promise<Uint8Array>;
}

/** Which segment: what its name says. */
export interface Which {
	device: string;
	seq: number;
	hash8: string;
}

/** A segment: the changes one device published together. */
export interface Segment extends Which {
	kind: 'segment';
	/** The writer's newest migration. */
	schema: number;
	hlcTo: Hlc;
	changes: Change[];
}

/** A file that can't be applied yet, and why. It is tried again at every pull. */
export interface Held extends Which {
	kind: 'held';
	/** unavailable: not here yet. damaged: not what was written, or not what the database takes. newer: from a newer ittracks. future: stamped ahead of this clock. */
	why: 'unavailable' | 'damaged' | 'newer' | 'future';
	/** What the database said, when it wouldn't take it. */
	cause?: unknown;
}

/** Everything a device shared at one time, as bytes only the database side can read. */
export interface Snapshot {
	/** The writer's newest migration. */
	schema: number;
	/** The writer's clock then: no change in it is later. */
	hlcTo: Hlc;
	bytes: Uint8Array;
	/** The segments it is made of. */
	files: Which[];
}

/** A version of the app, by its newest migration, and the oldest one that can use what it sends. */
export interface Version {
	schema: number;
	minReader: number;
}

/** The files of a group, over any store. Knows names and formats, never the database. */
export interface SyncLog {
	/** Makes a segment's name and bytes. Sealed once per seq: sealing again would give other bytes. */
	seal(by: { device: string; seq: number }, version: Version, changes: Change[]): Promise<{ name: string; hash8: string; bytes: Uint8Array }>;
	put(name: string, bytes: Uint8Array): Promise<void>;
	/** Whether bytes are the file of this group that the name says, whole. Not whether this version can read it. */
	check(name: FileName, bytes: Uint8Array): Promise<boolean>;
	/** The segments there are, under one device's id or all of them, whether they can be read or not. */
	of(device?: string): Promise<Which[]>;
	/** Every segment of devices other than `self` that `applied` doesn't know, by device and seq. A held one never holds up another. `schema`: the reader's. */
	pull(self: string, schema: number, applied: (device: string, seq: number, hash8: string) => boolean): AsyncIterable<Segment | Held>;
	/** Puts a snapshot in parts, and last the file that names them, so whoever sees that one can wait for the rest. */
	putSnapshot(by: { device: string; seq: number }, snapshot: Snapshot): Promise<void>;
	/**
	 * The latest snapshot that is enough to start from, or why there is none: what it doesn't have of what any snapshot
	 * has must still be there as a segment. `name`: of the file that names its parts.
	 */
	snapshot(schema: number): Promise<(Snapshot & { name: string }) | Held['why'] | 'none'>;
	/** Which segments each snapshot is made of, for those that can be read. `but`: the ones to pass over, by name. */
	snapshots(but: ReadonlySet<string>): Promise<{ name: string; files: Which[] }[]>;
	/** Removes segments, whoever wrote them. */
	remove(files: Which[]): Promise<void>;
	/** Removes every snapshot but this one. */
	removeSnapshots(but: string): Promise<void>;
}

export interface SyncTuning {
	/** A file stamped further ahead of this device's clock than this waits until it isn't. */
	maxFutureMs: number;
	limits: {
		/** What a writer puts in one segment, and in one part of a snapshot. Below what a reader takes. */
		write: { changes: number; plainBytes: number; partBytes: number };
		read: { changes: number; plainBytes: number; storedBytes: number };
	};
	/** For who keeps the store. `after`: how many segments that are in no snapshot make up a new one. `graceMs`: how long the others have to fetch a segment before it goes. */
	tidy: { after: number; graceMs: number };
}
const MiB = 2 ** 20;
export const TUNING: SyncTuning = {
	maxFutureMs: 5 * 60_000,
	limits: {
		write: { changes: 5_000, plainBytes: 4 * MiB, partBytes: 12 * MiB },
		read: { changes: 10_000, plainBytes: 64 * MiB, storedBytes: 16 * MiB }
	},
	tidy: { after: 500, graceMs: 30 * 24 * 3_600_000 }
};
