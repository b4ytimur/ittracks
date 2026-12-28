// The one pass over logs from before levels followed what was logged: only a finished log that says Target and reaches
// the Minimum changes, after a copy is kept, and its list on Today has the way back.
import { beforeAll, beforeEach, describe, expect, it, onTestFinished } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { appValue, occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { settleAll, userToday } from './today';
import { saveHabit } from './repo/habits';
import { saveTask } from './repo/tasks';
import { habitForm, taskForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor, type Actor } from './core/actor';
import { runAction } from './core/actions';
import { closeOldLevels, correctOldLevels, oldLevelsOf } from './old-levels';
import { setMarks } from './worked-out';

let me: string;
let app: Actor;
let today: string;
const d = (n: number) => addDays(today, n);
const nobody = new Set<string>();
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;
const levels = (habitId: string) => [-4, -3, -2, -1].map((n) => rowOn(habitId, d(n)).level);

/** A habit of 30 minutes (Minimum 10, Stretch 45) logged on four days, with the level each day says set by hand as old logs have it. */
function walk(name: string, days: [value: number, says: 'minimum' | 'stretch' | null][], more: Record<string, unknown> = {}) {
	const m = randomUUID();
	const taskId = saveTask(me, null, taskForm.parse({ name: `${name} task`, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [{ id: m, name: 'Minutes', type: 'duration', repeats: false }], parts: [] }))!;
	const v = randomUUID();
	const slot = { id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: 30 }, minTargets: { [m]: 10 }, stretchTargets: { [m]: 45 } };
	const id = saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-4), levels: { enabled: true, minimum: '', target: '', stretch: '' }, variants: [{ id: v, name: 'Main', slots: [slot] }], schedule: { kind: 'interval', every: 1, start: d(-4), variantId: v }, ...more }), today)!;
	settleAll(me, today);
	days.forEach(([value, says], i) => {
		runAction(app, 'log_value', { habit: id, date: d(i - 4), value });
		db.update(occurrence).set({ level: says }).where(eq(occurrence.id, rowOn(id, d(i - 4)).id)).run();
	});
	return id;
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('old-levels', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	app = appActor(me);
});
beforeEach(() => void db.delete(appValue).run());

describe('old logs that say Target', () => {
	it('say Minimum where that is all they reach; every other log stays as it is', async () => {
		const id = walk('Walk', [[12, null], [30, null], [12, 'minimum'], [50, null]]);
		const plain = walk('Without levels', [[12, null], [30, null], [12, null], [50, null]], { levels: { enabled: false, minimum: '', target: '', stretch: '' } });
		let copies = 0;
		expect(await correctOldLevels(async () => copies++)).toBe(1);
		expect(copies).toBe(1);
		expect(levels(id)).toEqual(['minimum', null, 'minimum', null]);
		expect(levels(plain)).toEqual([null, null, null, null]);
		expect(rowOn(id, d(-4)).status).toBe('done');
		expect(oldLevelsOf(me, nobody)).toEqual([{ habitId: id, name: 'Walk', logs: [{ id: rowOn(id, d(-4)).id, date: d(-4) }] }]);
		expect(oldLevelsOf(me, new Set([id]))).toEqual([]);
		// Once: a level set since is left alone.
		db.update(occurrence).set({ level: null }).where(eq(occurrence.id, rowOn(id, d(-4)).id)).run();
		expect(await correctOldLevels(async () => copies++)).toBe(0);
		expect([copies, levels(id)[0]]).toEqual([1, null]);
	});
	it('go back to Target from the list, but for one corrected since, and the list goes', async () => {
		const id = walk('Run', [[12, null], [15, null], [30, null], [30, null]]);
		await correctOldLevels(async () => {});
		expect(levels(id).slice(0, 2)).toEqual(['minimum', 'minimum']);
		runAction(app, 'log_value', { habit: id, date: d(-3), value: 50, mode: 'set' });
		closeOldLevels(me, true);
		expect(levels(id).slice(0, 2)).toEqual([null, 'stretch']);
		expect(oldLevelsOf(me, nobody)).toEqual([]);
	});
	it('are put back as something a person did, which sync sends, where the pass is the app’s own', async () => {
		const id = walk('Row', [[12, null], [30, null], [30, null], [30, null]]);
		const own: (string | null)[] = [];
		const marked = <T>(write: () => T) => {
			const r = write();
			own.push(levels(id)[0]);
			return r;
		};
		setMarks({ workedOut: marked, replaced: marked, carried: (_, write) => write() });
		onTestFinished(() => setMarks(null));
		await correctOldLevels(async () => {});
		closeOldLevels(me, true);
		expect([own, levels(id)[0]]).toEqual([['minimum'], null]);
	});
	it('are not touched when no copy can be kept, and are tried again', async () => {
		const id = walk('Swim', [[12, null], [30, null], [30, null], [30, null]]);
		await expect(correctOldLevels(() => Promise.reject(new Error('The disk is full')))).rejects.toThrow('full');
		expect(levels(id)[0]).toBe(null);
		await correctOldLevels(async () => {});
		expect(levels(id)[0]).toBe('minimum');
		closeOldLevels(me, false);
		expect([levels(id)[0], oldLevelsOf(me, nobody)]).toEqual(['minimum', []]);
	});
});
