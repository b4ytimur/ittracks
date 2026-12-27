// Sync inside the app, on real files: boot leaves a database in no group as it is, and for one in a group the engine
// starts and stops with the app, records everything but an update, and never stops the app from starting.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest';
import Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { cpSync, mkdtempSync, readdirSync, readFileSync, renameSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Readable } from 'node:stream';
import { and, eq, gte, inArray, lte } from 'drizzle-orm';
import { startServer, type Booted } from '../boot';
import { setConfigForTests } from '../config';
import { loadServerConfig, type ServerConfig } from '../config-schema';
import { appActor } from '../core/actor';
import { buildDay, occurrenceFor } from '../core/day';
import { exportJson, importReplace, keepTimeZone } from '../core/export';
import { logDone, logSkip, writeLogNote } from '../core/log';
import { connection, db, setConnection } from '../db';
import { account, habit, occurrence } from '../db/schema';
import { hostNotifier } from '../notify';
import { runReminders } from '../reminders';
import { saveHabit } from '../repo/habits';
import { secretsBeside } from '../secrets';
import { saveSettings } from '../settings';
import { dropMisses, settleAll, userToday } from '../today';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { plainCodec } from '#lib/sync/codec.ts';
import { FILES_PATH } from '#lib/sync/http-store.ts';
import { createSyncLog } from '#lib/sync/log.ts';
import { refusal, serveFiles } from '#lib/sync/serve.ts';
import { folderStore } from './folder-store';
import { createGroup, joinGroup } from './groups';
import { memberOf, startSync, type SyncConfig } from './service';

const SQL_TRIGGERS = "SELECT count(*) FROM sqlite_master WHERE type = 'trigger' AND name LIKE 'sync_on_%'";
const SQL_TABLES = "SELECT count(*) FROM sqlite_master WHERE name LIKE 'sync_%'";
let dir: string;
let folder: string;
let running: Booted | null = null;

beforeEach(() => {
	dir = mkdtempSync(join(tmpdir(), 'ittracks-sync-'));
	folder = join(dir, 'group');
	return () => rmSync(dir, { recursive: true, force: true });
});
afterEach(async () => {
	await quit();
	setConfigForTests(null);
});

/** A computer with the app on it. */
function computer(name: string, over: Partial<ServerConfig> = {}): ServerConfig {
	return { ...loadServerConfig({ DATABASE_PATH: join(dir, name, 'ittracks.db') }), ...over };
}
async function start(c: ServerConfig): Promise<Booted> {
	await quit();
	setConfigForTests(c);
	return (running = await startServer(c));
}
async function quit() {
	await running?.stop();
	running = null;
	setConnection(null);
}
const count = (sql: string) => connection().sqlite.prepare(sql).pluck().get() as number;
const read = (c: ServerConfig, sql: string) => {
	const d = new Database(c.dbPath, { readonly: true });
	try {
		return d.prepare(sql).pluck().all();
	} finally {
		d.close();
	}
};

/** The one account of a new computer. */
function person(): string {
	const id = randomUUID();
	db.insert(account).values({ id, username: `me-${id}`, passwordHash: 'x' }).run();
	saveSettings(id, { timeZone: 'UTC', dayStart: '00:00' });
	return id;
}
function makeHabit(me: string, name: string, { every = 1, ...more }: { every?: number; parentId?: string } = {}): string {
	const v = randomUUID();
	const today = userToday(me);
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: addDays(today, -3), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every, start: addDays(today, -3), variantId: v }, ...more }), today)!;
}
const me = () => db.select({ id: account.id }).from(account).get()!.id;
const statusOf = (habitId: string, ago = 0) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, addDays(userToday(me()), -ago)))).get()?.status;
const names = () => db.select({ name: habit.name }).from(habit).all().map((h) => h.name).sort();
const storeAt = (path: string): SyncConfig => ({ account: me(), store: { kind: 'folder', path } });

