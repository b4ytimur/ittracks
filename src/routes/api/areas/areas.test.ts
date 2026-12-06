// Deleting an Area from its heading and pressing Undo puts it back as it was, in the views kept to it too.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { getViews } from '#lib/server/settings.ts';
import { changeViews } from '#lib/server/views.ts';
import { viewState } from '#lib/views.ts';
import { POST } from './+server';

let me = '';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('areas-route', 'correct horse battery');
});

/** What the page posts, as the one signed in; the answer as JSON. */
async function post(body: unknown) {
	const request = new Request('http://localhost/api/areas', { method: 'POST', body: JSON.stringify(body) });
	const res = await POST({ request, locals: { account: { id: me, username: 'x' } } } as unknown as Parameters<typeof POST>[0]);
	return res.json();
}

it("Undo of Delete puts the Area back in a saved view kept to it, through the page's own route", async () => {
	const garden = (await post({ op: 'add', name: 'Garden' })).id as string;
	const only = changeViews(me, { op: 'save', page: 'today', name: 'Garden only', state: viewState.parse({ areas: [garden] }) }).id!;

	const { deleted } = await post({ op: 'delete', id: garden });
	expect(getViews(me).saved.find((s) => s.id === only)?.state.areas).toEqual([]);

	// The band's Undo sends back what the delete answered, as it came.
	expect(await post({ op: 'restore', deleted: JSON.parse(JSON.stringify(deleted)) })).toEqual({ ok: true });
	expect(getViews(me).saved.find((s) => s.id === only)?.state.areas).toEqual([garden]);
});
