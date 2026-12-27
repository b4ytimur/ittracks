// To-dos in the database. What a change makes of one is said in src/lib/todos.ts (`after`), which the page asks too, so a
// change shows at once and the same is saved. Here it is checked, and only what differs is written.
import { and, asc, eq, gte, inArray, isNotNull, isNull, lt, lte, ne, or, sql } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from './db';
import { todo, todoItem } from './db/schema';
import { uuidv5 } from './ids';
import { carriesOver } from './worked-out';
import { isRealDate } from '#lib/engine/backfill.ts';
import { addDays } from '#lib/engine/dates.ts';
import { after, idOf, ITEMS_MAX, leaves, nextDay, sameWhen, standing, TODO_MAX, type Change, type Todo, type TodoItem } from '#lib/todos.ts';

const ID = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
const DATE = z.string().refine(isRealDate, 'That day can’t be read.');
const TIME = z.string().regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'That time can’t be read.');
export const REPEAT = z.discriminatedUnion('kind', [
	z.object({ kind: z.literal('every'), every: z.number().int().min(1).max(365) }),
	z.object({ kind: z.literal('days'), days: z.array(z.number().int().min(0).max(6)).min(1).max(7) }),
	z.object({ kind: z.literal('month'), day: z.number().int().min(1).max(31) }),
	z.object({ kind: z.literal('year'), month: z.number().int().min(1).max(12), day: z.number().int().min(1).max(31) })
]);
const TEXT = z.string().transform((s) => s.replace(/\s+/g, ' ').trim().slice(0, TODO_MAX)).pipe(z.string().min(1, 'Write what there is to do first.'));
const LINES = z.array(z.object({ id: ID, text: TEXT }));
const WHEN = { date: DATE.nullable(), by: z.boolean(), time: TIME.nullable(), someday: z.boolean(), repeat: REPEAT.nullable() };
const AT = z.number().int().positive();

const CHANGE = z.discriminatedUnion('do', [
	z.object({ do: z.literal('add'), todo: z.object({ id: ID, text: TEXT, ...WHEN, items: LINES, at: AT }) }),
	z.object({
		do: z.literal('set'),
		id: ID,
		set: z.object({ text: TEXT.optional(), when: z.object(WHEN).optional(), kept: z.literal(true).optional(), list: z.literal(true).optional(), done: z.boolean().optional() })
	}),
	z.object({ do: z.literal('tick'), id: ID, item: ID, done: z.boolean() }),
	z.object({ do: z.literal('lines'), id: ID, items: LINES.min(1) }),
	z.object({ do: z.literal('unline'), id: ID, item: ID }),
	z.object({ do: z.literal('reline'), id: ID, item: ID, text: TEXT }),
	z.object({ do: z.literal('untick'), id: ID }),
	z.object({ do: z.literal('stow'), id: ID, done: ID.optional() }),
	z.object({ do: z.literal('drop'), id: ID }),
	z.object({
		do: z.literal('put'),
		todo: z.object({ id: ID, text: TEXT, ...WHEN, since: DATE, kept: DATE.nullable(), list: z.boolean(), doneOn: DATE.nullable(), items: z.array(z.object({ id: ID, text: TEXT, done: z.boolean() })), at: AT }),
		without: ID.optional()
	})
]);

/** So many open ones are kept; past this the box says so. */
export const OPEN_MAX = 1000;

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];
type Row = typeof todo.$inferSelect;
function whole(rows: Row[]): Todo[] {
	const items = new Map<string, TodoItem[]>();
	const ids = rows.filter((r) => r.list).map((r) => r.id);
	for (let i = 0; i < ids.length; i += 500)
		for (const it of db.select().from(todoItem).where(inArray(todoItem.todoId, ids.slice(i, i + 500))).orderBy(asc(todoItem.sortOrder), asc(todoItem.id)).all())
			items.set(it.todoId, [...(items.get(it.todoId) ?? []), { id: it.id, text: it.text, done: it.done }]);
	return rows.map((r) => ({ id: r.id, text: r.text, date: r.date, by: r.dueBy, time: r.time, someday: r.someday, since: r.since, kept: r.keptOn, list: r.list, repeat: r.repeat, doneOn: r.doneOn, items: items.get(r.id) ?? [], at: r.createdAt.getTime() }));
}
const mine = (accountId: string, id: string) => and(eq(todo.id, id), eq(todo.accountId, accountId));

