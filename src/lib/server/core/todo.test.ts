// To-dos from an assistant or a key (core/todo.ts): one it adds is one like any written in the app, and what the card does
// with one, it can too.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '../db';
import { todo } from '../db/schema';
import { createAccount } from '../auth';
import { getViews, saveSettings, saveViews } from '../settings';
import { userToday } from '../today';
import { changeTodo, getTodo, loadTodos } from '../todos';
import { addTemplate } from '../repo/templates';
import { galleryItem } from '#lib/gallery/index.ts';
import { addDays } from '#lib/engine/dates.ts';
import type { Todo } from '#lib/todos.ts';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { actorForKey, createKey } from './tokens';

let me: string;
let app: Actor;
let today: string;
const add = (input: unknown, a: Actor = app) => (runAction(a, 'todo_add', input) as { todo: Todo }).todo;
const key = (scopes: string[], habitIds: string[] | null = null) => {
	const k = createKey(me, { name: scopes.join(), scopes: scopes as never, habitIds });
	if ('error' in k) throw new Error(k.error);
	return actorForKey(k.secret)!;
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('todo-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});
beforeEach(() => void db.delete(todo).run());

describe('todo_add', () => {
	it('adds one for a day, by a day, for any day, and for Someday', () => {
		expect(add({ text: 'Call the dentist', date: 'tomorrow', time: '15:00' })).toMatchObject({ text: 'Call the dentist', date: addDays(today, 1), time: '15:00', by: false, someday: false });
		expect(add({ text: 'Return the parcel', date: addDays(today, 5), by: true })).toMatchObject({ date: addDays(today, 5), by: true });
		expect(add({ text: 'Buy milk' })).toMatchObject({ date: null, someday: false });
		expect(add({ text: 'Learn to juggle', someday: true })).toMatchObject({ date: null, someday: true });
		expect(loadTodos(me, today).map((t) => t.text)).toEqual(['Call the dentist', 'Return the parcel', 'Buy milk', 'Learn to juggle']);
	});
	it('makes a list, and one that comes back', () => {
		expect(add({ text: 'Shopping', items: ['Milk', 'Eggs', 'Bread'] })).toMatchObject({ list: true, items: ['Milk', 'Eggs', 'Bread'] });
		expect(add({ text: 'Put the bins out', time: '19:00', repeat: { kind: 'every', every: 7 } })).toMatchObject({ date: today, time: '19:00', repeat: { kind: 'every', every: 7 } });
	});
	it('says what is wrong, and adds nothing', () => {
		expect(() => add({ text: ' ' })).toThrow();
		expect(() => add({ text: 'a', date: 'friday' })).toThrow(/not a date/);
		expect(() => add({ text: 'a', date: addDays(today, -1) })).toThrow(/has gone by/);
		expect(() => add({ text: 'a', time: '15:00' })).toThrow(/needs a date/);
		expect(() => add({ text: 'a', date: 'today', time: '25:00' })).toThrow(/time can’t be read/);
		expect(() => add({ text: 'a', due: 'today' })).toThrow(/Unknown argument “due”/);
		expect(loadTodos(me, today)).toEqual([]);
	});
	it('is refused while To-dos are switched off, as nobody would see it', () => {
		saveViews(me, { ...getViews(me), hidden: ['todos'] });
		expect(() => add({ text: 'Buy milk' })).toThrow(/switched off/);
		saveViews(me, { ...getViews(me), hidden: [] });
	});
	it('needs Log access, and a key for every habit', () => {
		expect(add({ text: 'Buy milk' }, key(['log'])).text).toBe('Buy milk');
		expect(() => add({ text: 'Buy milk' }, key(['read']))).toThrow(/can't/);
		const r = addTemplate(me, galleryItem('drink-water')!.template, { today, answers: { glasses: 8 } });
		if ('error' in r) throw new Error(r.error);
		expect(() => add({ text: 'Buy milk' }, key(['log'], [r.habitId]))).toThrow(/every habit/);
	});
});

describe('todo_remove', () => {
	it('takes back the one it names, and only that one', () => {
		add({ text: 'Buy milk' });
		const { id } = add({ text: 'Buy bread' });
		expect(runAction(app, 'todo_remove', { todo: id })).toEqual({ removed: id, was: { id, text: 'Buy bread' } });
		expect(loadTodos(me, today).map((t) => t.text)).toEqual(['Buy milk']);
		expect(() => runAction(app, 'todo_remove', { todo: 'milk' })).toThrow(/No to-do with that id/);
	});
	it('doesn’t say what it was to a key that may not read to-dos', () => {
		const { id } = add({ text: 'Buy bread' });
		expect(runAction(key(['log']), 'todo_remove', { todo: id })).toEqual({ removed: id });
	});
});

describe('todos', () => {
	type Read = Record<'today' | 'anyDay' | 'older', { id: string; text: string }[]> & { later: { waits: string; todos: { text: string }[] }[]; asks?: object; done?: object };
	const read = (input: object = {}, a: Actor = app) => runAction(a, 'todos', input) as Read;
	const long = (text: string, days: number) => {
		const { id } = add({ text });
		db.update(todo).set({ since: addDays(today, -days) }).where(eq(todo.id, id)).run();
		return id;
	};

	it('says what stands on the card, what waits under Later, and which one the card asks about', () => {
		add({ text: 'Call the dentist', date: 'today', time: '15:00' });
		add({ text: 'Return the parcel', date: addDays(today, 5), by: true });
		add({ text: 'Water the plants', date: addDays(today, 3), repeat: { kind: 'every', every: 7 } });
		add({ text: 'Learn to juggle', someday: true });
		const old = [long('Sort photos', 20), long('Fix the lamp', 9)];
		const r = read();
		expect(r.today).toEqual([{ id: expect.any(String), text: 'Call the dentist', date: today, time: '15:00' }]);
		expect(r.anyDay).toEqual([{ id: expect.any(String), text: 'Return the parcel', by: addDays(today, 5) }]);
		expect(r.older.map((t) => t.id).sort()).toEqual([...old].sort());
		expect(r.later.map((l) => [l.waits, ...l.todos.map((t) => t.text)])).toEqual([[addDays(today, 3), 'Water the plants'], ['someday', 'Learn to juggle']]);
		expect(r.later[0].todos[0]).toMatchObject({ repeats: 'every week' });
		expect(r.asks).toEqual({ id: old[0], text: 'Sort photos' });
		expect(r).not.toHaveProperty('done');
	});
	it('says what was done in a range of days, as History does', () => {
		const { id } = add({ text: 'Buy milk' });
		runAction(app, 'todo_change', { todo: id, done: true });
		expect(read({ days: 7 }).done).toEqual([{ date: today, todos: [{ id, text: 'Buy milk', doneOn: today }] }]);
		expect(runAction(app, 'record', { ref: `day:${today}` })).toMatchObject({ todosDone: [{ text: 'Buy milk' }] });
		expect(runAction(key(['read']), 'record', { ref: `day:${today}` })).not.toHaveProperty('todosDone');
	});
	it('needs Notes access, and a key for every habit', () => {
		expect(read({}, key(['read', 'notes']))).toMatchObject({ today: [] });
		expect(() => read({}, key(['read', 'log']))).toThrow(/can't/);
		expect(() => read({}, key(['notes']))).toThrow(/can't/);
		const r = addTemplate(me, galleryItem('reading')!.template, { today, answers: { pages: 10 } });
		if ('error' in r) throw new Error(r.error);
		expect(() => read({}, key(['read', 'notes'], [r.habitId]))).toThrow(/every habit/);
	});
});

describe('todo_change', () => {
	const change = (id: string, input: object, a: Actor = app) => runAction(a, 'todo_change', { todo: id, ...input }) as { todo: Record<string, unknown>; before: object; changed: boolean; left?: string };

	it('ticks one, and opens it again', () => {
		const { id } = add({ text: 'Buy milk' });
		expect(change(id, { done: true })).toMatchObject({ todo: { doneOn: today }, before: { id, text: 'Buy milk' }, changed: true });
		expect(change(id, { done: true }).changed).toBe(false);
		expect(change(id, { done: false }).todo).toEqual({ id, text: 'Buy milk' });
	});
	it('changes its words, day, time and repeat, and leaves the rest', () => {
		const { id } = add({ text: 'Call', date: 'tomorrow', time: '15:00' });
		expect(change(id, { text: 'Call the bank' }).todo).toEqual({ id, text: 'Call the bank', date: addDays(today, 1), time: '15:00' });
		expect(change(id, { date: addDays(today, 3) }).todo).toMatchObject({ date: addDays(today, 3), time: '15:00' });
		expect(change(id, { by: true }).todo).toMatchObject({ by: addDays(today, 3), time: '15:00' });
		expect(change(id, { repeat: { kind: 'month', day: 1 }, by: false }).todo).toMatchObject({ repeats: 'every month on the 1st' });
		expect(change(id, { repeat: null, time: null }).todo).toEqual({ id, text: 'Call the bank', date: addDays(today, 3) });
		expect(change(id, { date: null }).todo).toEqual({ id, text: 'Call the bank' });
		expect(change(id, { someday: true }).todo).toEqual({ id, text: 'Call the bank', someday: true });
		// A day takes it out of Someday.
		expect(change(id, { date: 'today' }).todo).toEqual({ id, text: 'Call the bank', date: today });
	});
	it('ticks, adds, rewords and takes off lines, found as they were when the call came', () => {
		const { id } = add({ text: 'Shopping', items: ['Milk', 'Eggs', 'Bread'] });
		const { todo: now } = change(id, { items: [{ line: 1, remove: true }, { line: 2, done: true }, { line: 'bread', text: 'Rye bread' }, { text: 'Butter' }] });
		expect(now.items).toEqual([{ line: 1, text: 'Eggs', done: true }, { line: 2, text: 'Rye bread', done: false }, { line: 3, text: 'Butter', done: false }]);
		expect(change(id, { list: 'untick' }).todo.items).toMatchObject([{ done: false }, { done: false }, { done: false }]);
	});
	it('puts a used list away for next time, and what it leaves done stays in History', () => {
		const { id } = add({ text: 'Shopping', items: ['Milk', 'Eggs'] });
		const r = change(id, { items: [{ line: 1, done: true }], list: 'putAway' });
		expect(r.todo).toMatchObject({ someday: true, items: [{ done: false }, { done: false }] });
		expect(getTodo(me, r.left!)).toMatchObject({ text: 'Shopping', doneOn: today });
		expect((runAction(app, 'todos', {}) as { later: object[] }).later).toMatchObject([{ waits: 'lists', todos: [{ id }] }]);
	});
	it('keeps one the card asks about', () => {
		const { id } = add({ text: 'Sort photos' });
		db.update(todo).set({ since: addDays(today, -20) }).where(eq(todo.id, id)).run();
		expect(change(id, { keep: true }).changed).toBe(true);
		expect(runAction(app, 'todos', {})).not.toHaveProperty('asks');
	});
	it('does all of it or nothing, and says what is wrong', () => {
		const { id } = add({ text: 'Shopping', items: ['Milk', 'Milk'] });
		const as = JSON.stringify(getTodo(me, id));
		expect(() => change(id, { text: 'Groceries', items: [{ line: 5, done: true }] })).toThrow(/No line “5”. Its lines: 1. Milk; 2. Milk\./);
		expect(() => change(id, { done: true, items: [{ line: 'milk', done: true }] })).toThrow(/More than one line/);
		expect(() => change(id, { items: [{ done: true }] })).toThrow(/Say which line/);
		expect(() => change(id, { someday: true, date: 'today' })).toThrow(/one or the other/);
		expect(() => change(id, { time: '10:00' })).toThrow(/needs a date/);
		expect(() => change(id, {})).toThrow(/Say what to change/);
		expect(() => change(id, { due: 'today' })).toThrow(/Unknown argument “due”/);
		expect(JSON.stringify(getTodo(me, id))).toBe(as);
		expect(() => change(add({ text: 'One' }).id, { list: 'untick' })).toThrow(/is no list/);
		expect(() => change('nope', { done: true })).toThrow(/No to-do with that id/);
	});
	it('needs Notes and Log access, and never another account’s', async () => {
		const { id } = add({ text: 'Buy milk' });
		expect(change(id, { done: true }, key(['log', 'notes'])).changed).toBe(true);
		expect(() => change(id, { done: false }, key(['log']))).toThrow(/can't/);
		expect(() => change(id, { done: false }, key(['read', 'notes']))).toThrow(/can't/);
		const other = appActor(await createAccount('todo-other', 'correct horse battery'));
		expect(() => change(id, { done: false }, other)).toThrow(/No to-do with that id/);
		expect(() => runAction(other, 'todo_remove', { todo: id })).toThrow(/No to-do with that id/);
	});
	it('changes one that comes back as it stands today', () => {
		const { id } = add({ text: 'Bins', date: 'today', repeat: { kind: 'every', every: 7 } });
		const long = getTodo(me, id)!;
		changeTodo(me, { do: 'put', todo: { ...long, date: addDays(today, -9), since: addDays(today, -9) } }, today);
		expect(change(id, { text: 'Put the bins out' }).todo).toMatchObject({ date: addDays(today, -2), text: 'Put the bins out' });
		expect(getTodo(me, id)).toMatchObject({ date: addDays(today, -9) });
	});
});
