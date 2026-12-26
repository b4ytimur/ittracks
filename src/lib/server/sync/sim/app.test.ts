// Two and three devices with the whole app on them: people log, plan, pause and open Today on each, and
// once everything has arrived every device shows the same days, down to what the app worked out itself.
import { eq } from 'drizzle-orm';
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { undoClears, undoFilled } from '../../core/log';
import type { Actor } from '../../core/actor';
import { exportJson } from '../../core/export';
import type { OccRow } from '../../core/day';
import { db } from '../../db';
import { occurrence } from '../../db/schema';
import { act, appOp, HISTORIES, open, soloOp, type AppOp } from './app-ops';
import { MONDAY, openApp, type AppCopy } from './app-copy';
import { folderSim } from './folder-sim';
import { serverSim } from './server-sim';

const RUNS = Number(process.env.SIM_RUNS ?? 20);
/** The same histories every time, so a change never fails for one it has nothing to do with. */
const SEED = Number(process.env.SIM_SEED ?? 1);
/** SIM_FAST: a history that fails is printed as it is. SIM_PATH: only that one, from the `path` it was printed with. */
const HOW = { seed: SEED, path: process.env.SIM_PATH, endOnFailure: !!process.env.SIM_FAST };
const HOUR = 3_600_000;
// A history that is cut off would go on in the next test's databases.
vi.setConfig({ testTimeout: 10_000 + RUNS * 3_000 });

beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

type Shown = Record<string, unknown>;

/** Every day as it is in the table, less what is still open today: opening Today plans that. */
const rowsOf = (a: AppCopy) =>
	a.sqlite.prepare(`SELECT habit_id, date, status, level, finished_at, rollup, extra FROM occurrence WHERE NOT (date = ? AND status = 'due') ORDER BY date, habit_id`).all(a.today());

/** What Today shows, and every day as its page shows it, by date and habit. */
const untimed = (all: Shown) => Object.fromEntries(Object.entries(all).map(([k, v]) => [k, v && typeof v === 'object' && !Array.isArray(v) ? { ...v, finished_at: undefined } : v]));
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

const undoOf = (actor: Actor, occ: OccRow) => ({ clears: undoClears(actor, occ), empties: undoFilled(actor, occ) });

/** All that is set up on a device: every table but the days, the log of events and what each device keeps for itself. */
function setup(a: AppCopy) {
	const { occurrence: _, entry: __, event: ___, ...tables } = JSON.parse(JSON.stringify(a.as(() => exportJson(a.actor)).tables)) as Record<string, Record<string, unknown>[]>;
	return Object.fromEntries(Object.entries(tables).map(([name, rows]) => [name, rows.map(({ settledThrough: _, ...row }) => JSON.stringify(row)).sort()]));
}

/** `server`: the first device keeps the files, and removes the old ones whenever a file would be under way. */
function openApps(size: number, server = false) {
	vi.setSystemTime(MONDAY);
	const folder = (server ? serverSim : folderSim)(size);
	const apps = Array.from({ length: size }, (_, i) => openApp(i, folder.store(i)));
	/** Devices with Today open since the last thing done on them. */
	const live = new Set<AppCopy>();
	const pass = (ms: number) => {
		const day = apps[0].today();
		vi.setSystemTime(Date.now() + ms);
		for (const a of apps) a.setClock(Date.now());
		if (apps[0].today() !== day) live.clear();
	};
	const newcomer = async (from: AppCopy) => {
		if (apps.length > size) return;
		await from.snapshot();
		const made = openApp(apps.length, folder.store(folder.copy(apps.indexOf(from))), { joins: true });
		made.setClock(Date.now());
		expect(await made.join()).toBe('joined');
		apps.push(made);
	};
	const step = async (planned: AppOp) => {
		const op = { ...planned, r: planned.r % apps.length };
		pass(60_000);
		if (op.k === 'pass') pass(op.hours * HOUR);
		else if (op.k === 'deliver') await (server ? apps[0].tidy() : folder.deliver(op.n));
		else if (op.k === 'sync') await rest();
		else if (op.k === 'newcomer') await newcomer(apps[op.r]);
		else if (op.k === 'publish' || op.k === 'pull') await apps[op.r].engine[op.k]();
		else {
			act(apps[op.r], op);
			live[op.k === 'open' ? 'add' : 'delete'](apps[op.r]);
		}
	};
	/** Everyone sends and gets everything until nothing moves. */
	const rest = async () => {
		for (let i = 0, moved = true; moved; i++) {
			if (i > 3 * apps.length) throw new Error('Never comes to rest');
			moved = false;
			for (const a of apps) moved = (await a.engine.publish()) > 0 || moved;
			await folder.heal();
			for (const a of apps) {
				const { applied, held, startedOver, stuck } = await a.engine.pull();
				expect([held, stuck]).toEqual([[], null]);
				moved = applied > 0 || startedOver || moved;
			}
		}
	};
	/** Once at rest every device shows the same, has said all there is to say, and left nothing to work out where Today was open. */
	const agree = async (): Promise<Shown> => {
		await rest();
		const before = [...live].map(rowsOf);
		const [first, ...others] = apps.map(shown);
		for (const o of others) expect(o).toEqual(first);
		expect([...live].map(rowsOf)).toEqual(before);
		for (const a of apps) expect(await a.engine.publish()).toBe(0);
		return first;
	};
	return { apps, step, agree, close: () => apps.forEach((a) => a.close()) };
}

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
					for (const op of [...before, { r: 0, k: 'sync' }, { r, k: 'back up' }, ...since, { r: 0, k: 'sync' }, { r, k: 'restore' }] as AppOp[]) await g.step(op);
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

	it.each(HISTORIES)('$name', async ({ ops, ends = {} }) => {
		const g = openApps(2);
		try {
			for (const op of ops) await g.step(op);
			const all = await g.agree();
			for (const [day, what] of Object.entries(ends)) what ? expect(all[day], day).toMatchObject(what) : expect(all, day).not.toHaveProperty([day]);
		} finally {
			g.close();
		}
	});

	it('changes nothing on a device alone', async () => {
		await fc.assert(
			fc.asyncProperty(fc.array(soloOp, { minLength: 3, maxLength: 30 }), async (ops) => {
				const g = openApps(1);
				const [a] = g.apps;
				try {
					for (const op of ops) {
						await g.step(op);
						const before = shown(a);
						await a.engine.publish();
						const after = shown(a);
						// Opened again when its plan had moved off today meanwhile: the app keeps the day, by what is there it isn't due.
						if (op.k === 'undo' && !(`Today ${op.h}` in after)) continue;
						// Days that count again: by what is there they were finished when they were, which the app forgot as they stopped counting.
						const again = op.k === 'minimum counts' && op.on;
						expect(again ? untimed(after) : after, JSON.stringify(op)).toEqual(again ? untimed(before) : before);
					}
				} finally {
					g.close();
				}
			}),
			{ ...HOW, numRuns: RUNS }
		);
	});
});
