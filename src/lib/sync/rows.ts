// The state of every row that syncs, and putting it where the app sees it.
//
// A row is a set of registers: each cell's value and clock, and two clocks for the row itself, when it
// was last put in (`_ins`) and last deleted (`_del`). Merging is taking the later of each, so the order
// changes arrive in never matters. Whether the row is in the app's table follows from its registers and
// its parents alone (`wanted`), and `settle` makes it so. What can't be in the app's table waits in
// sync_shadow, and comes back when what kept it out is gone.
import { canon } from './canon';
import { EPOCH, later } from './hlc';
import { colIn, pkOf, q, refOf, toCells, type ParentLink, type Table, type Tables } from './tables';
import type { Cells, Hlc, SqlValue, SyncDb } from './types';

export const INS = '_ins';
export const DEL = '_del';
/** Shadow cells that aren't registers: a column of the key or ident, kept so the row can be found and made. */
const COLUMN = '>';

export interface Row {
	t: Table;
	key: SqlValue[];
	pk: string;
	ref: string;
	/** In the app's table now. */
	live: boolean;
	clocks: Map<string, Hlc>;
	shadow: Map<string, unknown>;
	/** Values that won and aren't placed yet. */
	next: Map<string, unknown>;
}

export interface Physical {
	row: Record<string, SqlValue>;
	folded: Record<string, SqlValue>[];
}

export type Rows = ReturnType<typeof createRows>;

