// A Task made where it is needed (the log's pickers): saved as the Library saves one, and taken back as it deletes one.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { getTaskForm, listTasks } from '#lib/server/repo/tasks.ts';
import { actions } from '../../(app)/library/[id]/+page.server';
import { POST } from './+server';

let me = '';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('tasks-route', 'correct horse battery');
});

/** What the picker posts, as the one signed in. */
async function post(body: unknown) {
	const request = new Request('http://localhost/api/tasks', { method: 'POST', body: JSON.stringify(body) });
	const res = await POST({ request, locals: { account: { id: me, username: 'x' } }, cookies: { get: () => undefined } } as unknown as Parameters<typeof POST>[0]);
	return { status: res.status, body: await res.json() };
}

it('adds a Task by its name alone, with a new Task’s words, and the Library’s delete takes it back', async () => {
	const r = await post({ name: '  Hill walk ' });
	expect(r).toMatchObject({ status: 201, body: { name: 'Hill walk' } });
	const id = r.body.id as string;
	expect(getTaskForm(me, id)).toMatchObject({ name: 'Hill walk', metrics: [], rowOne: 'entry' });
	const gone = await (actions.delete as (e: unknown) => unknown)({ locals: { account: { id: me } }, params: { id }, cookies: { get: () => undefined } });
	expect(gone).toMatchObject({ deleted: {} });
	expect(listTasks(me).some((t) => t.id === id)).toBe(false);
});

it('says what to do when there is no name, or one too long', async () => {
	expect(await post({ name: ' ' })).toEqual({ status: 400, body: { error: 'Name the Task first.' } });
	const long = await post({ name: 'x'.repeat(121) });
	expect(long.status).toBe(400);
	expect(long.body.error).toMatch(/120 characters/);
});
