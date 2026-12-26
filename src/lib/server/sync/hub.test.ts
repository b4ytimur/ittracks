// A server others sync through, on real files: signing in with its password, a key that opens the sync files and
// nothing else, and a computer that starts with what is there and goes on with what either side does.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cpSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { randomUUID } from 'node:crypto';
import Database from 'better-sqlite3';
import { eq } from 'drizzle-orm';
import { createAccount } from '../auth';
import { copyPath, listCopies } from '../backups';
import { startServer, type Booted } from '../boot';
import { getConfig, setConfigForTests } from '../config';
import { loadServerConfig, type ServerConfig } from '../config-schema';
import { appActor } from '../core/actor';
import { logDone, logSkip } from '../core/log';
import { actorForKey, createKey } from '../core/tokens';
import { connection, db, openDb, setConnection, type Conn } from '../db';
import { account, habit, occurrence } from '../db/schema';
import { makePasscode, resetPasscode } from '../private-lock';
import { saveHabit } from '../repo/habits';
import { secretsBeside } from '../secrets';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { changeTodo } from '../todos';
import { setMarks } from '../worked-out';
import { habitForm } from '#lib/forms.ts';
import { createCapture } from '#lib/sync/capture.ts';
import { createEngine } from '#lib/sync/engine.ts';
import { FILES_PATH, SIGN_IN_PATH } from '#lib/sync/http-store.ts';
import { fileName } from '#lib/sync/names.ts';
import { computers, removeComputer } from './device-keys';
import { forgetGroup, joinServer, leaveGroup } from './groups';
import { createMember, type Connect } from './member';
import { configOf, memberOf, partsOf, saveConfig, startSync } from './service';
import { syncDb } from './sync-db';
import { TABLES } from './tables';
import { actions as today } from '../../../routes/(app)/+page.server';

/** The oldest version that can read what is written, by who writes it: see `laterVersion`. */
const version = vi.hoisted(() => ({ minReader: (): number => 0 }));
vi.mock('#lib/sync/manifest.ts', async (actual) => ({
	...(await actual<typeof import('#lib/sync/manifest.ts')>()),
	get MIN_READER() {
		return version.minReader();
	}
}));

const URL_OF = 'https://habits.example.org';
const PASSWORD = 'correct horse battery';
const WHO = { username: 'me', password: PASSWORD, name: 'Laptop' };
let dir: string;
let hub: { cfg: ServerConfig; conn: Conn; server: Booted };

/** Runs something as one of the two that share this process. */
async function as<T>(conn: Conn, cfg: ServerConfig, run: () => T | Promise<T>): Promise<T> {
	setConnection(conn);
	setConfigForTests(cfg);
	setMarks(memberOf(conn) && createCapture(syncDb(conn.sqlite), TABLES));
	return run();
}
const onHub = <T>(run: () => T | Promise<T>) => as(hub.conn, hub.cfg, run);

/** The server's routes, as a computer reaches them over the network: they run as the server, and then the computer that asked goes on. */
function network(): typeof fetch {
	return async (url, init) => {
		const [conn, cfg] = [connection(), getConfig()];
		const request = new Request(url as string, { ...init, duplex: 'half' } as RequestInit);
		const { pathname } = new URL(request.url);
		try {
			return await onHub(async () => {
				const last = hub.server.sync?.state().at;
				const { enroll, leave, files } = hub.server.hub!;
				const answer = await (pathname !== SIGN_IN_PATH ? files(request, pathname.slice(FILES_PATH.length + 1)) : request.method === 'DELETE' ? leave(request) : enroll(request));
				// What came in is taken by itself: here, before the computer goes on.
				if (request.method === 'PUT') await vi.waitUntil(() => hub.server.sync!.state().at !== last);
				return answer;
			});
		} finally {
			await as(conn, cfg, () => undefined);
		}
	};
}

const config = (name: string, over: Partial<ServerConfig> = {}): ServerConfig => ({ ...loadServerConfig({ DATABASE_PATH: join(dir, name, 'ittracks.db') }), ...over });
const names = () => db.select({ name: habit.name }).from(habit).all().map((h) => h.name).sort();
const statuses = () => db.select({ status: occurrence.status }).from(occurrence).all().map((o) => o.status);
function makeHabit(me: string, name: string): string {
	const v = randomUUID();
	const today = userToday(me);
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
}