/** Writes one as it is now, over what it was: only what differs, so a change on another device to the rest of it stays. */
function write(tx: Tx, accountId: string, was: Todo | null, now: Todo | null) {
	if (!now) return void (was && tx.delete(todo).where(mine(accountId, was.id)).run());
	const cells = (t: Todo) => ({ text: t.text, date: t.date, dueBy: t.by, time: t.time, someday: t.someday, since: t.since, keptOn: t.kept, list: t.list, repeat: t.repeat, doneOn: t.doneOn });
	const next = cells(now);
	if (!was) tx.insert(todo).values({ id: now.id, accountId, ...next, createdAt: new Date(now.at) }).run();
	else {
		const before = cells(was);
		const set = Object.fromEntries(Object.entries(next).filter(([k, v]) => JSON.stringify(v) !== JSON.stringify(before[k as keyof typeof before])));
		// Another day or time asks for its reminder again.
		if ('date' in set || 'time' in set) set.reminded = null;
		if (Object.keys(set).length) tx.update(todo).set(set).where(mine(accountId, now.id)).run();
	}
	const had = new Map((was?.items ?? []).map((i, n) => [i.id, { ...i, n }]));
	now.items.forEach((i, n) => {
		const h = had.get(i.id);
		had.delete(i.id);
		if (!h) tx.insert(todoItem).values({ id: i.id, todoId: now.id, text: i.text, done: i.done, sortOrder: n }).run();
		else if (h.text !== i.text || h.done !== i.done || h.n !== n) tx.update(todoItem).set({ text: i.text, done: i.done, sortOrder: n }).where(eq(todoItem.id, i.id)).run();
	});
	if (had.size) tx.delete(todoItem).where(and(eq(todoItem.todoId, now.id), inArray(todoItem.id, [...had.keys()]))).run();
}

/**
 * Make a change: what it is after (null: deleted), or a sentence that says why not. `gone`: there is none to change.
 * `past` says whether a time of `today` has gone by: one set then reminds no one.
 */
export function changeTodo(accountId: string, raw: unknown, today: string, clock = Date.now(), past: (time: string) => boolean = () => false): { now: Todo | null } | { error: string; gone?: true } {
	const p = CHANGE.safeParse(raw);
	if (!p.success) return { error: p.error.issues[0].message };
	const c = p.data as Change;
	const id = idOf(c);
	const there = db.select({ accountId: todo.accountId }).from(todo).where(eq(todo.id, id)).get();
	if (there && there.accountId !== accountId) return { error: 'It is no longer there.', gone: true };
	const saved = getTodo(accountId, id);
	const was = saved && standing(saved, today);
	if (!was && c.do !== 'add' && c.do !== 'put') return c.do === 'drop' ? { now: null } : { error: 'It is no longer there.', gone: true };
	if (c.do === 'add') {
		if (was) return { now: was };
		const n = db.select({ n: sql<number>`count(*)` }).from(todo).where(and(eq(todo.accountId, accountId), isNull(todo.doneOn))).get()!.n;
		if (n >= OPEN_MAX) return { error: `${OPEN_MAX} to-dos are open. Finish or delete some first.` };
		// Written offline, it keeps its place; a clock that runs ahead doesn't hold the end.
		c.todo.at = Math.min(c.todo.at, clock);
	}
	const now = after(was, c, today);
	if (now && now.items.length > ITEMS_MAX) return { error: `A list holds at most ${ITEMS_MAX}.` };
	if (now) {
		// A line's id another to-do holds is nobody's to take: it gets a new one.
		const fresh = now.items.map((i) => i.id).filter((i) => !was?.items.some((h) => h.id === i));
		const taken = new Set(fresh.length ? db.select({ id: todoItem.id }).from(todoItem).where(inArray(todoItem.id, fresh)).all().map((x) => x.id) : []);
		now.items = now.items.map((i) => (taken.has(i.id) ? { ...i, id: randomUUID() } : i));
	}
	const copy = leaves(was, c, today);
	db.transaction((tx) => {
		// The day it stands for is saved once something is said about its day.
		write(tx, accountId, saved, now && was && sameWhen(was, now) ? { ...now, date: saved!.date, since: saved!.since, kept: saved!.kept } : now);
		// What a used list leaves behind; the Undo of putting it away takes it out again.
		if (copy && !tx.select({ id: todo.id }).from(todo).where(eq(todo.id, copy.id)).get()) write(tx, accountId, null, copy);
		if (c.do === 'put' && c.without) tx.delete(todo).where(mine(accountId, c.without)).run();
		if (now?.time && now.date === today && (was?.time !== now.time || was.date !== today) && past(now.time)) tx.update(todo).set({ reminded: reminderOf(now) }).where(mine(accountId, id)).run();
	});
	return { now };
}

