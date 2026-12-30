// The gate: whatever the assistant asks for goes through here, and here it is decided whether it is saved at once or has
// to be agreed to first. It is decided by what a call does, not by what it is called or what the assistant says about it:
// the call is run and rolled back, and what it changed is looked at (capability gating: the model proposes, the app
// disposes).
//   At once, with Undo: what only adds something (a log, a skip, a slip, a note, a to-do), and one small change to one
//   habit (change-words.ts says what is small).
//   On a card first: any other change to the setup and a second one in the same sentence, anything already logged or
//   written that would be lost, and anything past MANY things in one sentence.
//   Never: deleting for good.
import { and, eq, inArray } from 'drizzle-orm';
import { db } from '../db';
import { metric, slip as slipTable } from '../db/schema';
import { sameLog, snapshot, type Snapshot } from '../backfill';
import { runBulk, undoBulk } from '../bulk';
import { ActionError, canSeeHabit, type Actor } from '../core/actor';
import { changesData, runAction } from '../core/actions';
import { dayOf, findHabit } from '../core/day';
import { dayKey, keepCopies, restoreLogs } from '../core/day-copies';
import { dryRun } from '../core/dry-run';
import { emit } from '../core/events';
import { addSlip, removeCraving, removeSlip, resistCraving, todayFor } from '../core/log';
import { listLogs } from '../core/read';
import { runSetup, undoSetup, type SetupChange } from '../core/setup';
import { goneBy, removeTodo, type changeTodoBy } from '../core/todo';
import { getDayNote, saveDayNote } from '../journal';
import { changeTodo, getTodo } from '../todos';
import { BULK, type BulkInput } from '#lib/bulk/catalog.ts';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { standing, type Todo } from '#lib/todos.ts';
import type { Line, Row } from '#lib/tell/tell.ts';
import { added, changeLine, excerpt, nameOn, readDays, type DayRead, type HabitDay } from './log-words';
import { deletes, setupLines, setupTitle, smallChange } from './change-words';
import { given, offered } from './tools';

/** One sentence saves at most this many things by itself; the rest is asked first. */
export const MANY = 5;

// ---------- taking back ----------

type SlipRow = ReturnType<typeof removeSlip>;
type CravingRow = ReturnType<typeof removeCraving>;
/** How one thing that was saved is taken back. */
export type Undo =
	| { [K in 'days' | 'slip' | 'craving' | 'todo' | 'setup' | 'bulk']: { k: K; id: string } }['days' | 'slip' | 'craving' | 'todo' | 'setup' | 'bulk']
	| { k: 'slipBack'; slip: SlipRow }
	| { k: 'cravingBack'; craving: CravingRow }
	/** `left`: the done copy a list put away left behind, which goes. */
	| { k: 'todoBack'; todo: Todo; left?: string }
	| { k: 'note'; date: ISODate; was: string; left: string };

const UNDO: { [K in Undo['k']]: (actor: Actor, u: Extract<Undo, { k: K }>) => string[] } = {
	days: (a, u) => restoreLogs(a, u.id).kept,
	slip: (a, u) => (removeSlip(a, u.id), []),
	craving: (a, u) => (removeCraving(a, u.id), []),
	todo: (a, u) => (removeTodo(a, u.id), []),
	setup: (a, u) => undoSetup(a, u.id).kept,
	bulk: (a, u) => (undoBulk(a, u.id), []),
	slipBack: (a, { slip: s }) => (addSlip(a, { habit: s.habitId, date: s.date, count: s.count, time: s.time, place: s.place, feeling: s.feeling, withWhom: s.withWhom, notes: s.notes }, { stampNow: false }), []),
	cravingBack: (a, { craving: c }) => (resistCraving(a, { habit: c.habitId, date: c.date, time: c.time }), []),
	todoBack: (a, { todo, left }) => {
		const r = changeTodo(a.accountId, { do: 'put', todo, ...(left ? { without: left } : {}) }, todayFor(a), Date.now(), goneBy(a.accountId, a.tz));
		return 'error' in r ? [r.error] : [];
	},
	note: (a, u) => {
		if (getDayNote(a.accountId, u.date) !== u.left) return ['The note was changed since, so it stays as it is'];
		saveDayNote(a.accountId, u.date, u.was);
		emit(a, 'note.saved', { date: u.date, data: { kind: 'day' } });
		return [];
	}
};

