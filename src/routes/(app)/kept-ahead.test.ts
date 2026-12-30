// The frame of a page kept for a day to come offers what today's does, also what depends on files beside the database.
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { addDays } from '#lib/engine/dates.ts';
import { createAccount } from '#lib/server/auth.ts';
import { db, openDb, setConnection, type Conn } from '#lib/server/db/index.ts';
import { modelDir } from '#lib/server/hear/model.ts';
import { secretsBeside } from '#lib/server/secrets.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { load } from './+layout.server';

vi.mock('#lib/server/hear/nemotron.ts', () => ({ MODEL: { name: 'small', files: [{ name: 'a.onnx', url: 'http://x/a', bytes: 5, sha256: '' }] } }));
vi.mock('#lib/server/hear/sherpa.ts', async (original) => ({ ...(await original<object>()), library: () => 'here' }));

let dir: string;
let conn: Conn;
let me: string;
beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), 'kept-'));
	setConnection((conn = openDb(join(dir, 'ittracks.db'))));
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('kept', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC' });
});
afterAll(() => {
	conn.close();
	setConnection(null);
	rmSync(dir, { recursive: true, force: true });
});

it('a day to come offers to say things and to talk, as today does', async () => {
	const today = userToday(me);
	const tomorrow = addDays(today, 1);
	const frame = async (ahead?: { today: string; date: string }) => {
		const locals = { account: { id: me, username: 'kept' }, ahead };
		const { readAt: _, focus: __, ...rest } = (await load({ locals, cookies: { get: () => undefined }, depends: () => {}, params: {}, url: new URL('http://x/') } as never)) as Record<string, unknown>;
		return rest as { canAdd: object };
	};
	const both = async () => [await frame(), await frame({ today, date: tomorrow })];

	const [without, withoutThen] = await both();
	expect(without.canAdd).toMatchObject({ today, tell: false, talk: false });
	expect(withoutThen).toEqual({ ...without, canAdd: { ...without.canAdd, today: tomorrow } });

	secretsBeside(conn.path).write(`tell:${me}`, JSON.stringify({ key: 'k'.repeat(30), model: 'x' }));
	mkdirSync(modelDir(), { recursive: true });
	writeFileSync(join(modelDir(), 'a.onnx'), 'sound');
	const [now, then] = await both();
	expect(now.canAdd).toMatchObject({ today, tell: true, talk: true });
	expect(then).toEqual({ ...now, canAdd: { ...now.canAdd, today: tomorrow } });
});
