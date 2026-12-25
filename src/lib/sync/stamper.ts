// Turning what the triggers recorded into changes to send: what really changed on each row since the
// last time, when, and with a clock. A form that writes a whole row back, or deletes and re-inserts the
// same rows, comes to nothing here.
import { same } from './canon';
import { formatHlc, send, type ClockState } from './hlc';
import { DEL, type Physical, type Row, type Rows } from './rows';
import { colIn, refOf, toCells, type Table, type Tables } from './tables';
import type { Cells, Change, SqlValue, SyncDb } from './types';

interface LogRow {
	n: number;
	tbl: string;
	pk: string;
	op: 'ins' | 'upd' | 'del';
	before: string | null;
	gone: string | null;
	at: number;
}
/** One step in a row's history: what the app or the database did to it. */
interface Step {
	n: number;
	at: number;
	op: 'ins' | 'upd' | 'del';
	/** Set when the database did it because another row went (capture.ts). */
	gone: string | null;
}
/** A row's history over a batch: `states[i]` is the row before `steps[i]`, and the last one is now. */
interface History {
	steps: Step[];
	states: (Cells | null)[];
	/** The row's columns the last time it was there. */
	last: Record<string, SqlValue> | null;
}
type Draft = Omit<Change, 'hlc'> & { n: number; at: number; row: Row };

/**
 * Stamps everything recorded since the last time. Returns the changes, in the order they were made, and
 * the clock after them. Runs inside the caller's transaction, uncaptured.
 */
export function stamp(p: { db: SyncDb; tables: Tables; rows: Rows; clock: ClockState; device: string }): { changes: Change[]; clock: ClockState } {
	const { db, tables, rows } = p;
	const log = db.all<LogRow>('SELECT n, tbl, pk, op, before, gone, at FROM sync_log ORDER BY n');
	if (!log.length) return { changes: [], clock: p.clock };

	// By row; a folded row's changes belong to the row it is part of.
	const folded = new Map([...tables.values()].flatMap((t) => (t.folded ? [[t.folded.name, t] as const] : [])));
	const byRow = new Map<string, { t: Table; key: SqlValue[]; log: LogRow[] }>();
	for (const l of log) {
		const key = JSON.parse(l.pk) as SqlValue[];
		const t = tables.get(l.tbl) ?? folded.get(l.tbl);
		if (!t) continue;
		const k = tables.has(l.tbl) ? key : key.slice(0, 1);
		const ref = refOf(t.name, k);
		if (!byRow.has(ref)) byRow.set(ref, { t, key: k, log: [] });
		byRow.get(ref)!.log.push(l);
	}

	const drafts: Draft[] = [];
	const after: (() => void)[] = [];
	/** Rows put in, or put back: others may wait for them. */
	const came: Row[] = [];
	for (const { t, key, log } of byRow.values()) {
		const r = rows.get(t, key);
		const h = historyOf(t, rows.physical(r), log);
		const d = t.spec.existence === 'derived' ? draftDerived(rows, r, h) : draftRow(rows, r, h);
		drafts.push(...d.drafts);
		after.push(d.then);
		if (r.live && h.states.includes(null)) came.push(r);
	}

	let clock = p.clock;
	const changes = drafts
		.sort((a, b) => a.n - b.n)
		.map(({ n: _, at, row, ...change }): Change => {
			clock = send(clock, at);
			const hlc = formatHlc(clock, p.device);
			if (change.op === 'ins') rows.setInserted(row, hlc);
			else if (change.op === 'del') rows.setClock(row, DEL, hlc);
			else for (const cell of Object.keys(change.cells!)) rows.setClock(row, cell, hlc);
			return { hlc, ...change };
		});
	for (const then of after) then();
	for (const r of came) rows.arrived(r);
	db.run('DELETE FROM sync_log WHERE n <= ?', [log.at(-1)!.n]);
	return { changes, clock };
}

/** Goes back from the row as it is now, one recorded step at a time. */
function historyOf(t: Table, now: Physical | null, log: LogRow[]): History {
	let row = now?.row ?? null;
	const parts = new Map((now?.folded ?? []).map((x) => [x[t.folded!.id], x]));
	const at = (): Cells | null => row && toCells(t, row, [...parts.values()]);
	const steps: Step[] = [];
	const states = [at()];
	let last = row;
	for (let i = log.length - 1; i >= 0; i--) {
		const { tbl, op, before, gone, n, at: when } = log[i];
		const was = before === null ? null : (JSON.parse(before) as Record<string, SqlValue>);
		if (tbl === t.name) row = was;
		else {
			const id = (JSON.parse(log[i].pk) as SqlValue[])[1];
			if (was) parts.set(id, was);
			else parts.delete(id);
		}
		last ??= row;
		// Parts deleted with their row went in the same step as the row.
		if (tbl !== t.name && gone === t.name) states[0] = at();
		else {
			steps.unshift({ n, at: when, op: tbl === t.name ? op : 'upd', gone });
			states.unshift(at());
		}
	}
	return { steps, states, last };
}

/** The last step between two states that changed a cell. */
function lastChange(states: (Cells | null)[], cell: string, from: number, to: number): number {
	for (let i = to - 1; i > from; i--) if (!same(states[i]?.[cell], states[i + 1]?.[cell])) return i;
	return from;
}

/** Changed cells by the step that last changed them, as `upd` drafts. */
function updates(r: Row, h: History, at: Map<string, number>, now: Cells, ident?: Record<string, SqlValue>): Draft[] {
	const bySteps = new Map<number, Cells>();
	for (const [cell, i] of at) bySteps.set(i, { ...bySteps.get(i), [cell]: now[cell] ?? null });
	return [...bySteps].map(([i, cells]) => ({ ...draftOf(r, h.steps[i], 'upd'), cells, ...(ident ? { ident } : {}) }));
}
const draftOf = (r: Row, s: Step, op: Change['op']): Draft => ({ n: s.n, at: s.at, row: r, table: r.t.name, op, key: r.key });