/** Answers over HTTP for the files in `folder`, to who sends the key. Until the test is over. */
async function serve(group: string, key: string) {
	const store = folderStore(join(folder, group));
	const { check } = createSyncLog({ store, codec: plainCodec, group });
	const refusing = { with: null as string | null };
	const http = createServer(async (req, res) => {
		const request = new Request(`http://${req.headers.host}${req.url}`, { method: req.method, headers: req.headers as Record<string, string>, ...(req.method === 'PUT' && { body: Readable.toWeb(req), duplex: 'half' }) } as RequestInit);
		const name = new URL(request.url).pathname.slice(FILES_PATH.length + 1);
		const known = request.headers.get('authorization') === `Bearer ${key}` && !refusing.with;
		const answer = known ? await serveFiles({ store, own: () => true, check }, request, name) : refusal(401, refusing.with ?? 'revoked');
		res.writeHead(answer.status, Object.fromEntries(answer.headers)).end(Buffer.from(await answer.arrayBuffer()));
	});
	await new Promise<void>((ok) => http.listen(0, '127.0.0.1', ok));
	onTestFinished(() => void (http.closeAllConnections(), http.close()));
	return { url: `http://127.0.0.1:${(http.address() as AddressInfo).port}`, refusing };
}

/** Two computers in one group, the second joined with what the first has. Neither runs. */
async function pair() {
	const [a, b] = [computer('a'), computer('b')];
	const { schema } = await start(a);
	const read = makeHabit(person(), 'Read');
	const conn = connection();
	const group = createGroup(conn, storeAt(folder), schema, './drizzle');
	const sync = startSync(conn, schema, './drizzle')!;
	await sync.snapshot();
	await sync.stop();
	await start(b);
	makeHabit(person(), 'Mine alone');
	expect(await joinGroup(connection(), storeAt(folder), group, schema, b.migrationsDir)).toBe('joined');
	await quit();
	return { a, b, group, schema, read };
}

describe('a database in no group', () => {
	it('is left as it is: boot makes no table and no trigger', async () => {
		expect((await start(computer('a'))).readCopy).toBe(null);
		expect(count(SQL_TABLES)).toBe(0);
		expect(memberOf(connection())).toBe(null);
	});
	it('loses what a join that was cut off left in it', async () => {
		const c = computer('a');
		const { schema } = await start(c);
		person();
		createGroup(connection(), storeAt(folder), schema, './drizzle');
		connection().sqlite.exec("DELETE FROM sync_meta WHERE key = 'self'");
		await start(c);
		expect(count(SQL_TABLES)).toBe(0);
	});
	it('starts no group when someone else has data in it, or when it is in one', async () => {
		const { schema } = await start(computer('a'));
		const mine = person();
		const config: SyncConfig = { account: mine, store: { kind: 'folder', path: folder } };
		const other = person();
		expect(() => createGroup(connection(), config, schema, './drizzle')).toThrow('one account');
		expect(count(SQL_TABLES)).toBe(0);
		db.delete(account).where(eq(account.id, other)).run();
		createGroup(connection(), config, schema, './drizzle');
		expect(() => createGroup(connection(), config, schema, './drizzle')).toThrow('already');
	});
});