let me: string;
let read: string;
beforeEach(async () => {
	// Nothing runs by itself: two apps share this process.
	vi.useFakeTimers({ toFake: ['setInterval'] });
	dir = mkdtempSync(join(tmpdir(), 'ittracks-hub-'));
	const cfg = config('hub', { syncServer: true });
	setConfigForTests(cfg);
	const server = await startServer(cfg);
	hub = { cfg, server, conn: connection() };
	me = await createAccount('me', PASSWORD);
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	read = makeHabit(me, 'Read');
});
afterEach(async () => {
	vi.unstubAllGlobals();
	await onHub(() => hub.server.stop());
	setConnection(null);
	setConfigForTests(null);
	vi.useRealTimers();
	rmSync(dir, { recursive: true, force: true });
});

const ask = (body: unknown) => hub.server.hub!.enroll(new Request(URL_OF + SIGN_IN_PATH, { method: 'POST', body: JSON.stringify(body) }));
const codeOf = async (answer: Response) => [answer.status, ((await answer.json()) as { code?: string }).code];
const list = (key?: string) => hub.server.hub!.files(new Request(`${URL_OF}${FILES_PATH}?prefix=`, { headers: key ? { authorization: `Bearer ${key}` } : {} }), '');

describe('a server that is not for syncing', () => {
	it('has nobody to ask, and nothing in the environment makes it one', async () => {
		const other = await startServer(config('other'));
		expect(other.hub).toBe(null);
		await other.stop();
		expect(loadServerConfig({ SYNC_SERVER: '1', syncServer: 'true' }).syncServer).toBe(false);
	});
});

describe('signing a computer in', () => {
	it('starts the group with what is here the first time, and gives each computer a key of its own', async () => {
		const [a, b] = [await (await ask(WHO)).json(), await (await ask({ ...WHO, username: ' me ', name: '' })).json()];
		const { group } = memberOf(hub.conn)!;
		expect([a.group, b.group]).toEqual([group, group]);
		expect(a.key).not.toBe(b.key);
		expect(computers().map((c) => c.name)).toEqual(['Laptop', 'A computer']);
		expect(readdirSync(join(dir, 'hub', 'ittracks-sync'))).toEqual([group]);
		expect((await list(a.key)).status).toBe(200);
		// Only what it hashes to is kept.
		expect(hub.conn.sqlite.serialize().includes(a.key)).toBe(false);
	});
	it('takes the right password only, and has whoever tries on wait', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
		expect(await codeOf(await ask({ username: 'me' }))).toEqual([400, 'form']);
		for (let i = 0; i < 5; i++) expect(await codeOf(await ask({ ...WHO, password: `wrong ${i}` }))).toEqual([401, 'password']);
		const sixth = await ask(WHO);
		expect([sixth.headers.get('retry-after'), ...(await codeOf(sixth))]).toEqual(['1', 429, 'wait']);
		expect([computers(), memberOf(hub.conn)]).toEqual([[], null]);
		vi.setSystemTime(Date.now() + 1000);
		expect((await ask(WHO)).status).toBe(200);
	});
	it('counts tries that come all at once', async () => {
		vi.useFakeTimers({ toFake: ['setInterval', 'Date'] });
		const all = await Promise.all(Array.from({ length: 20 }, (_, i) => ask({ ...WHO, password: `wrong ${i}` })));
		expect(all.filter((r) => r.status === 401).length).toBe(5);
		vi.setSystemTime(Date.now() + 1000);
		expect((await ask(WHO)).status).toBe(200);
	});
	it('takes nobody where two people have their data', async () => {
		await createAccount('someone', PASSWORD);
		expect(await codeOf(await ask(WHO))).toEqual([409, 'many-accounts']);
		expect([computers(), memberOf(hub.conn)]).toEqual([[], null]);
	});
});

