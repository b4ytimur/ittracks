// A habit done several times a day: its Slots have times of their own (engine/moments.ts). What a Done logs at which hour,
// from Today, a link, an assistant and a routine; what its plan keeps; and how its times travel.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, asc, eq } from 'drizzle-orm';
import { db } from './db';
import { entry, occurrence, slot } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, settleAll, userToday } from './today';
import { getHabitForm, saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { shareFile } from './share';
import { habitForm, taskForm } from '#lib/forms.ts';
import { fromTemplate, templateFile } from '#lib/template.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAgreed } from './core/agreed';
import { doneOcc, leftOpen, type LogResult } from './core/log';
import { quickLog, quickParams } from './core/quick';
import { hostNotifier } from './notify';
import { runReminders } from './reminders';
import type { HostPort, ServerMsg } from '#lib/host/protocol.ts';
import { load, actions } from '../../routes/(app)/log/[id]/+page.server';
import { POST as answerReminder } from '../../routes/api/occurrence/[id]/+server';

let me: string;
let app: Actor;
let today: string;
let n = 0;
const at = (clock: string, date = today) => vi.setSystemTime(new Date(`${date}T${clock}:00Z`));
const run = <T = LogResult>(name: string, input: unknown = {}) => runAgreed(app, name, input) as T;
const occOf = (habitId: string, date = today) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;
const logged = (habitId: string, date = today) => db.select().from(entry).where(eq(entry.occurrenceId, occOf(habitId, date).id)).orderBy(asc(entry.sortOrder)).all().map((e) => e.path);
const row = (habitId: string, date = today) => loadToday(me, date, today).build.find((b) => b.habitId === habitId)!;

beforeAll(() => {
	vi.useFakeTimers({ toFake: ['Date'] });
	migrate(db, { migrationsFolder: './drizzle' });
});
afterAll(() => {
	vi.useRealTimers();
});
beforeEach(async () => {
	vi.setSystemTime(new Date('2026-11-25T05:00:00Z'));
	me = await createAccount(`several-${n++}`, 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '04:00', ranges: [{ name: 'Morning', start: '07:00', end: '11:00' }] });
	today = userToday(me);
	app = appActor(me);
});

const plainTask = { notes: '', type: 'checkbox', restTimerEnabled: false, restTimerSeconds: 60, tags: [] };
const tick = (name: string) => saveTask(me, null, taskForm.parse({ ...plainTask, name, metrics: [] }))!;
/** A habit due every day whose Slots have these times (null: the habit's own, 08:00). */
function habitAt(times: (string | null)[], more: Record<string, unknown> = {}, slots: Record<string, unknown>[] = []) {
	const v = randomUUID();
	const taskId = slots.length ? null : tick('Vitamin D');
	const ids = times.map(() => randomUUID());
	const start = addDays(today, -7);
	const id = saveHabit(
		me,
		null,
		habitForm.parse({
			name: 'Vitamin D',
			direction: 'build',
			startDate: start,
			cue: { time: '08:00' },
			variants: [{ id: v, name: 'Main', slots: times.map((time, i) => ({ id: ids[i], taskId, fillRule: null, sets: null, time, ...slots[i] })) }],
			schedule: more.parentId ? { kind: 'follow', variantId: v, on: null } : { kind: 'interval', every: 1, start, variantId: v },
			...more
		}),
		today
	)!;
	return { id, slots: ids, v };
}

