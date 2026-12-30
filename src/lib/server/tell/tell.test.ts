// "Say anything", with a scripted brain in place of the model: whatever it asks for, what only adds something is saved
// at once and can be taken back, what changes or loses something waits for a Yes, and nothing is ever deleted for good.
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { randomUUID } from 'node:crypto';
import { db } from '../db';
import { craving, event, habit, occurrence, slip, todo } from '../db/schema';
import { createAccount } from '../auth';
import { getDayNote, saveDayNote } from '../journal';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { loadTodos } from '../todos';
import { addDays } from '#lib/engine/dates.ts';
import type { Told } from '#lib/tell/tell.ts';
import { ACTIONS } from '../core/actions';
import { appActor, type Actor } from '../core/actor';
import { runAgreed } from '../core/agreed';
import { BrainError, TROUBLE, type Brain, type Step } from './brain';
import { HANDLED, loses } from './gate';
import { decide, forgetAll, tell, undo } from './talk';
import { offered, toolsFor } from './tools';

type Obj = Record<string, unknown>;
type Ask = [name: string, input: Obj];
/** A step of the script: calls to make, words to end with, a failure, or a step worked out from what it was answered. */
type Beat = Ask[] | string | Error | ((answers: Obj[]) => Ask[] | string);

let me: string;
let app: Actor;
let today: string;
const day = (back: number) => addDays(today, -back);

/** What the brain was told and what its calls were answered, in order. */
let heard: string[];
let answers: Obj[][];
function brain(...sentences: Beat[][]): Brain {
	const left = [...sentences];
	return {
		start: () => {
			let beats: Beat[] = [];
			let last: Obj[] = [];
			const next = async (): Promise<Step> => {
				const b = beats.shift() ?? '';
				if (b instanceof Error) throw b;
				const x = typeof b === 'function' ? b(last) : b;
				return typeof x === 'string' ? { calls: [], text: x } : { text: '', calls: x.map(([name, input], i) => ({ id: `c${i}`, name, input })) };
			};
			return {
				hear: (text) => (heard.push(text), (beats = left.shift() ?? []), next()),
				results: (r) => (answers.push((last = r.map((x) => JSON.parse(x.text)))), next())
			};
		}
	};
}
/** One sentence in a conversation of its own, or the next in `talk`. */
const say = (b: Brain, talk?: string, id = randomUUID()) => tell(app, b, { id, talk, say: 'something' });
const once = (...beats: Beat[]) => say(brain(beats));
const act = (name: string, input: Obj) => runAgreed(app, name, input) as Obj;
const rows = (t: Told) => t.saved?.rows.map((r) => `${r.name}: ${r.what}${r.was ? `, was ${r.was}` : ''}`);
const lines = (t: Told, i = 0) => t.cards[i].lines.map((l) => [l.name, l.was, l.now]);
const summary = (name: string, date = today) => ((act('logs', { habits: [name], from: date, to: date }).rows as Obj[])[0]?.summary ?? null) as string | null;
const status = (name: string, date = today) => ((act('logs', { habits: [name], from: date, to: date }).rows as Obj[])[0]?.status ?? null) as string | null;
const press = (t: Told, yes: boolean, i = 0) => decide(app, { talk: t.talk, card: t.cards[i].id, yes });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('tell-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const schedule = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	const lift = (name: string) => ({ op: 'add_task', key: name, task: { name, metrics: [{ name: 'Weight', type: 'number', unit: 'kg', repeats: true }, { name: 'Reps', type: 'count', repeats: true, times: true }] } });
	act('setup', {
		apply: true,
		changes: [
			{ op: 'add_task', key: 'water', task: { name: 'Water', metrics: [{ name: 'Glasses', type: 'count' }] } },
			{ op: 'add_task', key: 'scale', task: { name: 'Scale', metrics: [{ name: 'Weight', type: 'number', unit: 'kg', sameDay: 'replace' }] } },
			lift('Squat'),
			lift('Row'),
			{ op: 'add_habit', habit: { name: 'Drink water', startDate: day(9), schedule, variants: [{ name: 'Water', slots: [{ taskId: 'water', targets: { Glasses: 8 } }] }] } },
			{ op: 'add_habit', habit: { name: 'Weigh in', startDate: day(9), schedule, variants: [{ name: 'Scale', slots: [{ taskId: 'scale' }] }] } },
			{ op: 'add_habit', habit: { name: 'Gym', startDate: day(9), schedule, variants: [{ name: 'All', slots: [{ taskId: 'Squat', sets: 3, targets: { Reps: 8 } }, { taskId: 'Row', sets: 3, targets: { Reps: 8 } }] }] } },
			...['Vitamins', 'Floss', 'Running', 'Reading', 'Secret'].map((name) => ({ op: 'add_habit', habit: { name, startDate: day(9), schedule, private: name === 'Secret' } })),
			{ op: 'add_habit', habit: { name: 'No smoking', direction: 'break', startDate: day(9) } }
		]
	});
});
beforeEach(() => {
	const mine = db.select({ id: habit.id }).from(habit).where(eq(habit.accountId, me)).all();
	for (const h of mine) for (const t of [occurrence, slip, craving]) db.delete(t).where(eq(t.habitId, h.id)).run();
	db.delete(todo).run();
	saveDayNote(me, today, '');
	forgetAll();
	heard = [];
	answers = [];
});

