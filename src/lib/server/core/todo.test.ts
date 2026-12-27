// todo_add and todo_remove (core/todo.ts): a to-do from an assistant or a key is one like any written in the app.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '../db';
import { todo } from '../db/schema';
import { createAccount } from '../auth';
import { getViews, saveSettings, saveViews } from '../settings';
import { userToday } from '../today';
import { loadTodos } from '../todos';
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
		expect(runAction(app, 'todo_remove', { todo: id })).toEqual({ removed: id });
		expect(loadTodos(me, today).map((t) => t.text)).toEqual(['Buy milk']);
		expect(() => runAction(app, 'todo_remove', { todo: 'milk' })).toThrow();
	});
});