/** Take these back, the last one first. The answer says what had to stay as it is, and why. */
export function takeBack(actor: Actor, undo: Undo[]): string[] {
	return [...undo].reverse().flatMap((u) => {
		try {
			return (UNDO[u.k] as (a: Actor, u: Undo) => string[])(actor, u);
		} catch (e) {
			if (e instanceof ActionError) return [e.message];
			throw e;
		}
	});
}

// ---------- what was logged before, and what a change leaves of it ----------

/**
 * What this conversation itself saved, so "no, ninety" corrects it without asking: for each day and note, how it was
 * before the conversation touched it (`was`) and how it left it.
 */
export class Memory {
	private days = new Map<string, { was: Snapshot; left: Snapshot }>();
	private notes = new Map<ISODate, { was: string; left: string }>();
	private made = new Set<string>();

	/** The day as it was before this conversation, while it still is as this conversation left it. */
	dayBefore(key: string, now: Snapshot): Snapshot {
		const m = this.days.get(key);
		return m && sameLog(m.left, now) ? m.was : now;
	}
	noteBefore(date: ISODate, now: string): string {
		const m = this.notes.get(date);
		return m?.left === now ? m.was : now;
	}
	has = (key: string) => this.made.has(key);

	keep(done: Done) {
		for (const d of done.days) this.days.set(d.key, { was: this.dayBefore(d.key, d.was), left: d.left });
		for (const u of done.undo)
			if (u.k === 'note') this.notes.set(u.date, { was: this.noteBefore(u.date, u.was), left: u.left });
			else if (u.k === 'slip' || u.k === 'craving' || u.k === 'todo') this.made.add(`${u.k}:${u.id}`);
	}
}

const filled = (v: unknown) => v !== null && v !== undefined && v !== '' && v !== false;
const LEVELS = ['minimum', 'target', 'stretch'];
const levelOf = (l: string | null) => LEVELS.indexOf(l ?? 'target');

/** Every field these days hold that adds up when logged again (a field of each set doesn't): when it grows, nothing of it is lost. */
function addingFields(days: Snapshot[]): Set<string> {
	const all = days.flatMap((d) => [d, ...(d.below ?? [])]);
	const ids = [...new Set(all.flatMap((d) => (d.occ?.entries ?? []).flatMap((e) => Object.keys(e.values))))];
	return new Set(ids.length ? db.select({ id: metric.id }).from(metric).where(and(inArray(metric.id, ids), eq(metric.sameDay, 'add'), eq(metric.repeats, false))).all().map((m) => m.id) : []);
}

/** Whether something logged on the day is gone or was replaced: a status, a level, a value, a set, a note. */
export function loses(was: Snapshot, now: Snapshot, adds: ReadonlySet<string>): boolean {
	if (was.below?.some((k) => loses(k, now.below?.find((x) => x.habitId === k.habitId) ?? { ...k, occ: null }, adds))) return true;
	const [a, b] = [was.occ, now.occ];
	if (!a) return false;
	const holds = a.entries.filter((e) => Object.entries(e.values).some(([k, v]) => k !== '_summary' && filled(v)));
	if (!b) return a.status === 'done' || a.status === 'skipped' || !!holds.length || !!a.notes?.trim();
	if ((a.status === 'done' || a.status === 'skipped') && b.status !== a.status) return true;
	if (a.status === 'done' && levelOf(b.level) < levelOf(a.level)) return true;
	if (a.notes?.trim() && !(b.notes ?? '').includes(a.notes.trim())) return true;
	const left = [...b.entries];
	return holds.some((e) => {
		const at = left.findIndex(
			(x) =>
				x.taskId === e.taskId &&
				x.path === e.path &&
				Object.entries(e.values).every(([k, v]) => {
					const n = x.values[k];
					return !filled(v) || JSON.stringify(n) === JSON.stringify(v) || (adds.has(k) && typeof n === 'number' && typeof v === 'number' && n > v);
				})
		);
		if (at < 0) return true;
		left.splice(at, 1);
		return false;
	});
}

// ---------- what each call does ----------

