// The state of every row that syncs, and putting it where the app sees it.
//
// A row is a set of registers: each cell's value and clock, and clocks for the row itself: when it was
// put in (`_ins`), last deleted (`_del`), last put back (`_back`) and last let go after its time in the
// trash (`_final`). Merging is taking the later of each, so the order changes arrive in never matters.
// Whether the row is in the app's table follows from its registers and its parents alone (`own`,
// `parentsHere`), and `settle` makes it so. What can't be in the app's table waits in sync_shadow, and
// comes back when what kept it out is gone.
import { canon, same } from './canon';
import { EPOCH, later, parseHlc } from './hlc';
import { cut, join, type Doc } from './doc';
import { cellsOf, colIn, hasCell, inOneOrder, isFact, pkOf, q, rawOf, refOf, said, toCells, type ParentLink, type Table, type Tables } from './tables';
import type { Cells, Hlc, News, Scope, SqlValue, SyncDb } from './types';

export const INS = '_ins';
export const DEL = '_del';
export const BACK = '_back';
export const FINAL = '_final';
const ROW_CLOCKS = [INS, DEL, BACK, FINAL];
/** Shadow cells that aren't registers: a column of the key or ident, kept so the row can be found and made. */
const COLUMN = '>';
/** And what the app's table held when the row left it, where that isn't the register's value any more. */
const LEFT = '=';

type Part = Record<string, SqlValue>;

export interface Row {
	t: Table;
	key: SqlValue[];
	pk: string;
	ref: string;
	/** In the app's table now. */
	live: boolean;
	clocks: Map<string, Hlc>;
	/** Of a row in the app's table: links to rows that aren't here, and the folded rows that can't be. Of any other: every register. */
	shadow: Map<string, unknown>;
	/** Values that won and aren't placed yet. */
	next: Map<string, unknown>;
}

export interface Physical {
	row: Part;
	folded: Part[];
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
	/** Rows whose place in the app's tables changed: which of their cells, and what the table held before. */
	const touched = new Map<Row, { cells: Set<string>; was: Part | null }>();
	/** `was`: as the table holds it now, just before a change to it. */
	const touch = (r: Row, cells: Iterable<string>, was = r.live ? (physical(r)?.row ?? null) : null) => touched.set(r, { was, ...touched.get(r), cells: new Set([...(touched.get(r)?.cells ?? []), ...cells]) });

	const table = (name: string) => tables.get(name)!;
	const where = (t: Table) => [...t.spec.key.map((c) => `${q(c)} = ?`), ...(t.spec.account ? ['account_id = ?'] : [])].join(' AND ') || '1';
	const args = (r: { t: Table; key: SqlValue[] }) => [...r.key, ...(r.t.spec.account ? [accountId] : [])];

