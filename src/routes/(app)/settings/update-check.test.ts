// Settings › This app › Check for updates: the switch lives in app_value, the shell hears about it at
// every start and on every change, and only the desktop app has it.
import { afterEach, beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { tellShell, updateCheckOn } from '#lib/server/shell-prefs.ts';
import { HOST_PORT, type HostPort, type ServerMsg } from '#lib/host/protocol.ts';

let me: string;
const slot = globalThis as Record<symbol, unknown>;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('update-check', 'correct horse battery');
});
afterEach(() => delete slot[HOST_PORT]);

function shell() {
	const sent: ServerMsg[] = [];
	const port: HostPort = { send: (m) => sent.push(m), call: async () => null, onQuit: () => {} };
	slot[HOST_PORT] = port;
	return sent;
}

async function setCheck(on: boolean, account: { id: string } | null = { id: me }) {
	const { actions } = await import('./+page.server');
	const body = new FormData();
	body.set('on', String(on));
	const event = { request: new Request('http://x/', { method: 'POST', body }), locals: { account }, cookies: { get: () => undefined } };
	return (actions.updateCheck as (e: unknown) => unknown)(event);
}

it('is on until switched off, and the shell is told each change', async () => {
	const sent = shell();
	expect(updateCheckOn()).toBe(true);
	tellShell();
	expect(await setCheck(false)).toEqual({});
	expect(updateCheckOn()).toBe(false);
	expect(await setCheck(true)).toEqual({});
	expect(updateCheckOn()).toBe(true);
	expect(sent).toEqual([
		{ type: 'prefs', checkUpdates: true },
		{ type: 'prefs', checkUpdates: false },
		{ type: 'prefs', checkUpdates: true }
	]);
});

it('is refused on a server, and without signing in', async () => {
	expect(await setCheck(false)).toMatchObject({ status: 400, data: { error: 'Only the desktop app checks for updates.' } });
	expect(await setCheck(false, null)).toMatchObject({ status: 401 });
	expect(updateCheckOn()).toBe(true);
});