export interface TouchedDay extends HabitDay {
	key: string;
	was: Snapshot;
	left: Snapshot;
	before: DayRead;
	/** It took the place of something, so a row says of what. */
	replaced: boolean;
}
/** What a call did (or would do): how much, whether something is lost by it, and how to say it and take it back. */
export interface Done {
	/** What the assistant is told. */
	result: unknown;
	/** Each thing it changes, once. None: nothing changed. */
	keys: string[];
	/** Asked first however little it is: it changes more of the setup than one small thing, or something would be lost. */
	asks: boolean;
	undo: Undo[];
	/** The days of habits it touched. Their rows are written once the sentence is through (sayDays), as it may touch one twice. */
	days: TouchedDay[];
	/** Rows for everything else. */
	rows: Row[];
	/** What a card would ask. */
	card: { title: string; yes: string; lines: Line[] };
}
/** `save` false: only what it would do. It is rolled back either way then, but need not go as far. */
type Run = (save: boolean) => Done;
type Act = (actor: Actor, input: Record<string, unknown>, memory: Memory) => Run;

const plural = (n: number, one: string) => `${n} ${one}${n === 1 ? '' : 's'}`;

/** The days a call to log names, once each. */
function daysOf(actor: Actor, name: string, input: Record<string, unknown>): HabitDay[] {
	const entries = name === 'log_many' ? ((Array.isArray(input.entries) ? input.entries : []) as Record<string, unknown>[]) : [input];
	const all = entries.flatMap((e) => {
		if (typeof e?.habit !== 'string') return [];
		const habitId = findHabit(actor, e.habit).id;
		return (Array.isArray(e.dates) ? e.dates : [e.date]).map((d) => ({ habitId, date: dayOf(actor, typeof d === 'string' ? d : null).date }));
	});
	return [...new Map(all.map((d) => [dayKey(d), d])).values()];
}

const logs =
	(name: string): Act =>
	(actor, input, memory) =>
	() => {
		const today = todayFor(actor);
		const days = daysOf(actor, name, input);
		const [was, before] = [days.map((d) => snapshot(d.habitId, d.date)), readDays(actor, days)];
		const result = runAction(actor, name, name === 'log_many' ? { ...input, apply: true } : input);
		const now = days.map((d) => snapshot(d.habitId, d.date));
		const after = readDays(actor, days);
		const adds = addingFields(was);
		const touched = days.flatMap((d, i): TouchedDay[] => {
			const key = dayKey(d);
			if (sameLog(was[i], now[i])) return [];
			return [{ ...d, key, was: was[i], left: now[i], before: before.get(key)!, replaced: loses(was[i], now[i], adds) }];
		});
		const lost = touched.filter((d) => loses(memory.dayBefore(d.key, d.was), d.left, adds));
		const lines = touched.map((d) => changeLine(d.before, after.get(d.key)!, d.date, today));
		const undo = touched.length ? keepCopies(actor, was, name) : null;
		return {
			result,
			keys: touched.map((d) => d.key),
			asks: !!lost.length,
			undo: undo ? [{ k: 'days', id: undo }] : [],
			days: touched,
			rows: [],
			card: {
				...(lost.length ? { title: lost.length === 1 ? 'Change what is already logged?' : `Change ${plural(lost.length, 'log')}?`, yes: 'Change it' } : { title: `Log ${plural(touched.length, 'thing')} at once?`, yes: 'Log them' }),
				lines
			}
		};
	};

/** What only ever adds one thing: its row is what a card would say too. */
function adding(key: string, row: Row, undo: Undo, result: unknown): Done {
	return { result, keys: [key], asks: false, undo: [undo], days: [], rows: [row], card: { title: 'Save this too?', yes: 'Save it', lines: [{ name: row.name, now: row.what }] } };
}

function slipWords(actor: Actor, habitId: string, date: ISODate, id: string): string {
	const r = listLogs(actor, { from: date, to: date, habits: [habitId], all: true }).rows.find((x) => x.ref === `slip:${id}`);
	return [plural(r?.count ?? 1, 'slip'), r?.feeling, r?.place, r?.notes && excerpt(r.notes)].filter(Boolean).join(', ');
}

