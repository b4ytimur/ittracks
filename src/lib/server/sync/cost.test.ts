// What sync costs, against its budgets (docs/design/desktop-and-sync.md, slice 2b). Only with SYNC_COST=1, by itself:
// SYNC_COST=1 npx vitest run src/lib/server/sync/cost.test.ts
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join as path } from 'node:path';
import Database from 'better-sqlite3';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { addDays } from '#lib/engine/dates.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { occurrenceIdOf } from '../ids';
import { act, type Act } from './sim/app-ops';
import { MONDAY, openApp, type AppCopy } from './sim/app-copy';

/**
 * The budgets are for a computer people use. The machines tests run on are at least twice as slow, and not all alike:
 * one that takes longer over some plain work in a database gets as much longer here, up to twice.
 */
const [PLAIN_MS, SLOWER, SLOWEST] = [45, 2, 4];
function slower(): number {
	const db = new Database(':memory:');
	db.exec('CREATE TABLE t (id TEXT PRIMARY KEY, n INTEGER, data TEXT)');
	const [put, get] = [db.prepare('INSERT OR REPLACE INTO t VALUES (?, ?, ?)'), db.prepare('SELECT * FROM t WHERE id = ?')];
	const work = () => {
		for (let n = 0; n < 10_000; n++) {
			put.run(`row ${n}`, n, JSON.stringify({ n, date: '2026-01-01', cells: ['a', 'b', n] }));
			JSON.parse((get.get(`row ${n}`) as { data: string }).data);
		}
	};
	const took = median(Array.from({ length: 9 }, () => ms(work)));
	db.close();
	const times = Math.min(SLOWEST, Math.max(SLOWER, (SLOWER * took) / PLAIN_MS));
	console.log(`Plain work: ${took.toFixed(1)} ms, so ${times.toFixed(1)} times the budgets`);
	return times;
}
const DAY = 86_400_000;
const YEAR = 365;
let folder: string;
const open: AppCopy[] = [];
beforeAll(() => void (folder = mkdtempSync(path(tmpdir(), 'ittracks-cost-'))));
afterEach(() => open.splice(0).forEach((a) => a.close()));
afterAll(() => rmSync(folder, { recursive: true }));

const median = (xs: number[]) => [...xs].sort((a, b) => a - b)[Math.floor(xs.length / 2)];
const ms = (fn: () => unknown) => {
	const from = performance.now();
	fn();
	return performance.now() - from;
};
const record = (a: AppCopy, on: boolean) => a.sqlite.prepare('UPDATE sync_ctl SET capture = ?').run(Number(on));

/** The app with `days` days logged, in a file, as it runs. */
function used(name: string, days: number, store = memoryStore()): AppCopy {
	const a = openApp(open.length, store, { file: path(folder, `${name}.db`) });
	open.push(a);
	const today = a.today();
	const from = addDays(today, -days);
	record(a, false);
	a.sqlite.prepare('UPDATE habit SET start_date = ?').run(from);
	a.sqlite.prepare("UPDATE habit SET schedule = json_set(schedule, '$.start', ?) WHERE json_extract(schedule, '$.start') IS NOT NULL").run(from);
	const insert = a.sqlite.prepare("INSERT INTO occurrence (id, habit_id, date, status, finished_at, variant_id, extra) VALUES (?, ?, ?, 'done', ?, (SELECT id FROM variant WHERE habit_id = ? LIMIT 1), 0)");
	a.sqlite.transaction(() => {
		for (const name of ['water', 'read', 'meditate', 'floss', 'lift'] as const)
			for (let ago = 1; ago < days; ago++) {
				const [id, date] = [a.world.habits[name], addDays(today, -ago)];
				if (ago % 3) insert.run(occurrenceIdOf(id, date), id, date, 1e9 + ago, id);
			}
	})();
	record(a, true);
	return a;
}
/** The same app without sync: no triggers, and nothing told apart. */
function without(a: AppCopy): AppCopy {
	for (const name of a.sqlite.prepare("SELECT name FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync_on_%'").pluck().all()) a.sqlite.exec(`DROP TRIGGER "${name}"`);
	a.capture.workedOut = a.capture.replaced = (fn) => fn();
	return a;
}

