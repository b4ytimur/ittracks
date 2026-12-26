// To-dos (todos.ts), against a real (in-memory) database: written, moved, ticked, listed and deleted, each change taken
// back whole by one Undo, never another account's, and carried by an export.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { todo } from './db/schema';
import { createAccount } from './auth';
import { appActor } from './core/actor';
import { exportJson, importReplace } from './core/export';
import { changeTodo, getTodo, loadTodos, todosDone } from './todos';
import { applyTo, type Change, type Repeat, type Todo } from '../todos';

const TODAY = '2027-01-14';
let me: string;
let other: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('todos', 'correct horse battery');
	other = await createAccount('todos-2', 'correct horse battery');
});
beforeEach(() => void db.delete(todo).run());

let clock = 1_800_000_000_000;
const fresh = (o: Record<string, unknown>) => ({ id: randomUUID(), date: null, by: false, time: null, someday: false, repeat: null, at: clock++, ...o, items: ((o.items as string[]) ?? []).map((text) => ({ id: randomUUID(), text })) });
const run = (c: unknown, today = TODAY, who = me) => changeTodo(who, c, today, clock);
const add = (o: Record<string, unknown>, today = TODAY) => (run({ do: 'add', todo: fresh(o) }, today) as { now: Todo }).now;
const mine = (day = TODAY) => loadTodos(me, day).map((t) => t.text);
const when = (o: Partial<{ date: string | null; by: boolean; time: string | null; someday: boolean; repeat: Repeat | null }>) => ({ date: null, by: false, time: null, someday: false, repeat: null, ...o });

describe('writing one', () => {
	it('keeps its words tidy, its day and its time', () => {
		expect(add({ text: '  call   mum ', date: '2027-01-15', time: '18:00' })).toMatchObject({ text: 'call mum', date: '2027-01-15', time: '18:00', someday: false, since: TODAY, list: false, doneOn: null, items: [] });
	});
	it('drops a time with no day, and a day on one for Someday', () => {
		expect(add({ text: 'a', time: '18:00' })).toMatchObject({ date: null, time: null });
		expect(add({ text: 'b', date: '2027-01-15', time: '18:00', someday: true })).toMatchObject({ date: null, time: null, someday: true });
	});
	it('is one when it is sent twice, and never takes another account’s', () => {
		const t = fresh({ text: 'a' });
		run({ do: 'add', todo: t });
		run({ do: 'add', todo: t });
		expect(mine()).toEqual(['a']);
		expect(run({ do: 'add', todo: { ...t, text: 'b' } }, TODAY, other)).toMatchObject({ gone: true });
		expect(getTodo(me, t.id)?.text).toBe('a');
	});
	it('says what is wrong', () => {
		const why = (o: Record<string, unknown>) => (run({ do: 'add', todo: fresh(o) }) as { error: string }).error;
		expect(why({ text: '  ' })).toBe('Write what there is to do first.');
		expect(why({ text: 'a', date: '2027-02-31' })).toBe('That day can’t be read.');
		expect(why({ text: 'a', date: TODAY, time: '25:00' })).toBe('That time can’t be read.');
	});
	it('goes after what is there, whatever the clock of the device says', () => {
		add({ text: 'ahead', at: clock + 1e9 });
		clock++;
		add({ text: 'next' });
		expect(mine()).toEqual(['ahead', 'next']);
	});
});