	function get(t: Table, key: SqlValue[]): Row {
		const ref = refOf(t.name, key);
		const had = seen.get(ref);
		if (had) return had;
		const pk = pkOf(key);
		const at = t.spec.clock;
		const there = db.all<{ ins: Hlc | null }>(`SELECT ${at ? q(at) : 'NULL'} AS ins FROM ${q(t.name)} WHERE ${where(t)}`, args({ t, key }))[0];
		const row: Row = {
			t,
			key,
			pk,
			ref,
			live: !!there,
			clocks: new Map([...(there?.ins ? [[INS, there.ins] as const] : []), ...db.all<{ cell: string; hlc: Hlc }>('SELECT cell, hlc FROM sync_clock WHERE tbl = ? AND pk = ?', [t.name, pk]).map((c) => [c.cell, c.hlc] as const)]),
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
	function inApp(r: Row): Cells {
		const p = r.live ? physical(r) : null;
		return p ? toCells(r.t, p.row, p.folded) : {};
	}

	/** The cells of a row, by name, among them those that wait. */
	const cellsFor = (r: Row, ...from: (Cells | null)[]) => cellsOf(r.t, ...from, Object.fromEntries([...r.shadow, ...r.next].filter(([c]) => hasCell(r.t, c))));

	/** Every register's value: what the app's table has, with what waits. */
	function values(r: Row): Cells {
		const out = inApp(r);
		for (const cell of cellsFor(r, out)) {
			if (r.shadow.has(cell)) out[cell] = whole(r, cell, out[cell], r.shadow.get(cell));
			if (r.next.has(cell)) out[cell] = r.next.get(cell);
		}
		return out;
	}
	/** A register of a row in the app's table, from what is there and what waits. */
	const whole = (r: Row, cell: string, there: unknown, waits: unknown) =>
		r.live && cell === r.t.folded?.cell ? inOneOrder(r.t.folded, [...((there as Part[] | null) ?? []), ...((waits as Part[] | null) ?? [])]) : waits;

	const starts = new Map<Table, Part>();
	/** What the columns of a row hold when it is put in without them, and what an update that adds them gives the rows there are. */
	function defaults(t: Table): Part {
		if (!starts.has(t)) {
			const of = new Map(db.all<{ name: string; dflt_value: string | null }>(`PRAGMA table_info(${q(t.name)})`).map((c) => [c.name, c.dflt_value]));
			starts.set(t, db.all(`SELECT ${t.cols.map((c) => `${of.get(c) ?? 'NULL'} AS ${q(c)}`).join(', ') || '1'}`)[0]);
		}
		return starts.get(t)!;
	}
	/** The same as cells. */
	const unset = (t: Table): Cells => (t.doc ? {} : toCells(t, defaults(t), []));

	/** When a cell was last set. An `ins` sets every cell, so it stands for the ones without a clock. */
	const clockOf = (r: Row, cell: string): Hlc => later(r.clocks.get(cell), r.clocks.get(INS)) ?? EPOCH;

	function setClock(r: Row, cell: string, hlc: Hlc) {
		r.clocks.set(cell, hlc);
		// Kept on the row itself, where the app reads it. One that isn't there yet gets it as it comes (`enter`).
		if (cell === INS && r.t.spec.clock) return void (r.live && db.run(`UPDATE ${q(r.t.name)} SET ${q(r.t.spec.clock)} = ? WHERE ${where(r.t)}`, [hlc, ...args(r)]));
		db.run('INSERT INTO sync_clock (tbl, pk, cell, hlc) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET hlc = excluded.hlc', [r.t.name, r.pk, cell, hlc]);
	}
	/** An `ins` at `hlc`: clocks of cells it is later than are no longer needed. */
	function setInserted(r: Row, hlc: Hlc) {
		setClock(r, INS, hlc);
		for (const [cell, h] of r.clocks) if (!ROW_CLOCKS.includes(cell) && h <= hlc) r.clocks.delete(cell);
		db.run(`DELETE FROM sync_clock WHERE tbl = ? AND pk = ? AND cell NOT IN (${ROW_CLOCKS.map(() => '?').join(', ')}) AND hlc <= ?`, [r.t.name, r.pk, ...ROW_CLOCKS, hlc]);
	}

	/** Keeps a value out of the app's tables. `refs`: the rows it waits for. */
	function setShadow(r: Row, cell: string, value: unknown, refs: string[] = []) {
		if (r.shadow.has(cell)) db.run('DELETE FROM sync_wait WHERE tbl = ? AND pk = ? AND cell = ?', [r.t.name, r.pk, cell]);
		r.shadow.set(cell, value);
		db.run('INSERT INTO sync_shadow (tbl, pk, cell, value) VALUES (?, ?, ?, ?) ON CONFLICT DO UPDATE SET value = excluded.value', [r.t.name, r.pk, cell, canon(value ?? null)]);
		for (const ref of new Set(refs)) db.run('INSERT INTO sync_wait (tbl, pk, cell, ref) VALUES (?, ?, ?, ?)', [r.t.name, r.pk, cell, ref]);
	}
	function dropShadow(r: Row, cell?: string) {
		if (cell === undefined ? !r.shadow.size : !r.shadow.has(cell)) return;
		cell === undefined ? r.shadow.clear() : r.shadow.delete(cell);
		for (const t of ['sync_shadow', 'sync_wait']) db.run(`DELETE FROM ${t} WHERE tbl = ? AND pk = ?${cell === undefined ? '' : ' AND cell = ?'}`, [r.t.name, r.pk, ...(cell === undefined ? [] : [cell])]);
	}

	// ---------- Whether a row belongs in the app's table ----------

	/** Put in and not deleted since, or, for a row each device works out, holding something a person did. */
	function own(r: Row, now: Cells): boolean {
		if (r.t.spec.existence === 'derived') return r.live || said(r.t, now);
		const ins = r.clocks.get(INS) ?? (r.live ? EPOCH : undefined);
		if (ins === undefined) return false;
		const put = later(ins, r.clocks.get(BACK))!;
		if (letGo(r, now, put)) return false;
		const del = r.clocks.get(DEL);
		if (del === undefined) return true;
		return (r.t.spec.existence === 'last-wins' ? [...r.clocks].reduce((m, [cell, h]) => (cell !== DEL && h > m ? h : m), put) : put) > del;
	}
	/** A device took it out when its time in the trash was up, and nobody has taken it out of there, trashed it again or put the row back since. */
	function letGo(r: Row, now: Cells, put: Hlc): boolean {
		const final = r.clocks.get(FINAL);
		const until = r.t.spec.trash ? now[r.t.spec.trash] : null;
		return final !== undefined && final > put && typeof until === 'number' && isDue(until, parseHlc(final)!.ms);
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
	/** What the row's id is worked out from. It never changes, so it is read once. */
	const idents = new Map<Row, Record<string, SqlValue>>();
	const identsOf = (r: Row) => {
		if (!idents.has(r)) idents.set(r, Object.fromEntries((r.t.spec.ident ?? []).map((c) => [c, column(r, c)])));
		return idents.get(r)!;
	};
	const here = (link: ParentLink, id: SqlValue) => {
		const r = get(table(link.table), [id]);
		return r.live && !leaving.has(r.ref);
	};

	/** Whether the rows this one can't be without are here. One that comes or goes later settles this row again. */
	const parentsHere = (r: Row, now: Cells) =>
		r.t.parents
			.filter((l) => l.onDelete === 'cascade')
			.every((l) => {
				const id = linked(r, l, now);
				return id === null || here(l, id);
			});

	// ---------- Putting it there ----------

	/** The cells as columns, with links to rows that aren't here left empty; those wait in the shadow. */
	function place(r: Row, cells: Cells): Part {
		if (r.t.doc) return placeDoc(r, r.t.doc, cells);
		const out: Part = {};
		for (const [cell, value] of Object.entries(cells)) {
			if (cell === r.t.folded?.cell) continue;
			for (const col of r.t.cells.get(cell)!) out[col] = colIn(cell, col, value) ?? r.t.spec.starts?.[col] ?? null;
			const link = r.t.parents.find((l) => l.cell === cell && l.onDelete === 'set null');
			const id = link ? out[link.col] : null;
			// A row may point at itself or at one that points back: the link is fine once both are here.
			if (link && id !== null && !here(link, id)) {
				out[link.col] = null;
				setShadow(r, cell, value, [refOf(link.table, [id])]);
			} else dropShadow(r, cell);
		}
		return out;
	}

	/** A JSON value with these cells in it. One it can't hold, such as the order of things that aren't here yet, waits in the shadow. */
	function placeDoc(r: Row, doc: Doc, cells: Cells): Part {
		const registers = { ...values(r), ...cells };
		let value = join(doc, r.live ? rawOf(doc, physical(r)!.row) : {}, registers);
		// Something the app no longer read, because what it points at was gone, and does again now: nobody has it any more.
		const stale = Object.keys(cut(doc, value)).filter((c) => !(c in registers));
		if (stale.length) value = join(doc, value, { ...registers, ...Object.fromEntries(stale.map((c) => [c, null])) });
		const there = cut(doc, value);
		for (const c of cellsOf(r.t, registers, there)) {
			if (same(there[c], registers[c])) dropShadow(r, c);
			else setShadow(r, c, registers[c] ?? null);
		}
		return { [doc.col]: JSON.stringify(value) };
	}

	/** Has the folded table hold these rows, except those that point at a row that isn't here. A row that stays keeps its id. */
	function placeFolded(r: Row, value: unknown) {
		const f = r.t.folded!;
		const missing = (x: Part) => f.links.flatMap((l) => (x[l.col] === null || here(l, x[l.col]) ? [] : [refOf(l.table, [x[l.col]])]));
		const [there, wait]: [Part[], Part[]] = [[], []];
		for (const x of (value as Part[] | null) ?? []) (missing(x).length ? wait : there).push(x);
		const had = new Map<string, SqlValue[]>();
		for (const p of db.all(`SELECT ${[f.id, ...f.cols].map(q).join(', ')} FROM ${q(f.name)} WHERE ${q(f.via)} = ?`, r.key)) {
			const { [f.id]: id, ...x } = p;
			const k = canon(x);
			had.set(k, [...(had.get(k) ?? []), id]);
		}
		const add = there.filter((x) => !had.get(canon(x))?.pop());
		for (const ids of had.values()) for (const id of ids) db.run(`DELETE FROM ${q(f.name)} WHERE ${q(f.id)} = ?`, [id]);
		for (const x of add) {
			const row = { [f.id]: newId(), [f.via]: r.key[0], ...x };
			db.run(`INSERT INTO ${q(f.name)} (${Object.keys(row).map(q).join(', ')}) VALUES (${Object.keys(row).map(() => '?').join(', ')})`, Object.values(row));
		}
		if (wait.length) setShadow(r, f.cell, inOneOrder(f, wait), wait.flatMap(missing));
		else dropShadow(r, f.cell);
	}

	/** Changes a row the app's table has. */
	function write(r: Row, cells: Cells) {
		if (!Object.keys(cells).length) return;
		touch(r, Object.keys(cells));
		const cols = place(r, cells);
		const names = Object.keys(cols);
		if (names.length) db.run(`UPDATE ${q(r.t.name)} SET ${names.map((c) => `${q(c)} = ?`).join(', ')} WHERE ${where(r.t)}`, [...Object.values(cols), ...args(r)]);
		const f = r.t.folded?.cell;
		if (f && f in cells) placeFolded(r, cells[f]);
	}

	/**
	 * Has a row in the app's table hold these registers. `there`: what it holds. What can't be there waits,
	 * and with `judged` so does what the app has worked out something else for.
	 */
	function hold(r: Row, registers: Cells, there: Cells, judged = false) {
		const differ = Object.fromEntries(Object.entries(registers).filter(([c, v]) => !same(v, there[c])));
		for (const cell of [...r.shadow.keys()]) if (!(cell in differ)) dropShadow(r, cell);
		// While nobody did anything on a day, its plan is this device's own to work out.
		if (r.t.spec.existence === 'derived' && !said(r.t, registers))
			for (const c of Object.keys(differ))
				if (!isFact(r.t, c)) {
					setShadow(r, c, differ[c]);
					delete differ[c];
				}
		if (judged)
			for (const c of Object.keys(differ))
				if (c !== r.t.folded?.cell && !r.t.parents.some((l) => l.cell === c)) {
					setShadow(r, c, differ[c]);
					delete differ[c];
				}
		write(r, differ);
	}

	/** Puts a row into the app's table, then whatever waited for it. */
	function enter(r: Row, now: Cells) {
		touch(r, cellsOf(r.t, now));
		const cols: Part = { ...r.t.spec.derived, ...r.t.spec.starts };
		if (r.t.spec.account) cols.account_id = accountId;
		if (r.t.spec.clock) cols[r.t.spec.clock] = r.clocks.get(INS)!;
		for (const c of r.t.spec.ident ?? []) cols[c] = column(r, c);
		r.t.spec.key.forEach((c, i) => (cols[c] = r.key[i]));
		dropShadow(r);
		Object.assign(cols, place(r, now));
		// A cell an older device didn't know is left to the database's default.
		const names = Object.keys(cols);
		db.run(`INSERT INTO ${q(r.t.name)} (${names.map(q).join(', ')}) VALUES (${names.map(() => '?').join(', ')})`, Object.values(cols));
		r.live = true;
		const f = r.t.folded?.cell;
		if (f && now[f]) placeFolded(r, now[f]);
		arrived(r);
	}

	/** Takes a row out of the app's table, its children first, and keeps what it held. */
	function leave(r: Row, now: Cells) {
		leaving.add(r.ref);
		const was = inApp(r);
		touch(r, cellsOf(r.t, was));
		for (const { table: t, link, folded } of r.t.children) {
			const [from, cols] = folded ? [t.folded!.name, [t.folded!.via]] : [t.name, t.spec.key];
			for (const x of db.all(`SELECT DISTINCT ${cols.map(q).join(', ')} FROM ${q(from)} WHERE ${q(link.col)} = ?`, [r.key[0]])) {
				const child = get(t, cols.map((c) => x[c]));
				if (link.onDelete === 'cascade' && !folded) settle(child);
				else write(child, { [link.cell!]: values(child)[link.cell!] });
			}
		}
		const ident = identsOf(r);
		db.run(`DELETE FROM ${q(r.t.name)} WHERE ${where(r.t)}`, args(r));
		leaving.delete(r.ref);
		keep(r, now, ident, was);
	}

	/**
	 * Keeps the registers of a row that isn't in the app's table. `was`: what the table held, when the row
	 * left it just now. Someone who puts the row back starts from that, not from what was merged since.
	 */
	function keep(r: Row, now: Cells, idents: Part, was: Cells | null) {
		// It was there from before this device synced: said out loud now that the row itself can't say it.
		if (was && r.t.spec.existence !== 'derived' && !r.clocks.has(INS)) setClock(r, INS, EPOCH);
		r.live = false;
		// A row that was only worked out, and that nobody has a clock for, is worked out again when it is needed.
		const derived = r.t.spec.existence === 'derived';
		if (derived && !r.clocks.size && !said(r.t, now)) return dropShadow(r);
		for (const cell of cellsFor(r, now, was)) {
			const left = was ? was[cell] : r.shadow.has(LEFT + cell) ? r.shadow.get(LEFT + cell) : r.shadow.get(cell);
			if (cell in now && !(derived && now[cell] === null)) setShadow(r, cell, now[cell]);
			else dropShadow(r, cell);
			if (left !== undefined && !same(left, now[cell])) setShadow(r, LEFT + cell, left);
			else dropShadow(r, LEFT + cell);
		}
		for (const [c, v] of Object.entries(idents)) setShadow(r, COLUMN + c, v);
		// Found again by the parents it needs.
		for (const l of r.t.parents.filter((l) => l.onDelete === 'cascade')) {
			const id = linked(r, l, now);
			if (id !== null) setShadow(r, COLUMN + l.col, id, [refOf(l.table, [id])]);
		}
	}
	/** The registers of a row that wasn't in the app's table when this batch began. */
	const kept = (r: Row): Cells => Object.fromEntries(cellsFor(r).map((c) => [c, r.shadow.get(c) ?? null]));
	/** What the app's table held when such a row left it. */
	const leftWith = (r: Row): Cells =>
		Object.fromEntries(cellsFor(r, Object.fromEntries([...r.shadow].filter(([c]) => c.startsWith(LEFT)).map(([c, v]) => [c.slice(LEFT.length), v]))).flatMap((c) => (r.shadow.has(LEFT + c) ? [[c, r.shadow.get(LEFT + c)]] : r.shadow.has(c) ? [[c, r.shadow.get(c)]] : [])));

	/** A row came into the app's table: rows and links that waited for it follow. */
	function arrived(r: Row) {
		for (const w of db.all<{ tbl: string; pk: string; cell: string }>('SELECT tbl, pk, cell FROM sync_wait WHERE ref = ? ORDER BY tbl, pk, cell', [r.ref])) {
			const row = get(table(w.tbl), JSON.parse(w.pk) as SqlValue[]);
			if (row.live && row.shadow.has(w.cell)) write(row, { [w.cell]: values(row)[w.cell] });
			else if (!row.live) settle(row);
		}
	}

	/**
	 * After an update of the app. A row that isn't in its tables gets the cells there were none of before, as the
	 * update gave them to the rows that are. And what the app couldn't read in a JSON value may have a place now.
	 */
	function updated() {
		// Whether a row changed since the last time was in its table then: its registers were there, and only links wait here.
		const first = new Map(db.all<{ tbl: string; pk: string; op: string }>('SELECT tbl, pk, op FROM sync_log WHERE n IN (SELECT min(n) FROM sync_log GROUP BY tbl, pk)').map((l) => [l.tbl + l.pk, l.op !== 'ins']));
		for (const { tbl, pk } of db.all<{ tbl: string; pk: string }>('SELECT DISTINCT tbl, pk FROM sync_shadow')) {
			const t = tables.get(tbl);
			const r = t && get(t, JSON.parse(pk) as SqlValue[]);
			if (t?.doc) pending.add(r!);
			else if (r && !(first.get(tbl + pk) ?? r.live) && r.clocks.has(INS)) for (const [cell, value] of Object.entries(unset(r.t))) if (!r.shadow.has(cell)) setShadow(r, cell, value);
		}
	}

	/** Puts a row where its registers say it belongs. */
	function settle(r: Row) {
		pending.delete(r);
		if (busy.has(r)) return;
		busy.add(r);
		const now = values(r);
		const want = own(r, now) && parentsHere(r, now);
		// Even where nothing changes in the table: what follows from the row may.
		if (r.live && r.t.spec.existence === 'derived' && r.next.size) touch(r, [...r.next.keys()].filter((c) => hasCell(r.t, c)));
		if (want && !r.live) enter(r, now);
		else if (want && r.t.spec.existence === 'derived') hold(r, now, inApp(r));
		else if (want) write(r, Object.fromEntries([...r.next].filter(([c]) => !c.startsWith(COLUMN))));
		else if (r.live) leave(r, now);
		else if (r.next.size || r.clocks.has(INS)) keep(r, now, identsOf(r), null);
		r.next.clear();
		busy.delete(r);
	}

	return {
		get,
		physical,
		values,
		defaults,
		unset,
		updated,
		whole,
		clockOf,
		setClock,
		setInserted,
		kept,
		leftWith,
		keep,
		hold,
		arrived,
		identsOf,
		/** The rows that belong in the app's tables now, with all they need there, and aren't. */
		due: (): Row[] =>
			db
				.all<{ tbl: string; pk: string }>('SELECT DISTINCT tbl, pk FROM sync_wait')
				.flatMap(({ tbl, pk }) => (tables.has(tbl) ? [get(table(tbl), JSON.parse(pk) as SqlValue[])] : []))
				.filter((r) => !r.live && own(r, values(r)) && parentsHere(r, values(r))),
		/** A row has news: settleAll will see to it. */
		news: (r: Row) => void pending.add(r),
		/** Settles every row with news. */
		settleAll() {
			for (const r of pending) settle(r);
		},
		/**
		 * Puts the rows of one parent back to what people said about them: those the app has judged otherwise,
		 * and those it took out.
		 */
		restate({ table: name, col, id, only }: Scope) {
			const t = table(name);
			const link = t.parents.find((l) => l.col === col)!;
			const key = `json_array(${t.spec.key.map((c) => `t.${q(c)}`).join(', ')})`;
			const pks = [
				...db.all(`SELECT x.pk FROM (SELECT ${key} AS pk FROM ${q(name)} t WHERE t.${q(col)} = ?) x WHERE EXISTS (SELECT 1 FROM sync_shadow s WHERE s.tbl = ? AND s.pk = x.pk)`, [id, name]),
				...db.all('SELECT DISTINCT pk FROM sync_wait WHERE ref = ? AND tbl = ?', [refOf(link.table, [id]), name])
			];
			for (const { pk } of pks) {
				const r = get(t, JSON.parse(pk as string) as SqlValue[]);
				if (only(identsOf(r))) settle(r);
			}
		},
		touched: (): News[] => [...touched].map(([r, { cells, was }]) => ({ table: r.t.name, key: r.key, cells: [...cells], ident: identsOf(r), was })),
		/** Gives a row the ident its change came with. */
		identify(r: Row, ident: Record<string, SqlValue>) {
			if (!r.live) for (const [c, v] of Object.entries(ident)) r.next.set(COLUMN + c, v);
		}
	};
}

/** Whether a trashed row's time is up. */
export const isDue = (until: number, ms: number) => until * 1000 <= ms;