describe.runIf(process.env.SYNC_COST)('what sync costs', () => {
	const steps: [string, Act][] = [
		['Today opened on a new day', { k: 'open' }],
		['a Done', { k: 'done', h: 'water', ago: 0, level: null }],
		['a Done taken back', { k: 'undo', h: 'water', ago: 0, clear: true }],
		['a number logged', { k: 'value', h: 'water', ago: 0, n: 2, mode: 'set' }],
		['a note', { k: 'note', h: 'read', ago: 1, text: 'went well' }],
		['a habit saved', { k: 'targets', min: null, target: 4 }],
		['a habit saved back', { k: 'targets', min: 1, target: 3 }],
		['a pause', { k: 'pause', h: 'read', from: 1, days: 2 }],
		['a pause ended', { k: 'end pause', n: 0 }]
	];
	it('is at most a fifth more for a save', () => {
		vi.useFakeTimers({ toFake: ['Date'] });
		try {
			vi.setSystemTime(MONDAY);
			const [bare, synced] = [without(used('bare', YEAR)), used('synced', YEAR)];
			const took = new Map(steps.map(([name]) => [name, { bare: [] as number[], synced: [] as number[] }]));
			for (let round = 0; round < 60; round++) {
				vi.setSystemTime(MONDAY + round * DAY);
				for (const a of [bare, synced]) a.setClock(Date.now());
				for (const [name, op] of steps) {
					const t = took.get(name)!;
					const one = { bare: () => t.bare.push(ms(() => act(bare, op))), synced: () => t.synced.push(ms(() => act(synced, op))) };
					// Whoever goes first finds a colder cache.
					for (const who of round % 2 ? (['bare', 'synced'] as const) : (['synced', 'bare'] as const)) one[who]();
				}
			}
			const table = [...took].map(([name, t]) => ({ name, bare: median(t.bare.slice(10)), synced: median(t.synced.slice(10)) }));
			for (const r of table) console.log(`${r.name}: ${r.bare.toFixed(1)} ms, with sync ${r.synced.toFixed(1)} ms (+${Math.round((r.synced / r.bare - 1) * 100)}%)`);
			// A small save can take a larger part of nothing much.
			expect(table.filter((r) => r.synced > r.bare * 1.2 && r.synced - r.bare > 1)).toEqual([]);
			const sum = (k: 'bare' | 'synced') => table.reduce((n, r) => n + r[k], 0);
			expect(sum('synced') / sum('bare')).toBeLessThan(1.2);
		} finally {
			vi.useRealTimers();
		}
	}, 120_000);

	// The days that follow are worked out again too, and these changes reach back over two and a half years.
	it('is a moment for what changed, on ten years of days', async () => {
		const times = slower();
		const store = memoryStore();
		const [a, b] = [used('a', 10 * YEAR, store), used('b', 10 * YEAR, store)];
		const note = (n: number, text: string) => a.sqlite.prepare('UPDATE occurrence SET notes = ? WHERE id IN (SELECT id FROM occurrence ORDER BY date DESC, id LIMIT ?)').run(text, n);
		const timed = async (name: string, budget: number, fn: () => Promise<unknown>) => {
			const from = performance.now();
			await fn();
			const took = performance.now() - from;
			console.log(`${name}: ${Math.round(took)} ms (at most ${budget})`);
			return took <= budget * times ? null : name;
		};
		// Works out the days of the groups, which the fixture leaves out.
		note(1, 'the first');
		await a.engine.publish();
		await b.engine.pull();
		note(500, 'a day');
		const over = [await timed('500 changes sent', 500, () => a.engine.publish()), await timed('500 changes taken in', 500, () => b.engine.pull())];
		note(5000, 'many days');
		await a.engine.publish();
		over.push(await timed('5,000 changes taken in', 1000, () => b.engine.pull()), await timed('nothing new', 100, () => b.engine.pull()));
		expect(b.sqlite.prepare("SELECT count(*) FROM occurrence WHERE notes = 'many days'").pluck().get()).toBe(5000);
		expect(over.filter((x) => x)).toEqual([]);
	}, 120_000);
});
