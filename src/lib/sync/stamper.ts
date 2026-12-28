// Turning what the triggers recorded into changes to send: what really changed on each row since the
// last time, when, and with a clock. A form that writes a whole row back, or deletes and re-inserts the
// same rows, comes to nothing here.
import { same } from './canon';
import { ALL } from './capture';
import { EPOCH, formatHlc, latest, next, parseHlc, send, type ClockState } from './hlc';
import { BACK, DEL, FINAL, INS, isDue, type Physical, type Row, type Rows } from './rows';
import { cellsOf, hasCell, inOneOrder, isFact, refOf, said, toCells, type Table, type Tables } from './tables';
import type { Cells, Change, RowName, SqlValue, SyncDb } from './types';

interface LogRow {
	n: number;
	tbl: string;
	pk: string;
	op: 'ins' | 'upd' | 'del';
	before: string | null;
	gone: string | null;
	/** 1: the app worked it out. */
	worked: number;
	/** The rows it was carried over from (Capture.carried), as JSON. */
	basis: string | null;
	at: number;
}
/** One step in a row's history: what the app or the database did to it. */
interface Step {
	n: number;
	at: number;
	op: 'ins' | 'upd' | 'del';
	/** Set when the database did it because another row went (capture.ts). */
	gone: string | null;
	/** The folded row that went with it. */
	part?: Record<string, SqlValue>;
	/** The app worked it out from the rest: nobody said it. */
	worked: boolean;
	/** Part of putting other data in place of all there was. */
	anew: boolean;
	/** The rows it was carried over from. */
	basis?: RowName[];
	/** The cells whose columns it wrote, also where that says the same thing as before (a day judged missed, opened again). */
	wrote: string[];
}
/** A row's history over a batch, as the app's tables had it: `states[i]` is the row before `steps[i]`, and the last one is now. */
interface History {
	steps: Step[];
	states: (Cells | null)[];
	/** The row's columns the last time it was there. */
	last: Record<string, SqlValue> | null;
}
const NEVER: ClockState = parseHlc(EPOCH)!;
/** `lost`: the last thing a person said that a carried one wrote over before anyone heard of it. */
type Draft = Omit<Change, 'hlc'> & { n: number; at: number; basis?: RowName[]; lost?: Step; row: Row };

/**
 * Stamps everything recorded since the last time. Returns the changes, in the order they were made, and
 * the clock after them. Runs inside the caller's transaction, uncaptured.
 */
