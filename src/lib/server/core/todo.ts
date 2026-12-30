// todo_add, todos, todo_change and todo_remove: to-dos from outside the app's own box, checked and saved exactly as ones
// written there (server/todos.ts). They are the person's own words, so reading or changing them needs notes access, as
// notes do. They belong to no habit: a key made for some habits only has none.
import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { db } from '../db';
import { changeTodo, getTodo, loadTodos, REPEAT, todosDone } from '../todos';
import { getSettings, getViews } from '../settings';
import { timeIn } from '../today';
import { addDays, type ISODate } from '#lib/engine/dates.ts';
import { dayOrder } from '#lib/engine/day.ts';
import { isRealDate } from '#lib/engine/backfill.ts';
import { ITEMS_MAX, repeatWords, shape, standing, TODO_MAX, type Change, type Todo, type TodoSet } from '#lib/todos.ts';
import { isHidden } from '#lib/views.ts';
import { ActionError, requireScope, type Actor, type Scope } from './actor';
import { brief } from './brief';
import { todayFor } from './log';

const line = z.string().trim().min(1).max(TODO_MAX);
export const todoInput = z.object({
	text: line.describe('What there is to do, without its day: "Call the dentist".'),
	date: z.string().max(20).optional().describe('YYYY-MM-DD, "today" or "tomorrow". Left out: any day, on the To-dos card until it is done.'),
	by: z.boolean().optional().describe('With date: to do by that day, not on it.'),
	time: z.string().max(5).optional().describe('HH:MM, with date. It reminds then.'),
	someday: z.boolean().optional().describe('Put away under Someday instead of a day.'),
	repeat: REPEAT.optional().describe('How it comes back once done: every (days), days (0 is Monday), month or year.'),
	items: z.array(line).max(ITEMS_MAX).optional().describe('Lines to tick inside it, as on a shopping list.')
});

/** Whether a time of today has gone by, for this account: a to-do set for one then reminds no one. */
export function goneBy(accountId: string, tz?: string): (time: string) => boolean {
	const { timeZone, dayStart = '00:00' } = getSettings(accountId);
	const now = dayOrder(timeIn(tz || timeZone), dayStart);
	return (time) => dayOrder(time, dayStart) <= now;
}

function allowed(actor: Actor, ...scopes: Scope[]) {
	for (const s of scopes) requireScope(actor, s);
	if (actor.habitIds) throw new ActionError('forbidden', 'To-dos need a key that may see every habit.');
	if (isHidden(getViews(actor.accountId), 'todos')) throw new ActionError('conflict', 'To-dos are switched off in Settings › Features.');
}

function dayAhead(given: string | undefined, today: ISODate): ISODate | null {
	if (!given) return null;
	const date = given === 'today' ? today : given === 'tomorrow' ? addDays(today, 1) : given;
	if (!isRealDate(date)) throw new ActionError('invalid', `“${given}” is not a date. Use YYYY-MM-DD.`);
	if (date < today) throw new ActionError('invalid', `${date} has gone by. Today is ${today}.`);
	return date;
}

/** Add a to-do. The answer is the to-do as it was saved. */
export function addTodo(actor: Actor, input: z.infer<typeof todoInput>): { todo: Omit<Todo, 'items'> & { items: string[] } } {
	allowed(actor, 'log');
	const today = todayFor(actor);
	const date = dayAhead(input.date, today);
	if (input.time && !date && !input.repeat) throw new ActionError('invalid', 'A time needs a date.');
	const todo = {
		id: randomUUID(),
		text: input.text,
		date,
		by: !!input.by,
		time: input.time ?? null,
		someday: !!input.someday,
		repeat: input.repeat ?? null,
		items: (input.items ?? []).map((text) => ({ id: randomUUID(), text })),
		at: Date.now()
	};
	const r = changeTodo(actor.accountId, { do: 'add', todo }, today, Date.now(), goneBy(actor.accountId, actor.tz));
	if ('error' in r) throw new ActionError('invalid', r.error);
	const now = r.now!;
	return { todo: { ...now, items: now.items.map((i) => i.text) } };
}

// ---------- reading ----------

