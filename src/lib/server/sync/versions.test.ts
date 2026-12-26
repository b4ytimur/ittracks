// Devices that don't run the same version of the app. OLD is from before a migration that adds a table (pauses),
// columns (a Metric's quick numbers, a slip's feeling) and settings (theme): sim/versions.ts.
import { afterEach, describe, expect, it } from 'vitest';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { occurrenceIdOf } from '../ids';
import { registers } from './sim/look';
import { ACCOUNT, DATES, deviceId, HABITS, NEW, OLD, openReplica, START, TASKS, type Replica } from './sim/replica';

const open: Replica[] = [];
afterEach(() => open.splice(0).forEach((r) => r.close()));
function pair(first = NEW, second = OLD) {
	const store = memoryStore();
	const at = (i: number, o: Parameters<typeof openReplica>[3]) => (open.push(openReplica(i, store, START, o)), open.at(-1)!);
	return [at(0, { version: first }), at(1, { version: second }), (o: Parameters<typeof openReplica>[3]) => at(open.length, o)] as const;
}
const METRIC = 'metric-from-before-1';
const get = (r: Replica, sql: string, ...values: unknown[]) => r.sqlite.prepare(sql).get(...values) as Record<string, unknown> | undefined;
const metric = (r: Replica) => get(r, 'SELECT name, quick FROM metric WHERE id = ?', METRIC);
const settings = (r: Replica) => JSON.parse(get(r, 'SELECT data FROM settings')!.data as string) as Record<string, unknown>;
const set = (r: Replica, more: Record<string, unknown>) => r.sqlite.prepare('UPDATE settings SET data = ?').run(JSON.stringify({ ...settings(r), ...more }));
const pause = (r: Replica) => r.sqlite.prepare("INSERT INTO pause (id, account_id, habit_id, start, end, created_at) VALUES ('away', ?, ?, '2026-12-01', '2026-12-05', 1)").run(ACCOUNT, HABITS[0]);
/** The older device takes in what the newer one sent. */
const pass = async (from: Replica, to: Replica) => (await from.engine.publish(), await to.engine.pull());