/** One batch's view of the rows it touches. Made anew for each transaction. */
export function createRows(db: SyncDb, tables: Tables, accountId: string, newId: () => string) {
	const seen = new Map<string, Row>();
	/** Rows being taken out, whose children go first. */
	const leaving = new Set<string>();
	/** Rows with news, not settled yet. */
	const pending = new Set<Row>();
	/** Rows being settled: links can go round in a circle. */
	const busy = new Set<Row>();
	/** Rows whose place in the app's tables changed. */
	const touched = new Set<Row>();

	const table = (name: string) => tables.get(name)!;
	const where = (t: Table) => [...t.spec.key.map((c) => `${q(c)} = ?`), ...(t.spec.account ? ['account_id = ?'] : [])].join(' AND ') || '1';
	const args = (r: { t: Table; key: SqlValue[] }) => [...r.key, ...(r.t.spec.account ? [accountId] : [])];

	function get(t: Table, key: SqlValue[]): Row {
		const ref = refOf(t.name, key);
		const had = seen.get(ref);
		if (had) return had;
		const pk = pkOf(key);
		const row: Row = {
			t,
			key,
			pk,
			ref,
			live: db.all(`SELECT 1 FROM ${q(t.name)} WHERE ${where(t)}`, args({ t, key })).length > 0,
			clocks: new Map(db.all<{ cell: string; hlc: Hlc }>('SELECT cell, hlc FROM sync_clock WHERE tbl = ? AND pk = ?', [t.name, pk]).map((c) => [c.cell, c.hlc])),
			shadow: new Map(db.all<{ cell: string; value: string }>('SELECT cell, value FROM sync_shadow WHERE tbl = ? AND pk = ?', [t.name, pk]).map((c) => [c.cell, JSON.parse(c.value)])),
			next: new Map()
		};
		seen.set(ref, row);
		return row;
	}

	/** The row as the app's tables hold it. */
	function physical(r: Row): Physical | null {
		const row = db.all(`SELECT ${r.t.cols.map(q).join(', ') || '1'} FROM ${q(r.t.name)} WHERE ${where(r.t)}`, args(r))[0];
		const f = r.t.folded;
		return row ? { row, folded: f ? db.all(`SELECT ${[f.id, ...f.cols].map(q).join(', ')} FROM ${q(f.name)} WHERE ${q(f.via)} = ?`, r.key) : [] } : null;
	}

	/** Every register's value. What waits in the shadow is the value; the app's table has a stand-in for it. */
	function values(r: Row): Cells {
		const p = r.live ? physical(r) : null;
		const out: Cells = p ? toCells(r.t, p.row, p.folded) : {};
		for (const cell of r.t.cells.keys()) {
			if (r.shadow.has(cell)) out[cell] = r.shadow.get(cell);
			if (r.next.has(cell)) out[cell] = r.next.get(cell);
		}
		return out;
	}

	/** When a cell was last set. An `ins` sets every cell, so it stands for the ones without a clock. */
	const clockOf = (r: Row, cell: string): Hlc => later(r.clocks.get(cell), r.clocks.get(INS)) ?? EPOCH;

	function setClock(r: Row, cell: string, hlc: Hlc) {
		r.clocks.set(cell, hlc);
		db.run('INSERT INTO sync_clock (tbl, pk, cell, hlc) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET hlc = excluded.hlc', [r.t.name, r.pk, cell, hlc]);
	}
	/** An `ins` at `hlc`: clocks of cells it is later than are no longer needed. */
	function setInserted(r: Row, hlc: Hlc) {
		setClock(r, INS, hlc);
		for (const [cell, h] of r.clocks) if (cell !== INS && cell !== DEL && h <= hlc) r.clocks.delete(cell);
		db.run('DELETE FROM sync_clock WHERE tbl = ? AND pk = ? AND cell NOT IN (?, ?) AND hlc <= ?', [r.t.name, r.pk, INS, DEL, hlc]);
	}

	function setShadow(r: Row, cell: string, value: unknown, ref: string | null = null) {
		r.shadow.set(cell, value);
		db.run('INSERT INTO sync_shadow (tbl, pk, cell, value, ref) VALUES (?, ?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value, ref = excluded.ref', [r.t.name, r.pk, cell, canon(value ?? null), ref]);
	}
	function dropShadow(r: Row, cell?: string) {
		if (cell === undefined ? !r.shadow.size : !r.shadow.has(cell)) return;
		cell === undefined ? r.shadow.clear() : r.shadow.delete(cell);
		db.run(`DELETE FROM sync_shadow WHERE tbl = ? AND pk = ?${cell === undefined ? '' : ' AND cell = ?'}`, [r.t.name, r.pk, ...(cell === undefined ? [] : [cell])]);
	}

	// ---------- Whether a row belongs in the app's table ----------

	/** Put in and not deleted since, or, for a row each device works out, holding something a person did. */
	function own(r: Row, now: Cells): boolean {
		if (r.t.spec.existence === 'derived') return r.live || [...r.t.facts].some((c) => (now[c] ?? null) !== null);
		const ins = r.clocks.get(INS) ?? (r.live ? EPOCH : undefined);
		if (ins === undefined) return false;
		const del = r.clocks.get(DEL);
		if (del === undefined) return true;
		const last = r.t.spec.existence === 'last-wins' ? [...r.clocks].reduce((m, [cell, h]) => (cell !== DEL && h > m ? h : m), ins) : ins;
		return last > del;
	}

	/** The id a link holds: from the row's key, its ident or a cell. */
	function linked(r: Row, link: ParentLink, now: Cells): SqlValue {
		if (link.cell) return colIn(link.cell, link.col, now[link.cell]);
		const at = r.t.spec.key.indexOf(link.col);
		return at >= 0 ? r.key[at] : column(r, link.col);
	}
	function column(r: Row, col: string): SqlValue {
		const kept = r.next.get(COLUMN + col) ?? r.shadow.get(COLUMN + col);
		return (kept as SqlValue) ?? (r.live ? (physical(r)?.row[col] ?? null) : null);
	}
	const identsOf = (r: Row) => Object.fromEntries((r.t.spec.ident ?? []).map((c) => [c, column(r, c)]));
	const here = (r: Row) => r.live && !leaving.has(r.ref);

	/** Whether the rows this one can't be without are here. One that comes or goes later settles this row again. */
	const parentsHere = (r: Row, now: Cells) =>
		r.t.parents
			.filter((l) => l.onDelete === 'cascade')
			.every((l) => {
				const id = linked(r, l, now);
				return id === null || here(get(table(l.table), [id]));
			});

	// ---------- Putting it there ----------

	/** The cells as columns, with links to rows that aren't here left empty; those wait in the shadow. */
	function place(r: Row, cells: Cells): Record<string, SqlValue> {
		const out: Record<string, SqlValue> = {};
		for (const [cell, value] of Object.entries(cells)) {
			if (cell === r.t.folded?.cell) continue;
			for (const col of r.t.cells.get(cell)!) out[col] = colIn(cell, col, value);
			const link = r.t.parents.find((l) => l.cell === cell && l.onDelete === 'set null');
			const id = link ? out[link.col] : null;
			// A row may point at itself or at one that points back: the link is fine once both are here.
			if (link && id !== null && !here(get(table(link.table), [id]))) {
				out[link.col] = null;
				setShadow(r, cell, value, refOf(link.table, [id]));
			} else dropShadow(r, cell);
		}
		return out;
	}

	function writeFolded(r: Row, value: unknown) {
		const f = r.t.folded!;
		db.run(`DELETE FROM ${q(f.name)} WHERE ${q(f.via)} = ?`, r.key);
		for (const x of (value as Record<string, SqlValue>[] | null) ?? []) {
			const row = { [f.id]: newId(), [f.via]: r.key[0], ...x };
			db.run(`INSERT INTO ${q(f.name)} (${Object.keys(row).map(q).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
		}
		dropShadow(r, f.cell);
	}

	/** Changes a row the app's table has. */
	function write(r: Row, cells: Cells) {
		if (!Object.keys(cells).length) return;
		const cols = place(r, cells);
		const names = Object.keys(cols);
		if (names.length) db.run(`UPDATE ${q(r.t.name)} SET ${names.map((c) => `${q(c)} = ?`).join(', ')} WHERE ${where(r.t)}`, [...Object.values(cols), ...args(r)]);
		const f = r.t.folded?.cell;
		if (f && f in cells) writeFolded(r, cells[f]);
		touched.add(r);
	}

	/** Puts a row into the app's table, then whatever waited for it. */
	function enter(r: Row, now: Cells) {
		const cols: Record<string, SqlValue> = { ...(r.t.spec.derived ?? {}) };
		if (r.t.spec.account) cols.account_id = accountId;
		for (const c of r.t.spec.ident ?? []) cols[c] = column(r, c);
		r.t.spec.key.forEach((c, i) => (cols[c] = r.key[i]));
		dropShadow(r);
		Object.assign(cols, place(r, now));
		// A cell an older device didn't know is left to the database's default.
		const names = Object.keys(cols);
		db.run(`INSERT INTO ${q(r.t.name)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(cols));
		r.live = true;
		const f = r.t.folded?.cell;
		if (f && now[f]) writeFolded(r, now[f]);
		touched.add(r);
		arrived(r);
	}

	/** Takes a row out of the app's table, its children first, and keeps what it held. */
	function leave(r: Row, now: Cells) {
		leaving.add(r.ref);
		for (const { table: t, link } of r.t.children) {
			const of = db.all(`SELECT ${t.spec.key.map(q).join(', ')} FROM ${q(t.name)} WHERE ${q(link.col)} = ?`, [r.key[0]]);
			for (const x of of) {
				const child = get(t, t.spec.key.map((c) => x[c]));
				link.onDelete === 'cascade' ? settle(child) : write(child, { [link.cell!]: values(child)[link.cell!] });
			}
		}
		const idents = identsOf(r);
		db.run(`DELETE FROM ${q(r.t.name)} WHERE ${where(r.t)}`, args(r));
		leaving.delete(r.ref);
		keep(r, now, idents, true);
		touched.add(r);
	}

	/** Keeps the registers of a row the app's table no longer has (`was`) or never had in the shadow. */
	function keep(r: Row, now: Cells, idents: Record<string, SqlValue>, was: boolean) {
		// It was there from before this device synced: said out loud now that the row itself can't say it.
		if (was && r.t.spec.existence !== 'derived' && !r.clocks.has(INS)) setClock(r, INS, EPOCH);
		r.live = false;
		// A row that was only worked out, and that nobody has a clock for, is worked out again when it is needed.
		const derived = r.t.spec.existence === 'derived';
		if (derived && !r.clocks.size && ![...r.t.facts].some((c) => (now[c] ?? null) !== null)) return dropShadow(r);
		for (const cell of r.t.cells.keys()) {
			if (cell in now && !(derived && now[cell] === null)) setShadow(r, cell, now[cell]);
			else dropShadow(r, cell);
		}
		for (const [c, v] of Object.entries(idents)) setShadow(r, COLUMN + c, v);
		// Found again by the parents it needs.
		for (const l of r.t.parents.filter((l) => l.onDelete === 'cascade')) {
			const id = linked(r, l, now);
			if (id !== null) setShadow(r, COLUMN + l.col, id, refOf(l.table, [id]));
		}
	}

	/** A row came into the app's table: rows and links that waited for it follow. */
	function arrived(r: Row) {
		for (const w of db.all<{ tbl: string; pk: string; cell: string }>('SELECT tbl, pk, cell FROM sync_shadow WHERE ref = ? ORDER BY tbl, pk, cell', [r.ref])) {
			const row = get(table(w.tbl), JSON.parse(w.pk) as SqlValue[]);
			if (row.live && row.shadow.has(w.cell)) write(row, { [w.cell]: row.shadow.get(w.cell) });
			else if (!row.live) settle(row);
		}
	}

	/** Puts a row where its registers say it belongs. */
	function settle(r: Row) {
		pending.delete(r);
		if (busy.has(r)) return;
		busy.add(r);
		const now = values(r);
		const want = own(r, now) && parentsHere(r, now);
		if (want && !r.live) enter(r, now);
		else if (want) write(r, Object.fromEntries([...r.next].filter(([c]) => !c.startsWith(COLUMN))));
		else if (r.live) leave(r, now);
		else if (r.next.size || r.clocks.has(INS)) keep(r, now, identsOf(r), false);
		r.next.clear();
		busy.delete(r);
	}

	return {
		get,
		physical,
		values,
		clockOf,
		setClock,
		setInserted,
		setShadow,
		dropShadow,
		keep,
		arrived,
		/** A row has news: settleAll will see to it. */
		news: (r: Row) => void pending.add(r),
		/** Settles every row with news. */
		settleAll() {
			for (const r of pending) settle(r);
		},
		touched: () => [...touched].map((r) => ({ table: r.t.name, key: r.key })),
		/** Gives a row the ident its change came with. */
		identify(r: Row, ident: Record<string, SqlValue>) {
			if (!r.live) for (const [c, v] of Object.entries(ident)) r.next.set(COLUMN + c, v);
		}
	};
}