/** One as an answer gives it: what it says about itself, and nothing about what it doesn't have. */
function told(t: Todo) {
	return {
		id: t.id,
		text: t.text,
		...(t.date ? { [t.by ? 'by' : 'date']: t.date } : {}),
		...(t.time ? { time: t.time } : {}),
		...(t.someday ? { someday: true } : {}),
		...(t.repeat ? { repeat: t.repeat, repeats: repeatWords(t.repeat) } : {}),
		...(t.doneOn ? { doneOn: t.doneOn } : {}),
		...(t.list ? { items: t.items.map((i, n) => ({ line: n + 1, text: i.text, done: i.done })) } : {})
	};
}

/** The to-dos as the card and its Later show them; with a range of days also what was done in it. */
export function readTodos(actor: Actor, range: { from: string; to: string } | null) {
	allowed(actor, 'read', 'notes');
	const today = todayFor(actor);
	const s = shape(loadTodos(actor.accountId, today), today);
	const done = range && Object.entries(todosDone(actor.accountId, range.from, range.to)).sort(([a], [b]) => (a < b ? 1 : -1));
	return {
		date: today,
		today: s.today.map(told),
		anyDay: s.any.map(told),
		older: s.older.map(told),
		later: s.later.map(({ waits, todos }) => ({ waits, todos: todos.map(told) })),
		...(s.ask ? { asks: { id: s.ask.id, text: s.ask.text } } : {}),
		...(done ? { done: done.map(([date, todos]) => ({ date, todos: todos.map(told) })) } : {})
	};
}

/** Whether an answer about a day may tell of its to-dos. */
export const readsTodos = (actor: Actor): boolean => actor.scopes.has('notes') && !actor.habitIds && !isHidden(getViews(actor.accountId), 'todos');

/** The to-dos done on a day, as `record` tells of it; none for a key that may not read them. */
export function todosDoneOn(actor: Actor, date: ISODate) {
	if (!readsTodos(actor)) return [];
	return (todosDone(actor.accountId, date, date)[date] ?? []).map(told);
}

// ---------- changing ----------

export const todoChangeInput = z.object({
	todo: z.string().min(1).max(80).describe('Its id, from todos or todo_add.'),
	done: z.boolean().optional(),
	text: line.optional(),
	date: z.string().max(20).nullable().optional().describe('YYYY-MM-DD, "today" or "tomorrow"; null: any day.'),
	by: z.boolean().optional().describe('To do by its date, not on it.'),
	time: z.string().max(5).nullable().optional().describe('HH:MM; null: none.'),
	someday: z.boolean().optional(),
	repeat: brief(REPEAT.describe('A repeat.'), 'As todo_add takes it.').nullable().optional().describe('null: no more.'),
	keep: z.literal(true).optional().describe('Answers `asks`: it stays, and is asked about again in two weeks.'),
	items: z
		.array(z.object({ line: z.union([z.number().int().min(1), line]).optional(), text: line.optional(), done: z.boolean().optional(), remove: z.boolean().optional() }))
		.max(ITEMS_MAX)
		.optional()
		.describe('Lines of its list. line: its number or words; without it, text is a new line.'),
	list: z.enum(['untick', 'putAway']).optional().describe('untick every line, or put the list away unticked for next time.')
});

/** Its day, time, Someday and repeat with what is given put in: they go together, so what one rules out goes. */
function whenOf(t: Todo, i: z.infer<typeof todoChangeInput>, today: ISODate): TodoSet['when'] {
	if ([i.date, i.by, i.time, i.someday, i.repeat].every((x) => x === undefined)) return undefined;
	if (i.someday && (i.date || i.time || i.repeat)) throw new ActionError('invalid', 'Someday has no day, time or repeat: send one or the other.');
	const date = i.date === undefined ? t.date : i.date === null ? null : dayAhead(i.date, today);
	const when = {
		date,
		by: i.by ?? t.by,
		// Without a day of its own there is nothing to remind on or to repeat from.
		time: i.time === undefined ? (i.date === null ? null : t.time) : i.time,
		repeat: i.repeat === undefined ? (i.date === null ? null : t.repeat) : i.repeat,
		someday: i.someday ?? (t.someday && !date && !i.repeat)
	};
	if (when.time && !when.date && !when.repeat) throw new ActionError('invalid', 'A time needs a date.');
	const same = (['date', 'by', 'time', 'someday', 'repeat'] as const).every((k) => JSON.stringify(when[k]) === JSON.stringify(t[k]));
	return same ? undefined : when;
}

