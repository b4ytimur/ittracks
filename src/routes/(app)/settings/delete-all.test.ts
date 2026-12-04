// Settings › Data › Delete all ittracks data on this computer: the action hands the work to the
// desktop shell, with every folder automatic copies go to, and is refused where no shell runs.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { getPlan } from '#lib/server/backups.ts';
import { HOST_PORT, type HostCall, type HostPort } from '#lib/host/protocol.ts';

let me: string;
const slot = globalThis as Record<symbol, unknown>;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('delete-all', 'correct horse battery');
});
afterEach(() => delete slot[HOST_PORT]);

async function deleteAll(account: { id: string } | null = { id: me }) {
	const { actions } = await import('./+page.server');
	const event = { request: new Request('http://x/', { method: 'POST', body: new FormData() }), locals: { account }, cookies: { get: () => undefined } };
	return (actions.deleteAllData as (e: unknown) => unknown)(event);
}

it('asks the shell, naming the folder automatic copies go to', async () => {
	const calls: HostCall[] = [];
	const port: HostPort = { send: () => {}, call: async (c) => (calls.push(c), 'applied'), onQuit: () => {} };
	slot[HOST_PORT] = port;
	expect(await deleteAll()).toEqual({ result: 'applied' });
	expect(calls).toEqual([{ name: 'deleteAllData', copies: [getPlan().folder] }]);
});

it('is refused on a server, and without signing in', async () => {
	expect(await deleteAll()).toMatchObject({ status: 400, data: { error: 'Only the desktop app can delete its data.' } });
	expect(await deleteAll(null)).toMatchObject({ status: 401 });
});