export function stamp(p: { db: SyncDb; tables: Tables; rows: Rows; clock: ClockState; device: string }): { changes: Change[]; clock: ClockState } {
	const { db, tables, rows } = p;
	const log = db.all<LogRow>('SELECT n, tbl, pk, op, before, gone, worked, basis, at FROM sync_log ORDER BY n');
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

	/** Everything there was made way for other data here. */
	const all = log.findLast((l) => l.tbl === ALL);
	/** Has a row that waited outside the app's tables go when everything there did. */
	const waited = (r: Row, h: History): History => {
		h.steps.unshift({ n: all!.n, at: all!.at, op: 'del', gone: null, worked: false, anew: true, wrote: [] });
		h.states.unshift(rows.kept(r));
		return h;
	};
	const drafts: Draft[] = [];
	const after: (() => void)[] = [];
	/** Rows put in, or put back: others may wait for them. */
	const came: Row[] = [];
	const todo = [...byRow.values()].map(({ t, key, log }) => {
		const r = rows.get(t, key);
		const h = historyOf(t, rows.physical(r), log, rows.defaults(t), all?.n);
		// The app worked this day out anew from the other data. What waited for its habit went before that.
		if (all && t.spec.existence === 'derived' && !h.states[0] && h.steps[0].anew && r.shadow.size) waited(r, h);
		return { r, h };
	});
	// What waited for a row that is back now, and isn't in the other data.
	if (all) for (const r of rows.due()) if (!byRow.has(r.ref)) todo.push({ r, h: waited(r, { steps: [], states: [null], last: rows.identsOf(r) }) });
	for (const { r, h } of todo) {
		const { t } = r;
		const d = t.spec.existence === 'derived' ? draftDerived(rows, r, h) : draftRow(rows, r, h);
		drafts.push(...d.drafts);
		after.push(d.then);
		if (r.live && h.states.includes(null)) came.push(r);
	}

	let clock = p.clock;
	/** The clock after each change a person made. */
	const past = [{ n: -1, clock }];
	/**
	 * When a change counts as made: now, or right after what it wrote over and all that is known here of the rows it was
	 * carried over from. A row someone deleted later than that stays deleted.
	 */
	const reading = ({ n, row, at, basis, lost, op, cells }: Draft): ClockState => {
		if (!basis) {
			clock = send(clock, at);
			past.push({ n, clock });
			return clock;
		}
		const from = basis.map((b) => rows.get(tables.get(b.table)!, b.key));
		const over = op === 'upd' ? Object.keys(cells!).map((c) => rows.clockOf(row, c)) : [...row.clocks].flatMap(([c, h]) => (c === DEL ? [] : [h]));
		// What a person did here just before may be gone from the changes. It counts all the same.
		const said: Pick<Step, 'n' | 'at'>[] = [...from.flatMap((r) => byRow.get(r.ref)?.log ?? []).filter((l) => l.n < n && !l.basis && !l.worked), ...(lost ? [lost] : [])];
		const last = said.map((l) => send(past.findLast((x) => x.n < l.n)!.clock, l.at)).reduce(latest, NEVER);
		const made = next(latest(last, [...over, ...from.flatMap((r) => [...r.clocks.values()])].reduce<ClockState>((m, h) => latest(m, parseHlc(h)!), NEVER)));
		clock = latest(clock, made);
		return made;
	};
	const changes = drafts
		.sort((a, b) => a.n - b.n)
		.map((draft): Change => {
			const { n: _, at: __, basis: ___, lost: ____, row, ...change } = draft;
			const hlc = formatHlc(reading(draft), p.device);
			if (change.op === 'ins') rows.setInserted(row, hlc);
			else if (change.op === 'back') rows.setClock(row, BACK, hlc);
			else if (change.op === 'del') rows.setClock(row, change.final ? FINAL : DEL, hlc);
			else for (const cell of Object.keys(change.cells!)) rows.setClock(row, cell, hlc);
			return { hlc, ...change };
		});
	for (const then of after) then();
	for (const { basis, op, row } of drafts) if (basis && op === 'back') rows.news(row);
	rows.settleAll();
	for (const r of came) if (r.live) rows.arrived(r);
	db.run('DELETE FROM sync_log WHERE n <= ?', [log.at(-1)!.n]);
	return { changes, clock };
}

/**
 * Goes back from the row as it is now, one recorded step at a time. `defaults`: for columns there weren't yet when a
 * step was recorded. `all`: the step that took everything out, if there was one.
 */
function historyOf(t: Table, now: Physical | null, log: LogRow[], defaults: Record<string, SqlValue>, all = Infinity): History {
	let row = now?.row ?? null;
	const parts = new Map((now?.folded ?? []).map((x) => [x[t.folded!.id], x]));
	const at = (): Cells | null => row && toCells(t, row, [...parts.values()]);
	const steps: Step[] = [];
	const states = [at()];
	let last = row;
	for (let i = log.length - 1; i >= 0; i--) {
		const { tbl, op, before, gone, worked, basis, n, at: when } = log[i];
		const was = before === null ? null : { ...(tbl === t.name ? defaults : {}), ...(JSON.parse(before) as Record<string, SqlValue>) };
		const after = tbl === t.name ? row : null;
		const wrote = was && after ? [...t.cells].filter(([, cols]) => cols.some((c) => was[c] !== after[c])).map(([c]) => c) : [];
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
			steps.unshift({ n, at: when, op: tbl === t.name ? op : 'upd', gone, worked: !!worked, anew: n > all, wrote, ...(basis ? { basis: JSON.parse(basis) as RowName[] } : {}), ...(tbl !== t.name && gone ? { part: was! } : {}) });
			states.unshift(at());
		}
	}
	// Whatever wasn't there any more when everything was taken out isn't waiting for anything after that.
	const out = states.findIndex((s, i) => s === null && i > 0 && steps[i - 1].n < all && (steps[i]?.n ?? Infinity) > all);
	if (all < Infinity && out > 0) steps[out - 1] = { ...steps[out - 1], gone: null, worked: false };
	return { steps, states, last };
}