function todoRow(t: { text: string; date: string | null; by: boolean; time: string | null; someday: boolean; repeat: unknown; items: string[] }, today: ISODate): Row {
	const day = t.date && (t.date === today ? 'today' : t.date === addDays(today, 1) ? 'tomorrow' : nameOn('', t.date, today).slice(2));
	const when = [t.someday ? 'someday' : day && (t.by ? `by ${day}` : day), t.time && `at ${t.time}`, t.repeat ? 'and it comes back' : null].filter(Boolean).join(' ');
	const what = [t.items.length ? t.items.join(', ') : t.text, when].filter(Boolean).join(', ');
	return { name: t.items.length ? `To-do · ${t.text}` : 'To-do', what };
}
/** What became of one that was changed, in a few words: what is ticked, which lines are new or gone, and its day. */
function todoChange(was: Todo, now: Todo, today: ISODate): string {
	const had = new Map(was.items.map((i) => [i.id, i]));
	const words = (l: { text: string }[]) => l.map((i) => i.text).join(', ');
	const gone = was.items.filter((i) => !now.items.some((x) => x.id === i.id));
	const fresh = now.items.filter((i) => !had.has(i.id));
	const [ticked, open] = [true, false].map((done) => now.items.filter((i) => i.done === done && (had.get(i.id)?.done ?? false) !== done));
	const other = now.items.filter((i) => had.has(i.id) && had.get(i.id)!.text !== i.text);
	const day = (t: Todo) => todoRow({ ...t, text: '', items: [] }, today).what;
	const said = [
		!was.doneOn && now.doneOn ? 'done' : was.doneOn && !now.doneOn ? 'open again' : null,
		ticked.length ? `${words(ticked)} done` : null,
		open.length ? `${words(open)} open again` : null,
		fresh.length ? `${words(fresh)} added` : null,
		gone.length ? `${words(gone)} taken off` : null,
		other.length ? `now says ${words(other)}` : null,
		was.text !== now.text ? `was “${was.text}”` : null,
		day(was) !== day(now) ? day(now) || 'any day' : null
	].filter(Boolean).join(', ');
	return said ? said[0].toUpperCase() + said.slice(1) : 'Kept';
}
const saidTodo = (t: Todo) => ({ ...t, items: t.items.map((i) => i.text) });

/** What the key of a change to the setup starts with. */
const SETUP = 'setup:';

