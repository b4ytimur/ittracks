// The engine around the merge: what it does with files it can't take, and with more than fits in one.
import { afterEach, describe, expect, it } from 'vitest';
import { plainCodec } from '#lib/sync/codec.ts';
import { formatHlc } from '#lib/sync/hlc.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { parseName } from '#lib/sync/names.ts';
import { TUNING, type BlobStore, type Change, type Version } from '#lib/sync/types.ts';
import { deviceId, GROUP, HABITS, NEW, openReplica, START, type Replica } from './sim/replica';
import { registers } from './sim/look';
import { ACCOUNT } from './sim/world';

const open: Replica[] = [];
const replica = (...args: Parameters<typeof openReplica>) => (open.push(openReplica(...args)), open.at(-1)!);
afterEach(() => open.splice(0).forEach((r) => r.close()));

const other = deviceId(9);
const at = (n: number) => formatHlc({ ms: START - 1000, ctr: n }, other);
const nameOf = (r: Replica, id = HABITS[0]) => (r.sqlite.prepare('SELECT name FROM habit WHERE id = ?').get(id) as { name: string } | undefined)?.name;
/** A store with these changes in it, one file each, as another device would have sent them. */
async function from(changes: Omit<Change, 'hlc'>[], version: Partial<Version> = {}) {
	const store = memoryStore();
	const log = createSyncLog({ store, codec: plainCodec, group: GROUP });
	for (const [i, c] of changes.entries()) {
		const s = await log.seal({ device: other, seq: i + 1 }, { ...NEW, ...version }, [{ hlc: at(i), ...c }]);
		await log.put(s.name, s.bytes);
	}
	return store;
}
const rename = (name: unknown, more: Partial<Change> = {}): Omit<Change, 'hlc'> => ({ table: 'habit', op: 'upd', key: [HABITS[0]], cells: { name }, ...more });

