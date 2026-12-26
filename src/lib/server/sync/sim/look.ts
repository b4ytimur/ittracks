// What a test compares: everything the engine knows of a database, what the app sees in it, and what
// must hold in any database at any moment.
import { randomUUID } from 'node:crypto';
import { canon, same } from '#lib/sync/canon.ts';
import { EPOCH } from '#lib/sync/hlc.ts';
import { BACK, createRows, DEL, FINAL, INS } from '#lib/sync/rows.ts';
import { cellsOf, hasCell, said, toCells } from '#lib/sync/tables.ts';
import type { SqlValue } from '#lib/sync/types.ts';
import type { Tables } from '#lib/sync/tables.ts';
import { ACCOUNT, type Replica } from './replica';

/** Every register of every row, with its clock: two devices that saw the same changes have the same text. */
export function registers(r: Replica): string[] {
	const { tables } = r.version;
	const rows = createRows(r.db, tables, ACCOUNT, () => 'never');
	const out: string[] = [];
	for (const t of tables.values()) {
		const pks = new Set([
			...r.db.all(`SELECT json_array(${t.spec.key.map((c) => `"${c}"`).join(', ')}) AS pk FROM "${t.name}"`).map((x) => x.pk as string),
			...r.db.all('SELECT DISTINCT pk FROM sync_clock WHERE tbl = ?', [t.name]).map((x) => x.pk as string),
			...r.db.all('SELECT DISTINCT pk FROM sync_shadow WHERE tbl = ?', [t.name]).map((x) => x.pk as string)
		]);
		for (const pk of pks) {
			const row = rows.get(t, JSON.parse(pk) as SqlValue[]);
			const v = rows.values(row);
			const derived = t.spec.existence === 'derived';
			if (derived && !row.clocks.size && !said(t, v)) continue;
			const clocked = Object.fromEntries([...row.clocks].filter(([c]) => hasCell(t, c)));
			const cells = Object.fromEntries(cellsOf(t, v, clocked).map((c) => [c, [v[c] ?? null, rows.clockOf(row, c)]]));
			out.push(canon({ row: row.ref, cells, ...(derived ? {} : { live: row.live, ins: row.clocks.get(INS) ?? EPOCH, clocks: [DEL, BACK, FINAL].map((c) => row.clocks.get(c) ?? null) }) }));
		}
	}
	return out.sort();
}

/** What a person sees, read as the app would: the engine's own tables play no part. `tables`: only what these know. */
export function seen(r: Replica, tables: Tables = r.version.tables): string[] {
	const all = (sql: string) => r.sqlite.prepare(sql).all().map(canon);
	const rows = [...tables.values()].filter((t) => t.spec.existence !== 'derived').flatMap((t) => all(`SELECT '${t.name}' AS "table", ${t.cols.map((c) => `"${c}"`).join(', ') || '1'} FROM "${t.name}" ORDER BY ${t.spec.key.join(', ') || '1'}`));
	const day = tables.get('occurrence')!;
	const facts = day.spec.cells.filter((c) => day.facts.has(c));
	const days = all(`SELECT o.id, o.habit_id, o.date, CASE o.status WHEN 'missed' THEN 'due' ELSE o.status END AS status, o.finished_at, o.level, ${day.spec.cells.map((c) => `o.${c}`).join(', ')},
		(SELECT json_group_array(json_array(e.path, e.task_id, e."values", e.sort_order)) FROM (SELECT * FROM entry WHERE occurrence_id = o.id ORDER BY path, sort_order, task_id, "values") e) AS entries
		FROM occurrence o WHERE o.status IN ('done', 'skipped') OR o.finished_at IS NOT NULL OR o.level IS NOT NULL ${facts.map((c) => `OR o.${c} IS NOT NULL`).join(' ')} OR EXISTS (SELECT 1 FROM entry WHERE occurrence_id = o.id) ORDER BY o.id`);
	// Settings without those that stay on a device, and without what was only assumed and written out.
	const settings = [...tables.values()].filter((t) => t.doc).flatMap((t) => (r.sqlite.prepare(`SELECT ${t.cols.join(', ')} FROM ${t.name}`).all() as Record<string, SqlValue>[]).map((x) => canon(toCells(t, x, []))));
	return [...rows, ...days, ...settings];
}

/** Puts every day back to what people said about it, as the app does before it judges a habit's days again. */
export function restate(r: Replica) {
	const rows = createRows(r.db, r.version.tables, ACCOUNT, () => randomUUID());
	r.capture.uncaptured(() => {
		for (const { id } of r.db.all<{ id: string }>('SELECT id FROM habit ORDER BY id')) rows.restate({ table: 'occurrence', col: 'habit_id', id, only: () => true });
	});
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
	const { tables } = r.version;
	const rows = createRows(r.db, tables, ACCOUNT, () => 'never');
	const there = (ref: string) => {
		const at = ref.indexOf(':');
		return rows.get(tables.get(ref.slice(0, at))!, JSON.parse(ref.slice(at + 1)) as SqlValue[]).live;
	};
	for (const { tbl, pk } of r.db.all<{ tbl: string; pk: string }>('SELECT DISTINCT tbl, pk FROM sync_shadow')) {
		const row = rows.get(tables.get(tbl)!, JSON.parse(pk) as SqlValue[]);
		const { existence, trash } = row.t.spec;
		const v = rows.values(row);
		const waits = r.db.all<{ cell: string; ref: string }>('SELECT cell, ref FROM sync_wait WHERE tbl = ? AND pk = ?', [tbl, pk]);
		if (row.live && row.t.doc) {
			const there = toCells(row.t, rows.physical(row)!.row, []);
			for (const [cell, waits] of row.shadow) if (same(there[cell], waits)) out.push(`${row.ref} ${cell} waits though it is there`);
			continue;
		}
		if (row.live) {
			for (const cell of row.shadow.keys()) {
				const of = waits.filter((w) => w.cell === cell);
				// On a row each device works out itself, what a person said can wait for nothing: the app judged it otherwise.
				if (of.some((w) => there(w.ref)) || (!of.length && existence !== 'derived')) out.push(`${row.ref} ${cell} waits for nothing`);
			}
			continue;
		}
		const [ins, del, back, final] = [INS, DEL, BACK, FINAL].map((c) => row.clocks.get(c) ?? '');
		const newest = [...row.clocks].reduce((m, [c, h]) => (c !== DEL && h > m ? h : m), '');
		const put = existence === 'last-wins' ? newest : ins > back ? ins : back;
		const until = trash ? v[trash] : null;
		const letGo = final !== '' && typeof until === 'number' && until * 1000 <= parseInt(final.slice(0, 12), 16);
		// The app may take out a day a person said something about.
		if (existence === 'derived') continue;
		const alive = ins !== '' && put > del && !letGo;
		if (alive && waits.every((w) => there(w.ref))) out.push(`${row.ref} should be in its table`);
	}
	const orphan = r.db.all("SELECT * FROM sync_wait w WHERE NOT EXISTS (SELECT 1 FROM sync_shadow s WHERE s.tbl = w.tbl AND s.pk = w.pk AND s.cell = w.cell)");
	if (orphan.length) out.push(`waits without a value: ${JSON.stringify(orphan)}`);
	return out;
}