const ACTS: Record<string, Act> = {
	...Object.fromEntries(['log_done', 'log_value', 'log_task', 'log_skip', 'log_undo', 'log_many', 'write_log_note'].map((n) => [n, logs(n)])),
	log_slip: (actor, input) => () => {
		const r = runAction(actor, 'log_slip', input) as ReturnType<typeof addSlip>;
		return adding(`slip:${r.slipId}`, { name: nameOn(r.habit, r.date, todayFor(actor)), what: slipWords(actor, r.habitId, r.date, r.slipId) }, { k: 'slip', id: r.slipId }, r);
	},
	log_craving: (actor, input) => () => {
		const r = runAction(actor, 'log_craving', input) as { cravingId: string; habit: string; date: string };
		return adding(`craving:${r.cravingId}`, { name: nameOn(r.habit, r.date, todayFor(actor)), what: 'Craving resisted' }, { k: 'craving', id: r.cravingId }, r);
	},
	remove_slip: (actor, input, memory) => () => {
		const ref = String(input.slip ?? '');
		if (ref.startsWith('craving:')) {
			const craving = removeCraving(actor, ref.slice('craving:'.length));
			const name = nameOn(findHabit(actor, craving.habitId).name, craving.date, todayFor(actor));
			const was = ['Craving resisted', craving.time].filter(Boolean).join(', ');
			return {
				result: { removed: ref },
				keys: [ref],
				asks: !memory.has(ref),
				undo: [{ k: 'cravingBack', craving }],
				days: [],
				rows: [{ name, what: `${was}, taken back` }],
				card: { title: 'Take back a resisted craving?', yes: 'Take it back', lines: [{ name, was }] }
			};
		}
		const id = ref.replace(/^slip:/, '');
		const there = db.select().from(slipTable).where(eq(slipTable.id, id)).get();
		const words = there && canSeeHabit(actor, there.habitId) ? slipWords(actor, there.habitId, there.date, id) : '';
		const slip = removeSlip(actor, id);
		const name = nameOn(findHabit(actor, slip.habitId).name, slip.date, todayFor(actor));
		return {
			result: { removed: `slip:${id}` },
			keys: [`slip:${id}`],
			asks: !memory.has(`slip:${id}`),
			undo: [{ k: 'slipBack', slip }],
			days: [],
			rows: [{ name, what: `${words}, taken back` }],
			card: { title: 'Take back a slip?', yes: 'Take it back', lines: [{ name, was: words }] }
		};
	},
	todo_add: (actor, input) => () => {
		const r = runAction(actor, 'todo_add', input) as { todo: Omit<Todo, 'items'> & { items: string[] } };
		return adding(`todo:${r.todo.id}`, todoRow(r.todo, todayFor(actor)), { k: 'todo', id: r.todo.id }, r);
	},
	todo_change: (actor, input, memory) => () => {
		const id = String(input.todo ?? '');
		const saved = getTodo(actor.accountId, id);
		if (!saved) throw new ActionError('not_found', 'No to-do with that id.');
		const today = todayFor(actor);
		const was = standing(saved, today);
		const r = runAction(actor, 'todo_change', input) as ReturnType<typeof changeTodoBy>;
		const now = standing(getTodo(actor.accountId, id)!, today);
		const [before, after] = [todoRow(saidTodo(was), today), todoRow(saidTodo(now), today)];
		const what = todoChange(was, now, today);
		return {
			result: r,
			keys: r.changed ? [`todo:${id}`] : [],
			// Words of theirs that would be gone are asked about, as for a note; what this conversation wrote itself isn't.
			asks: !memory.has(`todo:${id}`) && (was.text !== now.text || was.items.some((i) => now.items.find((x) => x.id === i.id)?.text !== i.text)),
			undo: [{ k: 'todoBack', todo: was, ...(r.left ? { left: r.left } : {}) }],
			days: [],
			rows: [{ name: `To-do · ${now.text}`, what }],
			card: { title: 'Change a to-do?', yes: 'Change it', lines: [{ name: before.name, was: before.what, now: after.what === before.what ? what : after.what }] }
		};
	},
	todo_remove: (actor, input, memory) => () => {
		const id = String(input.todo ?? '');
		const todo = getTodo(actor.accountId, id);
		if (!todo) throw new ActionError('not_found', 'No to-do with that id.');
		runAction(actor, 'todo_remove', { todo: id });
		const row = todoRow(saidTodo(todo), todayFor(actor));
		return {
			result: { removed: id },
			keys: [`todo:${id}`],
			asks: !memory.has(`todo:${id}`),
			undo: [{ k: 'todoBack', todo }],
			days: [],
			rows: [{ ...row, what: `${row.what}, taken back` }],
			card: { title: 'Remove a to-do?', yes: 'Remove it', lines: [{ name: row.name, was: row.what }] }
		};
	},
	write_day_note: (actor, input, memory) => () => {
		const { date, today } = dayOf(actor, typeof input.date === 'string' ? input.date : null);
		const was = getDayNote(actor.accountId, date);
		const result = runAction(actor, 'write_day_note', input);
		const left = getDayNote(actor.accountId, date);
		const base = memory.noteBefore(date, was).trim();
		const name = nameOn('Note', date, today);
		return {
			result,
			keys: was === left ? [] : [`note:${date}`],
			asks: !!base && !left.includes(base),
			undo: [{ k: 'note', date, was, left }],
			days: [],
			rows: [{ name, what: excerpt(added(was, left)) || 'Empty' }],
			card: { title: 'Replace the note?', yes: 'Replace it', lines: [{ name, was: excerpt(was, 400), now: excerpt(left, 400) || 'Empty' }] }
		};
	},
	setup: (actor, input) => (save) => {
		const changes = (Array.isArray(input.changes) ? input.changes : []) as SetupChange[];
		if (changes.some((c) => c && typeof c === 'object' && deletes(c)))
			throw new ActionError('forbidden', 'Nothing is deleted for good from here. Offer to archive a habit or Task instead (op archive keeps every log), and say that deleting is done by hand on its own page in the app.');
		const today = todayFor(actor);
		const p = runAction(actor, 'setup', { changes }) as ReturnType<typeof runSetup> & { check: string; before: Record<string, unknown>; after: Record<string, unknown> };
		const lines = setupLines(p, today);
		// What it does to days that were is more than its lines say.
		const small = changes.some((c) => ('scheduleApplies' in c && c.scheduleApplies === 'past') || ('logsFollow' in c && c.logsFollow === 'all')) ? null : smallChange(p);
		const r = save ? (runAction(actor, 'setup', { changes, apply: true, check: p.check }) as { undo: string }) : null;
		return {
			result: { changes: p.changes.map(({ summary, warnings }) => ({ summary, ...(warnings?.length ? { warnings } : {}) })) },
			keys: lines.length ? [...new Set(p.changes.map((c) => `${SETUP}${c.habitId ?? c.taskId ?? c.op}`))] : [],
			asks: !small,
			undo: r ? [{ k: 'setup', id: r.undo }] : [],
			days: [],
			rows: small ?? [],
			card: { ...setupTitle(changes, p), lines }
		};
	},
	bulk: (actor, input) => (save) => {
		const r = runAction(actor, 'bulk', { ...input, ...(save ? { apply: true } : {}) }) as ReturnType<typeof runBulk>;
		const meta = BULK[(input as BulkInput).action.name];
		return {
			result: { summary: r.summary, skipped: r.skipped, notes: r.notes },
			keys: r.changes.map((c) => `bulk:${c.id}`),
			asks: true,
			undo: r.batch ? [{ k: 'bulk', id: r.batch }] : [],
			days: [],
			rows: [],
			card: { title: `${meta.title}: ${r.changes.length === 1 ? r.changes[0].label : plural(r.count, meta.target)}?`, yes: meta.title, lines: r.changes.map((c) => ({ name: c.label, now: c.detail })) }
		};
	}
};