describe('a device on the version before', () => {
	it('uses what it knows, and has the rest once it is updated', async () => {
		const [newer, older] = pair();
		newer.sqlite.exec(`UPDATE metric SET name = 'weight', quick = '[5]' WHERE id = '${METRIC}'`);
		pause(newer);
		set(newer, { scheme: 'dark', theme: 'forest' });
		expect(await pass(newer, older)).toMatchObject({ applied: 1, held: [] });
		expect(get(older, 'SELECT name FROM metric WHERE id = ?', METRIC)).toEqual({ name: 'weight' });
		expect(settings(older).scheme).toBe('dark');

		older.update();
		expect(await older.engine.pull()).toMatchObject({ applied: 0, held: [] });
		expect(metric(older)).toEqual({ name: 'weight', quick: '[5]' });
		expect(get(older, "SELECT habit_id FROM pause WHERE id = 'away'")).toEqual({ habit_id: HABITS[0] });
		expect(settings(older)).toMatchObject({ scheme: 'dark', theme: 'forest' });
		expect(older.db.all('SELECT * FROM sync_parked')).toEqual([]);
	});
	it('has new rows and days as the newer one made them', async () => {
		const [newer, older] = pair();
		newer.sqlite.exec(`INSERT INTO task_tag (task_id, tag_id, level) VALUES ('${TASKS[0]}', 'tag-from-before-2', 1)`);
		const id = occurrenceIdOf(HABITS[2], DATES[1]);
		newer.sqlite.prepare("INSERT INTO occurrence (id, habit_id, date, status, notes, kept) VALUES (?, ?, ?, 'due', 'a note', '[1]')").run(id, HABITS[2], DATES[1]);
		await pass(newer, older);
		expect(get(older, 'SELECT notes FROM occurrence WHERE id = ?', id)).toEqual({ notes: 'a note' });
		older.update();
		await older.engine.pull();
		expect(get(older, "SELECT level FROM task_tag WHERE task_id = ? AND tag_id = 'tag-from-before-2'", TASKS[0])).toEqual({ level: 1 });
		expect(get(older, 'SELECT notes, kept FROM occurrence WHERE id = ?', id)).toEqual({ notes: 'a note', kept: '[1]' });
	});
	it('sends none of it again', async () => {
		const [newer, older] = pair();
		pause(newer);
		await pass(newer, older);
		expect(await older.engine.publish()).toBe(0);
		older.update();
		expect(await older.engine.publish()).toBe(0);
	});
	it('loses nothing a newer one wrote when it edits the same row', async () => {
		const [newer, older] = pair();
		newer.sqlite.exec(`UPDATE metric SET quick = '[5]' WHERE id = '${METRIC}'`);
		set(newer, { theme: 'forest' });
		await pass(newer, older);
		older.setClock(START + 1000);
		older.sqlite.exec(`UPDATE metric SET name = 'renamed' WHERE id = '${METRIC}'`);
		set(older, { scheme: 'light' });
		await pass(older, newer);
		older.update();
		await older.engine.pull();
		for (const r of [newer, older]) {
			expect(metric(r)).toEqual({ name: 'renamed', quick: '[5]' });
			expect(settings(r)).toMatchObject({ scheme: 'light', theme: 'forest' });
		}
	});
	it('makes rows that start on a newer one as they would there', async () => {
		const [newer, older] = pair();
		older.sqlite.prepare("INSERT INTO slip (id, habit_id, date, created_at) VALUES ('new', ?, '2026-12-01', 1)").run(HABITS[0]);
		expect(await pass(older, newer)).toMatchObject({ applied: 1, held: [] });
		expect(get(newer, "SELECT count, feeling FROM slip WHERE id = 'new'")).toEqual({ count: 1, feeling: null });
	});
	it('ends up with the same row where both made it, and the older one made it last', async () => {
		const [newer, older] = pair();
		const link = (r: Replica, cols: string) => r.sqlite.exec(`INSERT INTO task_tag (task_id, tag_id${cols && ', level'}) VALUES ('${TASKS[0]}', 'tag-from-before-2'${cols})`);
		link(newer, ', 5');
		older.setClock(START + 1000);
		// Without a level, which is 2 to a newer one.
		link(older, '');
		await pass(newer, older);
		await pass(older, newer);
		older.update();
		await older.engine.pull();
		for (const r of [newer, older]) expect(get(r, "SELECT level FROM task_tag WHERE task_id = ? AND tag_id = 'tag-from-before-2'", TASKS[0])).toEqual({ level: 2 });
	});
	it('has a link again that a newer one changed after it was taken off here, though it knows nothing of what changed', async () => {
		const [newer, older] = pair();
		const its = get(newer, 'SELECT task_id AS task, tag_id AS tag FROM task_tag') as { task: string; tag: string };
		const link = (r: Replica, what = '1 AS there') => get(r, `SELECT ${what} FROM task_tag WHERE task_id = ? AND tag_id = ?`, its.task, its.tag);
		older.sqlite.prepare('DELETE FROM task_tag WHERE task_id = ? AND tag_id = ?').run(its.task, its.tag);
		newer.setClock(START + 1000);
		newer.sqlite.prepare('UPDATE task_tag SET level = 4 WHERE task_id = ? AND tag_id = ?').run(its.task, its.tag);
		await pass(older, newer);
		await pass(newer, older);
		expect([newer, older].map((r) => link(r))).toEqual([{ there: 1 }, { there: 1 }]);
		older.update();
		await older.engine.pull();
		expect([newer, older].map((r) => link(r, 'level'))).toEqual([{ level: 4 }, { level: 4 }]);
	});
	it('keeps what a row held that is deleted right after the update, while a link of it waits', async () => {
		const [newer, older] = pair();
		const all = 'SELECT * FROM task WHERE id = ?';
		const task = get(older, 'SELECT id, parent_task_id AS parent, area_id AS area FROM task WHERE area_id IS NOT NULL') as { id: string; parent: string; area: string };
		// It goes with the one it is a step of.
		const drop = () => [task.parent, task.id].forEach((id) => older.sqlite.prepare('DELETE FROM task WHERE id = ?').run(id));
		older.sqlite.prepare('DELETE FROM area WHERE id = ?').run(task.area);
		// Deleted and put back, as Undo does.
		const were = [task.parent, task.id].map((id) => get(older, all, id)!);
		drop();
		await older.engine.publish();
		for (const was of were) older.sqlite.prepare(`INSERT INTO task (${Object.keys(was).join(', ')}) VALUES (${Object.keys(was).map(() => '?').join(', ')})`).run(...Object.values(was));
		await pass(older, newer);
		older.update();
		drop();
		await older.engine.pull();
		await pass(older, newer);
		expect(registers(older)).toEqual(registers(newer));
	});
	it('does not send what the update filled in', async () => {
		const [, older] = pair();
		older.sqlite.exec(`UPDATE metric SET name = 'renamed' WHERE id = '${METRIC}'`);
		older.update();
		await older.engine.publish();
		expect(older.said.map((c) => c.cells)).toEqual([{ name: 'renamed' }]);
	});
	it('still sends what it had not when it was updated', async () => {
		const [newer, older] = pair();
		older.sqlite.prepare("INSERT INTO slip (id, habit_id, date, created_at) VALUES ('new', ?, '2026-12-01', 1)").run(HABITS[0]);
		// Taking in a change stamps its own first, and an update comes before they are sent.
		pause(newer);
		await pass(newer, older);
		older.update();
		older.sqlite.exec("UPDATE slip SET feeling = 'tired' WHERE id = 'new'");
		await pass(older, newer);
		expect(get(newer, "SELECT feeling FROM slip WHERE id = 'new'")).toEqual({ feeling: 'tired' });
	});
	it.each([
		['is updated later', OLD],
		['has the newer version already', NEW]
	])('gives a new device that %s what it could not use itself', async (_, version) => {
		const [newer, older, more] = pair();
		pause(newer);
		await pass(newer, older);
		await older.snapshot();
		const third = more({ version, joins: true });
		expect(await third.join(deviceId(7))).toBe('joined');
		third.update();
		await third.engine.pull();
		expect(get(third, "SELECT habit_id FROM pause WHERE id = 'away'")).toEqual({ habit_id: HABITS[0] });
	});
});
