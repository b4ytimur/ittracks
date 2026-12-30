// Two and three devices with the whole app on them: people log, plan, pause and open Today on each, and
// once everything has arrived every device shows the same days, down to what the app worked out itself.
import { eq } from 'drizzle-orm';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { logDone, undoClears, undoFilled } from '../../core/log';
import type { Actor } from '../../core/actor';
import { exportJson } from '../../core/export';
import type { OccRow } from '../../core/day';
import { restoreLogs, takeBack, withDayCopies } from '../../core/day-copies';
import { db } from '../../db';
import { occurrence } from '../../db/schema';
import { act, appOp, HISTORIES, open, openedOp, pastOp, planOp, routineDay, routineOp, settingOp, shelvedOp, soloOp, type Act, type AppOp } from './app-ops';
import type { AppCopy } from './app-copy';
import { openAppGroup } from './app-group';
import { undoRoutine, withRoutineUndo } from '../../routine-day';
import { boardsOf, saveStats, statsContext } from '../../stats';
import { ACCOUNT } from './world';

const RUNS = Number(process.env.SIM_RUNS ?? 20);
/** The same histories every time, so a change never fails for one it has nothing to do with. */
const SEED = Number(process.env.SIM_SEED ?? 1);
/** SIM_FAST: a history that fails is printed as it is. SIM_PATH: only that one, from the `path` it was printed with. */
const HOW = { seed: SEED, path: process.env.SIM_PATH, endOnFailure: !!process.env.SIM_FAST };
// A history that is cut off would go on in the next test's databases.
vi.setConfig({ testTimeout: 10_000 + RUNS * 3_000 });

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

type Shown = Record<string, unknown>;

/** Every day as it is in the table, less what is still open today: opening Today plans that. */
const rowsOf = (a: AppCopy) =>
	a.sqlite.prepare(`SELECT habit_id, date, status, level, finished_at, rollup, extra FROM occurrence WHERE NOT (date = ? AND status = 'due') ORDER BY date, habit_id`).all(a.today());

const eachDay = (change: (day: Shown) => Shown) => (all: Shown) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? change(v as Shown) : v]));
const untimed = eachDay((day) => ({ ...day, finished_at: undefined }));
/** Without the level of the days nobody finished: the app gave them one as they ended. */
const unlevelled = eachDay((day) => (day.finished_at ? day : { ...day, level: undefined }));
/** What Today shows, and every day as its page shows it, by date and habit. */
function shown(a: AppCopy): Shown {
	const today = open(a);
	const names = new Map(Object.entries(a.world.habits).map(([name, id]) => [id, name]));
	const rows = a.sqlite
		.prepare(`SELECT o.id, o.habit_id, o.date, o.status, o.level, o.finished_at, o.extra, o.notes, o.rollup, o.kept,
			(SELECT json_group_array(json_array(path, "values")) FROM (SELECT * FROM entry WHERE occurrence_id = o.id ORDER BY path, "values")) AS entries
			FROM occurrence o ORDER BY o.date`)
		.all() as ({ id: string; habit_id: string; date: string } & Shown)[];
	const days = rows
		.map(({ id: _, habit_id, date, ...rest }) => [`${date} ${names.get(habit_id)}`, Object.fromEntries(Object.entries(rest).filter(([, v]) => v !== null && v !== '[]' && v !== 0)) as Shown] as const)
		// Planned, and nothing in it: that a row is there says only that Today was opened then. Today shows what is due.
		.filter(([, { rollup: _, extra: __, ...day }]) => JSON.stringify(day) !== '{"status":"due"}');
	const cards = JSON.parse(JSON.stringify(today.build)) as { name: string }[];
	// What an Undo of a done day would take away with it, from the event log.
	const undos = a.as(() => rows.filter((o) => o.status === 'done').map((o) => [`Undo ${o.date} ${names.get(o.habit_id)}`, undoOf(a.actor, db.select().from(occurrence).where(eq(occurrence.id, o.id)).get()!)] as const));
	return { ...Object.fromEntries(days), ...Object.fromEntries(cards.map((c) => [`Today ${c.name}`, c])), ...Object.fromEntries(undos) };
}

const variantToday = (all: Shown, habit: string) => (all[`Today ${habit}`] as { occurrence: { variantName: string | null } | null } | undefined)?.occurrence?.variantName;

const undoOf = (actor: Actor, occ: OccRow) => ({ clears: undoClears(actor, occ), empties: undoFilled(actor, occ) });

/** All that is set up on a device: every table but the days, the log of events and what each device keeps for itself. */
function setup(a: AppCopy) {
	const { occurrence: _, entry: __, event: ___, ...tables } = JSON.parse(JSON.stringify(a.as(() => exportJson(a.actor)).tables)) as Record<string, Record<string, unknown>[]>;
	return Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.map(({ settledThrough: _, ...row }) => JSON.stringify(row)).sort()]));
}

const openApps = (size: number, server = false) => openAppGroup<Act, Shown>(size, { server, act, shown, rows: rowsOf });

