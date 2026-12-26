// The sync engine: one database in one group. Out: what was recorded is stamped, sealed into a segment
// and put in the store. In: each segment of the other devices is merged in one transaction. It keeps
// nothing in memory between calls, so a crash at any point is made good by the next one.
import { EPOCH, formatHlc, parseHlc, receive, type ClockState } from './hlc';
import { Invalid, merge, type Writer } from './kernel';
import { createRows, type Rows } from './rows';
import { stamp } from './stamper';
import { hasCell, q, type Tables } from './tables';
import { TUNING, type Capture, type Change, type Deriver, type Held, type News, type Segment, type SqlValue, type SyncDb, type SyncLog, type SyncTuning } from './types';

/** Who this database is in its group. */
interface Self {
	device: string;
	group: string;
	clock: ClockState;
	lastSeq: number;
	/** The newest migration when it last took part. */
	schema: number;
}
export interface PullReport {
	applied: number;
	held: Held[];
}

const readSelf = (db: SyncDb) => JSON.parse(db.all<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'self'")[0].value) as Self;
const saveSelf = (db: SyncDb, self: Self) => db.run("INSERT INTO sync_meta (key, value) VALUES ('self', ?) ON CONFLICT DO UPDATE SET value = excluded.value", [JSON.stringify(self)]);

const newDevice = () => crypto.randomUUID().replaceAll('-', '');

/** Gives an installed database its device id and starts recording. What it already holds is where every member starts from. */
export function begin(db: SyncDb, tables: Tables, who: Pick<Self, 'device' | 'group' | 'schema'>) {
	db.transaction(() => {
		for (const { name, spec } of tables.values()) if (spec.clock) db.run(`UPDATE ${q(name)} SET ${q(spec.clock)} = ? WHERE ${q(spec.clock)} IS NULL`, [EPOCH]);
		saveSelf(db, { ...who, clock: { ms: 0, ctr: 0 }, lastSeq: 0 });
		db.run('UPDATE sync_ctl SET capture = 1');
	});
}

/**
 * Has an installed database start from what its group shares, and starts recording. `put` replaces what this one
 * shared until then, so the caller keeps a copy of it first. Resolves to why nothing could be read, if so: then
 * nothing changed.
 */
export async function join(p: Pick<EngineParts, 'db' | 'capture' | 'log' | 'schema' | 'clock' | 'tuning'>, who: { device: string; group: string }, put: (bytes: Uint8Array) => void): Promise<'joined' | 'none' | Held['why']> {
	const got = await p.log.snapshot(p.schema);
	if (typeof got === 'string') return got;
	const seen = parseHlc(got.hlcTo)!;
	if (seen.ms - p.clock() > (p.tuning ?? TUNING).maxFutureMs) return 'future';
	p.db.transaction(() => {
		p.capture.uncaptured(() => put(got.bytes));
		saveSelf(p.db, { ...who, clock: receive({ ms: 0, ctr: 0 }, seen, p.clock()), lastSeq: 0, schema: got.schema });
		p.db.run('UPDATE sync_ctl SET capture = 1');
	});
	return 'joined';
}

export interface EngineParts {
	db: SyncDb;
	capture: Capture;
	tables: Tables;
	log: SyncLog;
	/** The account whose rows sync: put on every row that arrives. */
	accountId: string;
	/** This database's newest migration. */
	schema: number;
	/** The oldest version that can use what this one sends, by its newest migration. */
	minReader: number;
	/** The wall clock, in ms. */
	clock: () => number;
	/** Works out what follows from rows that changed here or came in (a day's status, a group's day). */
	derive?: Deriver;
	/** Ids for rows that have none of their own to share. */
	newId?: () => string;
	/** An id for this device: 32 hex digits. */
	newDevice?: () => string;
	tuning?: SyncTuning;
}

export function createEngine(p: EngineParts) {
	const { db, capture, tables, log, schema } = p;
	const tuning = p.tuning ?? TUNING;
	const makeRows = () => createRows(db, tables, p.accountId, p.newId ?? (() => crypto.randomUUID()));

	/**
	 * A file under this device's id that it didn't write: this database is a copy of another that is still in use,
	 * or an older one that was put back. It goes on under a new id, so the two never number their files alike, and
	 * reads the files of the old one like any other device's: nothing that was sent is lost to it. What it had
	 * stamped by then keeps its clocks, since a copy that sends the same change says the same.
	 */
	async function ownId() {
		const { device } = readSelf(db);
		if ((await log.of(device)).every((f) => isApplied(f.device, f.seq, f.hash8))) return;
		db.transaction(() => saveSelf(db, { ...readSelf(db), device: (p.newDevice ?? newDevice)(), lastSeq: 0 }));
	}

	/** Stamps what was recorded, inside an uncaptured transaction. */
	function stampInto(rows: Rows, self: Self): Change[] {
		const s = stamp({ db, tables, rows, clock: self.clock, device: self.device });
		for (const c of s.changes) db.run('INSERT INTO sync_ready (rec) VALUES (?)', [JSON.stringify(c)]);
		self.clock = s.clock;
		return s.changes;
	}

	/** Stamps what a person did here. Returns it as news for the app to work with. */
	function stampOwn(rows: Rows, self: Self): News[] {
		const own = db
			.all<{ tbl: string; pk: string; before: string | null }>('SELECT tbl, pk, before, min(n) FROM sync_log WHERE worked = 0 GROUP BY tbl, pk ORDER BY min(n)')
			.filter((l) => tables.has(l.tbl));
		if (own.length) capture.said(() => p.derive?.complete?.(own.map((l) => ({ table: l.tbl, key: JSON.parse(l.pk) as SqlValue[] }))));
		const was = new Map(own.map((l) => [l.tbl + l.pk, l.before && { ...rows.defaults(tables.get(l.tbl)!), ...(JSON.parse(l.before) as News['was']) }]));
		const cellsOfAll = (c: Change) => Object.keys(c.cells ?? Object.fromEntries(tables.get(c.table)!.cells));
		return stampInto(rows, self).map((c) => ({ table: c.table, key: c.key, cells: cellsOfAll(c), ident: c.ident ?? {}, was: was.get(c.table + JSON.stringify(c.key)) || null }));
	}

	/**
	 * Has the app work out what follows from this device's own changes and from those that came in. Both, so
	 * that every device works the same rows out from the same data, whoever changed them.
	 */
	function workOut(rows: Rows, own: News[], self: Self) {
		if (!p.derive) return;
		const news = [...rows.touched(), ...own];
		if (!news.length) return;
		const scopes = p.derive.scope(news);
		if (!scopes.length) return;
		const again = makeRows();
		for (const s of scopes) again.restate(s);
		capture.workedOut(() => p.derive!.run(scopes));
		// Nothing in it is news: this puts what people said on record beside it.
		stampInto(makeRows(), self);
	}

	/** The next changes to go out together, up to what one segment holds. */
	function next(): { changes: Change[]; through: number } {
		const { changes: most, plainBytes } = tuning.limits.write;
		const out: Change[] = [];
		let [size, through] = [0, 0];
		for (const r of db.all<{ n: number; rec: string }>('SELECT n, rec FROM sync_ready ORDER BY n LIMIT ?', [most])) {
			size += r.rec.length;
			if (out.length && size > plainBytes) break;
			out.push(JSON.parse(r.rec) as Change);
			through = r.n;
		}
		return { changes: out, through };
	}

	/** Puts sealed segments, oldest first, exactly as they were sealed. */
	async function flush() {
		for (const f of db.all<{ seq: number; name: string; bytes: Uint8Array }>('SELECT seq, name, bytes FROM sync_outbox ORDER BY seq')) {
			await log.put(f.name, f.bytes);
			db.run('DELETE FROM sync_outbox WHERE seq = ?', [f.seq]);
		}
	}

	/** Stamps everything there is to stamp. */
	function settle(self: Self) {
		const rows = makeRows();
		workOut(rows, stampOwn(rows, self), self);
		saveSelf(db, self);
	}

	async function publish(): Promise<number> {
		catchUp();
		await flush();
		await ownId();
		capture.uncaptured(() => settle(readSelf(db)));
		let sent = 0;
		for (let batch = next(); batch.changes.length; batch = next()) {
			const { device, lastSeq } = readSelf(db);
			const seq = lastSeq + 1;
			const sealed = await log.seal({ device, seq }, { schema, minReader: p.minReader }, batch.changes);
			// From here the segment exists: if putting it fails, the same bytes go out next time.
			db.transaction(() => {
				db.run('INSERT INTO sync_outbox (seq, name, bytes) VALUES (?, ?, ?)', [seq, sealed.name, sealed.bytes]);
				db.run('DELETE FROM sync_ready WHERE n <= ?', [batch.through]);
				markApplied(device, seq, sealed.hash8);
				saveSelf(db, { ...readSelf(db), lastSeq: seq });
			});
			await flush();
			sent += batch.changes.length;
		}
		return sent;
	}

	/**
	 * Puts everything this device shares in the store, for a new device to start from. Only once all of it has
	 * been sent: with a change that is lost with this device, the new one would hold what nobody else ever gets.
	 */
	async function putSnapshot(take: () => Uint8Array) {
		for (;;) {
			await publish();
			const at = capture.uncaptured(() => {
				const self = readSelf(db);
				settle(self);
				return next().changes.length ? null : { self, bytes: take() };
			});
			// Someone edited while the last ones went out.
			if (!at) continue;
			const { device, clock, lastSeq } = at.self;
			return log.putSnapshot({ device, seq: lastSeq }, { schema, hlcTo: formatHlc(clock, device), bytes: at.bytes });
		}
	}

	const markApplied = (device: string, seq: number, hash8: string) => db.run('INSERT INTO sync_applied (device, seq, hash8) VALUES (?, ?, ?)', [device, seq, hash8]);
	const isApplied = (device: string, seq: number, hash8: string) => db.all('SELECT 1 FROM sync_applied WHERE device = ? AND seq = ? AND hash8 = ?', [device, seq, hash8]).length > 0;

	/** Merges changes, inside an uncaptured transaction. This device's own edits are stamped first, so they compete with their own times. */
	function take(rows: Rows, self: Self, changes: Change[], by: Writer) {
		// Rows of one batch may arrive in any order. The check comes at the end of the transaction.
		db.run('PRAGMA defer_foreign_keys = ON');
		const own = stampOwn(rows, self);
		for (const c of merge(tables, rows, changes, by)) db.run('INSERT INTO sync_parked (rec) VALUES (?)', [JSON.stringify(c)]);
		workOut(rows, own, self);
	}

	/** Merges one segment, all of it or none. */
	function apply(s: Segment) {
		capture.uncaptured(() => {
			const self = readSelf(db);
			take(makeRows(), self, s.changes, s.schema === schema ? 'same' : s.schema < schema ? 'older' : 'newer');
			markApplied(s.device, s.seq, s.hash8);
			saveSelf(db, { ...self, clock: receive(self.clock, parseHlc(s.hlcTo)!, p.clock()) });
		});
	}

	/** What waits to be sent was stamped before the update, but goes out as from after it: with every cell there is now. */
	function bringReadyForward(rows: Rows) {
		for (const { n, rec } of db.all<{ n: number; rec: string }>('SELECT n, rec FROM sync_ready')) {
			const c = JSON.parse(rec) as Change;
			const t = tables.get(c.table);
			if (!t) db.run('DELETE FROM sync_ready WHERE n = ?', [n]);
			else if (c.cells) {
				const cells = Object.entries({ ...(c.op === 'ins' && rows.unset(t)), ...c.cells }).filter(([cell]) => hasCell(t, cell));
				db.run('UPDATE sync_ready SET rec = ? WHERE n = ?', [JSON.stringify({ ...c, cells: Object.fromEntries(cells) }), n]);
			}
		}
	}

	/** The first time since the app was updated: what newer versions sent until now gets its place. */
	function catchUp() {
		if (readSelf(db).schema === schema) return;
		capture.uncaptured(() => {
			const self = readSelf(db);
			const parked = db.all<{ rec: string }>('SELECT rec FROM sync_parked ORDER BY n').map((r) => JSON.parse(r.rec) as Change);
			db.run('DELETE FROM sync_parked');
			const rows = makeRows();
			rows.updated();
			bringReadyForward(rows);
			take(rows, self, parked, 'parked');
			saveSelf(db, { ...self, schema });
		});
	}

	async function pull(): Promise<PullReport> {
		const report: PullReport = { applied: 0, held: [] };
		catchUp();
		await ownId();
		for await (const s of log.pull(readSelf(db).device, schema, isApplied)) {
			if (s.kind === 'held') {
				report.held.push(s);
				continue;
			}
			const held = (why: Held['why'], cause?: unknown) => report.held.push({ kind: 'held', device: s.device, seq: s.seq, hash8: s.hash8, why, cause });
			// A clock from the future is never taken over: it would drag every device's along.
			if (parseHlc(s.hlcTo)!.ms - p.clock() > tuning.maxFutureMs) held('future');
			else
				try {
					apply(s);
					report.applied++;
				} catch (e) {
					if (!(e instanceof Invalid) && !db.refused(e)) throw e;
					held('damaged', e);
				}
		}
		return report;
	}

	/** One at a time, in the order asked for: a publish and a pull never cross. */
	let last: Promise<unknown> = Promise.resolve();
	const inTurn = <A extends unknown[], T>(fn: (...args: A) => Promise<T>) => (...args: A) => {
		const run = last.then(() => fn(...args));
		last = run.catch(() => {});
		return run;
	};
	return {
		/** Sends what changed here since the last time. Resolves to how many changes went out. */
		publish: inTurn(publish),
		/** Merges what the other devices sent. */
		pull: inTurn(pull),
		/** Puts a snapshot of what this device shares in the store, for `join`. `take` reads it from the database. */
		putSnapshot: inTurn(putSnapshot)
	};
}
export type Engine = ReturnType<typeof createEngine>;
