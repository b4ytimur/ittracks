// A Slot added to a habit after some days were logged: finished logs keep the plan they had, the
// preview says so, logsFollow brings the new Slots to today's log or every log, a cleared log takes
// them too, and setup_undo puts the plan back without hiding a value logged since.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '../db';
import { habit, occurrence } from '../db/schema';
import { createAccount } from '../auth';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, ActionError, type Actor } from './actor';
import { runAction } from './actions';

let me: string;
let app: Actor;
let today: string;

type Row = Record<string, unknown>;
const run = (name: string, input: unknown = {}) => runAction(app, name, input) as Row;
const setup = (changes: unknown[], apply = false) => run('setup', { changes, ...(apply ? { apply: true } : {}) });
const day = (back: number) => addDays(today, -back);
const grams = (date: string, value = 5) => run('log_value', { habit: 'Creatine', field: 'Grams', date, value, mode: 'set' });
const refused = (fn: () => unknown, text: RegExp) => {
	try {
		fn();
	} catch (e) {
		expect(e).toBeInstanceOf(ActionError);
		expect((e as ActionError).message).toMatch(text);
		return;
	}
	throw new Error('expected a refusal');
};
const statusOn = (date: string) => {
	const id = db.select({ id: habit.id }).from(habit).where(and(eq(habit.accountId, me), eq(habit.name, 'Creatine'))).get()!.id;
	return db.select({ status: occurrence.status }).from(occurrence).where(and(eq(occurrence.habitId, id), eq(occurrence.date, date))).get()?.status;
};

const addDose = [
	{ op: 'add_task', key: 'dose', task: { name: 'Creatine dose', metrics: [{ name: 'Grams', type: 'number', unit: 'g' }] } },
	{ op: 'edit_habit', habit: 'Creatine', set: { variants: [{ name: 'Creatine', slots: [{ taskId: 'dose', targets: { Grams: 5 } }] }] } }
];

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('plan-tester', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	app = appActor(me);
	today = userToday(me);
	const creatine = { name: 'Creatine', startDate: day(5), schedule: { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] }, variants: [{ name: 'Creatine', slots: [] }] };
	setup([{ op: 'add_habit', habit: creatine }], true);
	for (const back of [5, 4, 3, 2, 1, 0]) run('log_done', { habit: 'Creatine', date: day(back) });
});

describe('a Slot added after days were logged', () => {
	it('the preview warns that finished logs keep the Slots they had, and names logsFollow', () => {
		const p = setup(addDose);
		const warnings = (p.changes as Row[])[1].warnings as string[];
		expect(warnings.join(' ')).toMatch(/today's log \(done\) and 5 earlier logs \(.+ to .+\) keep the Slots they had/);
		expect(warnings.join(' ')).toMatch(/logsFollow: "all"/);
	});

	it('applied as it is, the finished logs keep their plan; a cleared log takes the new one', () => {
		setup(addDose, true);
		refused(() => grams(today), /No field called “Grams”/);
		refused(() => grams(day(1)), /No field called “Grams”/);
		run('log_undo', { habit: 'Creatine', clear: true });
		expect(grams(today)).toMatchObject({ field: 'Creatine dose: Grams', value: 5, status: 'done' });
	});

	it('logsFollow all brings the Slots to every log, keeps done, and undo puts the plan back', () => {
		const p = setup([{ op: 'edit_habit', habit: 'Creatine', set: {}, logsFollow: 'all' }]);
		expect((p.summary as string[])[0]).toMatch(/5 earlier logs \(.+\) take the Slots as they are now/);
		const r = setup([{ op: 'edit_habit', habit: 'Creatine', set: {}, logsFollow: 'all' }], true);
		expect(grams(day(1))).toMatchObject({ value: 5, status: 'done' });
		expect(statusOn(day(2))).toBe('done');
		run('setup_undo', { undo: r.undo });
		// Back to the plan it had, except the day logged into since, which keeps showing its value.
		refused(() => grams(day(2)), /No field called “Grams”/);
		expect(grams(day(1), 6)).toMatchObject({ value: 6 });
	});

	it('logsFollow today reaches only today', () => {
		run('log_done', { habit: 'Creatine', how: 'mark' });
		setup([{ op: 'edit_habit', habit: 'Creatine', set: { variants: [{ name: 'Creatine', slots: [{ taskId: 'Creatine dose', targets: { Grams: 3 } }] }] } }], true);
		const p = setup([{ op: 'edit_habit', habit: 'Creatine', set: {}, logsFollow: 'today' }]);
		expect((p.summary as string[])[0]).toMatch(/today's log \(done\) takes the Slots/);
		expect(((p.changes as Row[])[0].warnings as string[]).join(' ')).toMatch(/earlier logs .* keep the Slots/);
	});
});