describe('the key of a computer', () => {
	const seg = (device: string) => fileName({ kind: 'seg', device, seq: 1, hash8: '0123abcd' });
	const remove = (key: string, device: string) => hub.server.hub!.files(new Request(URL_OF, { method: 'DELETE', headers: { authorization: `Bearer ${key}` } }), seg(device));
	it('opens the sync files and nothing else, and no other key opens those', async () => {
		const { key } = await (await ask(WHO)).json();
		expect(actorForKey(key)).toBe(null);
		const other = createKey(me, { name: 'Script', scopes: ['read', 'log', 'edit', 'export'], habitIds: null }) as { secret: string };
		for (const k of [undefined, other.secret, 'itd_guess', key.slice(0, -1)]) expect(await codeOf(await list(k)), k).toEqual([401, 'revoked']);
	});
	it("writes under the ids it came with first, never under another computer's or this server's", async () => {
		const [a, b] = [(await (await ask(WHO)).json()).key, (await (await ask(WHO)).json()).key];
		const [one, two] = ['1'.repeat(32), '2'.repeat(32)];
		expect((await remove(a, one)).status).toBe(200);
		expect((await remove(a, two)).status).toBe(200);
		expect((await remove(a, one)).status).toBe(200);
		expect(await codeOf(await remove(b, one))).toEqual([403, 'not-yours']);
		expect(await codeOf(await remove(b, memberOf(hub.conn)!.device))).toEqual([403, 'not-yours']);
		expect(computers().map((c) => c.devices)).toEqual([[one, two], []]);
		// Signed in again with one of its ids, it has that one with its new key, and the old key keeps the other.
		const c = (await (await ask({ ...WHO, device: two })).json()).key;
		expect(await codeOf(await remove(c, one))).toEqual([403, 'not-yours']);
		expect((await remove(c, two)).status).toBe(200);
		expect(computers().map((x) => x.devices)).toEqual([[one], [], [two]]);
		// Taken away, and signed in again: its database still has its id.
		removeComputer(computers()[0].id);
		expect(await codeOf(await remove(a, one))).toEqual([401, 'revoked']);
		expect((await remove(b, one)).status).toBe(200);
	});
});

/** Time passes, and the server's app starts again. */
async function daysLater(days: number) {
	await onHub(() => hub.server.stop());
	vi.useFakeTimers({ toFake: ['setInterval', 'Date'], now: Date.now() + days * 24 * 3_600_000 });
	setConfigForTests(hub.cfg);
	const server = await startServer(hub.cfg);
	hub = { ...hub, server, conn: connection() };
}

/** The migrations of a version with one more, which writes what the ones before can't read. */
function laterVersion(): string {
	const folder = join(dir, 'later');
	cpSync('./drizzle', folder, { recursive: true });
	const at = join(folder, 'meta', '_journal.json');
	const journal = JSON.parse(readFileSync(at, 'utf8')) as { entries: { idx: number; when: number; tag: string }[] };
	const last = journal.entries.at(-1)!;
	const next = { ...last, idx: last.idx + 1, when: last.when + 1, tag: 'later' };
	writeFileSync(at, JSON.stringify({ ...journal, entries: [...journal.entries, next] }));
	writeFileSync(join(folder, 'later.sql'), 'SELECT 1;');
	version.minReader = () => (getConfig().migrationsDir === folder ? next.idx : 0);
	return folder;
}

/** A computer with something of its own, whose app is off. */
async function laptop(name = 'laptop', over: Partial<ServerConfig> = {}) {
	const cfg = config(name, over);
	const booted = await startServer(cfg);
	const mine = await createAccount('local', PASSWORD);
	makeHabit(mine, 'Mine alone');
	await booted.stop();
	// Its app is off here: the tables it left are what joins.
	const own = openDb(cfg.dbPath);
	const on = <T>(run: () => T | Promise<T>) => as(own, cfg, run);
	vi.stubGlobal('fetch', network());
	const engine = () => createEngine(partsOf(own, memberOf(own)!.group, configOf(own)!, booted.schema, cfg.migrationsDir));
	const join = (who = WHO, url = URL_OF) => on(() => joinServer(own, mine, { url, keep: 'theirs', ...who }, booted.schema, cfg.migrationsDir));
	/** The app there runs for a moment: what waits goes out, and what is new comes in. */
	const round = () =>
		on(async () => {
			const sync = startSync(own, booted.schema, cfg.migrationsDir)!;
			await sync.now();
			const { error } = sync.state();
			await sync.stop();
			return error;
		});
	/** What Settings has of it there. */
	let sync: ReturnType<typeof startSync> = null;
	const settings = createMember({
		conn: own,
		schema: booted.schema,
		migrations: cfg.migrationsDir,
		sync: () => sync,
		restart: async () => {
			await sync?.stop();
			sync = startSync(own, booted.schema, cfg.migrationsDir);
		}
	});
	const connect = (more: Partial<Connect> = {}) => on(() => settings.connect(mine, { url: URL_OF, ...WHO, keep: 'theirs', ...more }));
	return { cfg, own, on, engine, join, round, settings, connect, mine, key: () => secretsBeside(cfg.dbPath).read('sync-server'), close: () => own.sqlite.close() };
}