describe('changing one', () => {
	it('moves its day, time and Someday together, and back whole', () => {
		const t = add({ text: 'a', date: TODAY, time: '09:00' });
		expect(run({ do: 'set', id: t.id, set: { when: when({ someday: true }) } }, '2027-01-16')).toMatchObject({ now: { date: null, time: null, someday: true, since: '2027-01-16' } });
		run({ do: 'put', todo: t });
		expect(getTodo(me, t.id)).toEqual(t);
	});
	it('is ticked on the day it was, and stays there until the day is over', () => {
		const t = add({ text: 'a' });
		run({ do: 'set', id: t.id, set: { done: true } });
		// Ticked again the next day (a device that was offline): still done on the day it was.
		run({ do: 'set', id: t.id, set: { done: true } }, '2027-01-15');
		expect(getTodo(me, t.id)?.doneOn).toBe(TODAY);
		expect(mine()).toEqual(['a']);
		expect(mine('2027-01-15')).toEqual([]);
		expect(todosDone(me, '2027-01-01', TODAY)).toMatchObject({ [TODAY]: [{ text: 'a' }] });
		run({ do: 'set', id: t.id, set: { done: false } }, '2027-01-15');
		expect(mine('2027-01-15')).toEqual(['a']);
	});
	it('keeps its place when it is kept, and says when', () => {
		const t = add({ text: 'a' }, '2026-12-01');
		run({ do: 'set', id: t.id, set: { kept: true } });
		expect(getTodo(me, t.id)).toMatchObject({ since: '2026-12-01', kept: TODAY, date: null });
	});
	it('asks for its reminder again when its time moves, and only then', () => {
		const t = add({ text: 'a', date: TODAY, time: '09:00' });
		const reminded = () => db.select({ r: todo.reminded }).from(todo).get()!.r;
		db.update(todo).set({ reminded: 'sent' }).run();
		run({ do: 'set', id: t.id, set: { text: 'b' } });
		expect(reminded()).toBe('sent');
		run({ do: 'set', id: t.id, set: { when: when({ date: TODAY, time: '10:00' }) } });
		expect(reminded()).toBeNull();
	});
	it('leaves another account’s alone', () => {
		const t = add({ text: 'a', items: ['x', 'y'] });
		for (const c of [{ do: 'set', id: t.id, set: { text: 'b' } }, { do: 'lines', id: t.id, items: [{ id: randomUUID(), text: 'z' }] }, { do: 'drop', id: t.id }, { do: 'put', todo: { ...t, text: 'b' } }]) expect(run(c, TODAY, other)).toMatchObject({ gone: true });
		expect(getTodo(me, t.id)).toEqual(t);
	});
	it('says when it is gone; deleting it again is no error', () => {
		const t = add({ text: 'a' });
		run({ do: 'drop', id: t.id });
		expect(run({ do: 'drop', id: t.id })).toEqual({ now: null });
		expect(run({ do: 'set', id: t.id, set: { done: true } })).toMatchObject({ gone: true });
	});
});

describe('by a day', () => {
	it('is kept with its day, never with a repeat or without one', () => {
		const t = add({ text: 'card', date: '2027-01-20', by: true });
		expect(getTodo(me, t.id)).toMatchObject({ date: '2027-01-20', by: true });
		expect(run({ do: 'set', id: t.id, set: { when: when({ date: '2027-01-20', by: true, repeat: { kind: 'every', every: 7 } }) } })).toMatchObject({ now: { by: false } });
		expect(run({ do: 'set', id: t.id, set: { when: when({ by: true }) } })).toMatchObject({ now: { date: null, by: false } });
	});
});

describe('a list', () => {
	const pack = () => add({ text: 'Packing', items: ['socks', 'charger', 'passport'] });
	const lines = (id: string) => getTodo(me, id)!.items.map((i) => `${i.text}${i.done ? ' ✓' : ''}`);
	it('ticks, adds and takes off a line, each taken back', () => {
		const t = pack();
		expect(t.list).toBe(true);
		run({ do: 'tick', id: t.id, item: t.items[1].id, done: true });
		run({ do: 'lines', id: t.id, items: ['tent', 'stove'].map((text) => ({ id: randomUUID(), text })) });
		expect(lines(t.id)).toEqual(['socks', 'charger ✓', 'passport', 'tent', 'stove']);
		const was = getTodo(me, t.id);
		run({ do: 'unline', id: t.id, item: t.items[0].id });
		expect(lines(t.id)).toEqual(['charger ✓', 'passport', 'tent', 'stove']);
		run({ do: 'put', todo: was });
		expect(lines(t.id)).toEqual(['socks', 'charger ✓', 'passport', 'tent', 'stove']);
	});
	it('is unticked to use again, or put away for next time', () => {
		const t = pack();
		for (const i of t.items) run({ do: 'tick', id: t.id, item: i.id, done: true });
		run({ do: 'set', id: t.id, set: { done: true } });
		run({ do: 'untick', id: t.id });
		expect(getTodo(me, t.id)).toMatchObject({ doneOn: null, someday: false });
		expect(lines(t.id)).toEqual(['socks', 'charger', 'passport']);
		run({ do: 'stow', id: t.id });
		expect(getTodo(me, t.id)).toMatchObject({ someday: true, date: null });
	});
	it('put away after it was used stays in History as done, until that is undone', () => {
		const t = pack();
		run({ do: 'tick', id: t.id, item: t.items[0].id, done: true });
		const was = getTodo(me, t.id);
		const done = randomUUID();
		const day = (d: string) => (todosDone(me, d, d)[d] ?? []).filter((x) => x.text === 'Packing');
		const before = day(TODAY).length;
		run({ do: 'stow', id: t.id, done });
		expect(day(TODAY)).toHaveLength(before + 1);
		expect(getTodo(me, t.id)).toMatchObject({ someday: true, doneOn: null });
		// Sent twice, it is one.
		run({ do: 'stow', id: t.id, done });
		expect(day(TODAY)).toHaveLength(before + 1);
		run({ do: 'put', todo: was, without: done });
		expect(day(TODAY)).toHaveLength(before);
		expect(lines(t.id)).toEqual(['socks ✓', 'charger', 'passport']);
	});
	it('has a line said another way', () => {
		const t = pack();
		run({ do: 'reline', id: t.id, item: t.items[1].id, text: 'both chargers' });
		expect(lines(t.id)).toEqual(['socks', 'both chargers', 'passport']);
		expect(run({ do: 'reline', id: t.id, item: t.items[1].id, text: '  ' })).toHaveProperty('error');
	});
	it('holds a hundred lines and no more', () => {
		const t = add({ text: 'long', items: Array.from({ length: 99 }, (_, i) => `n${i}`) });
		expect(run({ do: 'lines', id: t.id, items: ['a', 'b'].map((text) => ({ id: randomUUID(), text })) })).toEqual({ error: 'A list holds at most 100.' });
		expect(getTodo(me, t.id)!.items).toHaveLength(99);
	});
	it('can’t touch another list’s line', () => {
		const a = pack();
		const b = pack();
		run({ do: 'tick', id: a.id, item: b.items[0].id, done: true });
		run({ do: 'unline', id: a.id, item: b.items[0].id });
		run({ do: 'lines', id: a.id, items: [{ id: b.items[0].id, text: 'mine' }] });
		expect(getTodo(me, b.id)).toEqual(b);
		expect(lines(a.id)).toEqual(['socks', 'charger', 'passport', 'mine']);
	});
});

