// What the app's screens do and a key or an assistant can do too, where the two had come apart: a superset and the parts
// of a log's time, the Variant a log is for, taking back a craving or an early start, the days ahead, focus time, how a
// workout's log leads through it, the shortcuts' order and a template's questions. Against a real (in-memory) database.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { craving, habit, variant } from '../db/schema';
import { createAccount } from '../auth';
import { focusTotal } from '../focus-log';
import { focusByDay, keepFocus } from '../focus-time';
import { getSettings, saveSettings } from '../settings';
import { listSavedTemplates } from '../repo/saved-templates';
import { rowOn } from '../backfill';
import { addDays } from '#lib/engine/dates.ts';
import type { TemplateFile } from '#lib/template.ts';
import { appActor, type Actor } from './actor';
import { runAction } from './actions';
import { runAgreed } from './agreed';
import { todayFor } from './log';
import { actorForKey, createKey } from './tokens';

type Answer = Record<string, any>;
let me: string;
let app: Actor;
let today: string;
const run = (name: string, input: unknown = {}, a: Actor = app) => runAction(a, name, input) as Answer;
const setup = (changes: unknown[], more: object = { apply: true }) => runAgreed(app, 'setup', { changes, ...more }) as Answer;
const idOf = (name: string) => db.select().from(habit).where(and(eq(habit.accountId, me), eq(habit.name, name))).get()!.id;
const values = (name: string, date = today) => run('values', { habits: [name], from: date, to: date }).rows as Answer[];
const key = (scopes: string[], habitIds: string[] | null = null) => {
	const k = createKey(me, { name: scopes.join(), scopes: scopes as never, habitIds });
	if ('error' in k) throw new Error(k.error);
	return actorForKey(k.secret)!;
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('parity-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = todayFor(app);
	const startDate = addDays(today, -10);
	const lift = (name: string) => ({ op: 'add_task', task: { name, metrics: [{ name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { name: 'Reps', type: 'count', repeats: true }] } });
	const daily = { kind: 'interval', every: 1 };
	setup([
		lift('Bench'),
		lift('Row'),
		{ op: 'add_task', task: { name: 'Study', metrics: [{ name: 'Time', type: 'duration', unit: 'min' }, { name: 'What', type: 'choice', several: true, choices: ['Anki', 'Listening', 'Grammar'] }, { name: 'Mood', type: 'choice', choices: ['Good', 'Bad'] }] } },
		{ op: 'add_habit', habit: { name: 'Gym', startDate, schedule: daily, variants: [{ name: 'Day', slots: [{ taskId: 'Bench', sets: 2, targets: { Weight: 80, Reps: 8 } }, { taskId: 'Row', sets: 2 }] }] } },
		{ op: 'add_habit', habit: { name: 'Spanish', startDate, schedule: daily, variants: [{ name: 'Day', slots: [{ taskId: 'Study', targets: { Time: 60 } }] }] } },
		{ op: 'add_habit', habit: { name: 'Lift', startDate, schedule: { kind: 'rotation', step: 'variant', order: [{ variantId: 'Push', restDays: 1 }, { variantId: 'Pull', restDays: 1 }], onMiss: 'wait', weekdays: [] }, variants: [{ name: 'Push', slots: [{ taskId: 'Bench' }] }, { name: 'Pull', slots: [{ taskId: 'Row' }] }] } },
		{ op: 'add_habit', habit: { name: 'No smoking', direction: 'break', startDate } },
		{ op: 'add_habit', habit: { name: 'Secret', private: true, startDate, schedule: daily } }
	]);
});

describe('log_task', () => {
	const sets = (task: string, sets: unknown[], more: object = {}) => run('log_task', { habit: 'Gym', task, sets, ...more });
	const turns = () => values('Gym').filter((v) => v.field === 'Reps').map((v) => [v.task, v.set, v.superset ?? null]);

	it('says which sets of two Tasks were done in turns, and takes it back', () => {
		sets('Bench', [{ Weight: 80, Reps: 8, superset: 'A1' }, { Weight: 80, Reps: 7, superset: 'a1' }], { finish: 'no' });
		sets('Row', [{ Weight: 60, Reps: 10, superset: 'A2' }], { finish: 'no' });
		expect(turns()).toEqual([['Bench', 1, 'A1'], ['Bench', 2, 'A1'], ['Row', 1, 'A2']]);
		// Done again without a word on it, it stays; "" takes it away.
		sets('Bench', [{ Weight: 82, Reps: 8 }, { Weight: 80, Reps: 7, superset: '' }], { finish: 'no' });
		expect(turns()).toEqual([['Bench', 1, 'A1'], ['Bench', 2, null], ['Row', 1, 'A2']]);
	});
	it('refuses a place another Task has, one that is none, and one on a drop', () => {
		expect(() => sets('Bench', [{ Reps: 8, superset: 'A2' }])).toThrow(/A2 is Row in this log already/);
		expect(() => sets('Bench', [{ Reps: 8, superset: 'with rows' }])).toThrow(/"A1" for the first Task/);
		expect(() => sets('Bench', [{ Reps: 8 }, { Reps: 5, kind: 'drop', superset: 'A1' }])).toThrow(/not on a “drop”/);
	});

	const study = (v: object, more: object = {}) => run('log_task', { habit: 'Spanish', task: 'Study', values: v, finish: 'no', ...more });
	const studied = () => Object.fromEntries(values('Spanish').map((v) => [v.field, v.parts ? [v.value, v.parts] : v.value]));

	it('splits the time over the options of a Choice that picks several, as the log screen does', () => {
		study({ What: { Anki: 20, listening: 15 } });
		// The Choice is the one with the most time, and the time holds at least what the parts add up to.
		expect(studied()).toMatchObject({ Time: 35, What: ['Anki', { Anki: 20, Listening: 15 }] });
		const log = values('Spanish')[0].ref;
		expect(run('record', { ref: log }).values.find((v: Answer) => v.field === 'What')).toMatchObject({ parts: { Anki: 20, Listening: 15 }, partsUnit: 'min' });
		study({ Time: 60 }, { replace: false });
		expect(studied()).toMatchObject({ Time: 60, What: ['Anki', { Anki: 20, Listening: 15 }] });
		// Given one option, the parts are gone.
		study({ What: 'Grammar' }, { replace: false });
		expect(studied()).toMatchObject({ Time: 60, What: 'Grammar' });
	});
	it('refuses parts that can’t be', () => {
		expect(() => study({ What: { Anki: 20, Grammar: 15 }, Time: 30 })).toThrow(/Time is 30, less than the 35/);
		expect(() => study({ What: { Chess: 20 } })).toThrow(/What picks from: Anki, Listening, Grammar/);
		expect(() => study({ What: { Anki: -5 } })).toThrow(/time as a number/);
		expect(() => study({ Mood: { Good: 5 } })).toThrow(/picks one option/);
		expect(() => study({ Time: { Anki: 5 } })).toThrow(/Time takes one value/);
	});
});

describe('the Variant a log is for', () => {
	const back = (n: number) => addDays(today, -n);
	const nameOf = (date: string) => db.select({ name: variant.name }).from(variant).where(eq(variant.id, rowOn(idOf('Lift'), date)!.variantId!)).get()!.name;

	it('is the one asked for, on a past day nothing is logged on yet', () => {
		run('log_task', { habit: 'Lift', date: back(4), task: 'Row', sets: [{ Reps: 10 }], variant: 'Pull', extra: true });
		expect(nameOf(back(4))).toBe('Pull');
	});
	it('is refused for a log that is another one’s, instead of being logged as that', () => {
		expect(() => run('log_task', { habit: 'Lift', date: back(4), task: 'Bench', sets: [{ Reps: 10 }], variant: 'Push' })).toThrow(/is for Pull, so it can't be logged as Push/);
		expect(() => run('log_done', { habit: 'Lift', date: back(4), variant: 'Push' })).toThrow(/is for Pull/);
		expect(() => run('log_value', { habit: 'Lift', date: back(4), value: 5, variant: 'Legs' })).toThrow(/No Variant called “Legs”/);
	});
});

describe('taking back', () => {
	it('a resisted craving, by the ref logs gives', () => {
		run('log_craving', { habit: 'No smoking', time: '14:00' });
		run('log_craving', { habit: 'No smoking', time: '16:00' });
		const rows = run('logs', { status: ['craving'], days: 1 }).rows as Answer[];
		expect(new Set(rows.map((r) => r.ref)).size).toBe(2);
		const { ref } = rows.find((r) => r.time === '14:00')!;
		expect(run('record', { ref })).toEqual({ ref, habit: 'No smoking', habitId: idOf('No smoking'), date: today, time: '14:00' });
		expect(run('remove_slip', { slip: ref })).toEqual({ removed: ref, habitId: idOf('No smoking'), date: today });
		expect(db.select().from(craving).all().map((c) => c.time)).toEqual(['16:00']);
		expect(() => run('remove_slip', { slip: ref })).toThrow(/No such craving/);
	});
	it('a rotation started early, until something is logged on it', () => {
		const plan = (more: object = {}) => run('log_plan', { habit: 'Lift', do: 'early', ...more });
		run('log_done', { habit: 'Lift', date: addDays(today, -1), extra: true, how: 'mark' });
		expect(() => plan({ done: false })).toThrow(/wasn't started early/);
		const { variant: name } = plan();
		expect(rowOn(idOf('Lift'), today)).toBeTruthy();
		expect(plan({ done: false })).toEqual({ habit: 'Lift', date: today, startedEarly: false });
		expect(rowOn(idOf('Lift'), today)).toBeUndefined();
		plan();
		run('log_task', { habit: 'Lift', task: name === 'Push' ? 'Bench' : 'Row', sets: [{ Reps: 5 }] });
		expect(() => plan({ done: false })).toThrow(/has a log today now/);
	});
});

describe('today', () => {
	it('says what is due on the days ahead when asked, with their to-dos for who may read them', () => {
		run('todo_add', { text: 'Call the bank', date: 'tomorrow', time: '10:00' });
		expect(run('today')).not.toHaveProperty('ahead');
		const { ahead } = run('today', { ahead: 3 });
		expect(ahead.days.map((d: Answer) => d.date)).toEqual([1, 2, 3].map((n) => addDays(today, n)));
		expect(ahead.days[0].due.map((r: Answer) => r.habit)).toEqual(expect.arrayContaining(['Gym', 'Spanish', 'Secret']));
		expect(ahead.days[0].todos).toMatchObject([{ text: 'Call the bank', time: '10:00' }]);
		expect(ahead.days.flatMap((d: Answer) => d.due).find((r: Answer) => r.habit === 'Lift')).toHaveProperty('variant');
		const reader = JSON.stringify(run('today', { ahead: 3 }, key(['read'])).ahead);
		expect(reader).toContain('Gym');
		expect(reader).not.toMatch(/Secret|Call the bank/);
		const one = run('today', { ahead: 3 }, key(['read', 'notes'], [idOf('Gym')]));
		expect(JSON.stringify(one.ahead)).not.toMatch(/Spanish|Call the bank/);
		expect(one).not.toHaveProperty('focus');
	});
});

describe('focus time', () => {
	const stretch = (minutes: number) => {
		const id = randomUUID();
		keepFocus(me, { id, end: Date.now(), minutes, why: 'stop' });
		return `focus:${id}`;
	};
	const lines = () => (focusByDay(me, [today]).get(today) ?? []).map((l) => l.minutes);

	it('is told with the day, with its goal', () => {
		saveSettings(me, { focusGoal: 120 });
		const ref = stretch(25);
		expect(run('today').focus).toEqual({ minutes: 25, goal: 120, toNoHabit: [{ ref, date: today, minutes: 25, ended: expect.stringMatching(/^\d\d:\d\d$/) }] });
		expect(run('record', { ref: `day:${today}` }).focusToNoHabit).toMatchObject([{ ref }]);
		run('log_focus', { do: 'remove', focus: ref });
		expect(lines()).toEqual([]);
	});
	it('goes to a habit whole and comes back, and the day’s total stays', () => {
		run('log_undo', { habit: 'Spanish', clear: true });
		const ref = stretch(40);
		expect(() => run('log_focus', { do: 'give', focus: ref })).toThrow(/Say which habit. It can go to: .*Spanish/);
		expect(() => run('log_focus', { do: 'give', focus: ref, habit: 'Gym' })).toThrow(/Gym has no log with a time field/);
		expect(run('log_focus', { do: 'give', focus: ref, habit: 'spanish' })).toMatchObject({ habit: 'Spanish', minutes: 40, total: 40, done: false });
		expect([lines(), focusTotal(me, today)]).toEqual([[], 40]);
		expect(run('log_focus', { do: 'take_back', focus: ref })).toMatchObject({ focus: { ref, minutes: 40 }, habit: 'Spanish', minutes: -40 });
		expect([lines(), focusTotal(me, today)]).toEqual([[40], 40]);
		expect(() => run('log_focus', { do: 'take_back', focus: ref })).toThrow(/focus time already/);
	});
	it('comes back once removed, and is nobody else’s', async () => {
		const ref = stretch(10);
		run('log_focus', { do: 'remove', focus: ref });
		expect(run('log_focus', { do: 'take_back', focus: ref })).toEqual({ focus: { ref, date: today, minutes: 10, ended: expect.any(String) } });
		const other = appActor(await createAccount('parity-other', 'correct horse battery'));
		for (const what of ['give', 'remove', 'take_back']) expect(() => run('log_focus', { do: what, focus: ref, habit: 'Gym' }, other)).toThrow(/No focus time/);
		expect(() => run('log_focus', { do: 'remove', focus: ref }, key(['log'], [idOf('Gym')]))).toThrow(/every habit/);
	});
	it('says nothing of a private habit it went to, to a key that isn’t told of it', () => {
		setup([{ op: 'add_habit', habit: { name: 'Therapy', private: true, startDate: today, schedule: { kind: 'interval', every: 1 }, variants: [{ name: 'Day', slots: [{ taskId: 'Study' }] }] } }]);
		run('today');
		const ref = stretch(15);
		const plain = key(['read', 'log']);
		expect(() => run('log_focus', { do: 'give', focus: ref }, plain)).toThrow(/^(?!.*Therapy)/);
		expect(() => run('log_focus', { do: 'give', focus: ref, habit: 'Therapy' }, plain)).toThrow(/No habit/);
		run('log_focus', { do: 'give', focus: ref, habit: 'Therapy' });
		expect(() => run('log_focus', { do: 'take_back', focus: ref }, plain)).toThrow(/No focus time with that id/);
		expect(run('today', {}, plain).focus.minutes).toBe(run('today').focus.minutes - 15);
	});
});

describe('setup', () => {
	const settings = (a: Actor = app) => run('setup_read', { ref: 'settings' }, a).settings;

	it('sets how a workout’s log leads through it, by habit, and leaves the other habits’', () => {
		setup([{ op: 'settings', set: { logGuides: { Gym: { open: 'right', rest: 90 }, Secret: { open: 'start' } }, logLayouts: { Gym: 'all' } } }]);
		expect(getSettings(me).logGuides).toEqual({ [idOf('Gym')]: { open: 'right', rest: 90 }, [idOf('Secret')]: { open: 'start', rest: 0 } });
		const p = setup([{ op: 'settings', set: { logGuides: { gym: { rest: 60 } } } }], {});
		expect(p.before.account.logGuides).toMatchObject({ Gym: { open: 'right', rest: 90 } });
		expect(p.after.account.logGuides).toEqual({ Gym: { open: 'right', rest: 60 }, Secret: { open: 'start', rest: 0 } });
		const { undo } = setup([{ op: 'settings', set: { logGuides: { Gym: null }, logLayouts: { Gym: null } } }]);
		expect(settings()).toMatchObject({ logGuides: { Secret: { open: 'start' } }, logLayouts: {} });
		runAction(app, 'setup_undo', { undo });
		expect(settings()).toMatchObject({ logGuides: { Gym: { open: 'right', rest: 90 } }, logLayouts: { Gym: 'all' } });
		expect(settings(key(['read', 'edit'])).logGuides).toEqual({ Gym: { open: 'right', rest: 90 } });
	});
	it('says what a habit’s take when it is something else', () => {
		const set = (s: object) => () => setup([{ op: 'settings', set: s }], {});
		expect(set({ logGuides: { Gym: { open: 'maybe' } } })).toThrow(/open: "start" or "right"/);
		expect(set({ logGuides: { Gym: { rest: 90, sound: true } } })).toThrow(/or null for off/);
		expect(set({ logGuides: 'start' })).toThrow(/only the habits that change/);
		expect(set({ logGuides: { Chess: { open: 'start' } } })).toThrow(/No habit/);
		expect(set({ logLayouts: { Gym: 'one' } })).toThrow(/"all"/);
	});
	it('shows the look and the focus goal before and after', () => {
		const p = setup([{ op: 'settings', set: { focusGoal: 90, scheme: 'dark' } }], {});
		expect(p.before.account).toEqual({ focusGoal: 120, scheme: 'device' });
		expect(p.after.account).toEqual({ focusGoal: 90, scheme: 'dark' });
		expect(p.summary.join()).toContain('light or dark');
		expect(run('setup_read', { ref: 'settings' }).choices.theme).toContain(settings().theme);
	});
	it('puts the home screen shortcuts in another order', () => {
		setup(['Gym', 'Spanish', 'No smoking'].map((h) => ({ op: 'pin', habit: h })));
		const names = () => run('setup_read', { ref: 'settings' }).shortcuts.map((x: Answer) => x.name);
		const { undo } = setup([{ op: 'pin', order: ['No smoking', 'Gym'] }]);
		// The one it doesn't name keeps its place.
		expect(names()).toEqual(['No smoking', 'Spanish', 'Gym']);
		runAction(app, 'setup_undo', { undo });
		expect(names()).toEqual(['Gym', 'Spanish', 'No smoking']);
		expect(() => setup([{ op: 'pin', order: ['Lift'] }], {})).toThrow(/no shortcut yet/);
		expect(() => setup([{ op: 'pin' }], {})).toThrow(/habit, or order/);
	});
	it('keeps a habit as a template with details and questions, as the Share page does', () => {
		const save = (set: object, more: object = { apply: true }) => setup([{ op: 'save_template', habit: 'Gym', name: 'My gym', set }], more);
		save({ category: 'Fitness', equipment: ['Barbell'], askTime: true, numbers: [{ label: 'Bench weight', fields: ['Bench: Weight'] }] });
		const t = listSavedTemplates(me).find((x) => x.template.name === 'My gym')!.template as TemplateFile;
		expect(t.meta).toMatchObject({ category: 'Fitness', equipment: ['Barbell'] });
		expect(t.questions).toMatchObject([{ kind: 'time' }, { kind: 'number', label: 'Bench weight', unit: 'kg', default: 80 }]);
		expect(() => save({ numbers: [{ fields: ['Speed'] }] }, {})).toThrow(/No number “Speed” to ask for. It has: Bench: Weight; Bench: Reps/);
		expect(() => save({ numbers: [{ label: 'Weight' }] }, {})).toThrow(/label and fields/);
		expect(() => save({ colour: 'red' }, {})).toThrow(/has no “colour”/);
		// Its own note goes along only for who may read it.
		expect(() => runAgreed(key(['read', 'edit']), 'setup', { changes: [{ op: 'save_template', habit: 'Gym', set: { includeNote: true } }] })).toThrow(/can't/);
	});
});