describe('starting a group', () => {
	/** Every day there is, and the days the habit was away. */
	const days = () => db.select({ habit: habit.name, date: occurrence.date, status: occurrence.status }).from(occurrence).innerJoin(habit, eq(habit.id, occurrence.habitId)).orderBy(habit.name, occurrence.date).all();
	const countAnew = () => {
		dropMisses(undefined);
		db.update(habit).set({ settledThrough: null }).run();
		settleAll(me(), userToday(me()));
	};
	it('keeps days that count for nothing that way, on whichever computer they are counted anew', async () => {
		const [a, b] = [computer('a'), computer('b')];
		const { schema } = await start(a);
		const mine = person();
		const today = userToday(mine);
		const ago = (n: number) => addDays(today, -n);
		const add = (name: string, schedule: (v: string) => object) => {
			const v = randomUUID();
			return saveHabit(mine, null, habitForm.parse({ name, direction: 'build', startDate: ago(40), variants: [{ id: v, name: 'Main', slots: [] }], schedule: schedule(v) }), today)!;
		};
		const daily = (v: string) => ({ kind: 'interval', every: 1, start: ago(40), variantId: v });
		const ids = [
			add('Daily', daily),
			add('Every third day', (v) => ({ kind: 'interval', every: 3, start: ago(40), variantId: v })),
			add('Four a week', (v) => ({ kind: 'frequency', times: 4, period: 'week', variantId: v })),
			add('Waits', (v) => ({ kind: 'rotation', step: 'variant', onMiss: 'wait', weekdays: [], start: ago(40), order: [{ variantId: v, restDays: 1 }] }))
		];
		const always = add('Always here', daily);
		settleAll(mine, today);
		// In the archive for two weeks and a day, before the app kept when: nothing says why those days have no row.
		db.delete(occurrence).where(and(inArray(occurrence.habitId, ids), gte(occurrence.date, ago(30)), lte(occurrence.date, ago(16)))).run();
		db.insert(occurrence).values({ id: randomUUID(), habitId: ids[0], date: ago(20), status: 'done', extra: true }).run();
		const before = days();
		createGroup(connection(), storeAt(folder), schema, './drizzle');
		expect(days()).toEqual(before);
		expect(db.select({ away: habit.away }).from(habit).where(inArray(habit.id, [ids[0], always])).orderBy(habit.name).all()).toEqual([{ away: null }, { away: [{ from: ago(30), until: ago(21) }, { from: ago(19), until: ago(16) }] }]);
		const sync = startSync(connection(), schema, './drizzle')!;
		await sync.snapshot();
		await sync.stop();
		countAnew();
		expect(days()).toEqual(before);
		const group = memberOf(connection())!.group;
		await start(b);
		person();
		await joinGroup(connection(), storeAt(folder), group, schema, b.migrationsDir);
		countAnew();
		expect(days()).toEqual(before);
	});

	it('keeps a routine someone began today though its plan had nothing, when something in it changes later', async () => {
		const { schema } = await start(computer('a'));
		const mine = person();
		const [today, app] = [userToday(mine), appActor(mine)];
		const routine = makeHabit(mine, 'Morning', { every: 2 });
		const [floss] = ['Floss', 'Stretch'].map((name) => makeHabit(mine, name, { parentId: routine }));
		// It was planned yesterday, and is again tomorrow.
		occurrenceFor(app, buildDay(app, routine, null), { extra: true });
		logDone(app, { habit: floss });
		const before = days();
		expect(before).toContainEqual({ habit: 'Morning', date: today, status: 'due' });
		createGroup(connection(), storeAt(folder), schema, './drizzle');
		const sync = startSync(connection(), schema, './drizzle')!;
		writeLogNote(app, { habit: floss, text: 'New brush' });
		await sync.now();
		await sync.stop();
		expect(days()).toEqual(before);
	});

	it('or restoring a backup in one keeps them, too', async () => {
		vi.useFakeTimers({ toFake: ['Date'], now: new Date().setUTCHours(12) });
		onTestFinished(() => void vi.useRealTimers());
		const { schema } = await start(computer('a'));
		const mine = person();
		const today = userToday(mine);
		makeHabit(mine, 'Read');
		settleAll(mine, today);
		db.delete(occurrence).where(eq(occurrence.date, addDays(today, -2))).run();
		const [before, backup] = [days(), JSON.parse(JSON.stringify(exportJson(appActor(mine))))];
		// Made far ahead of here, where it is tomorrow already.
		backup.tables.settings[0].data.timeZone = 'Pacific/Kiritimati';
		countAnew();
		expect(days().length).toBeGreaterThan(before.length);
		createGroup(connection(), storeAt(folder), schema, './drizzle');
		const sync = startSync(connection(), schema, './drizzle')!;
		importReplace(appActor(mine), backup);
		keepTimeZone(mine, 'UTC');
		expect(days()).toEqual(before);
		await sync.stop();
		countAnew();
		expect(days()).toEqual(before);
	});
});