describe('one that comes back', () => {
	const thursdays: Repeat = { kind: 'days', days: [3] };
	const bins = () => add({ text: 'Bins', repeat: thursdays, date: TODAY, time: '19:00', items: ['paper', 'glass'] });
	const done = (id: string) => run({ do: 'set', id, set: { done: true } });
	it('is there again on its next day once it was ticked, unticked and whole, and the done one stays in History', () => {
		const t = bins();
		run({ do: 'tick', id: t.id, item: t.items[0].id, done: true });
		done(t.id);
		// Today it only stands there ticked.
		expect(loadTodos(me, TODAY)).toHaveLength(1);
		const [next, ...none] = loadTodos(me, '2027-01-15');
		expect(none).toEqual([]);
		expect(next).toMatchObject({ text: 'Bins', date: '2027-01-21', time: '19:00', doneOn: null, repeat: thursdays, items: [{ text: 'paper', done: false }, { text: 'glass', done: false }] });
		expect(loadTodos(me, '2027-01-15')).toEqual([next]);
		expect(todosDone(me, TODAY, TODAY)[TODAY]).toMatchObject([{ text: 'Bins', repeat: null, items: [{ done: true }, { done: false }] }]);
	});
	it('stands for its latest day when nobody ticked it, once', () => {
		const t = bins();
		expect(loadTodos(me, '2027-01-20')).toMatchObject([{ id: t.id, date: TODAY }]);
		expect(loadTodos(me, '2027-01-30')).toMatchObject([{ id: t.id, date: '2027-01-28' }]);
	});
	it('keeps the day it was given until something is said about its day', () => {
		const t = bins();
		const day = '2027-01-22';
		const kept = () => getTodo(me, t.id);
		expect(loadTodos(me, day)).toMatchObject([{ date: '2027-01-21', since: '2027-01-21' }]);
		run({ do: 'set', id: t.id, set: { text: 'All bins' } }, day);
		run({ do: 'tick', id: t.id, item: t.items[0].id, done: true }, day);
		expect(kept()).toMatchObject({ text: 'All bins', date: TODAY, since: TODAY });
		// Kept a day late: until its next day comes.
		run({ do: 'set', id: t.id, set: { kept: true } }, day);
		expect(kept()).toMatchObject({ date: '2027-01-21', since: '2027-01-21', kept: day });
		expect(loadTodos(me, day)).toMatchObject([{ date: '2027-01-21', kept: day }]);
		expect(loadTodos(me, '2027-01-28')).toMatchObject([{ date: '2027-01-28', kept: null }]);
		run({ do: 'set', id: t.id, set: { when: when({ date: '2027-01-28', time: '20:00', repeat: thursdays }) } }, '2027-01-28');
		expect(kept()).toMatchObject({ date: '2027-01-28', time: '20:00', kept: null });
	});
	it('ticked late, was done for its latest day, and that is what History says and Undo brings back', () => {
		const t = bins();
		const day = '2027-01-22';
		const [stood] = loadTodos(me, day);
		run({ do: 'set', id: t.id, set: { done: true } }, day);
		expect(loadTodos(me, day)).toEqual([{ ...stood, doneOn: day }]);
		expect(todosDone(me, day, day)[day]).toEqual([{ ...stood, doneOn: day }]);
		run({ do: 'put', todo: stood }, day);
		expect(loadTodos(me, day)).toEqual([stood]);
		run({ do: 'set', id: t.id, set: { done: true } }, day);
		expect(loadTodos(me, '2027-01-23')).toMatchObject([{ date: '2027-01-28', doneOn: null }]);
		expect(todosDone(me, day, day)[day]).toEqual([{ ...stood, doneOn: day, repeat: null }]);
	});
	it('ticked before a long time away, stands for the latest day too', () => {
		done(bins().id);
		expect(loadTodos(me, '2027-02-20')).toMatchObject([{ date: '2027-02-18' }]);
	});
	it('stops when it is told to, or put off to Someday', () => {
		const t = bins();
		run({ do: 'set', id: t.id, set: { when: when({ date: TODAY }) } });
		done(t.id);
		expect(mine('2027-01-22')).toEqual([]);
		expect(add({ text: 'x', someday: true, repeat: thursdays })).toMatchObject({ repeat: null, someday: true });
	});
	it('said with no day, starts on the first of its days', () => {
		expect(add({ text: 'Plants', repeat: { kind: 'days', days: [6] } })).toMatchObject({ date: '2027-01-17' });
	});
});