describe('what only adds something', () => {
	it('is saved at once, said from what is stored, and one Undo takes all of it back', async () => {
		const t = await once([['log_value', { habit: 'Drink water', value: 2 }], ['log_done', { habit: 'Vitamins' }]], 'Two glasses and the vitamins.');
		expect(rows(t)).toEqual(['Drink water: 2 of 8 glasses', 'Vitamins: Done']);
		expect(t).toMatchObject({ cards: [], answer: 'Two glasses and the vitamins.', trouble: null });
		expect(answers[0].map((a) => a.saved)).toEqual([true, true]);
		expect(undo(app, { talk: t.talk, what: t.saved!.id })).toEqual({ saved: { ...t.saved, undone: true } });
		expect([status('Drink water'), status('Vitamins'), summary('Drink water')]).toEqual(['due', 'due', null]);
	});
	it('adds to what is there: more glasses, another Task, a second set', async () => {
		act('log_value', { habit: 'Drink water', value: 2 });
		act('log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 80, Reps: 8 }] });
		const t = await once([
			['log_value', { habit: 'Drink water', value: 3 }],
			['log_task', { habit: 'Gym', task: 'Row', sets: [{ Weight: 50, Reps: 8 }] }],
			['log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 80, Reps: 7 }], replace: false }]
		]);
		expect(t.cards).toEqual([]);
		expect(rows(t)).toEqual(['Drink water: 5 of 8 glasses', 'Gym · Squat: 80 kg × 8, 7', 'Gym · Row: 50 kg × 8']);
		undo(app, { talk: t.talk, what: t.saved!.id });
		expect([summary('Drink water'), summary('Gym')]).toEqual(['Water: 2', 'Squat: 80 kg × 8']);
	});
	it('takes a skip, a slip, a craving, a to-do and a note, and names the day when it is another one', async () => {
		const t = await once([
			['log_skip', { habit: 'Running', date: 'yesterday' }],
			['log_slip', { habit: 'No smoking', place: 'Bar' }],
			['log_craving', { habit: 'No smoking' }],
			['todo_add', { text: 'Shopping', items: ['Milk', 'Eggs'], date: 'tomorrow' }],
			['write_day_note', { text: 'Long day.' }]
		]);
		expect(rows(t)).toEqual(['Running, yesterday: Skipped', 'No smoking: 1 slip, Bar', 'No smoking: Craving resisted', 'To-do · Shopping: Milk, Eggs, tomorrow', 'Note: Long day.']);
		expect(undo(app, { talk: t.talk, what: t.saved!.id })).toMatchObject({ saved: { undone: true } });
		expect([status('Running', day(1)), db.select().from(slip).all(), db.select().from(craving).all(), loadTodos(me, today), getDayNote(me, today)]).toEqual(['missed', [], [], [], '']);
	});
	it('needs no word from the assistant, whose “OK” is never passed off as something saved', async () => {
		expect(await once([['log_done', { habit: 'Floss' }]], 'OK')).toMatchObject({ saved: { rows: [{ name: 'Floss' }] }, answer: '' });
		expect(await once('Ok.')).toMatchObject({ saved: null, answer: 'Nothing was saved.' });
	});
	it('says when there is nothing to change, and saves nothing', async () => {
		act('log_done', { habit: 'Floss' });
		const t = await once([['log_skip', { habit: 'Floss', date: 'not a day' }], ['setup', { changes: [{ op: 'edit_habit', habit: 'Floss', set: { name: 'Floss' } }] }]], '');
		expect(answers[0]).toMatchObject([{ error: expect.stringContaining('not a day') }, { saved: false, note: expect.stringContaining('changes nothing') }]);
		expect(t).toMatchObject({ saved: null, cards: [], answer: 'Nothing was saved.' });
	});
});

describe('a correction', () => {
	it('of what this conversation just logged runs at once, as often as it takes', async () => {
		const sets = (Weight: number) => [['log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight, Reps: 8 }] }]] as Ask[];
		const b = brain([sets(80)], [sets(90)], [sets(95)], [[['log_undo', { habit: 'Gym', clear: true }]]]);
		const first = await say(b);
		const second = await say(b, first.talk);
		expect(second.cards).toEqual([]);
		expect(rows(second)).toEqual(['Gym · Squat: 90 kg × 8, was 80 kg × 8']);
		expect(rows(await say(b, first.talk))).toEqual(['Gym · Squat: 95 kg × 8, was 90 kg × 8']);
		const gone = await say(b, first.talk);
		expect(gone.cards).toEqual([]);
		expect(rows(gone)).toEqual(['Gym: Nothing logged, was Squat: 95 kg × 8']);
	});
	it('of anything else asks first: another conversation, or what was there before this one', async () => {
		act('log_value', { habit: 'Weigh in', value: 81 });
		const t = await once([['log_value', { habit: 'Weigh in', value: 80 }]]);
		expect(t.saved).toBeNull();
		expect(t.cards).toMatchObject([{ title: 'Change what is already logged?', state: 'open', lines: [{ name: 'Weigh in', was: expect.stringContaining('81 kg'), now: expect.stringContaining('80 kg') }] }]);
		expect(answers[0][0]).toMatchObject({ saved: false, note: expect.stringContaining('Nothing is saved yet') });
		expect(summary('Weigh in')).toBe('Scale: 81 kg');

		// More weight than before is another set in its place, not more of it.
		act('log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 80, Reps: 8 }] });
		expect(await once([['log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 90, Reps: 9 }] }]])).toMatchObject({ saved: null, cards: [{ lines: [{ was: 'Squat: 80 kg × 8', now: 'Squat: 90 kg × 9' }] }] });

		act('log_value', { habit: 'Drink water', value: 4 });
		const b = brain([[['log_value', { habit: 'Drink water', value: 2 }]]], [[['log_undo', { habit: 'Drink water', clear: true }]]]);
		const added = await say(b);
		expect(rows(added)).toEqual(['Drink water: 6 of 8 glasses']);
		// Clearing would take the four with it that it never logged.
		const cleared = await say(b, added.talk);
		expect(cleared).toMatchObject({ saved: null, cards: [{ state: 'open', lines: [{ was: '6 of 8 glasses', now: 'Nothing logged' }] }] });
	});
	it('can take back a slip or a to-do it just saved, and asks about any other', async () => {
		const own = await once([['log_slip', { habit: 'No smoking' }], ['todo_add', { text: 'Milk' }]], (a) => [
			['remove_slip', { slip: a[0].slipId }],
			['todo_remove', { todo: (a[1].todo as Obj).id }]
		]);
		expect(own.cards).toEqual([]);
		expect([db.select().from(slip).all(), loadTodos(me, today)]).toEqual([[], []]);
		const { slipId } = act('log_slip', { habit: 'No smoking', count: 2, place: 'Bar' });
		const other = await once([['remove_slip', { slip: slipId }]]);
		expect(other).toMatchObject({ saved: null, cards: [{ title: 'Take back a slip?', lines: [{ name: 'No smoking', was: '2 slips, Bar' }] }] });
		press(other, true);
		expect(db.select().from(slip).all()).toEqual([]);
		undo(app, { talk: other.talk, what: other.cards[0].id });
		expect(db.select().from(slip).all()).toMatchObject([{ count: 2, place: 'Bar' }]);
	});
	it('asks before it takes back a craving it didn’t log, and puts it back as it was', async () => {
		act('log_craving', { habit: 'No smoking', time: '14:00' });
		const ref = (act('logs', { status: ['craving'], days: 1 }).rows as Obj[])[0].ref;
		const t = await once([['remove_slip', { slip: ref }]]);
		expect(t).toMatchObject({ saved: null, cards: [{ title: 'Take back a resisted craving?', lines: [{ name: 'No smoking', was: 'Craving resisted, 14:00' }] }] });
		press(t, true);
		expect(db.select().from(craving).all()).toEqual([]);
		undo(app, { talk: t.talk, what: t.cards[0].id });
		expect(db.select().from(craving).all()).toMatchObject([{ time: '14:00' }]);
	});
	it('ticks a to-do and a line at once, says so, and takes it back', async () => {
		const { id } = act('todo_add', { text: 'Shopping', items: ['Milk', 'Eggs'] }).todo as Obj;
		const t = await once([['todos', {}]], [['todo_change', { todo: id, items: [{ line: 'milk', done: true }, { text: 'Bread' }] }]]);
		expect(rows(t)).toEqual(['To-do · Shopping: Milk done, Bread added']);
		undo(app, { talk: t.talk, what: t.saved!.id });
		expect(loadTodos(me, today)[0].items.map((i) => [i.text, i.done])).toEqual([['Milk', false], ['Eggs', false]]);
		expect(rows(await once([['todo_change', { todo: id, done: true }]]))).toEqual(['To-do · Shopping: Done']);
	});
	it('asks before words of a to-do are gone, and takes along what a list put away left behind', async () => {
		const { id } = act('todo_add', { text: 'Shopping', items: ['Milk', 'Eggs'] }).todo as Obj;
		const t = await once([['todo_change', { todo: id, items: [{ line: 1, remove: true }] }]]);
		expect(t).toMatchObject({ saved: null, cards: [{ title: 'Change a to-do?', lines: [{ name: 'To-do · Shopping', was: 'Milk, Eggs', now: 'Eggs' }] }] });
		press(t, true);
		expect(loadTodos(me, today)[0].items.map((i) => i.text)).toEqual(['Eggs']);
		const away = await once([['todo_change', { todo: id, items: [{ line: 1, done: true }], list: 'putAway' }]]);
		expect(rows(away)).toEqual(['To-do · Shopping: Someday']);
		expect(loadTodos(me, today)).toHaveLength(2);
		undo(app, { talk: away.talk, what: away.saved!.id });
		expect(loadTodos(me, today)).toHaveLength(1);
	});
});

describe('one small change to one habit', () => {
	const edit = (h: string, set: Obj): Ask => ['setup', { changes: [{ op: 'edit_habit', habit: h, set }] }];
	const named = (name: string) => (act('describe', {}).habits as Obj[]).find((h) => h.name === name);
	it.each([
		['its goal', ['setup', { changes: [{ op: 'slot', habit: 'Drink water', slot: 1, set: { targets: { Glasses: 10 } } }] }], 'Drink water: Glasses: 10, was 8'],
		['how often', edit('Drink water', { schedule: { kind: 'frequency', times: 2, period: 'week' } }), 'Drink water: Schedule: 2 times a week, was Every day'],
		['its time', edit('Drink water', { cue: { time: '07:00', place: null, range: null } }), 'Drink water: When: 07:00'],
		['its name', edit('Drink water', { name: 'Water' }), 'Drink water: now called Water']
	] as [string, Ask, string][])('is saved at once, with Undo: %s', async (_, ask, said) => {
		const { id } = named('Drink water')!;
		const form = () => act('setup_read', { ref: `habit:${id}` });
		const was = form();
		const t = await once([ask]);
		expect(rows(t)).toEqual([said]);
		expect(t.cards).toEqual([]);
		expect(answers[0][0].saved).toBe(true);
		expect(form()).not.toEqual(was);
		expect(undo(app, { talk: t.talk, what: t.saved!.id })).toMatchObject({ saved: { undone: true } });
		expect(form()).toEqual(was);
	});
	it('goes with what was logged in the same sentence, and a second one in it asks', async () => {
		const t = await once([['log_done', { habit: 'Vitamins' }], edit('Reading', { name: 'Read' }), edit('Running', { name: 'Run' })]);
		expect(rows(t)).toEqual(['Vitamins: Done', 'Reading: now called Read']);
		expect(t.cards.map((c) => c.title)).toEqual(['Change Running?']);
		undo(app, { talk: t.talk, what: t.saved!.id });
		expect([!!named('Reading'), !!named('Running'), status('Vitamins')]).toEqual([true, true, 'due']);
	});
	it.each([
		['two parts of it', edit('Reading', { name: 'Read', cue: { time: '07:00', place: null, range: null } })],
		['a part that isn’t small', edit('Reading', { private: true })],
		['days that were', ['setup', { changes: [{ op: 'edit_habit', habit: 'Reading', set: { schedule: { kind: 'frequency', times: 2, period: 'week' } }, scheduleApplies: 'past' }] }]],
		['two habits in one call', ['setup', { changes: [{ op: 'edit_habit', habit: 'Reading', set: { name: 'Read' } }, { op: 'edit_habit', habit: 'Floss', set: { name: 'Flossing' } }] }]],
		['its archive', ['setup', { changes: [{ op: 'archive', habit: 'Reading' }] }]]
	] as [string, Ask][])('is more than that, and asks: %s', async (_, ask) => {
		const t = await once([ask]);
		expect(t.saved).toBeNull();
		expect(t.cards).toHaveLength(1);
	});
});

describe('what is asked first', () => {
	it('is anything that loses a log: a skip over a done day, a day put back, a shorter list of sets, a note', async () => {
		act('log_done', { habit: 'Running' });
		act('log_skip', { habit: 'Floss' });
		act('log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 80, Reps: 8 }, { Weight: 80, Reps: 8 }] });
		act('write_log_note', { habit: 'Vitamins', text: 'With food.' });
		saveDayNote(me, today, 'A good day.');
		const calls: Ask[] = [
			['log_skip', { habit: 'Running' }],
			['log_undo', { habit: 'Running' }],
			['log_done', { habit: 'Floss' }],
			['log_task', { habit: 'Gym', task: 'Squat', sets: [{ Weight: 80, Reps: 8 }] }],
			['write_log_note', { habit: 'Vitamins', text: 'Without.' }],
			['write_day_note', { text: 'A bad day.' }]
		];
		const t = await once(calls);
		expect(t.saved).toBeNull();
		expect(t.cards.map((c) => c.lines[0])).toEqual([
			{ name: 'Running', was: 'Done', now: 'Skipped' },
			{ name: 'Running', was: 'Done', now: 'Nothing logged' },
			{ name: 'Floss', was: 'Skipped', now: 'Done' },
			{ name: 'Gym', was: 'Squat: 80 kg × 8, 8', now: 'Squat: 80 kg × 8' },
			{ name: 'Vitamins · Note', was: 'With food.', now: 'Without.' },
			{ name: 'Note', was: 'A good day.', now: 'A bad day.' }
		]);
		expect([status('Running'), status('Floss'), summary('Gym'), getDayNote(me, today)]).toEqual(['done', 'skipped', 'Squat: 80 kg × 8, 8', 'A good day.']);
		// Added to, a note loses nothing.
		expect(rows(await once([['write_day_note', { text: 'And a walk.', append: true }], ['write_log_note', { habit: 'Vitamins', text: 'Twice.', append: true }]]))).toEqual(['Vitamins · Note: Twice.', 'Note: And a walk.']);
	});
	it('is more than five things in one sentence, in one call or in several', async () => {
		const all = ['Vitamins', 'Floss', 'Running', 'Reading'];
		const many = await once([['log_many', { entries: [{ habit: 'Vitamins', dates: [day(3), day(2), day(1)] }, { habit: 'Floss', dates: [day(3), day(2), day(1)] }] }]]);
		expect(many).toMatchObject({ saved: null, cards: [{ title: 'Log 6 things at once?', yes: 'Log them' }] });
		expect(status('Vitamins', day(3))).not.toBe('done');
		expect(press(many, true).state).toBe('yes');
		expect(status('Vitamins', day(3))).toBe('done');
		undo(app, { talk: many.talk, what: many.cards[0].id });
		expect(status('Vitamins', day(3))).not.toBe('done');

		const one = await once([...all.map((habit): Ask => ['log_done', { habit }]), ['log_value', { habit: 'Drink water', value: 1 }], ['log_slip', { habit: 'No smoking' }]]);
		expect(rows(one)).toHaveLength(5);
		expect(one.cards).toMatchObject([{ title: 'Save this too?', lines: [{ name: 'No smoking', now: '1 slip' }] }]);
		expect(db.select().from(slip).all()).toEqual([]);
	});
	it('is every other change to the setup, each thing it changes on the card, and nothing else', async () => {
		const t = await once([
			['setup', { changes: [{ op: 'slot', habit: 'Drink water', slot: 1, set: { targets: { Glasses: 10 } }, logsFollow: 'all' }] }],
			['setup', { changes: [{ op: 'edit_habit', habit: 'Running', set: { name: 'Run', schedule: { kind: 'frequency', times: 2, period: 'week' }, cue: { time: '07:00', place: null, range: null } } }] }],
			['setup', { changes: [{ op: 'pause', from: '2099-01-03', to: '2099-01-10', note: 'Away' }] }],
			['setup', { changes: [{ op: 'add_habit', habit: { name: 'Stretching', schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] } } }] }],
			['setup', { changes: [{ op: 'archive', habit: 'Reading' }] }],
			['bulk', { action: { name: 'pause', from: today, to: today }, ids: ['Floss'] }]
		]);
		expect(t.saved).toBeNull();
		expect(t.cards.map((c) => [c.title, c.yes])).toEqual([
			['Change Drink water?', 'Change it'],
			['Change Running?', 'Change it'],
			['Pause everything?', 'Pause'],
			['Add Stretching?', 'Add'],
			['Archive Reading?', 'Archive'],
			['Pause: Floss?', 'Pause']
		]);
		expect(lines(t, 0)).toEqual([['Glasses', '8', '10']]);
		expect(lines(t, 1)).toEqual([
			['Name', 'Running', 'Run'],
			['Schedule', 'Every day', '2 times a week'],
			['When', undefined, '07:00']
		]);
		expect(lines(t, 2)).toEqual([['Holiday', undefined, 'Sat 3 Jan to Sat 10 Jan (Away)']]);
		expect(lines(t, 3)).toEqual([['Schedule', undefined, 'Every day']]);
		expect(lines(t, 4)).toEqual([['Leaves your lists, keeps every log', undefined, undefined]]);
		expect(lines(t, 5)[0][0]).toBe('Floss');
		expect((act('describe', { compact: true }).habits as Obj[]).map((h) => h.name)).not.toContain('Stretching');

		expect(press(t, true, 1)).toMatchObject({ state: 'yes' });
		expect((act('describe', {}).habits as Obj[]).find((h) => h.name === 'Run')).toMatchObject({ schedule: '2 times a week' });
		expect(undo(app, { talk: t.talk, what: t.cards[1].id })).toMatchObject({ card: { state: 'undone' } });
		expect((act('describe', {}).habits as Obj[]).find((h) => h.name === 'Running')).toMatchObject({ schedule: 'Every day' });
		expect(press(t, false, 3)).toMatchObject({ state: 'no' });
		expect(press(t, true, 3)).toMatchObject({ state: 'no' });
	});
	it('is never a deletion: it is refused, however it is asked', async () => {
		const t = await once([
			['setup', { changes: [{ op: 'delete', habit: 'Gym' }] }],
			['setup', { changes: [{ op: 'edit_habit', habit: 'Gym', set: { name: 'Gym 2' } }, { op: 'tag', tag: 'legs', delete: true }] }],
			['setup', { changes: [{ op: 'stats', change: { op: 'board.delete', id: 'x' } }] }],
			['setup', { changes: [{ op: 'view', change: { op: 'delete', id: 'x' } }] }],
			['setup', { changes: [{ op: 'remove_template', template: 'x' }] }]
		]);
		expect(answers[0].map((a) => a.error)).toEqual(Array(5).fill(expect.stringContaining('Nothing is deleted for good from here')));
		expect(t).toMatchObject({ saved: null, cards: [] });
	});
});

describe('a Yes', () => {
	it('saves what the card says or nothing: when things changed since, the card says what it would do now', async () => {
		act('log_value', { habit: 'Weigh in', value: 81 });
		const t = await once([['log_value', { habit: 'Weigh in', value: 80 }]]);
		act('log_value', { habit: 'Weigh in', value: 82 });
		expect(press(t, true)).toMatchObject({ state: 'open', note: expect.stringContaining('look again'), lines: [{ was: expect.stringContaining('82 kg') }] });
		expect(summary('Weigh in')).toBe('Scale: 82 kg');
		expect(press(t, true)).toMatchObject({ state: 'yes' });
		expect(summary('Weigh in')).toBe('Scale: 80 kg');
	});
	it('to one card leaves another about the same habit as good as it was', async () => {
		const t = await once([
			['setup', { changes: [{ op: 'slot', habit: 'Drink water', slot: 1, set: { targets: { Glasses: 10 } }, logsFollow: 'all' }] }],
			['setup', { changes: [{ op: 'edit_habit', habit: 'Drink water', set: { name: 'Water', cue: { time: '09:00', place: null, range: null } } }] }]
		]);
		expect([press(t, true, 0).state, press(t, true, 1).state]).toEqual(['yes', 'yes']);
		undo(app, { talk: t.talk, what: t.cards[1].id });
		undo(app, { talk: t.talk, what: t.cards[0].id });
		expect(act('describe', {}).habits).toContainEqual(expect.objectContaining({ name: 'Drink water', variants: [expect.objectContaining({ tasks: [expect.objectContaining({ targets: { Glasses: 8 } })] })] }));
	});
	it('is told to the assistant with the next sentence, and a card said anew takes the place of the old one', async () => {
		const goal = (Glasses: number): Ask[] => [['setup', { changes: [{ op: 'slot', habit: 'Drink water', slot: 1, set: { targets: { Glasses } }, logsFollow: 'all' }] }]];
		const b = brain([goal(10)], [goal(12)], ['Right.']);
		const first = await say(b);
		const second = await say(b, first.talk);
		expect(heard[1]).toContain('Still on the screen, not answered: “Change Drink water?”');
		expect(second.cards.map((c) => c.lines[0].now)).toEqual(['12']);
		expect(() => press(first, true)).toThrow(/Say it again/);
		press(second, false);
		await say(b, first.talk);
		expect(heard[2]).toContain('they pressed No, so nothing changed');
		expect(heard[2]).not.toContain('Everything there is');
	});
});

describe('the conversation', () => {
	it('leaves private habits out of everything it is told, and can’t reach them', async () => {
		const secret = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, 'Secret'))).get()!.id;
		await once([['log_done', { habit: 'Secret' }], ['log_done', { habit: secret }], ['today', {}], ['setup_read', { ref: 'habits' }], ['bulk', { action: { name: 'archive' }, filter: {} }]], '');
		expect(heard[0]).toContain('Vitamins');
		expect(heard[0] + JSON.stringify(answers[0].slice(2))).not.toContain('Secret');
		expect(answers[0].slice(0, 2)).toEqual([{ error: expect.anything() }, { error: expect.anything() }]);
		expect(status('Secret')).not.toBe('done');
	});
	it('offers nothing that says to save, and knows what to do with every action that saves', async () => {
		const tools = toolsFor(app);
		for (const n of ['setup', 'bulk', 'log_many']) expect(Object.keys(tools.find((t) => t.name === n)!.input.properties as Obj)).not.toContain('apply');
		expect(ACTIONS.filter((a) => a.kind === 'write' && offered(a.name)).map((a) => a.name).sort()).toEqual([...HANDLED].sort());
		// Sent all the same, it changes nothing about who decides.
		const t = await once([['setup', { changes: [{ op: 'archive', habit: 'Gym' }], apply: true, check: 'x' }], ['setup_undo', { undo: 'x' }], ['log_plan', { habit: 'Gym', do: 'early' }]]);
		expect(t.cards).toHaveLength(1);
		expect(answers[0].slice(1)).toEqual([{ error: expect.stringContaining('No action called') }, { error: expect.stringContaining('No action called') }]);
	});
	it('says what was saved until something went wrong, and starts afresh after it', async () => {
		const b = brain([[['log_done', { habit: 'Vitamins' }]], new BrainError('offline')], ['Yes.']);
		const t = await say(b);
		expect(t).toMatchObject({ saved: { rows: [{ name: 'Vitamins', what: 'Done' }] }, answer: '', trouble: TROUBLE.offline });
		expect((await say(b, t.talk)).answer).toBe('Yes.');
		expect(heard[1]).toContain('Everything there is');
	});
	it('stops one that never ends, and keeps an error of its own to itself', async () => {
		const long = await say(brain(Array.from({ length: 50 }, () => [['today', {}]] as Ask[])));
		expect(long.trouble).toBe(TROUBLE.long);
		const spy = vi.spyOn(console, 'error').mockImplementation(() => {});
		expect((await once(new Error('/secret/path'))).trouble).toBe(TROUBLE.other);
		expect(spy).toHaveBeenCalled();
		spy.mockRestore();
	});
	it('hears a sentence sent twice once, and one at a time', async () => {
		const b = brain([[['log_value', { habit: 'Drink water', value: 1 }]], 'One.']);
		const id = randomUUID();
		const [a, again] = [say(b, undefined, id), say(b, undefined, id)];
		expect(() => say(b)).toThrow(/still busy/);
		expect(await a).toEqual(await again);
		expect(summary('Drink water')).toBe('Water: 1');
	});
	it('answers only the account it belongs to', async () => {
		const t = await once([['log_done', { habit: 'Vitamins' }]]);
		const other = appActor(await createAccount('tell-other', 'correct horse battery'));
		expect(() => undo(other, { talk: t.talk, what: t.saved!.id })).toThrow(/Say it again/);
		expect(status('Vitamins')).toBe('done');
	});
	it('keeps the sentence itself nowhere: not in the event log either', async () => {
		await tell(app, brain([[['log_done', { habit: 'Vitamins' }]]]), { id: randomUUID(), say: 'Zqwords of mine' });
		expect(JSON.stringify(db.select().from(event).all())).not.toContain('Zqwords');
	});
});

describe('loses', () => {
	const at = (occ: Obj | null) => ({ habitId: 'h', date: '2026-01-01', occ: occ && { variantId: null, status: 'due', level: null, notes: null, picks: null, finishedAt: null, extra: false, entries: [], ...occ } }) as never;
	const entry = (values: Obj, path: string | null = null) => ({ taskId: 't', path, values });
	const adds = new Set(['ml']);
	it.each([
		['nothing there', null, { status: 'done' }, false],
		['a due day done', {}, { status: 'done' }, false],
		['a missed day done', { status: 'missed' }, { status: 'done' }, false],
		['done and its day gone', { status: 'done' }, null, true],
		['done to skipped', { status: 'done' }, { status: 'skipped' }, true],
		['a lower level', { status: 'done', level: 'stretch' }, { status: 'done', level: null }, true],
		['a higher level', { status: 'done', level: 'minimum' }, { status: 'done', level: null }, false],
		['a sum that grew', { entries: [entry({ ml: 250 })] }, { entries: [entry({ ml: 500 })] }, false],
		['a sum that shrank', { entries: [entry({ ml: 500 })] }, { entries: [entry({ ml: 250 })] }, true],
		['a reading that grew', { entries: [entry({ kg: 80 })] }, { entries: [entry({ kg: 81 })] }, true],
		['another field filled', { entries: [entry({ kg: 80 })] }, { entries: [entry({ kg: 80, mood: 'x' })] }, false],
		['one of two equal sets', { entries: [entry({ kg: 80 }), entry({ kg: 80 })] }, { entries: [entry({ kg: 80 })] }, true],
		['the same set elsewhere', { entries: [entry({ kg: 80 }, 'a')] }, { entries: [entry({ kg: 80 }, 'b')] }, true],
		['a note added to', { notes: 'One.' }, { notes: 'One.\n\nTwo.' }, false],
		['a note replaced', { notes: 'One.' }, { notes: 'Two.' }, true]
	])('%s', (_, was, now, lost) => expect(loses(at(was), at(now), adds)).toBe(lost));
	it('looks at the habits inside a routine too', () => {
		const routine = (status: string) => ({ ...(at({}) as object), below: [{ ...(at({ status }) as object), habitId: 'inside' }] }) as never;
		expect(loses(routine('done'), routine('due'), adds)).toBe(true);
		expect(loses(routine('due'), routine('done'), adds)).toBe(false);
	});
});
