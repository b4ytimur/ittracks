// The desktop app's reminders: one switch for this computer, each reminder a message to the shell,
// and the shell told when it has to keep running with no window open.
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, reminderSent } from './db/schema';
import { createAccount } from './auth';
import { getViews, saveSettings, saveViews } from './settings';
import { changeTodo, loadTodos } from './todos';
import { saveHabit } from './repo/habits';
import { hostNotifier } from './notify';
import { runReminders, snooze } from './reminders';
import { habitForm } from '#lib/forms.ts';
import type { HostCall, HostPort, ServerMsg } from '#lib/host/protocol.ts';

let me: string;
let run: string;
const sent: ServerMsg[] = [];
const port: HostPort = { send: (m) => void sent.push(m), call: async (_: HostCall) => null, onQuit: () => {} };
const at = (t: string, d = '2026-11-22') => new Date(`${d}T${t}:00Z`);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('host', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC' });
	const v = crypto.randomUUID();
	const r = saveHabit(me, null, habitForm.parse({ name: 'Run', direction: 'build', startDate: '2026-11-01', remind: true, cue: { time: '07:00', place: 'the park', afterHabitId: null, afterText: null, range: null }, schedule: { kind: 'interval', every: 1, start: '2026-11-01', variantId: v }, variants: [{ id: v, name: 'Main', slots: [] }] }), '2026-11-22');
	run = r!;
});
beforeEach(() => void (sent.length = 0));

it('sends nothing until reminders are on for this computer', async () => {
	const n = hostNotifier(port);
	expect(n.recipients()).toEqual([]);
	expect(n.targets(me)).toBe(0);
	await runReminders(n, at('07:00'));
	expect(sent).toEqual([]);
	n.start();
	expect(sent).toEqual([{ type: 'keepAlive', reasons: [] }]);
});

it('once on, a due reminder goes to the shell with its buttons, once', async () => {
	const n = hostNotifier(port);
	expect(n.add(me, {})).toBe('');
	expect(sent).toEqual([{ type: 'keepAlive', reasons: ['reminders'] }]);
	expect(n.targets(me)).toBe(1);
	sent.length = 0;
	await runReminders(n, at('07:01', '2026-11-23'));
	expect(sent).toHaveLength(1);
	const msg = (sent[0] as Extract<ServerMsg, { type: 'notify' }>).msg;
	expect(msg).toMatchObject({ title: 'Run', body: '07:00 the park', tag: `habit-${run}` });
	expect(msg.occurrenceId).toBeTruthy();
	expect(msg.actions!.map((a) => a.action)).toEqual(['done', 'snooze']);
	await runReminders(n, at('07:02', '2026-11-23'));
	expect(sent).toHaveLength(1);
});

it('a snoozed reminder comes back once', async () => {
	const n = hostNotifier(port);
	snooze(run, '2026-11-23', '07:05');
	await runReminders(n, at('07:34', '2026-11-23'));
	expect(sent).toEqual([]);
	await runReminders(n, at('07:35', '2026-11-23'));
	await runReminders(n, at('07:36', '2026-11-23'));
	expect(sent).toHaveLength(1);
	expect(db.select().from(reminderSent).where(and(eq(reminderSent.habitId, run), eq(reminderSent.date, '2026-11-23'))).get()!.againAt).toBeNull();
});

it('moving its time later than when it went out sends it again at the new time, once', async () => {
	const n = hostNotifier(port);
	const row = () => db.select().from(reminderSent).where(and(eq(reminderSent.habitId, run), eq(reminderSent.date, '2026-11-25'))).get()!;
	const cue = (time: string) => db.update(habit).set({ cue: { time, place: 'the park', afterHabitId: null, afterText: null, range: null } }).where(eq(habit.id, run)).run();
	await runReminders(n, at('07:00', '2026-11-25'));
	expect(sent).toHaveLength(1);
	expect(row().sentAt).toBe(at('07:00', '2026-11-25').toISOString());
	try {
		cue('07:30');
		await runReminders(n, at('07:29', '2026-11-25'));
		expect(sent).toHaveLength(1);
		await runReminders(n, at('07:30', '2026-11-25'));
		await runReminders(n, at('07:31', '2026-11-25'));
		expect(sent).toHaveLength(2);
		expect(row().sentAt).toBe(at('07:30', '2026-11-25').toISOString());
		cue('07:10');
		await runReminders(n, at('07:32', '2026-11-25'));
		expect(sent).toHaveLength(2);
	} finally {
		cue('07:00');
	}
});