describe('a Done on a habit done at 08:00 and 20:00', () => {
	it('logs the time it is now, and the day is done with the last one', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		expect(row(h.id).moments).toEqual([
			{ clock: '08:00', done: false },
			{ clock: '20:00', done: false }
		]);
		expect(doneOcc(app, occOf(h.id), 'targets', null)).toBe('part');
		expect(occOf(h.id).status).toBe('due');
		expect(logged(h.id)).toEqual([h.slots[0]]);
		expect(row(h.id).moments.map((m) => m.done)).toEqual([true, false]);
		at('20:05');
		expect(doneOcc(app, occOf(h.id), 'targets', null)).toBe('done');
		expect(occOf(h.id).status).toBe('done');
		expect(logged(h.id)).toEqual(h.slots);
	});
	it('logs nothing a second time before the next one is near', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		loadToday(me, today);
		doneOcc(app, occOf(h.id), 'targets', null);
		expect(doneOcc(app, occOf(h.id), 'targets', null)).toBe('part');
		expect(logged(h.id)).toEqual([h.slots[0]]);
	});
	it('logs the evening’s in the evening, the morning’s left open', () => {
		const h = habitAt([null, '20:00']);
		at('20:05');
		loadToday(me, today);
		expect(doneOcc(app, occOf(h.id), 'targets', null)).toBe('part');
		expect(logged(h.id)).toEqual([h.slots[1]]);
		expect(doneOcc(app, occOf(h.id), 'targets', null, '08:00')).toBe('done');
	});
	it('logs one named, or all of them, and refuses one it doesn’t have', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		loadToday(me, today);
		expect(doneOcc(app, occOf(h.id), 'targets', null, '20:00')).toBe('part');
		expect(logged(h.id)).toEqual([h.slots[1]]);
		expect(() => doneOcc(app, occOf(h.id), 'targets', null, '12:00')).toThrow('Its times: 08:00, 20:00.');
		expect(doneOcc(app, occOf(h.id), 'targets', null, 'all')).toBe('done');
		const once = habitAt([null, null]);
		loadToday(me, today);
		expect(row(once.id).moments).toEqual([]);
		expect(() => doneOcc(app, occOf(once.id), 'targets', null, '08:00')).toThrow('one go');
		expect(doneOcc(app, occOf(once.id), 'targets', null)).toBe('done');
	});
	it('a day that is over is logged whole', () => {
		const h = habitAt([null, '20:00']);
		loadToday(me, today);
		const r = run('log_done', { habit: h.id, date: addDays(today, -1) });
		expect(r).toMatchObject({ status: 'done', times: [{ time: '08:00', done: true }, { time: '20:00', done: true }] });
	});
	it('a day that was skipped is open again once one of its times is logged', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		loadToday(me, today);
		run('log_skip', { habit: h.id });
		expect(run('log_done', { habit: h.id, time: '08:00' })).toMatchObject({ status: 'due', times: [{ time: '08:00', done: true }, { time: '20:00', done: false }] });
		run('log_skip', { habit: h.id });
		expect(run('log_done', { habit: h.id })).toMatchObject({ status: 'skipped', already: true, note: expect.stringContaining('20:00') });
	});
	it('one time of a day that is over is judged at once, and a skip there stays until all are logged', () => {
		const h = habitAt([null, '20:00']);
		loadToday(me, today);
		const [missed, skipped] = [addDays(today, -1), addDays(today, -2)];
		expect(run('log_done', { habit: h.id, date: missed, time: '08:00' })).toMatchObject({ status: 'done', times: [{ done: true }, { done: false }] });
		run('log_skip', { habit: h.id, date: skipped });
		expect(run('log_done', { habit: h.id, date: skipped, time: '08:00' })).toMatchObject({ status: 'skipped' });
		expect(run('log_done', { habit: h.id, date: skipped, time: '20:00' })).toMatchObject({ status: 'done' });
	});
	it('a day that ended with one of two logged is judged as any day short of its steps', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		loadToday(me, today);
		doneOcc(app, occOf(h.id), 'targets', null);
		at('09:00', addDays(today, 1));
		settleAll(me, addDays(today, 1));
		expect(occOf(h.id).status).toBe('done');
	});
});

describe('numbers', () => {
	const amount = (name: string) => {
		const m = randomUUID();
		return { taskId: saveTask(me, null, taskForm.parse({ ...plainTask, name, type: 'count', metrics: [{ id: m, name: 'Tablets', type: 'count', repeats: false }] }))!, m };
	};
	it('each time logs its own target', () => {
		const t = amount('Iron');
		const h = habitAt([null, '20:00'], {}, [{ taskId: t.taskId, targets: { [t.m]: 2 } }, { taskId: t.taskId, targets: { [t.m]: 1 } }]);
		at('08:10');
		loadToday(me, today);
		doneOcc(app, occOf(h.id), 'targets', null);
		at('20:10');
		doneOcc(app, occOf(h.id), 'targets', null);
		expect(db.select().from(entry).where(eq(entry.occurrenceId, occOf(h.id).id)).orderBy(asc(entry.sortOrder)).all().map((e) => [e.path, e.values[t.m]])).toEqual([
			[h.slots[0], 2],
			[h.slots[1], 1]
		]);
	});
	it('Today says the one logged last, whichever time it was for', () => {
		const t = amount('Zinc');
		const h = habitAt([null, '20:00'], {}, [{ taskId: t.taskId, targets: { [t.m]: 2 } }, { taskId: t.taskId, targets: { [t.m]: 1 } }]);
		at('08:10');
		loadToday(me, today);
		doneOcc(app, occOf(h.id), 'targets', null);
		expect(row(h.id).last).toMatch(/^2/);
		doneOcc(app, occOf(h.id), 'targets', null, '20:00');
		expect(row(h.id).last).toMatch(/^1/);
	});
	it('without a target they are asked for, and nothing is marked', () => {
		const t = amount('Blood pressure');
		const h = habitAt([null, '20:00'], {}, [{ taskId: t.taskId }, { taskId: t.taskId }]);
		at('08:10');
		loadToday(me, today);
		expect(run('log_done', { habit: h.id })).toMatchObject({ status: 'due', missing: ['Blood pressure'] });
	});
});