// ---------- the gate ----------

/** A change that waits for a Yes. */
export interface Waiting {
	/** What it is about: a later card about the same thing takes its place. */
	keys: string[];
	card: Done['card'];
	/** Look at it again as things are now, and save it if it still does exactly what the card says; else what it does now. */
	agree(): { done: Done } | { stale: Done['card'] | null };
}
export type Passed = { kind: 'read'; result: unknown } | { kind: 'saved'; done: Done } | { kind: 'card'; waiting: Waiting; result: unknown };

/**
 * Run one call. `saved` holds what this sentence saved already, by its keys, and grows with it.
 * An ActionError is the assistant's to read: nothing was saved then.
 */
export function pass(actor: Actor, name: string, raw: unknown, memory: Memory, saved: Set<string>): Passed {
	if (!offered(name)) throw new ActionError('not_found', `No action called “${name}”.`);
	const input = given(name, raw);
	const act = ACTS[name];
	if (!act) {
		// An action this file doesn't know isn't run on trust.
		if (changesData(name)) throw new ActionError('forbidden', `“${name}” can't be called from here.`);
		return { kind: 'read', result: runAction(actor, name, input) };
	}
	const run = act(actor, input, memory);
	const would = dryRun(() => run(false));
	if (!would.keys.length) return { kind: 'read', result: { saved: false, note: 'That changes nothing: it already is so.', ...(would.result as object) } };
	// A sentence with two changes to the setup is easily understood wrong, so the second one asks.
	const second = [would.keys, [...saved]].every((keys) => keys.some((k) => k.startsWith(SETUP)));
	if (would.asks || second || new Set([...saved, ...would.keys]).size > MANY)
		return {
			kind: 'card',
			result: would.result,
			waiting: {
				keys: would.keys,
				card: would.card,
				agree: () =>
					db.transaction(() => {
						const now = dryRun(() => run(false));
						if (now.keys.length && JSON.stringify(now.card) === JSON.stringify(would.card)) return { done: run(true) };
						would.card = now.card;
						return { stale: now.keys.length ? now.card : null };
					})
			}
		};
	const done = db.transaction(() => run(true));
	memory.keep(done);
	for (const k of done.keys) saved.add(k);
	return { kind: 'saved', done };
}


/** Every action that saves something and can be called from here. */
export const HANDLED: ReadonlySet<string> = new Set(Object.keys(ACTS));