describe('a file the engine cannot take', () => {
	it.each<[string, Omit<Change, 'hlc'>]>([
		['a table that does not sync', rename('x', { table: 'account' })],
		['a table there is not', rename('x', { table: 'habit"; DROP TABLE habit; --' })],
		['a column there is not', rename('x', { cells: { 'name" = 1; --': 'x' } })],
		['a column of this device', rename('x', { cells: { settled_through: '2030-01-01' } })],
		['an account', rename('x', { cells: { account_id: 'someone' } })],
		['a key that is not one', rename('x', { key: [] })],
		['a value that is not one', rename({ a: 1 })],
		['a new row without all of it', rename('x', { op: 'ins', key: ['new'] })],
		['a day without its habit', { table: 'occurrence', op: 'upd', key: ['d'], cells: { notes: 'x' } }],
		['a setting that is not one', { table: 'settings', op: 'upd', key: [], cells: { scheme: 'dark' } }],
		['settings deleted', { table: 'settings', op: 'del', key: [] }],
		['a day deleted', { table: 'occurrence', op: 'del', key: ['d'] }],
		['an event deleted', { table: 'event', op: 'del', key: ['e'] }],
		['a value the database refuses', rename(null)]
	])('has %s: nothing of it is applied, and the next one is', async (_, bad) => {
		const r = replica(0, await from([bad, rename('good')]));
		const before = r.db.all('SELECT count(*) AS n FROM sync_clock');
		expect(await r.engine.pull()).toMatchObject({ applied: 1, held: [{ seq: 1, why: 'damaged' }] });
		expect(nameOf(r)).toBe('good');
		expect(r.db.all('SELECT count(*) AS n FROM sync_clock')[0].n).toBe((before[0].n as number) + 1);
	});
	it('is tried again each time, and applied once it can be', async () => {
		const store = await from([rename('from a newer app')], { schema: NEW.schema + 1, minReader: NEW.schema + 1 });
		const r = replica(0, store);
		expect((await r.engine.pull()).held).toMatchObject([{ why: 'newer' }]);
		expect((await r.engine.pull()).held).toMatchObject([{ why: 'newer' }]);
		const updated = replica(1, store, START, { schema: NEW.schema + 1 });
		expect(await updated.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(nameOf(updated)).toBe('from a newer app');
	});
	it('is not one from before a migration: a column it lacks starts as the database says', async () => {
		const [made] = replica(1, memoryStore()).db.all('SELECT * FROM habit WHERE id = ?', [HABITS[0]]);
		const { id: _, account_id: __, settled_through: ___, streak_rule: ____, schedule, earlier_schedules, start_date, parent_id, earlier_parents, area_id, earlier_areas, ...cells } = made;
		const groups = { $schedule: { schedule, earlier_schedules, start_date }, $parent: { parent_id, earlier_parents }, $area: { area_id, earlier_areas } };
		const r = replica(0, await from([rename('', { op: 'ins', key: ['older'], cells: { ...cells, ...groups, name: 'older', gone_since: 1 } })], { schema: NEW.schema - 1 }));
		expect(await r.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(nameOf(r, 'older')).toBe('older');
	});
});

describe('old files', () => {
	const tuning = { ...TUNING, tidy: { after: 2, graceMs: 1_000 } };
	const call = (r: Replica, name: string, id = HABITS[0]) => r.sqlite.prepare('UPDATE habit SET name = ? WHERE id = ?').run(name, id);
	const kinds = async (store: BlobStore) => (await store.list('')).map((n) => parseName(n)!.kind).sort();
	/** A store with two segments of the device that keeps it, and one that has neither. */
	async function aged(version: Partial<Version> = {}) {
		const store = memoryStore();
		const [keeper, away] = [replica(0, store, START, { tuning, ...version }), replica(1, store, START, { tuning })];
		for (const name of ['first', 'second']) {
			call(keeper, name);
			await keeper.engine.publish();
		}
		return { store, keeper, away };
	}

	it('go once they are in a snapshot and the others have had time to fetch them', async () => {
		const { store, keeper } = await aged();
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'seg', 'seg', 'snap']);
		keeper.setClock(START + 999);
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'seg', 'seg', 'snap']);
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'snap']);
		// One that is in no snapshot stays, however old it is. Two are worth a new one.
		call(keeper, 'third');
		await keeper.engine.publish();
		keeper.setClock(START + 9_000);
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'seg', 'snap']);
		call(keeper, 'fourth');
		await keeper.engine.publish();
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'seg', 'snap']);
		expect((await createSyncLog({ store, codec: plainCodec, group: GROUP }).snapshots(new Set()))[0].files).toHaveLength(4);
	});
	it('are waited for no longer by a device that was away: it sends what was done there and starts over', async () => {
		const { store, keeper, away } = await aged();
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'snap']);
		call(away, 'done meanwhile', HABITS[1]);
		const { device } = JSON.parse(away.db.all<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'self'")[0].value) as { device: string };
		expect(await away.engine.pull()).toEqual({ applied: 0, held: [], startedOver: true, stuck: null });
		expect([nameOf(away), nameOf(away, HABITS[1])]).toEqual(['second', 'done meanwhile']);
		expect(away.db.all<{ value: string }>("SELECT value FROM sync_meta WHERE key = 'self'")[0].value).not.toContain(device);
		expect(await away.engine.pull()).toEqual({ applied: 0, held: [], startedOver: false, stuck: null });
		await keeper.engine.pull();
		expect(registers(keeper)).toEqual(registers(away));
		// It goes on recording, under its new id.
		call(away, 'and after', HABITS[1]);
		expect(await away.engine.publish()).toBe(1);
		await keeper.engine.pull();
		expect(nameOf(keeper, HABITS[1])).toBe('and after');
	});
	it('are given up only once an edit made in the last moment has been sent too', async () => {
		const { store, keeper } = await aged();
		await keeper.tidy();
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		let times = 0;
		const away = replica(2, store, START, { tuning, before: async () => void (times++ || call(away, 'just now', HABITS[2])) });
		expect(await away.engine.pull()).toMatchObject({ startedOver: true });
		expect([times, nameOf(away), nameOf(away, HABITS[2])]).toEqual([2, 'second', 'just now']);
	});
	it('still count as sent by a database put back from before them: it goes on under another id', async () => {
		const { store, keeper, away } = await aged();
		const image = away.image();
		call(away, 'sent since', HABITS[1]);
		await away.engine.publish();
		await keeper.engine.pull();
		await keeper.tidy();
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		expect(await kinds(store)).toEqual(['part', 'snap']);
		const back = replica(1, store, START, { tuning, image });
		call(back, 'something else', HABITS[2]);
		await back.engine.publish();
		const [sent] = await store.list('changes/');
		expect(parseName(sent)!.device).not.toBe(deviceId(1));
		await back.engine.pull();
		expect([nameOf(back, HABITS[1]), nameOf(back, HABITS[2])]).toEqual(['sent since', 'something else']);
	});
	it('leave a device that can’t read the snapshot as it is, with what was done there sent', async () => {
		const { keeper, away } = await aged({ schema: NEW.schema + 1 });
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		call(away, 'done meanwhile', HABITS[1]);
		expect(await away.engine.pull()).toEqual({ applied: 0, held: [], startedOver: false, stuck: 'newer' });
		expect([nameOf(away), nameOf(away, HABITS[1])]).toEqual([HABITS[0], 'done meanwhile']);
		expect(await keeper.engine.pull()).toMatchObject({ applied: 1 });
	});
	it('are not missed by one that has them, nor while they are only on their way', async () => {
		const { store, keeper, away } = await aged();
		const hidden = (await store.list('changes/'))[1];
		const late: BlobStore = { ...store, get: async (name) => (name === hidden ? 'unavailable' : store.get(name)) };
		const slow = replica(2, late, START, { tuning });
		await keeper.tidy();
		expect(await slow.engine.pull()).toMatchObject({ applied: 1, held: [{ why: 'unavailable' }], startedOver: false });
		await away.engine.pull();
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		expect(await away.engine.pull()).toEqual({ applied: 0, held: [], startedOver: false, stuck: null });
	});
	it('go only if the snapshot can be read whole', async () => {
		const { store, keeper } = await aged();
		await keeper.tidy();
		const part = (await store.list('snapshots/')).find((n) => parseName(n)!.kind === 'part')!;
		await store.remove(part);
		keeper.setClock(START + 1_000);
		await keeper.tidy();
		// It put another one, as nothing could be started from, and only then removed them.
		expect(await kinds(store)).toEqual(['part', 'snap']);
		const next = replica(3, store, START, { tuning });
		expect(await next.engine.pull()).toMatchObject({ startedOver: true });
		expect(nameOf(next)).toBe('second');
	});
});