/** Whether a step took the row out because a row it belongs to went. It comes back with that one: nobody deleted it. */
const wentAlong = (r: Row, s: Step) => !!s.gone && r.t.parents.some((l) => l.table === s.gone && l.onDelete === 'cascade');
/** Whether a step took a worked-out row away as a person does: it is emptied by that, as it is there again as soon as it is looked at. */
const empties = (r: Row, s: Step) => r.t.spec.existence === 'derived' && !s.worked && !wentAlong(r, s);

/**
 * The registers behind each state: null where the row wasn't there. They are what the app's table had,
 * except where the difference isn't something a person did:
 * - a link the database cleared, and folded rows it deleted, because the row they pointed at went: they
 *   stay in the register, and wait for that row;
 * - a row put back as it had left: what other devices changed on it meanwhile stands;
 * - a day worked out again: its plan is anyone's guess, and an empty day says nothing;
 * - anything the app worked out: a day judged missed, or taken away because nothing was due.
 */
function registersOf(rows: Rows, r: Row, h: History): (Cells | null)[] {
	const { t } = r;
	const cells = cellsOf(t, ...h.states, rows.kept(r), rows.leftWith(r));
	const facts = cells.filter((c) => isFact(t, c));
	const derived = t.spec.existence === 'derived';
	const f = t.folded?.cell;
	const isPlan = (c: string) => derived && !isFact(t, c);

	/** Registers that differ from what the app's table has. */
	let over = new Map<string, unknown>();
	/** Folded rows that wait for another row. */
	let held: Record<string, SqlValue>[] = [];
	/** The row the last time it was there: as the app had it, and its registers. */
	let left: { there: Cells; registers: Cells } | null = null;

	if (h.states[0]) {
		for (const [cell, value] of r.shadow) {
			if (cell === f) held = value as Record<string, SqlValue>[];
			else if (hasCell(t, cell)) over.set(cell, value);
		}
	} else if (r.clocks.size || r.shadow.size) left = { there: rows.leftWith(r), registers: rows.kept(r) };

	const register = (s: Cells): Cells => Object.fromEntries(cells.map((c) => [c, over.has(c) ? over.get(c) : c === f ? inOneOrder(t.folded!, [...((s[c] as typeof held | null) ?? []), ...held]) : (s[c] ?? null)]));
	const emptied = (s: Cells): Cells => ({ ...s, ...Object.fromEntries(facts.map((c) => [c, null])) });
	const out: (Cells | null)[] = [h.states[0] && register(h.states[0])];

	h.steps.forEach((step, i) => {
		const [was, is] = [h.states[i], h.states[i + 1]];
		const before = out[i];
		if (was && !is) {
			left = empties(r, step) ? { there: emptied(was), registers: emptied(before!) } : { there: was, registers: before! };
			[over, held] = [new Map(), []];
		} else if (!was && is && step.anew && !derived) {
			// Other data put in its place: all of it is news.
		} else if (!was && is && (left || step.worked)) {
			const { there, registers } = left ?? { there: {}, registers: {} };
			const silent = (c: string) => step.worked || same(is[c], there[c]) || (isFact(t, c) && (is[c] ?? null) === null);
			const quiet = facts.every(silent);
			for (const c of cells) if (isPlan(c) ? quiet && left : silent(c)) over.set(c, registers[c] ?? null);
		} else if (was && is && step.worked) {
			for (const c of cells) if (!same(was[c], is[c]) && !over.has(c)) over.set(c, was[c]);
		} else if (was && is) {
			const changed = cells.filter((c) => !same(was[c], is[c]) || step.wrote.includes(c));
			const link = step.gone && !step.part ? t.parents.find((l) => l.col === step.gone && l.onDelete === 'set null') : undefined;
			for (const c of changed) {
				if (step.part) over.has(c) || held.push(Object.fromEntries(t.folded!.cols.map((x) => [x, step.part![x] ?? null])));
				else if (link?.cell === c) over.has(c) || over.set(c, was[c]);
				else if (!isPlan(c)) over.delete(c);
			}
			// Someone emptied it: what waited goes too. A save that writes everything again passes through here and doesn't count.
			if (f && !step.gone && changed.includes(f) && h.states.slice(i + 1).every((s) => !s?.[f])) held = [];
			if (derived && !step.gone && changed.length) {
				const now = register(is);
				// What a person did goes with the plan they saw. Without it, the plan stays what it was.
				if (!said(t, now)) for (const c of cells) if (isPlan(c)) over.set(c, before![c]);
				if (said(t, now) && (!said(t, before!) || changed.some((c) => isFact(t, c)))) for (const c of cells) if (isPlan(c)) over.delete(c);
				if (said(t, now)) for (const c of changed) if (isPlan(c)) over.delete(c);
			}
		}
		out.push(is && register(is));
	});
	return out;
}