it('with Levels, a short day holds only what its Minimum does', () => {
	const h = habitAt([null, '20:00'], { levels: { enabled: true, minimum: 'The morning one', target: '', stretch: '' } }, [{ taskId: tick('Morning'), fromLevel: 'minimum' }, { taskId: tick('Evening'), fromLevel: 'target' }]);
	at('08:10');
	loadToday(me, today);
	expect(doneOcc(app, occOf(h.id), 'targets', 'minimum')).toBe('done');
	expect(occOf(h.id)).toMatchObject({ status: 'done', level: 'minimum' });
	expect(logged(h.id)).toEqual([h.slots[0]]);
});

describe('a link and an assistant', () => {
	const link = (h: string, more = '') => quickLog(app, h, quickParams((k) => new URLSearchParams(more).get(k))).message;
	it('say which times are done, and a link opened twice logs once', () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		expect(link(h.id)).toBe('Vitamin D: 1 of 2 done, next 20:00');
		expect(link(h.id)).toBe('Vitamin D: 1 of 2 done, next 20:00 (nothing logged now)');
		expect(run('log_done', { habit: h.id })).toMatchObject({ already: true, note: expect.stringContaining('its next time is 20:00') });
		expect(run<{ build: { habitId: string }[] }>('today').build.find((b) => b.habitId === h.id)).toMatchObject({ status: 'due', times: [{ time: '08:00', done: true }, { time: '20:00', done: false }] });
		expect(link(h.id, 'time=20:00')).toContain('Vitamin D: done');
	});
	it('refuse a time that is none', () => {
		const h = habitAt([null, '20:00']);
		expect(() => link(h.id, 'time=evening')).toThrow('is no time');
		expect(() => run('log_done', { habit: h.id, time: '8' })).toThrow();
		expect(() => run('log_done', { habit: h.id, time: '09:00' })).toThrow('Its times: 08:00, 20:00.');
	});
});