/** The changes to a list's lines, each found as the list was when the call came. */
function lineChanges(t: Todo, items: NonNullable<z.infer<typeof todoChangeInput>['items']>): Change[] {
	const id = t.id;
	const low = (s: string) => s.trim().toLowerCase();
	return items.flatMap(({ line: ref, text, done, remove }): Change[] => {
		if (ref === undefined) {
			if (!text || remove) throw new ActionError('invalid', 'Say which line (its number or words), or give text for a new one.');
			const item = randomUUID();
			return [{ do: 'lines', id, items: [{ id: item, text }] }, ...(done ? [{ do: 'tick' as const, id, item, done }] : [])];
		}
		const hits = typeof ref === 'number' ? t.items.slice(ref - 1, ref) : t.items.filter((x) => low(x.text) === low(ref));
		if (hits.length !== 1) throw new ActionError(hits.length ? 'conflict' : 'not_found', `${hits.length ? 'More than one line says' : 'No line'} “${ref}”. ${t.items.length ? `Its lines: ${t.items.map((x, n) => `${n + 1}. ${x.text}`).join('; ')}.` : 'It has no lines.'}`);
		const item = hits[0].id;
		if (remove) return [{ do: 'unline', id, item }];
		return [...(text === undefined ? [] : [{ do: 'reline' as const, id, item, text }]), ...(done === undefined ? [] : [{ do: 'tick' as const, id, item, done }])];
	});
}

/** Change one to-do, all of it or nothing. `left` is the done copy a used list leaves behind when it is put away. */
export function changeTodoBy(actor: Actor, input: z.infer<typeof todoChangeInput>) {
	allowed(actor, 'log', 'notes');
	const today = todayFor(actor);
	return db.transaction(() => {
		const saved = getTodo(actor.accountId, input.todo);
		if (!saved) throw new ActionError('not_found', 'No to-do with that id. todos lists them.');
		const was = standing(saved, today);
		const id = was.id;
		const when = whenOf(was, input, today);
		const set: TodoSet = {
			...(input.text === undefined ? {} : { text: input.text }),
			...(when ? { when } : {}),
			...(input.keep ? { kept: true } : {}),
			...(input.done === undefined || input.done === !!was.doneOn ? {} : { done: input.done })
		};
		const changes: Change[] = [...(Object.keys(set).length ? [{ do: 'set' as const, id, set }] : []), ...lineChanges(was, input.items ?? [])];
		const run = (c: Change) => {
			const r = changeTodo(actor.accountId, c, today, Date.now(), goneBy(actor.accountId, actor.tz));
			if ('error' in r) throw new ActionError('gone' in r ? 'not_found' : 'invalid', r.error);
			return r.now!;
		};
		let now = changes.reduce((_, c) => run(c), was);
		let left: string | undefined;
		if (input.list) {
			if (!now.list) throw new ActionError('invalid', `“${now.text}” is no list: it has no lines.`);
			if (input.list === 'putAway' && (now.doneOn || now.items.some((i) => i.done))) left = randomUUID();
			now = run(input.list === 'untick' ? { do: 'untick', id } : { do: 'stow', id, ...(left ? { done: left } : {}) });
		} else if (!changes.length && Object.keys(input).every((k) => k === 'todo')) throw new ActionError('invalid', 'Say what to change: done, text, date, by, time, someday, repeat, keep, items or list.');
		return { todo: told(now), before: told(was), changed: JSON.stringify(now) !== JSON.stringify(was), ...(left ? { left } : {}) };
	});
}

/** Remove one by its id. Who may read to-dos is told what it was, so it can be added again. */
export function removeTodo(actor: Actor, id: string) {
	allowed(actor, 'log');
	const today = todayFor(actor);
	const was = getTodo(actor.accountId, id);
	if (!was) throw new ActionError('not_found', 'No to-do with that id.');
	const r = changeTodo(actor.accountId, { do: 'drop', id }, today);
	if ('error' in r) throw new ActionError('gone' in r ? 'not_found' : 'invalid', r.error);
	return { removed: id, ...(actor.scopes.has('notes') ? { was: told(standing(was, today)) } : {}) };
}