/**
 * The day has turned: each repeating to-do ticked on an earlier day comes back on its next day, its list unticked. The
 * done one stays in History. The next one's id and day are worked out from the done one's, so two devices make the same.
 */
function comeBack(accountId: string, today: string) {
	const due = whole(db.select().from(todo).where(and(eq(todo.accountId, accountId), isNotNull(todo.repeat), lt(todo.doneOn, today))).all());
	if (!due.length) return;
	db.transaction((tx) => {
		for (const r of due)
			carriesOver([{ table: 'todo', key: [r.id] }, ...r.items.map((i) => ({ table: 'todo_item', key: [i.id] }))], () => {
				const done = standing(r, today);
				const date = nextDay(done.repeat!, done.date ?? done.doneOn!, done.doneOn!);
				const next = (id: string) => uuidv5(`${id}|next`);
				if (!tx.select({ id: todo.id }).from(todo).where(eq(todo.id, next(r.id))).get())
					write(tx, accountId, null, { ...r, id: next(r.id), date, since: date, kept: null, doneOn: null, items: r.items.map((i) => ({ ...i, id: next(i.id), done: false })) });
				write(tx, accountId, r, { ...done, repeat: null });
			});
	});
}

/** Every one still open, and those ticked today, as they were written. */
export function loadTodos(accountId: string, today: string): Todo[] {
	comeBack(accountId, today);
	return whole(
		db
			.select()
			.from(todo)
			.where(and(eq(todo.accountId, accountId), or(isNull(todo.doneOn), eq(todo.doneOn, today))))
			.orderBy(asc(todo.createdAt), asc(todo.id))
			.all()
	).map((t) => standing(t, today));
}
/** One as it is saved. */
export const getTodo = (accountId: string, id: string): Todo | null => whole(db.select().from(todo).where(mine(accountId, id)).all())[0] ?? null;

/** What a reminder went out for: a repeating one asks again on its next day. */
const reminderOf = (t: Todo) => `${t.date} ${t.time}`;
/** This one's reminder is being sent: true for the first to say so, so it goes out once. */
export const claimReminder = (t: Todo): boolean => db.update(todo).set({ reminded: reminderOf(t) }).where(and(eq(todo.id, t.id), or(isNull(todo.reminded), ne(todo.reminded, reminderOf(t))))).run().changes === 1;

/** What was done in the week before `today`, the last day first: for the card's Done lately. */
export const doneLately = (accountId: string, today: string): Todo[] => Object.entries(todosDone(accountId, addDays(today, -7), addDays(today, -1))).sort(([a], [b]) => (a < b ? 1 : -1)).flatMap(([, l]) => l);

/** What was done, by day, between two dates (inclusive), for History. */
export function todosDone(accountId: string, from: string, to: string): Record<string, Todo[]> {
	const out: Record<string, Todo[]> = {};
	for (const t of whole(db.select().from(todo).where(and(eq(todo.accountId, accountId), gte(todo.doneOn, from), lte(todo.doneOn, to))).orderBy(asc(todo.createdAt), asc(todo.id)).all())) (out[t.doneOn!] ??= []).push(standing(t, to));
	return out;
}