/**
 * The registers behind each state. A link the database cleared, because the row it pointed at went, keeps
 * its value: that waits for the row, and `waits` says which. A link a person changed waits no more.
 */
function registersOf(r: Row, h: History): { states: (Cells | null)[]; waits: Map<string, { value: unknown; ref?: string }> } {
	let waits = new Map<string, { value: unknown; ref?: string }>();
	if (h.states[0]) for (const [cell, value] of r.shadow) if (r.t.cells.has(cell)) waits.set(cell, { value });
	const over = (s: Cells | null) => s && { ...s, ...Object.fromEntries([...waits].map(([c, w]) => [c, w.value])) };
	const states = [over(h.states[0])];
	h.steps.forEach((step, i) => {
		const [was, is] = [h.states[i], h.states[i + 1]];
		if (!was || !is) waits = new Map();
		else {
			const link = step.gone ? r.t.parents.find((l) => l.col === step.gone && l.onDelete === 'set null') : undefined;
			for (const cell of r.t.cells.keys()) {
				if (same(was[cell], is[cell])) continue;
				if (!link || link.cell !== cell) waits.delete(cell);
				else if (!waits.has(cell)) waits.set(cell, { value: was[cell], ref: refOf(link.table, [colIn(cell, link.col, was[cell])]) });
			}
		}
		states.push(over(is));
	});
	return { states, waits };
}

/** What `states` ends with: the last one the row was there in, and the step that took it out, if one did. */
function ending(r: Row, h: History, states: (Cells | null)[]) {
	const end = states.findLastIndex((s) => s !== null);
	const out = end < states.length - 1 ? h.steps[end] : null;
	// It went with a row it belongs to, and comes back with it: nobody deleted this one.
	const along = !!out?.gone && r.t.parents.some((l) => l.table === out.gone && l.onDelete === 'cascade');
	return { end, out, along };
}

/** What the shadow holds for a row that is in the app's table: the links that wait, and nothing else. */
function shadowOfLive(rows: Rows, r: Row, came: boolean, waits: Map<string, { value: unknown; ref?: string }>) {
	if (came) rows.dropShadow(r);
	else for (const cell of [...r.shadow.keys()]) if (!waits.has(cell)) rows.dropShadow(r, cell);
	for (const [cell, w] of waits) if (w.ref) rows.setShadow(r, cell, w.value, w.ref);
}

/** The changes to a row a person makes. */
function draftRow(rows: Rows, r: Row, h: History): { drafts: Draft[]; then: () => void } {
	const { states, waits } = registersOf(r, h);
	const { end, out, along } = ending(r, h, states);
	const now = states[end]!;
	const isNew = states[0] === null;
	// Made and deleted since the last time: nobody else hears of it.
	if (isNew && out && !along) return { drafts: [], then: () => {} };

	const drafts: Draft[] = [];
	const made = isNew ? states.slice(0, end).lastIndexOf(null) : -1;
	if (isNew) drafts.push({ ...draftOf(r, h.steps[made], 'ins'), cells: states[made + 1]! });
	const at = new Map<string, number>();
	for (const cell of r.t.cells.keys()) if (!same(states[made + 1]?.[cell], now[cell])) at.set(cell, lastChange(states, cell, made + 1, end));
	drafts.push(...updates(r, h, at, now));
	if (out && !along) drafts.push(draftOf(r, out, 'del'));
	return {
		drafts,
		then: () => (r.live ? shadowOfLive(rows, r, isNew, waits) : rows.keep(r, now, {}, true))
	};
}

/**
 * The changes to a row each device works out itself. Only one that holds something a person did is sent, or
 * that did before (it was emptied since); and what a person did goes with the plan it was done against.
 */
function draftDerived(rows: Rows, r: Row, h: History): { drafts: Draft[]; then: () => void } {
	const { states, waits } = registersOf(r, h);
	const { end, out, along } = ending(r, h, states);
	const cells = [...r.t.cells.keys()];
	const emptied = (s: Cells): Cells => ({ ...s, ...Object.fromEntries([...r.t.facts].map((c) => [c, null])) });
	const none: Cells = Object.fromEntries(cells.map((c) => [c, r.shadow.get(c) ?? null]));
	// A row taken out is a row emptied: it is there again as soon as a day is looked at.
	const seq: Cells[] = [];
	for (let i = 0; i <= (out && along ? end : states.length - 1); i++) seq.push(states[i] ?? (i ? emptied(seq[i - 1]) : none));
	const [was, now] = [seq[0], seq.at(-1)!];
	const said = (s: Cells) => [...r.t.facts].some((c) => (s[c] ?? null) !== null);

	const ident = Object.fromEntries((r.t.spec.ident ?? []).map((c) => [c, h.last![c]]));
	const at = new Map<string, number>();
	if (r.clocks.size || said(was) || said(now)) {
		for (const c of cells) if (!same(was[c], now[c])) at.set(c, lastChange(seq, c, 0, seq.length - 1));
		const fact = Math.max(-1, ...[...at].filter(([c]) => r.t.facts.has(c)).map(([, i]) => i));
		if (fact >= 0) for (const c of cells) if (!r.t.facts.has(c)) at.set(c, Math.max(fact, at.get(c) ?? 0));
	}
	return {
		drafts: updates(r, h, at, now, ident),
		then: () => (r.live ? shadowOfLive(rows, r, states[0] === null, waits) : rows.keep(r, now, ident, true))
	};
}