it('a reminder already claimed (by another loop) is not sent again', async () => {
	const n = hostNotifier(port);
	db.insert(reminderSent).values({ habitId: run, date: '2026-11-24' }).run();
	await runReminders(n, at('07:00', '2026-11-24'));
	expect(sent).toEqual([]);
});

it('a to-do with a time says its words once, on its day, and never late or once done', async () => {
	const n = hostNotifier(port);
	const day = '2026-11-21';
	const add = (text: string, date: string, time: string | null, past = false) => {
		const id = crypto.randomUUID();
		changeTodo(me, { do: 'add', todo: { id, text, date, by: false, time, someday: false, repeat: null, items: [], at: 1 } }, day, 1, () => past);
		return id;
	};
	const move = (id: string, time: string) => changeTodo(me, { do: 'set', id, set: { when: { date: day, by: false, time, someday: false, repeat: null } } }, day);
	const bank = add('Call the bank', day, '15:00');
	add('Tomorrow', '2026-11-22', '15:00');
	add('Any time', day, null);
	add('Over already', day, '14:59', true);
	add('Hours ago', day, '12:30');
	const done = add('Done', day, '15:00');
	changeTodo(me, { do: 'set', id: done, set: { done: true } }, day);
	await runReminders(n, at('14:59', day));
	expect(sent).toEqual([]);
	await runReminders(n, at('15:00', day));
	await runReminders(n, at('15:01', day));
	expect(sent).toEqual([{ type: 'notify', msg: { title: 'Call the bank', body: '15:00', url: '/', tag: `todo-${bank}` } }]);
	move(bank, '15:30');
	await runReminders(n, at('15:30', day));
	expect(sent).toHaveLength(2);
	move(bank, '16:00');
	saveViews(me, { ...getViews(me), hidden: ['todos'] });
	await runReminders(n, at('16:00', day));
	expect(sent).toHaveLength(2);
	saveViews(me, { ...getViews(me), hidden: [] });
});

it('a to-do that repeats says its words on each of its days, ticked the day before or not', async () => {
	const n = hostNotifier(port);
	const id = crypto.randomUUID();
	changeTodo(me, { do: 'add', todo: { id, text: 'Water the plants', date: '2026-11-21', by: false, time: '15:00', someday: false, repeat: { kind: 'every', every: 1 }, items: [], at: 1 } }, '2026-11-21', 1);
	const days: string[] = [];
	for (const day of ['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24']) {
		for (const time of ['15:00', '15:01']) await runReminders(n, at(time, day));
		days.push(...sent.splice(0).flatMap((s) => (JSON.stringify(s).includes('Water the plants') ? [day] : [])));
		if (day === '2026-11-22') for (const t of loadTodos(me, day)) changeTodo(me, { do: 'set', id: t.id, set: { done: true } }, day);
	}
	expect(days).toEqual(['2026-11-21', '2026-11-22', '2026-11-23', '2026-11-24']);
	for (const t of loadTodos(me, '2026-11-24')) changeTodo(me, { do: 'drop', id: t.id }, '2026-11-24');
});

it('without a shell nothing is sent, and turning off tells the shell it may quit with its window', async () => {
	expect(await hostNotifier(null).send(me, { title: 't', body: '', url: '/' })).toBe(0);
	const n = hostNotifier(port);
	expect(await n.send(me, { title: 't', body: '', url: '/' })).toBe(1);
	n.remove(me, {});
	expect(sent.at(-1)).toEqual({ type: 'keepAlive', reasons: [] });
	expect(await n.send(me, { title: 't', body: '', url: '/' })).toBe(0);
	expect(n.recipients()).toEqual([]);
});