describe('two computers in a group', () => {
	it('remind of the same days, until one of them is done anywhere: whether a device reminds is its own', async () => {
		const { a, b, read: id } = await pair();
		await start(a);
		const walk = makeHabit(me(), 'Walk');
		db.update(habit).set({ remind: true, cue: { time: '07:00', place: null, afterHabitId: null, afterText: null, range: null } }).run();
		const sent: string[] = [];
		const n = hostNotifier({ send: (m) => void (m.type === 'notify' && sent.push(m.msg.title)), call: async () => null, onQuit: () => {} });
		const remind = () => runReminders(n, new Date(`${userToday(me())}T07:01:00Z`));
		logDone(appActor(me()), { habit: id });
		await quit();
		await start(b);
		await expect.poll(() => statusOf(id)).toBe('done');
		await remind();
		expect(sent).toEqual([]);
		n.add(me(), {});
		await remind();
		expect(sent).toEqual(['Walk']);
		logDone(appActor(me()), { habit: walk });
		await quit();
		await start(a);
		await expect.poll(() => statusOf(walk)).toBe('done');
		n.add(me(), {});
		await remind();
		expect(sent).toEqual(['Walk']);
	});
	it('go back with the one that restores what is in a copy of its database', async () => {
		const { a, b, read: id } = await pair();
		const { readCopy, sync } = await start(a);
		const copy = join(dir, 'copy.db');
		await connection().sqlite.backup(copy);
		logDone(appActor(me()), { habit: id });
		makeHabit(me(), 'Walk');
		await sync!.now();
		await start(b);
		await expect.poll(names).toEqual(['Read', 'Walk']);
		await start(a);
		importReplace(appActor(me()), readCopy!(copy));
		await quit();
		await start(b);
		await expect.poll(names).toEqual(['Read']);
		expect(statusOf(id)).not.toBe('done');
	});
	it('send what was done when the app quits, and have it when it starts', async () => {
		const { a, b, read: id } = await pair();
		await start(b);
		expect(names()).toEqual(['Read']);
		await start(a);
		logDone(appActor(me()), { habit: id });
		await quit();
		await start(b);
		await expect.poll(() => statusOf(id)).toBe('done');
		logSkip(appActor(me()), { habit: id, date: addDays(userToday(me()), -1), extra: true });
		makeHabit(me(), 'Walk');
		await quit();
		await start(a);
		await expect.poll(() => [statusOf(id), statusOf(id, 1), names()]).toEqual(['done', 'skipped', ['Read', 'Walk']]);
	});
	it('record what the app judges as its own work, which nobody else hears of', async () => {
		const { a } = await pair();
		await start(a);
		const id = makeHabit(me(), 'Walk');
		settleAll(me(), userToday(me()));
		expect(statusOf(id, 1)).toBe('missed');
		expect(connection().sqlite.prepare("SELECT DISTINCT worked FROM sync_log WHERE tbl = 'occurrence'").pluck().all()).toEqual([1]);
	});
	it('keep a copy of what was there before joining', async () => {
		const { b } = await pair();
		const kept = readdirSync(b.backupsDir).filter((f) => f.endsWith('.db'));
		expect(kept).toHaveLength(1);
		expect(read({ ...b, dbPath: join(b.backupsDir, kept[0]) }, 'SELECT name FROM habit')).toEqual(['Mine alone']);
	});
	it('that finds no group there is as it was', async () => {
		const c = computer('c');
		const { schema } = await start(c);
		makeHabit(person(), 'Mine alone');
		expect(await joinGroup(connection(), storeAt(folder), 'nosuchgroup', schema, c.migrationsDir)).toBe('none');
		expect(count(SQL_TABLES)).toBe(0);
		expect(names()).toEqual(['Mine alone']);
	});
});