it('comes back whole after a delete, in its place', () => {
	add({ text: 'first' });
	const t = add({ text: 'list', items: ['x', 'y'] });
	add({ text: 'last' });
	run({ do: 'drop', id: t.id });
	expect(mine()).toEqual(['first', 'last']);
	run({ do: 'put', todo: t });
	expect(mine()).toEqual(['first', 'list', 'last']);
	expect(getTodo(me, t.id)).toEqual(t);
});

it('the page makes of a change what the server saves', () => {
	let page: Todo[] = [];
	const both = (c: Change) => {
		page = applyTo(page, c, TODAY);
		run(c);
		expect(page).toEqual(loadTodos(me, TODAY));
	};
	const a = fresh({ text: 'a', items: ['x', 'y'] }) as never as Extract<Change, { do: 'add' }>['todo'];
	const b = fresh({ text: 'b', time: '10:00' }) as never as typeof a;
	const c = fresh({ text: 'c', date: '2027-01-20', time: '10:00' }) as never as typeof a;
	for (const t of [a, b, c]) both({ do: 'add', todo: t });
	both({ do: 'tick', id: a.id, item: a.items[0].id, done: true });
	both({ do: 'lines', id: b.id, items: [{ id: randomUUID(), text: 'z' }] });
	both({ do: 'set', id: c.id, set: { when: when({ repeat: { kind: 'month', day: 1 } }) } });
	both({ do: 'set', id: a.id, set: { done: true } });
	both({ do: 'stow', id: a.id });
	const was = page[1];
	both({ do: 'drop', id: b.id });
	both({ do: 'put', todo: was });
	both({ do: 'unline', id: a.id, item: a.items[1].id });
});

it('leaves another account’s lists alone when a file replaces everything', () => {
	const list = { do: 'add', todo: fresh({ text: 'Shopping', items: ['milk', 'bread'] }) };
	run(list, TODAY, other);
	add({ text: 'Packing', items: ['socks'] });
	const file = JSON.parse(JSON.stringify(exportJson(appActor(me))));
	importReplace(appActor(me), file);
	expect(getTodo(other, list.todo.id)?.items.map((i) => i.text)).toEqual(['milk', 'bread']);
	expect(loadTodos(me, TODAY).map((t) => t.items.map((i) => i.text))).toEqual([['socks']]);
});

it('is in an export and comes back from it, and is left out of one without notes', () => {
	const t = add({ text: 'groceries', date: '2027-01-15', items: ['oats', 'milk'] });
	const file = JSON.parse(JSON.stringify(exportJson(appActor(me))));
	run({ do: 'drop', id: t.id });
	importReplace(appActor(me), file);
	expect(loadTodos(me, TODAY)).toMatchObject([{ text: 'groceries', date: '2027-01-15', items: [{ text: 'oats' }, { text: 'milk' }] }]);
	const actor = appActor(me);
	const plain = exportJson({ ...actor, scopes: new Set([...actor.scopes].filter((x) => x !== 'notes')) });
	expect(plain.tables.todo).toEqual([]);
	expect(plain.tables.todoItem).toEqual([]);
});
