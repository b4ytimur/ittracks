// Settings › Data › Backups on a computer that syncs: Restore on a listed copy reads its data, says what it holds and
// replaces what is here with it.
import { afterAll, beforeAll, expect, it } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createAccount } from '#lib/server/auth.ts';
import { backupNow, listCopies } from '#lib/server/backups.ts';
import { boot, type Booted } from '#lib/server/boot.ts';
import { setConfigForTests } from '#lib/server/config.ts';
import { loadServerConfig } from '#lib/server/config-schema.ts';
import { db, setConnection } from '#lib/server/db/index.ts';
import { habit } from '#lib/server/db/schema.ts';

const PASSWORD = 'correct horse battery';
let dir: string;
let me: string;
let server: Booted;
const names = () => db.select({ name: habit.name }).from(habit).all().map((h) => h.name);
const add = (name: string) => db.insert(habit).values({ id: name, accountId: me, name, direction: 'build', startDate: '2026-12-01' }).run();

beforeAll(async () => {
	dir = mkdtempSync(join(tmpdir(), 'ittracks-restore-copy-'));
	const cfg = { ...loadServerConfig({ DATABASE_PATH: join(dir, 'ittracks.db') }), syncServer: true };
	setConfigForTests(cfg);
	server = await boot(cfg);
	me = await createAccount('me', PASSWORD);
});
afterAll(async () => {
	await server.stop();
	setConnection(null);
	setConfigForTests(null);
	rmSync(dir, { recursive: true, force: true });
});

async function act(name: 'preview' | 'import', fields: Record<string, string>, account: { id: string } | null = { id: me }) {
	const { actions } = await import('./+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const event = { request: new Request('http://x/', { method: 'POST', body }), locals: { account }, cookies: { get: () => undefined } };
	return (actions[name] as (e: unknown) => unknown)(event);
}

it('restores what a listed copy holds, in a group only, and for whoever is signed in only', async () => {
	add('Read');
	expect((await backupNow()).error).toBe('');
	const copy = listCopies()[0].file;
	add('Walk');
	expect(await act('preview', { copy })).toMatchObject({ status: 400, data: { error: 'That copy is not there any more.' } });

	await server.hub!.enroll(new Request('http://x/', { method: 'POST', body: JSON.stringify({ username: 'me', password: PASSWORD, name: 'Laptop' }) }));
	expect(await act('preview', { copy })).toMatchObject({ preview: { username: 'me', counts: { habit: 1 } } });
	for (const name of ['../ittracks.db', 'ittracks-copy-2020-01-01T00-00-00Z.db']) expect(await act('preview', { copy: name })).toMatchObject({ status: 400, data: { error: 'That copy is not there any more.' } });
	for (const action of ['preview', 'import'] as const) expect(await act(action, { copy, confirm: 'yes' }, null)).toMatchObject({ status: 401 });
	expect(await act('import', { copy })).toMatchObject({ status: 400 });
	expect(names()).toEqual(['Read', 'Walk']);
	expect(listCopies()).toHaveLength(1);

	expect(await act('import', { copy, confirm: 'yes' })).toMatchObject({ imported: { habit: 1 } });
	expect(names()).toEqual(['Read']);
	// What was here is kept, and the copy is still there.
	expect(listCopies()).toHaveLength(2);
});