describe('a computer that gets at the files through a server', () => {
	const KEY = 'a key nobody else has';
	async function throughServer() {
		const { a, group, schema, read: id } = await pair();
		const { url, refusing } = await serve(group, KEY);
		const c = computer('c');
		await start(c);
		makeHabit(person(), 'Mine alone');
		secretsBeside(c.dbPath).write('server', KEY);
		const config: SyncConfig = { account: me(), store: { kind: 'server', url, key: 'server' } };
		expect(await joinGroup(connection(), config, group, schema, c.migrationsDir)).toBe('joined');
		await quit();
		return { a, c, id, refusing };
	}
	it('joins, sends and gets like one with the folder', async () => {
		const { a, c, id } = await throughServer();
		await start(c);
		expect(names()).toEqual(['Read']);
		logDone(appActor(me()), { habit: id });
		await quit();
		await start(a);
		await expect.poll(() => statusOf(id)).toBe('done');
		logSkip(appActor(me()), { habit: id, date: addDays(userToday(me()), -1), extra: true });
		await quit();
		await start(c);
		await expect.poll(() => statusOf(id, 1)).toBe('skipped');
	});
	it('goes on by itself when the server takes its key away, says so, and sends it all once it has one again', async () => {
		const { a, c, id, refusing } = await throughServer();
		refusing.with = 'revoked';
		const { sync } = await start(c);
		logDone(appActor(me()), { habit: id });
		await expect.poll(() => sync!.state().error).toBe('The server refused: revoked');
		await quit();
		refusing.with = null;
		await start(c);
		await running!.sync!.now();
		await start(a);
		await expect.poll(() => statusOf(id)).toBe('done');
	});
	it('keeps its key out of the database, where only its own user can read it', async () => {
		const { c } = await throughServer();
		const file = join(dir, 'c', 'secrets.json');
		expect(readFileSync(file, 'utf8')).toContain(KEY);
		if (process.platform !== 'win32') expect(statSync(file).mode & 0o777).toBe(0o600);
		for (const f of readdirSync(join(dir, 'c')).filter((n) => n.startsWith('ittracks.db'))) expect(readFileSync(join(dir, 'c', f)).includes(KEY), f).toBe(false);
		secretsBeside(c.dbPath).write('server', null);
		expect(secretsBeside(c.dbPath).read('server')).toBe(null);
	});
});

describe('an update of the app', () => {
	it('changes the tables unrecorded, and records again after it', async () => {
		const { a, b, read: id } = await pair();
		// The next version: a column a trigger names goes, one comes, and rows are filled in on every device by itself.
		const migrationsDir = join(dir, 'next');
		cpSync(a.migrationsDir, migrationsDir, { recursive: true });
		const file = join(migrationsDir, 'meta', '_journal.json');
		const journal = JSON.parse(readFileSync(file, 'utf8'));
		const last = journal.entries.at(-1);
		journal.entries.push({ ...last, idx: last.idx + 1, when: last.when + 1000, tag: '9999_next' });
		writeFileSync(file, JSON.stringify(journal));
		writeFileSync(join(migrationsDir, '9999_next.sql'), "UPDATE `habit` SET `notes` = 'filled in';--> statement-breakpoint\nALTER TABLE `habit` DROP COLUMN `reward`;--> statement-breakpoint\nALTER TABLE `habit` ADD `reward` text;");
		const next = { ...a, migrationsDir };
		const triggers = async (c: ServerConfig) => (await start(c), count(SQL_TRIGGERS));
		const before = await triggers(a);
		expect(before).toBeGreaterThan(50);
		expect((await start(next)).schema).toBe(last.idx + 1);
		expect(count(SQL_TRIGGERS)).toBe(before);
		expect(db.select({ notes: habit.notes }).from(habit).get()).toEqual({ notes: 'filled in' });
		await quit();
		// Nobody said that, so it isn't sent.
		await start(b);
		expect(db.select({ notes: habit.notes }).from(habit).get()).toEqual({ notes: null });
		await start(next);
		logDone(appActor(me()), { habit: id });
		await quit();
		await start(b);
		await expect.poll(() => statusOf(id)).toBe('done');
	});
});

describe('trouble with the files', () => {
	it('never stops the app: it is said, and what was done goes out once they are there again', async () => {
		const { a, b, read: id } = await pair();
		renameSync(folder, `${folder}-away`);
		writeFileSync(folder, 'not a folder');
		const sync = (await start(a)).sync!;
		logDone(appActor(me()), { habit: id });
		await sync.now();
		expect(sync.state().error).toBeTruthy();
		rmSync(folder);
		renameSync(`${folder}-away`, folder);
		await sync.now();
		expect(sync.state().error).toBe(null);
		await start(b);
		await expect.poll(() => statusOf(id)).toBe('done');
	});
	it('nothing syncs while someone else has data here', async () => {
		const { a } = await pair();
		const sync = (await start(a)).sync!;
		person();
		await sync.now();
		expect(sync.state().error).toContain('one account');
	});
});