describe('devices with the whole app', () => {
	it.each([2, 3])('show the same days, %i of them', async (size) => {
		await fc.assert(
			fc.asyncProperty(fc.array(appOp(size), { minLength: 5, maxLength: 40 }), async (ops) => {
				const g = openApps(size);
				try {
					for (const op of ops) await g.step(op);
					await g.agree();
				} finally {
					g.close();
				}
			}),
			{ ...HOW, numRuns: RUNS }
		);
	});

	it('show the same days where old files are removed and who was away starts over', async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(fc.oneof({ weight: 5, arbitrary: appOp(3) }, { weight: 1, arbitrary: fc.constant<AppOp>({ r: 0, k: 'deliver', n: 0 }) }), { minLength: 5, maxLength: 40 }), async (ops) => {
				const g = openApps(3, true);
				try {
					for (const op of ops) await g.step(op);
					await g.agree();
				} finally {
					g.close();
				}
			}),
			{ ...HOW, numRuns: RUNS }
		);
	});

	it('go back with the one that restores a backup, whatever they did since', async () => {
		const ops = (max: number) => fc.array(appOp(2), { minLength: 3, maxLength: max });
		await fc.assert(
			fc.asyncProperty(ops(15), ops(25), fc.nat(1), async (before, since, r) => {
				const g = openApps(2);
				try {
					for (const op of [...before, { r: 0, k: 'sync' }, { r, k: 'back up' }, ...since, { r: 0, k: 'sync' }, { r, k: 'restore' }, { r, k: 'publish' }] as AppOp[]) await g.step(op);
					const [days, rest] = [shown(g.apps[r]), setup(g.apps[r])];
					expect(await g.agree()).toEqual(days);
					for (const a of g.apps) expect(setup(a)).toEqual(rest);
				} finally {
					g.close();
				}
			}),
			{
				...HOW,
				numRuns: RUNS,
				// Out of a group it was moved into since, also where the group itself went meanwhile.
				examples: [[[], [{ r: 0, k: 'move', h: 'run', into: 'health', applies: 'today' }, { r: 0, k: 'sync' }, { r: 1, k: 'delete', h: 'health' }], 0]]
			}
		);
	});

	it('show the same routine, whatever was done and paused in it', async () => {
		await fc.assert(
			fc.asyncProperty(routineDay, async (ops) => {
				const g = openApps(2);
				try {
					for (const op of ops) await g.step(op);
					await g.agree();
				} finally {
					g.close();
				}
			}),
			{ ...HOW, numRuns: RUNS }
		);
	});

	const inRoutine: AppOp[] = [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, { r: 0, k: 'schedule', h: 'morning', to: 'other day' }, { r: 0, k: 'sync' }];
	const ignoring: AppOp[] = [{ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'past' }, { r: 0, k: 'unlogged', h: 'morning', rule: 'ignore' }, { r: 0, k: 'sync' }];
	// Its log is the first thing opened on the next day, before anything had the day that ended settled.
	const nextDay: AppOp[] = [{ r: 0, k: 'sync' }, { r: 1, k: 'publish' }, { r: 0, k: 'pass', hours: 24 }, { r: 1, k: 'log anyway', h: 'morning', ago: 3 }];
	// Anything that comes after has the days counted again.
	const openedLast: AppOp[] = [{ r: 1, k: 'publish' }, ...[1, 2, 3, 4].map((ago) => ({ r: 1, k: 'log anyway', h: 'morning', ago }) as AppOp)];
	it.each([
		['of a routine, whatever was done in it and planned for it', routineOp, inRoutine],
		['of habits whose plan changes in the middle of a week', planOp, [] as AppOp[]],
		['of a routine whose plan goes by what was done before', pastOp, [{ r: 0, k: 'schedule', h: 'morning', to: 'two days after it was done' }, { r: 0, k: 'pass', hours: 72 }] as AppOp[]],
		['of a routine that is opened by hand where it had no day', openedOp, ignoring, openedLast],
		['of a routine that is opened right after midnight', openedOp, ignoring, nextDay],
		['of habits that are set to something else and back', settingOp, [] as AppOp[]]
	] as [string, (size: number) => fc.Arbitrary<AppOp | AppOp[]>, AppOp[], AppOp[]?][])('show the same days %s', async (_, op, begin, end = []) => {
		await fc.assert(
			fc.asyncProperty(fc.array<AppOp | AppOp[]>(op(2), { minLength: 4, maxLength: 22 }), async (ops) => {
				const g = openApps(2);
				try {
					for (const op of [...begin, ...ops.flat(), ...end]) await g.step(op);
					await g.agree();
				} finally {
					g.close();
				}
			}),
			{ ...HOW, numRuns: RUNS }
		);
	});

	it.each(HISTORIES)('$name', async ({ size = 2, ops, ends = {} }) => {
		const g = openApps(size);
		try {
			for (const op of ops) await g.step(op);
			const all = await g.agree();
			for (const [day, what] of Object.entries(ends)) what ? expect({ level: null, ...(all[day] as object) }, day).toMatchObject(what) : expect(all, day).not.toHaveProperty([day]);
		} finally {
			g.close();
		}
	});

	it('take back what was done in a routine, also once it was sent with the plan it was done against', async () => {
		const g = openApps(2);
		const [phone, laptop] = g.apps;
		const { morning, water } = phone.world.habits;
		await g.step({ r: 0, k: 'move', h: 'water', into: 'morning', applies: 'today' });
		await g.step({ r: 0, k: 'open' });
		const dayOf = (a: AppCopy, id: string) => a.sqlite.prepare('SELECT id, habit_id AS habitId, date, status, goals FROM occurrence WHERE habit_id = ? AND date = ?').get(id, a.today()) as { id: string; habitId: string; date: string; status: string; goals: string | null };
		const taps: [name: string, tap: () => () => unknown][] = [
			['its Undo', () => {
				const { undo } = withRoutineUndo(dayOf(phone, morning), () => logDone(phone.actor, { habit: morning, how: 'targets' }));
				return () => undoRoutine(phone.actor, dayOf(phone, morning), undo!);
			}],
			['the undo of a log tool', () => {
				const day = [{ habitId: morning, date: phone.today() }];
				const { undo } = withDayCopies(phone.actor, day, 'Done', () => logDone(phone.actor, { habit: morning, how: 'targets' }));
				return () => restoreLogs(phone.actor, undo!);
			}],
			['Undo without a copy', () => {
				const day = { habitId: morning, date: phone.today() };
				withDayCopies(phone.actor, [day], 'Done', () => logDone(phone.actor, { habit: morning, how: 'targets' }));
				return () => takeBack(phone.actor, day);
			}]
		];
		for (const [name, tap] of taps) {
			const back = phone.as(tap);
			await g.agree();
			for (const a of g.apps) expect(dayOf(a, water), name).toMatchObject({ status: 'done', goals: expect.any(String) });
			phone.as(back);
			await g.agree();
			for (const a of [phone, laptop]) expect([dayOf(a, water).status, dayOf(a, morning).status], name).toEqual(['due', 'due']);
		}
		g.close();
	});

	it('keep what one of them made of the boards Stats starts with, where another opens Stats for the first time after', async () => {
		const g = openApps(2);
		const [phone, laptop] = g.apps;
		const stats = (a: AppCopy) => a.as(() => boardsOf(ACCOUNT, statsContext(ACCOUNT).P));
		const { boards, ...rest } = stats(phone);
		phone.as(() => saveStats(ACCOUNT, { ...rest, boards: [{ ...boards[0], name: 'Mine' }] }));
		await g.step({ r: 0, k: 'pass', hours: 1 });
		expect(stats(laptop).boards).toEqual(boards);
		await g.agree();
		for (const a of g.apps) expect(stats(a).boards).toEqual([{ ...boards[0], name: 'Mine' }]);
		g.close();
	});

	it.each([
		['alone', soloOp, 30],
		['whose habits go to the archive and back', shelvedOp, 16]
	])('changes nothing on a device %s', async (_, op, maxLength) => {
		await fc.assert(
			fc.asyncProperty(fc.array(op, { minLength: 3, maxLength }), async (ops) => {
				const g = openApps(1);
				const [a] = g.apps;
				try {
					for (const op of ops) {
						await g.step(op);
						const before = shown(a);
						await a.engine.publish();
						const after = shown(a);
						// Opened again when its plan had moved meanwhile: the app keeps the day as it was, by what is there it isn't due or another Variant is.
						if (op.k === 'undo' && (!(`Today ${op.h}` in after) || variantToday(after, op.h) !== variantToday(before, op.h))) continue;
						// Days that count again: by what is there they were finished when they were, which the app forgot as they stopped counting.
						const again = op.k === 'minimum counts' && op.on;
						// What a level means changed: one the app settled a day at goes with Levels, or with the day that is a miss
						// now, and comes back with them. The app alone leaves it there.
						const anew = op.k === 'levels' || (op.k === 'minimum counts' && !op.on);
						const seen = again ? untimed : anew ? unlevelled : (all: Shown) => all;
						expect(seen(after), JSON.stringify(op)).toEqual(seen(before));
					}
				} finally {
					g.close();
				}
			}),
			{
				...HOW,
				numRuns: RUNS,
				examples: [
					// In a group in the trash one habit was done, and another becomes due. Nothing else has habits in it.
					[[{ r: 0, k: 'delete', h: 'morning' }, { r: 0, k: 'trash', h: 'health', on: true }, { r: 0, k: 'value', h: 'water', ago: 0, n: 3, mode: 'add' }, { r: 0, k: 'schedule', h: 'read', to: 'daily' }]],
					// A day ended at the Minimum it reached, which then has no level, or doesn't count.
					[[{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'levels', on: false }]],
					[[{ r: 0, k: 'value', h: 'water', ago: 0, n: 1, mode: 'add' }, { r: 0, k: 'pass', hours: 24 }, { r: 0, k: 'minimum counts', h: 'water', on: false }]],
					// The Variant of today is another one by now, from a day logged since.
					[[{ r: 0, k: 'done', h: 'lift', ago: 0, level: null }, { r: 0, k: 'done', h: 'lift', ago: 2, level: null }, { r: 0, k: 'undo', h: 'lift', ago: 0, clear: false }]]
				]
			}
		);
	});
});