/** The last step between two states that changed a cell. */
function lastChange(states: (Cells | null)[], cell: string, from: number): number {
	for (let i = states.length - 2; i > from; i--) if (!same(states[i]?.[cell], states[i + 1]?.[cell])) return i;
	return from;
}

/** Whether one of the steps from `seq[0]` on carried a cell over. Every device does that by itself, so taking it back is said, also where nothing differs in the end. */
const carried = (steps: Step[], seq: (Cells | null)[], cell: string) => steps.some((s, i) => s.basis && !same(seq[i]?.[cell], seq[i + 1]?.[cell]));

const draftOf = (r: Row, s: Step, op: Change['op']): Draft => ({ n: s.n, at: s.at, basis: s.basis, row: r, table: r.t.name, op, key: r.key });
/** Changed cells by the step that last changed them, as `upd` drafts. `steps[i]` goes from `seq[i]` to the next. */
function updates(r: Row, stepOf: Map<string, Step>, now: Cells, steps: Step[], seq: (Cells | null)[], ident?: Record<string, SqlValue>): Draft[] {
	const bySteps = new Map<Step, Cells>();
	for (const [cell, step] of stepOf) bySteps.set(step, { ...bySteps.get(step), [cell]: now[cell] ?? null });
	const lost = (step: Step, cells: Cells) => steps.findLast((s, i) => s.n < step.n && !s.basis && !s.worked && Object.keys(cells).some((c) => !same(seq[i]?.[c], seq[i + 1]?.[c])));
	return [...bySteps].map(([step, cells]) => ({ ...draftOf(r, step, 'upd'), cells, ...(step.basis && { lost: lost(step, cells) }), ...(ident ? { ident } : {}) }));
}

/** The changes to a row a person makes. */
function draftRow(rows: Rows, r: Row, h: History): { drafts: Draft[]; then: () => void } {
	const states = registersOf(rows, r, h);
	const end = states.findLastIndex((s) => s !== null);
	const out = end < states.length - 1 ? h.steps[end] : null;
	const deleted = out !== null && !wentAlong(r, out);
	const now = states[end]!;
	const isNew = states[0] === null;
	// Put in and deleted since the last time: nobody else hears of it, unless they will put it in too. What the app worked
	// out in between may not all be as it was.
	if (isNew && deleted && !h.steps.some((s) => s.basis)) return { drafts: [], then: () => rows.again(r, [], h.last) };

	const drafts: Draft[] = [];
	const made = isNew ? states.slice(0, end).lastIndexOf(null) : -1;
	/** What the others have, to compare with, and the first step after it. */
	let from = states[0];
	// One that is only ever added is never put back: it is new, also where it comes with the clock it had (an older database).
	const known = r.clocks.has(INS) && r.t.spec.existence !== 'grow-only';
	if (isNew && !known) {
		from = states[made + 1]!;
		drafts.push({ ...draftOf(r, h.steps[made], 'ins'), cells: from });
	} else if (isNew) {
		from = rows.kept(r);
		drafts.push(draftOf(r, h.steps[made], 'back'));
	}
	const seq = [from, ...states.slice(isNew && known ? made + 1 : made + 2, end + 1)];
	const steps = h.steps.slice(isNew && known ? made : made + 1, end);
	const stepOf = new Map<string, Step>();
	for (const cell of r.t.cells.keys()) if (!same(from![cell], now[cell]) || carried(steps, seq, cell)) stepOf.set(cell, steps[lastChange(seq, cell, 0)]);
	drafts.push(...updates(r, stepOf, now, steps, seq));
	if (deleted) {
		const until = r.t.spec.trash ? now[r.t.spec.trash] : null;
		drafts.push({ ...draftOf(r, out, 'del'), ...(typeof until === 'number' && isDue(until, out.at) ? { final: true } : {}) });
	}
	// Changed and changed back: nothing to say, but the same goes for what the app worked out in between.
	const back = [...r.t.cells.keys()].filter((c) => !stepOf.has(c) && seq.some((s) => !same(s?.[c], now[c])));
	return {
		drafts,
		then: () => {
			if (back.length && r.live) rows.again(r, back);
			r.live ? rows.hold(r, now, h.states[end]!) : rows.keep(r, now, {}, h.states[end]!);
		}
	};
}