describe('a computer signed in at a server', () => {
	it('starts with what is there, and each gets what the other does', async () => {
		const pc = await laptop();
		try {
			expect(await pc.join()).toEqual({ joined: true });
			expect(await pc.on(names)).toEqual(['Read']);
			await pc.on(async () => {
				logDone(appActor(pc.mine), { habit: read });
				await pc.engine().publish();
			});
			expect(await onHub(statuses)).toEqual(['done']);
			await onHub(async () => {
				makeHabit(me, 'Walk');
				await hub.server.sync!.now();
			});
			await pc.on(() => pc.engine().pull());
			expect(await pc.on(names)).toEqual(['Read', 'Walk']);
			expect(await onHub(() => computers().map((c) => [c.name, c.devices]))).toEqual([['Laptop', [memberOf(pc.own)!.device]]]);
			// Signed in again without leaving: one key takes the other's place.
			const old = pc.key();
			expect(await pc.join()).toEqual({ joined: true });
			expect([pc.key() === old, await onHub(() => computers().length)]).toEqual([false, 1]);
			await pc.on(() => makeHabit(pc.mine, 'Stretch'));
			expect(await pc.round()).toBe(null);
			expect(await onHub(names)).toEqual(['Read', 'Stretch', 'Walk']);
			// In a group that is somewhere else, the password isn't sent for nothing.
			saveConfig(pc.own, { account: pc.mine, store: { kind: 'folder', path: dir } });
			const sent = vi.fn();
			vi.stubGlobal('fetch', sent);
			await expect(pc.join()).rejects.toThrow('already');
			expect(sent).not.toHaveBeenCalled();
		} finally {
			pc.close();
		}
	});
	it('has its Skip stand on the server against a Done that waited on a phone since before, until Keep mine', async () => {
		const pc = await laptop();
		try {
			await pc.join();
			await pc.on(() => logSkip(appActor(pc.mine), { habit: read }));
			expect(await pc.round()).toBe(null);
			expect(await onHub(statuses)).toEqual(['skipped']);
			/** Done on Today in the phone's browser, tapped this long ago. */
			const done = (ago: number) =>
				onHub(async () => {
					const body = new FormData();
					body.set('occurrence', db.select({ id: occurrence.id }).from(occurrence).get()!.id);
					const locals = { account: { id: me }, madeAt: ago ? Date.now() - ago : undefined };
					const answer = await (today as unknown as Record<string, (e: unknown) => Promise<unknown>>).done({ request: new Request('http://x/', { method: 'POST', body }), locals, params: {}, cookies: { get: () => undefined } });
					await hub.server.sync!.now();
					return answer;
				});
			expect(await done(3_600_000)).toMatchObject({ status: 409, data: { stale: true } });
			expect(await onHub(statuses)).toEqual(['skipped']);
			// Keep mine sends it as made now, and the computer has that too.
			expect(await done(0)).not.toHaveProperty('status', 409);
			expect(await pc.round()).toBe(null);
			expect(await pc.on(statuses)).toEqual(['done']);
		} finally {
			pc.close();
		}
	});
	it('is as it was, with no key kept, when the server says no or has nothing to join', async () => {
		const pc = await laptop();
		try {
			await expect(pc.join({ ...WHO, password: 'wrong' })).rejects.toThrow('password');
			vi.stubGlobal('fetch', async () => Response.json({ key: 'itd_x', group: 'f'.repeat(32) }));
			await expect(pc.join()).rejects.toThrow('not-ittracks');
			vi.stubGlobal('fetch', async (url: string) => (url.endsWith(SIGN_IN_PATH) ? Response.json({ key: 'itd_x', group: 'f'.repeat(32), holds: { habits: 1, tasks: 0, notes: 0 } }) : Response.json({ names: [] })));
			expect(await pc.join()).toEqual({ why: 'none' });
			expect(await pc.on(names)).toEqual(['Mine alone']);
			expect([memberOf(pc.own), pc.key()]).toEqual([null, null]);
		} finally {
			pc.close();
		}
	});
	it('gives its key back when it leaves, keeps its data to itself, and goes on where it was when it signs in again', async () => {
		const pc = await laptop();
		try {
			await pc.join();
			const { device } = memberOf(pc.own)!;
			expect(await pc.round()).toBe(null);
			await pc.on(() => leaveGroup(pc.own));
			expect([pc.key(), await onHub(computers)]).toEqual([null, []]);
			// Each does something the other doesn't hear of.
			await pc.on(() => makeHabit(pc.mine, 'Done alone'));
			await onHub(async () => {
				logDone(appActor(me), { habit: read });
				await hub.server.sync!.now();
			});
			expect(await pc.round()).toBe(null);
			expect([await pc.on(names), await pc.on(statuses), await onHub(names)]).toEqual([['Done alone', 'Read'], [], ['Read']]);

			// The server has another address by now.
			expect(await pc.join(WHO, 'https://new.example.org')).toEqual({ joined: true });
			expect(configOf(pc.own)!.store).toMatchObject({ url: 'https://new.example.org' });
			expect(await pc.round()).toBe(null);
			expect(await pc.on(() => [names(), statuses()])).toEqual(await onHub(() => [names(), statuses()]));
			expect([await onHub(names), await onHub(statuses)]).toEqual([['Done alone', 'Read'], ['done', 'due']]);
			expect([memberOf(pc.own)!.device, (await onHub(computers)).map((c) => c.devices)]).toEqual([device, [[device]]]);
		} finally {
			pc.close();
		}
	});
	it('that was away for longer than the server keeps old files gets everything, and nothing done there is lost', async () => {
		const [pc, other] = [await laptop(), await laptop('other')];
		try {
			await pc.join();
			expect(await pc.round()).toBe(null);
			await onHub(async () => {
				logDone(appActor(me), { habit: read });
				makeHabit(me, 'Walk');
				await hub.server.sync!.now();
			});
			// What the next computer starts from has that too.
			await other.join();
			await pc.on(() => makeHabit(pc.mine, 'Made on the way'));
			const kept = () => readdirSync(join(dir, 'laptop', 'backups'));
			const [{ device }, before] = [memberOf(pc.own)!, kept()];
			const segments = () => readdirSync(join(dir, 'hub', 'ittracks-sync', memberOf(hub.conn)!.group, 'changes'), { recursive: true }).filter((n) => String(n).endsWith('.seg')).length;
			const had = segments();
			await daysLater(31);
			await onHub(() => hub.server.sync!.now());
			expect([had > 0, segments()]).toEqual([true, 0]);

			expect(await pc.round()).toBe(null);
			await onHub(() => hub.server.sync!.now());
			const all = ['Made on the way', 'Read', 'Walk'];
			expect([await pc.on(names), await onHub(names)]).toEqual([all, all]);
			expect(await pc.on(() => db.select().from(occurrence).where(eq(occurrence.status, 'done')).all())).toHaveLength(1);
			// It is another device from now on, signed in as before, and keeps a copy of what it had.
			expect(memberOf(pc.own)!.device).not.toBe(device);
			expect(kept()).toHaveLength(before.length + 1);
			expect(await pc.on(() => db.select({ name: account.username }).from(account).all())).toEqual([{ name: 'local' }]);
			await pc.on(() => makeHabit(pc.mine, 'Later'));
			expect(await pc.round()).toBe(null);
			expect(await onHub(names)).toEqual(['Later', ...all]);
			expect(kept()).toHaveLength(before.length + 1);
		} finally {
			pc.close();
			other.close();
		}
	});
	it('leaves when the server is out of reach too, and can still come back', async () => {
		const pc = await laptop();
		try {
			await pc.join();
			await pc.on(() => makeHabit(pc.mine, 'Walk'));
			expect(await pc.round()).toBe(null);
			const reach = globalThis.fetch;
			vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
			const warned = vi.spyOn(console, 'warn').mockImplementation(() => {});
			await pc.on(() => leaveGroup(pc.own));
			expect(warned).toHaveBeenCalledOnce();
			warned.mockRestore();
			expect([pc.key(), await pc.round(), (await onHub(computers)).length]).toEqual([null, null, 1]);
			vi.stubGlobal('fetch', reach);
			await pc.on(() => makeHabit(pc.mine, 'Stretch'));
			// Its first key still has its id there.
			expect(await pc.join()).toEqual({ joined: true });
			expect(await pc.round()).toBe(null);
			expect([await onHub(names), await onHub(() => computers().map((c) => c.devices.length))]).toEqual([['Read', 'Stretch', 'Walk'], [0, 1]]);
		} finally {
			pc.close();
		}
	});
	it('goes on with a new key after the server took its own away', async () => {
		const pc = await laptop();
		try {
			await pc.join();
			await onHub(() => removeComputer(computers()[0].id));
			await pc.on(() => makeHabit(pc.mine, 'Walk'));
			const said = vi.spyOn(console, 'error').mockImplementation(() => {});
			expect(await pc.round()).toBe('The server refused: revoked');
			said.mockRestore();
			expect(await pc.join()).toEqual({ joined: true });
			expect(await pc.round()).toBe(null);
			expect(await onHub(names)).toEqual(['Read', 'Walk']);
		} finally {
			pc.close();
		}
	});
	it('comes back to its own group only, and can start over in another', async () => {
		const pc = await laptop();
		try {
			await pc.join();
			await pc.on(() => leaveGroup(pc.own));
			// The server starts over with a group of its own.
			await onHub(() => hub.server.stop());
			const off = openDb(hub.cfg.dbPath);
			await as(off, hub.cfg, () => forgetGroup(off));
			off.sqlite.close();
			setConnection(null);
			setConfigForTests(hub.cfg);
			hub.server = await startServer(hub.cfg);
			hub.conn = connection();
			expect(await pc.join()).toEqual({ theirs: { habits: 1, tasks: 0, notes: 0, todos: 0 } });
			expect([pc.key(), await onHub(computers)]).toEqual([null, []]);
			await pc.on(() => forgetGroup(pc.own));
			expect(pc.own.sqlite.prepare("SELECT count(*) FROM sqlite_master WHERE name LIKE 'sync%'").pluck().get()).toBe(0);
			expect([memberOf(pc.own), await pc.on(names)]).toEqual([null, ['Read']]);
			expect(await pc.join()).toEqual({ joined: true });
			expect(memberOf(pc.own)!.group).toBe(memberOf(hub.conn)!.group);
		} finally {
			pc.close();
		}
	});
});