describe('a database file', () => {
	const files = async (store: BlobStore) => (await store.list('')).map((n) => parseName(n)!);
	const call = (r: Replica, name: string, id = HABITS[0]) => r.sqlite.prepare('UPDATE habit SET name = ? WHERE id = ?').run(name, id);

	it('put back from a backup gets back what it had sent since, and goes on under a new id', async () => {
		const store = memoryStore();
		const r = replica(0, store);
		call(r, 'first');
		await r.engine.publish();
		const backup = r.image();
		call(r, 'after the backup');
		await r.engine.publish();

		const again = replica(0, store, START + 1000, { image: backup });
		call(again, 'on the old copy', HABITS[1]);
		expect(await again.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(await again.engine.publish()).toBe(1);
		expect([nameOf(again), nameOf(again, HABITS[1])]).toEqual(['after the backup', 'on the old copy']);
		const [first, second, third] = (await files(store)).sort((a, b) => a.seq - b.seq || (a.device === deviceId(0) ? -1 : 1)).map((f) => [f.device === deviceId(0), f.seq]);
		expect([first, second, third]).toEqual([[true, 1], [false, 1], [true, 2]]);
	});
	it('from before a line of the log, which is then written again as it was: the others take it', async () => {
		const store = memoryStore();
		const [r, away] = [replica(0, store), replica(1, store)];
		const before = r.image();
		r.sqlite.prepare("INSERT INTO event (uid, account_id, at, type, v, source, data) VALUES ('e', ?, 1, 'habit.done', 1, 'app', '{}')").run(ACCOUNT);
		await r.engine.publish();
		const line = r.sqlite.prepare("SELECT * FROM event WHERE uid = 'e'").get() as Record<string, unknown>;

		const again = replica(0, store, START + 1000, { image: before });
		again.sqlite.prepare(`INSERT INTO event (${Object.keys(line).join(', ')}) VALUES (${Object.keys(line).map(() => '?').join(', ')})`).run(...Object.values(line));
		expect(await again.engine.publish()).toBe(1);
		expect(await away.engine.pull()).toMatchObject({ applied: 2, held: [] });
		expect(await again.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(registers(away)).toEqual(registers(again));
	});
	it('copied to a second computer: both go on, and each has what the other did', async () => {
		const store = memoryStore();
		const r = replica(0, store);
		call(r, 'first');
		await r.engine.publish();
		const twin = replica(1, store, START, { image: r.image() });
		call(r, 'here');
		call(twin, 'there', HABITS[1]);
		for (const x of [r, twin, r, twin]) await x.engine.publish().then(x.engine.pull);
		for (const x of [r, twin]) expect([nameOf(x), nameOf(x, HABITS[1])]).toEqual(['here', 'there']);
		// One of them kept the id, and no number was used twice.
		const all = await files(store);
		expect(new Set(all.map((f) => `${f.device} ${f.seq}`)).size).toBe(all.length);
		expect(new Set(all.map((f) => f.device)).size).toBe(2);
	});
	it('that nobody copied keeps its id', async () => {
		const store = memoryStore();
		const r = replica(0, store);
		for (const name of ['one', 'two']) {
			call(r, name);
			await r.engine.publish();
			await r.engine.pull();
		}
		expect((await files(store)).map((f) => [f.device, f.seq])).toEqual([[deviceId(0), 1], [deviceId(0), 2]]);
	});
});

describe('settings that arrive', () => {
	const data = (r: Replica) => (r.sqlite.prepare('SELECT data FROM settings').pluck().get() as string | undefined) ?? null;
	const set = (cells: Record<string, unknown>): Omit<Change, 'hlc'> => ({ table: 'settings', op: 'upd', key: [], cells });

	it('make the row on a device without one', async () => {
		const r = replica(0, await from([set({ '["dayNote"]': [true] })]));
		r.sqlite.exec('UPDATE sync_ctl SET capture = 0; DELETE FROM settings; UPDATE sync_ctl SET capture = 1');
		expect(await r.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(JSON.parse(data(r)!)).toEqual({ dayNote: true });
		expect(await r.engine.publish()).toBe(0);
	});
	it('are kept where only a newer app knows them, out of the way of this one', async () => {
		const r = replica(0, await from([set({ '["dayNote"]': [true], '["new","er"]': [{ x: 1 }], '["packs","deeper"]': [2] })]));
		expect(await r.engine.pull()).toMatchObject({ applied: 1, held: [] });
		expect(JSON.parse(data(r)!)).toMatchObject({ dayNote: true, packs: [] });
		expect(data(r)).not.toMatch(/new|deeper/);
		expect(r.db.all('SELECT cell, value FROM sync_shadow ORDER BY cell')).toEqual([
			{ cell: '["new","er"]', value: '[{"x":1}]' },
			{ cell: '["packs","deeper"]', value: '[2]' }
		]);
		r.sqlite.prepare("UPDATE settings SET data = json_set(data, '$.scheme', 'dark')").run();
		expect(await r.engine.publish()).toBe(1);
		expect(r.db.all('SELECT count(*) AS n FROM sync_shadow')).toEqual([{ n: 2 }]);
	});
});

describe('more than one file holds', () => {
	it('goes out as several, numbered without a gap, and arrives whole', async () => {
		const files = new Map<string, Uint8Array>();
		const tuning = { ...TUNING, limits: { ...TUNING.limits, write: { ...TUNING.limits.write, changes: 10, plainBytes: 1500 } } };
		const a = replica(0, memoryStore(files), START, { tuning });
		const b = replica(1, memoryStore(files));
		a.sqlite.transaction(() => {
			for (let i = 0; i < 25; i++) a.sqlite.prepare('INSERT INTO day_note (account_id, date, text, updated_at) VALUES (?, ?, ?, 0)').run('account-1', `2025-01-${String(i + 1).padStart(2, '0')}`, i === 7 ? 'long '.repeat(1000) : 'short');
		})();
		expect(await a.engine.publish()).toBe(25);
		const seqs = [...files.keys()].map((f) => parseName(f)!.seq).sort((x, y) => x - y);
		expect(seqs.length).toBeGreaterThan(3);
		expect(seqs).toEqual(seqs.map((_, i) => i + 1));
		expect(await b.engine.pull()).toMatchObject({ applied: seqs.length, held: [] });
		expect(registers(b)).toEqual(registers(a));
	});
});

describe('calls at the same time', () => {
	it('take turns, and send each change once', async () => {
		const files = new Map<string, Uint8Array>();
		const a = replica(0, memoryStore(files));
		a.sqlite.exec("UPDATE habit SET name = 'once' WHERE id = 'habit-1'");
		const sent = await Promise.all([a.engine.publish(), a.engine.pull(), a.engine.publish()]);
		expect([sent[0], sent[2], files.size]).toEqual([1, 0, 1]);
	});
});
