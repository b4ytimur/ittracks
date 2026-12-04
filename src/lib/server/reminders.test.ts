// The desktop app's reminders: one switch for this computer, each reminder a message to the shell,
// and the shell told when it has to keep running with no window open.
import { beforeAll, beforeEach, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, reminderSent } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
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

it('without a shell nothing is sent, and turning off tells the shell it may quit with its window', async () => {
	expect(await hostNotifier(null).send(me, { title: 't', body: '', url: '/' })).toBe(0);
	const n = hostNotifier(port);
	expect(await n.send(me, { title: 't', body: '', url: '/' })).toBe(1);
	n.remove(me, {});
	expect(sent.at(-1)).toEqual({ type: 'keepAlive', reasons: [] });
	expect(await n.send(me, { title: 't', body: '', url: '/' })).toBe(0);
	expect(n.recipients()).toEqual([]);
});