describe('what Settings does on a computer', () => {
	const alone = { server: null, at: null, why: null, waiting: false, unread: false };
	/** Nothing is sent, whatever it would be. */
	const silent = () => {
		const sent = vi.fn();
		vi.stubGlobal('fetch', sent);
		return sent;
	};
	it('asks which goes on when both have data, and changes nothing until then', async () => {
		const pc = await laptop();
		try {
			const one = { habits: 1, tasks: 0, notes: 0, todos: 0 };
			expect(await pc.connect({ keep: undefined })).toEqual({ asks: { mine: one, theirs: one } });
			expect([await pc.on(names), await onHub(names), await onHub(computers), pc.key(), memberOf(pc.own)]).toEqual([['Mine alone'], ['Read'], [], null, null]);
			const reach = globalThis.fetch;
			const sent = silent();
			for (const url of ['http://habits.example.org', '', 'https://']) expect(await pc.connect({ url }), url).toEqual({ why: 'address' });
			expect([sent.mock.calls.length, pc.settings.state()]).toEqual([0, alone]);
			// A network takes its time, and it is only through once all is here.
			vi.stubGlobal('fetch', async (...a: Parameters<typeof fetch>) => (await new Promise((ok) => setTimeout(ok, 20)), reach(...a)));
			expect(await pc.connect({ url: ' habits.example.org/ ' })).toEqual({ joined: true });
			expect(pc.settings.state()).toEqual({ server: URL_OF, at: expect.any(Date), why: null, waiting: false, unread: false });
			expect(await pc.on(names)).toEqual(['Read']);
		} finally {
			await pc.on(() => pc.settings.leave());
			pc.close();
		}
	});
	it('says why it could not, and leaves all as it was', async () => {
		const pc = await laptop();
		const said = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			expect(await pc.connect({ password: 'wrong' })).toEqual({ why: 'password' });
			vi.stubGlobal('fetch', async () => Promise.reject(new TypeError('fetch failed')));
			expect(await pc.connect()).toEqual({ why: 'unreachable' });
			vi.stubGlobal('fetch', async () => new Response('<html>Hello</html>'));
			expect(await pc.connect()).toEqual({ why: 'not-ittracks' });
			expect([await pc.on(names), pc.settings.state(), pc.key()]).toEqual([['Mine alone'], alone, null]);
		} finally {
			said.mockRestore();
			pc.close();
		}
	});
	it('has what is here go on where that is chosen, on every computer, with its passcode, and keeps a copy of both', async () => {
		const [pc, other] = [await laptop(), await laptop('other')];
		try {
			await other.connect();
			await onHub(() => makePasscode(me, 'theirs'));
			const phrase = (await pc.on(() => makePasscode(pc.mine, 'mine')))!;
			const done = await pc.on(() => logDone(appActor(pc.mine), { habit: db.select({ id: habit.id }).from(habit).get()!.id }));
			expect(await pc.connect({ keep: 'mine' })).toEqual({ joined: true });
			expect(pc.settings.state()).toMatchObject({ why: null, waiting: false });
			await other.on(() => other.settings.now());
			for (const on of [pc.on, onHub, other.on]) expect([await on(names), await on(statuses)]).toEqual([['Mine alone'], [done.status]]);
			expect(await onHub(() => resetPasscode(me, { phrase }, 'newer'))).toMatchObject({ ok: true });
			const kept = await pc.on(() => listCopies().filter((c) => c.kind === 'before-restore').map((c) => copyPath(c.file)!));
			const held = kept.map((path) => {
				const copy = new Database(path, { readonly: true });
				const all = copy.prepare('SELECT name FROM habit').pluck().all();
				copy.close();
				return all;
			});
			expect(held.sort()).toEqual([['Mine alone'], ['Read']]);
		} finally {
			for (const c of [pc, other]) {
				await c.on(() => c.settings.leave());
				c.close();
			}
		}
	});
	it('asks where a computer has nothing but to-dos: they are a person’s own too', async () => {
		const pc = await laptop();
		try {
			await pc.on(() => {
				db.delete(habit).run();
				changeTodo(pc.mine, { do: 'add', todo: { id: randomUUID(), text: 'Buy stamps', date: null, by: false, time: null, someday: false, repeat: null, items: [], at: Date.now() } }, userToday(pc.mine));
			});
			expect(await pc.connect({ keep: undefined })).toEqual({ asks: { mine: { habits: 0, tasks: 0, notes: 0, todos: 1 }, theirs: { habits: 1, tasks: 0, notes: 0, todos: 0 } } });
			expect(memberOf(pc.own)).toBe(null);
		} finally {
			pc.close();
		}
	});
	it('asks nothing where one of them is empty: the other goes on, whatever was chosen', async () => {
		await onHub(() => void db.delete(habit).run());
		const [pc, bare] = [await laptop(), await laptop('bare')];
		try {
			expect(await pc.connect()).toEqual({ joined: true });
			expect([await pc.on(names), await onHub(names)]).toEqual([['Mine alone'], ['Mine alone']]);
			await bare.on(() => void db.delete(habit).run());
			expect(await bare.connect({ keep: 'mine' })).toEqual({ joined: true });
			expect([await bare.on(names), await onHub(names)]).toEqual([['Mine alone'], ['Mine alone']]);
		} finally {
			for (const c of [pc, bare]) {
				await c.on(() => c.settings.leave());
				c.close();
			}
		}
	});
	it('says so when what was here can’t be put back, and has a copy of it', async () => {
		const pc = await laptop();
		const said = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			// After it joined, a second copy can't be made.
			const backup = pc.own.sqlite.backup.bind(pc.own.sqlite);
			vi.spyOn(pc.own.sqlite, 'backup').mockImplementationOnce(backup).mockRejectedValue(new Error('disk full'));
			expect(await pc.connect({ keep: 'mine' })).toEqual({ why: 'not-back' });
			expect([await pc.on(names), await onHub(names), pc.settings.state().server]).toEqual([['Read'], ['Read'], URL_OF]);
			expect(await pc.on(() => listCopies().map((c) => c.kind))).toEqual(['before-restore']);
		} finally {
			said.mockRestore();
			await pc.on(() => pc.settings.leave());
			pc.close();
		}
	});
	it('stops, goes on when signed in again, and starts over where the server has other data by then', async () => {
		const pc = await laptop();
		try {
			await pc.connect();
			await pc.on(() => pc.settings.leave());
			expect([pc.settings.state(), await onHub(computers)]).toEqual([alone, []]);
			await pc.on(() => makeHabit(pc.mine, 'Walk'));
			// It only comes back: nothing here is replaced.
			expect(await pc.connect({ keep: undefined })).toEqual({ joined: true });
			expect(await onHub(names)).toEqual(['Read', 'Walk']);
			await pc.on(() => pc.settings.leave());
			await onHub(() => hub.server.stop());
			const off = openDb(hub.cfg.dbPath);
			await as(off, hub.cfg, () => forgetGroup(off));
			off.sqlite.close();
			setConnection(null);
			setConfigForTests(hub.cfg);
			hub.server = await startServer(hub.cfg);
			hub.conn = connection();
			await onHub(() => void makeHabit(me, 'Newer'));
			expect(await pc.connect({ keep: undefined })).toEqual({ asks: { mine: { habits: 2, tasks: 0, notes: 0, todos: 0 }, theirs: { habits: 3, tasks: 0, notes: 0, todos: 0 } } });
			expect(await pc.on(names)).toEqual(['Read', 'Walk']);
			// It could still go back to the one it left.
			expect(memberOf(pc.own)).not.toBe(null);
			expect(await pc.connect()).toEqual({ joined: true });
			expect(await pc.on(names)).toEqual(['Newer', 'Read', 'Walk']);
			expect(await onHub(() => computers().length)).toBe(1);
		} finally {
			await pc.on(() => pc.settings.leave());
			pc.close();
		}
	});
	it('says when the server is too old to read what is done here, and the server has it all once it is updated', async () => {
		const migrationsDir = laterVersion();
		const pc = await laptop('laptop', { migrationsDir });
		try {
			expect(await pc.connect()).toEqual({ joined: true });
			await pc.on(async () => {
				logDone(appActor(pc.mine), { habit: read });
				await pc.settings.now();
			});
			expect(pc.settings.state()).toMatchObject({ why: null, waiting: false, unread: true });
			expect(await onHub(statuses)).not.toContain('done');
			expect(hub.server.sync!.state().held.map((h) => h.why)).toEqual(['newer']);
			// What is done there still comes here.
			await onHub(async () => {
				makeHabit(me, 'Walk');
				await hub.server.sync!.now();
			});
			await pc.on(() => pc.settings.now());
			expect(await pc.on(names)).toEqual(['Read', 'Walk']);

			await onHub(() => hub.server.stop());
			hub.cfg = { ...hub.cfg, migrationsDir };
			setConfigForTests(hub.cfg);
			const server = await startServer(hub.cfg);
			hub = { ...hub, server, conn: connection() };
			await onHub(() => hub.server.sync!.now());
			expect(hub.server.sync!.state().held).toEqual([]);
			expect(await onHub(statuses)).toContain('done');
			await pc.on(() => pc.settings.now());
			expect(pc.settings.state()).toMatchObject({ why: null, unread: false });
		} finally {
			version.minReader = () => 0;
			await pc.on(() => pc.settings.leave());
			pc.close();
		}
	});
	it('says so when the server took its key away', async () => {
		const pc = await laptop();
		const said = vi.spyOn(console, 'error').mockImplementation(() => {});
		try {
			await pc.connect();
			await onHub(() => hub.server.hub!.remove(hub.server.hub!.computers()[0].id));
			await pc.on(() => makeHabit(pc.mine, 'Walk'));
			await pc.on(() => pc.settings.now());
			expect(pc.settings.state()).toMatchObject({ server: URL_OF, why: 'revoked', waiting: true });
			expect(await pc.connect({ keep: undefined })).toEqual({ joined: true });
			expect(pc.settings.state()).toMatchObject({ why: null, waiting: false });
			expect(await onHub(names)).toEqual(['Read', 'Walk']);
		} finally {
			said.mockRestore();
			await pc.on(() => pc.settings.leave());
			pc.close();
		}
	});
});
