// What a test compares: everything the engine knows of a database, what the app sees in it, and what
// must hold in any database at any moment.
import { canon } from '#lib/sync/canon.ts';
import { EPOCH } from '#lib/sync/hlc.ts';
import { createRows, DEL, INS } from '#lib/sync/rows.ts';
import type { SqlValue } from '#lib/sync/types.ts';
import { ACCOUNT, TABLES, type Replica } from './replica';

/** Every register of every row, with its clock: two devices that saw the same changes have the same text. */
export function registers(r: Replica): string[] {
	const rows = createRows(r.db, TABLES, ACCOUNT, () => 'never');
	const out: string[] = [];
	for (const t of TABLES.values()) {
		const pks = new Set([
			...r.db.all(`SELECT json_array(${t.spec.key.map((c) => `"${c}"`).join(', ')}) AS pk FROM "${t.name}"`).map((x) => x.pk as string),
			...r.db.all('SELECT DISTINCT pk FROM sync_clock WHERE tbl = ?', [t.name]).map((x) => x.pk as string),
			...r.db.all('SELECT DISTINCT pk FROM sync_shadow WHERE tbl = ?', [t.name]).map((x) => x.pk as string)
		]);
		for (const pk of pks) {
			const row = rows.get(t, JSON.parse(pk) as SqlValue[]);
			const v = rows.values(row);
			const derived = t.spec.existence === 'derived';
			if (derived && !row.clocks.size && ![...t.facts].some((c) => (v[c] ?? null) !== null)) continue;
			const cells = Object.fromEntries([...t.cells.keys()].map((c) => [c, [v[c] ?? null, rows.clockOf(row, c)]]));
			out.push(canon({ row: row.ref, cells, ...(derived ? {} : { live: row.live, ins: row.clocks.get(INS) ?? EPOCH, del: row.clocks.get(DEL) ?? null }) }));
		}
	}
	return out.sort();
}

/** What a person sees, read as the app would: the engine's own tables play no part. */
export function seen(r: Replica): string[] {
	const all = (sql: string) => r.sqlite.prepare(sql).all().map(canon);
	return [
		...all('SELECT id, name, start_date, schedule, earlier_schedules, parent_id, earlier_parents, archived, sort_order FROM habit ORDER BY id'),
		...all('SELECT date, text, updated_at FROM day_note ORDER BY date'),
		...all(`SELECT o.id, o.habit_id, o.date, o.finished_at, o.notes, o.level, o.picks,
			(SELECT json_group_array(json_array(e.path, e.task_id, e."values", e.sort_order)) FROM (SELECT * FROM entry WHERE occurrence_id = o.id ORDER BY path, sort_order, task_id, "values") e) AS entries
			FROM occurrence o WHERE o.finished_at IS NOT NULL OR o.notes IS NOT NULL OR o.level IS NOT NULL OR EXISTS (SELECT 1 FROM entry WHERE occurrence_id = o.id) ORDER BY o.id`)
	];
}

/** What is wrong with a database, if anything. Holds after every step, not only at the end. */
export function problems(r: Replica): string[] {
	const out: string[] = [];
	const bad = r.sqlite.pragma('foreign_key_check') as unknown[];
	if (bad.length) out.push(`foreign keys: ${JSON.stringify(bad)}`);
	const capture = r.db.all('SELECT capture FROM sync_ctl')[0].capture;
	if (capture !== 1) out.push('recording was left off');
	// Asked right after a merge or a publish, when nothing is waiting to be stamped.
	if (r.db.all('SELECT 1 FROM sync_log LIMIT 1').length) return out;
	const rows = createRows(r.db, TABLES, ACCOUNT, () => 'never');
	const there = (ref: string) => {
		const at = ref.indexOf(':');
		return rows.get(TABLES.get(ref.slice(0, at))!, JSON.parse(ref.slice(at + 1)) as SqlValue[]).live;
	};
	for (const s of r.db.all<{ tbl: string; pk: string; cell: string; ref: string | null }>('SELECT tbl, pk, cell, ref FROM sync_shadow')) {
		const row = rows.get(TABLES.get(s.tbl)!, JSON.parse(s.pk) as SqlValue[]);
		if (row.live && (!s.ref || there(s.ref))) out.push(`${row.ref} ${s.cell} waits for nothing`);
	}
	for (const { tbl, pk } of r.db.all<{ tbl: string; pk: string }>('SELECT DISTINCT tbl, pk FROM sync_shadow')) {
		const row = rows.get(TABLES.get(tbl)!, JSON.parse(pk) as SqlValue[]);
		if (row.live) continue;
		const ins = row.clocks.get(INS);
		const del = row.clocks.get(DEL);
		const newest = row.t.spec.existence === 'last-wins' ? [...row.clocks].reduce((m, [c, h]) => (c !== DEL && h > m ? h : m), '') : (ins ?? '');
		const v = rows.values(row);
		const alive = row.t.spec.existence === 'derived' ? [...row.t.facts].some((c) => (v[c] ?? null) !== null) : ins !== undefined && (del === undefined || newest > del);
		const waits = r.db.all<{ ref: string }>('SELECT ref FROM sync_shadow WHERE tbl = ? AND pk = ? AND ref IS NOT NULL', [tbl, pk]);
		if (alive && waits.every((w) => there(w.ref))) out.push(`${row.ref} should be in its table`);
	}
	return out;
}