/**
 * The changes to a row each device works out itself. Only one that holds something a person did is sent, or
 * that did before (it was emptied since); and what a person did goes with the plan it was done against.
 */
function draftDerived(rows: Rows, r: Row, h: History): { drafts: Draft[]; then: () => void } {
	const { t } = r;
	// What the app made of a day stands, also where it took a miss out and counted it again. One that was put in again
	// otherwise is judged anew, from all that was said about it.
	const judged = !t.doc && (!h.states.slice(1).includes(null) || h.steps.every((s) => s.worked)) && (h.states[0] !== null || (!r.clocks.size && !r.shadow.size));
	const states = registersOf(rows, r, h);
	const cells = cellsOf(t, ...states, rows.kept(r));
	const emptied = (s: Cells): Cells => ({ ...s, ...Object.fromEntries(cells.filter((c) => isFact(t, c)).map((c) => [c, null])) });
	const seq: Cells[] = [];
	states.forEach((s, i) => seq.push(s ?? (i === 0 ? rows.kept(r) : empties(r, h.steps[i - 1]) ? emptied(seq[i - 1]) : seq[i - 1])));
	const [was, now] = [seq[0], { ...seq.at(-1)! }];
	// Written anew as it was: a save of the same log. The plan is news only where a person changed it.
	if (cells.every((c) => !isFact(t, c) || same(was[c], now[c])))
		for (const c of cells) if (!isFact(t, c) && !h.steps.some((s, i) => !s.worked && !s.gone && !same(h.states[i]?.[c], h.states[i + 1]?.[c]))) now[c] = was[c] ?? null;

	const ident = Object.fromEntries((t.spec.ident ?? []).map((c) => [c, h.last![c]]));
	const there = h.states.findLast((s) => s !== null)!;
	// Nobody did anything to it, here or elsewhere.
	if (!r.clocks.size && !said(t, was) && !said(t, now)) {
		const none = { ...there, ...emptied({}) };
		// One that was done on the way there, and isn't: where that leaves it hangs on the way, and the others only know the end.
		const passed = r.live && h.states.slice(1, -1).some((s) => s && said(t, s));
		return {
			drafts: [],
			then: () => {
				if (passed) rows.again(r);
				r.live ? rows.hold(r, none, there, true) : rows.keep(r, now, ident, there);
			}
		};
	}
	const stepOf = new Map<string, Step>();
	for (const c of cells) if (!same(was[c], now[c]) || carried(h.steps, seq, c)) stepOf.set(c, h.steps[lastChange(seq, c, 0)]);
	const fact = [...stepOf].reduce<Step | null>((m, [c, s]) => (isFact(t, c) && (!m || s.n > m.n) ? s : m), null);
	if (fact) for (const c of cells) if (!isFact(t, c) && (stepOf.get(c)?.n ?? 0) < fact.n) stepOf.set(c, fact);
	return { drafts: updates(r, stepOf, now, h.steps, seq, t.spec.ident && ident), then: () => (r.live ? rows.hold(r, now, there, judged) : rows.keep(r, now, ident, there)) };
}