it('a routine’s Done logs the time that has come and says what waits', () => {
	const v = randomUUID();
	const start = today;
	const r = saveHabit(me, null, habitForm.parse({ name: 'Pills', direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), today)!;
	const h = habitAt([null, '20:00'], { startDate: start, parentId: r });
	at('08:30');
	loadToday(me, today);
	expect(doneOcc(app, occOf(r), 'mark', null)).toBe('needsInput');
	expect(logged(h.id)).toEqual([h.slots[0]]);
	expect(leftOpen(app, occOf(r))).toEqual([{ habit: 'Vitamin D', at: '20:00' }]);
	at('20:30');
	expect(doneOcc(app, occOf(r), 'mark', null)).toBe('done');
	expect(logged(h.id)).toEqual(h.slots);
});

describe('its times', () => {
	it('are kept by finished logs when they change', () => {
		const h = habitAt([null, '20:00']);
		loadToday(me, today);
		doneOcc(app, occOf(h.id), 'targets', null, 'all');
		const f = getHabitForm(me, h.id)!;
		f.variants[0].slots[1].time = '21:30';
		saveHabit(me, h.id, f, today);
		expect(occOf(h.id).goals![h.slots[1]].time).toBe('20:00');
		expect(db.select({ time: slot.time }).from(slot).where(eq(slot.id, h.slots[1])).get()!.time).toBe('21:30');
	});
	it('travel in a template', () => {
		const h = habitAt([null, '20:00']);
		const file = templateFile.parse(JSON.parse(JSON.stringify(shareFile(me, h.id))));
		expect(file.habit.variants[0].slots.map((s) => s.time ?? null)).toEqual([null, '20:00']);
		expect(fromTemplate(file, today).habit.variants[0].slots.map((s) => s.time)).toEqual([null, '20:00']);
	});
	it('are set by an assistant', () => {
		const h = habitAt([null]);
		run('setup', { changes: [{ op: 'slot', habit: h.id, set: { taskId: 'Vitamin D', time: '20:00' } }], apply: true });
		expect(getHabitForm(me, h.id)!.variants[0].slots.map((s) => s.time)).toEqual([null, '20:00']);
	});
	it('a tracker has none', () => {
		const h = habitAt([null, '20:00'], { scoring: 'track' });
		expect(getHabitForm(me, h.id)!.variants[0].slots.map((s) => s.time)).toEqual([null, null]);
	});
});

describe('its log', () => {
	const event = (id: string, search = '', payload?: object) => {
		const body = new FormData();
		if (payload) body.set('payload', JSON.stringify(payload));
		return { request: new Request('http://x/', payload ? { method: 'POST', body } : undefined), url: new URL(`http://x/log/${id}${search}`), locals: { account: { id: me } }, params: { id }, cookies: { get: () => undefined }, depends: () => {} };
	};
	const shown = async (id: string, search = '') => ((await (load as unknown as (e: unknown) => Promise<unknown>)(event(id, search))) as { times: { clock: string | null; shown: boolean }[] }).times.map((t) => `${t.clock}${t.shown ? '' : ' waits'}`);
	const finish = async (h: ReturnType<typeof habitAt>, slots: number[], more: object = {}) => {
		const taskId = db.select({ id: slot.taskId }).from(slot).where(eq(slot.id, h.slots[0])).get()!.id;
		const e = event(occOf(h.id).id, '', { finish: true, stay: true, notes: '', level: 'target', entries: slots.map((i) => ({ taskId, path: h.slots[i], values: { done: true } })), ...more });
		return (await (actions.save as unknown as (e: unknown) => Promise<unknown>)(e)) as { status?: string };
	};

	it('shows the times so far, and a quick log the one it is opened for', async () => {
		const h = habitAt([null, '14:00', '20:00']);
		at('09:00');
		loadToday(me, today);
		const { id } = occOf(h.id);
		expect(await shown(id)).toEqual(['08:00', '14:00 waits', '20:00 waits']);
		expect(await shown(id, '?quick&at=20:00')).toEqual(['08:00 waits', '14:00 waits', '20:00']);
		at('14:30');
		expect(await shown(id)).toEqual(['08:00', '14:00', '20:00 waits']);
		expect(await shown(id, '?quick')).toEqual(['08:00 waits', '14:00', '20:00 waits']);
		at('09:00', addDays(today, 1));
		expect(await shown(id)).toEqual(['08:00', '14:00', '20:00']);
	});

	it('stays open for the times to come when it is finished, and is done with the last', async () => {
		const h = habitAt([null, '20:00']);
		at('08:10');
		loadToday(me, today);
		expect((await finish(h, [0])).status).toBe('due');
		expect(occOf(h.id)).toMatchObject({ status: 'due', finishedAt: null });
		expect(row(h.id).moments).toEqual([{ clock: '08:00', done: true }, { clock: '20:00', done: false }]);
		at('20:10');
		expect((await finish(h, [0, 1])).status).toBe('done');
	});

	it('is judged when it is finished with no time to come, an earlier one left out', async () => {
		const h = habitAt([null, '20:00'], { minimumCounts: true });
		at('20:10');
		loadToday(me, today);
		expect((await finish(h, [1])).status).toBe('done');
	});

	it('is done at a level that has no later time', async () => {
		const h = habitAt([null, '20:00'], { levels: { enabled: true, minimum: '', target: '', stretch: '' } }, [{ taskId: tick('A'), fromLevel: 'minimum' }, { taskId: tick('B'), fromLevel: 'target' }]);
		at('08:10');
		loadToday(me, today);
		expect((await finish(h, [0], { level: 'minimum' })).status).toBe('done');
	});
});

describe('its reminders', () => {
	const sent: ServerMsg[] = [];
	const port: HostPort = { send: (m) => void sent.push(m), call: async () => null, onQuit: () => {} };
	const said = () => sent.splice(0).flatMap((m) => (m.type === 'notify' ? [`${m.msg.title}: ${m.msg.body} [${m.msg.actions!.map((a) => a.action).join(' ')}]`] : []));

	it('go out at each time that isn’t logged, and their Done logs that one', async () => {
		const h = habitAt([null, '14:00', '20:00'], { remind: true });
		const n = hostNotifier(port);
		n.add(me, {});
		said();
		const tell = async (clock: string) => {
			at(clock);
			await runReminders(n, new Date());
			return said();
		};
		expect(await tell('07:59')).toEqual([]);
		expect(await tell('08:00')).toEqual([expect.stringMatching(/^Vitamin D: 08:00.*\[done@08:00 snooze\]$/)]);
		expect(await tell('08:01')).toEqual([]);
		run('log_done', { habit: h.id, time: '14:00' });
		expect(await tell('14:00')).toEqual([]);
		expect(await tell('20:00')).toEqual([expect.stringMatching(/done@20:00/)]);
		const answer = (action: string) => (answerReminder as unknown as (e: unknown) => Promise<Response>)({ request: new Request('http://x/', { method: 'POST', body: JSON.stringify({ action }) }), locals: { account: { id: me } }, params: { id: occOf(h.id).id } });
		expect(await (await answer('done@20:00')).json()).toEqual({ ok: true });
		expect(row(h.id).moments.map((m) => m.done)).toEqual([false, true, true]);
		// A time it no longer has: nothing is logged, and Today opens.
		expect((await answer('done@21:00')).status).toBe(409);
		expect(occOf(h.id).status).toBe('due');
	});
});
