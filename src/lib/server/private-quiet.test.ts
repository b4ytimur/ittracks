// Private habits set to leave no sign while they are hidden (Settings › Private habits): no row on Today, nothing in the
// counts, a routine's log or the sentences that would tell there is one, and nothing logged that nobody could see.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { habit, occurrence } from './db/schema';
import { createAccount } from './auth';
import { getSettings, saveSettings } from './settings';
import { userToday } from './today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor } from './core/actor';
import { runAction } from './core/actions';
import { makePasscode, privacyOf } from './private-lock';
import { nameOf } from '#lib/focus/focus.svelte.ts';
import type { Aim } from '#lib/focus/clock.ts';

let me: string;
let today: string;
type Row = Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any
const idOf = (name: string) => db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
const dayOf = (name: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, idOf(name)), eq(occurrence.date, today))).get()!;
const locals = () => ({ account: { id: me, username: 'private-quiet' }, privacy: privacyOf(me, 'none', undefined) }) as unknown as App.Locals;
const quiet = (on: boolean) => saveSettings(me, { privateQuiet: on });

const PAGES = import.meta.glob('../../routes/**/+page.server.ts');
const LAYOUT = import.meta.glob('../../routes/**/+layout.server.ts');
const event = (params: Row = {}, form?: Row) => {
	const body = new FormData();
	for (const [k, v] of Object.entries(form ?? {})) body.set(k, v);
	return { locals: locals(), params, url: new URL('http://x/'), cookies: { get: () => undefined, set() {}, delete() {} }, request: new Request('http://x/', form ? { method: 'POST', body } : {}), depends() {}, untrack: (f: () => unknown) => f(), parent: async () => ({}), setHeaders() {} };
};
const file = async (route: string) => (await PAGES[`../../routes/(app)/${route}+page.server.ts`]()) as { load: (e: unknown) => Promise<Row>; actions: Record<string, (e: unknown) => Promise<Row>> };
const load = async (route: string, params: Row = {}) => (await file(route)).load(event(params));
const act = async (route: string, name: string, form: Row, params: Row = {}) => (await file(route)).actions[name](event(params, form));

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('private-quiet', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00', nudgeYesterday: true, dayNote: true });
	today = userToday(me);
	const startDate = addDays(today, -3);
	const every = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	runAction(appActor(me), 'setup', {
		apply: true,
		changes: [
			{ op: 'add_habit', habit: { name: 'Jog', direction: 'build', startDate, schedule: every } },
			{ op: 'add_habit', habit: { name: 'Therapy homework', direction: 'build', private: true, startDate, schedule: every } },
			{ op: 'add_habit', habit: { name: 'Quit smoking', direction: 'break', private: true, startDate } },
			{ op: 'add_habit', key: 'rt', habit: { name: 'Shutdown', direction: 'build', startDate, schedule: every, variants: [{ name: 'Default', slots: [] }] } },
			{ op: 'add_habit', habit: { name: 'Lights out', direction: 'build', startDate, parentId: 'rt', schedule: every } },
			{ op: 'add_habit', habit: { name: 'Evening pills', direction: 'build', private: true, startDate, parentId: 'rt', schedule: every } }
		]
	});
	runAction(appActor(me), 'write_day_note', { date: today, text: 'Did the therapy homework late.' });
	await makePasscode(me, 'secret-1');
});

describe('hidden private habits that leave no sign', () => {
	it('are off at first: Today keeps a row for each', async () => {
		quiet(false);
		const t = await load('');
		expect(t.build.filter((b: Row) => b.locked)).toHaveLength(2);
		expect(t.breaking.filter((b: Row) => b.locked)).toHaveLength(1);
		expect(t.unlogged).toHaveLength(4);
	});

	it('have no row on Today, and nothing there counts them', async () => {
		quiet(true);
		const t = await load('');
		expect(t.build.map((b: Row) => b.name).sort()).toEqual(['Jog', 'Lights out', 'Shutdown']);
		expect(t.breaking).toEqual([]);
		expect(t.unlogged.sort()).toEqual(['Jog', 'Lights out']);
		expect(t.build.find((b: Row) => b.name === 'Shutdown').group.kids).toEqual([idOf('Lights out')]);
		expect(t.block.counts[addDays(today, -1)]).toEqual([0, 2]);
		expect(t.dayNote).toBe('Did the something late.');
		expect(JSON.stringify(t)).not.toMatch(/locked|[\uE000-\uF8FF]/);
	});

	it('are in no routine\'s log, which counts the others', async () => {
		const { routine } = await load('log/[id]/', { id: dayOf('Shutdown').id });
		expect([routine.steps.map((s: Row) => s.name), routine.count]).toEqual([['Lights out'], '0 of 1 habit']);
	});

	it('aren\'t marked by a Done on what they are in, nor named as left', async () => {
		const r = await act('', 'done', { occurrence: dayOf('Shutdown').id });
		expect([dayOf('Lights out').status, dayOf('Evening pills').status]).toEqual(['done', 'due']);
		expect(r.did).toMatchObject({ habit: 'Shutdown', left: [], short: undefined });
		const { routine } = await load('log/[id]/', { id: dayOf('Shutdown').id });
		expect([routine.status, routine.count]).toEqual(['done', '1 of 1 habit']);
	});

	it('can be given their rows again only while they show', async () => {
		expect((await act('private/', 'quiet', { on: '' })) as Row).toMatchObject({ status: 403 });
		expect(getSettings(me).privateQuiet).toBe(true);
		quiet(false);
		expect(await act('private/', 'quiet', { on: '1' })).toEqual({ quiet: true });
	});

	it('are said by the layout to be quiet, so no ⋯ offers them', async () => {
		const { load } = (await LAYOUT['../../routes/(app)/+layout.server.ts']()) as { load: (e: unknown) => Promise<Row> };
		expect((await load(event())).privacy).toMatchObject({ quiet: true, shown: false });
	});

	it('are time for nothing in particular on the timer', () => {
		const aim = { habitId: 'x', name: '', private: true } as unknown as Aim;
		expect(nameOf(aim, 'quiet')).toBe('Focus time');
		expect(nameOf(aim, false)).not.toBe('Focus time');
		expect(nameOf({ ...aim, name: 'Therapy homework' }, true)).toBe('Therapy homework');
	});
});
