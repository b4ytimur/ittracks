// A view an assistant made keeps an identity's id; every answer the page gets back says it by its sentence, as the load does.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { addIdentity } from '#lib/server/repo/identities.ts';
import { getViews } from '#lib/server/settings.ts';
import { changeViews } from '#lib/server/views.ts';
import { viewState, type ViewSettings } from '#lib/views.ts';
import { POST } from './+server';

let me = '';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('views-route', 'correct horse battery');
});

/** What the page posts, as the one signed in; the answer as JSON. */
async function post(body: unknown) {
	const request = new Request('http://localhost/api/views', { method: 'POST', body: JSON.stringify(body) });
	const res = await POST({ request, locals: { account: { id: me, username: 'x' } } } as unknown as Parameters<typeof POST>[0]);
	return res.json() as Promise<{ ok: true; views: ViewSettings; previous?: ViewSettings; id?: string }>;
}

it('says an identity by its sentence in the views a change answers with', async () => {
	const reader = addIdentity(me, 'I am someone who reads');
	const id = changeViews(me, { op: 'save', page: 'today', name: 'Reading', state: viewState.parse({ identity: reader }) }).id!;
	expect(getViews(me).saved.find((s) => s.id === id)?.state.identity).toBe(reader);

	const renamed = await post({ op: 'rename', id, name: 'Reading time' });
	expect(renamed.views.saved.find((s) => s.id === id)?.state.identity).toBe('I am someone who reads');

	// A layout switch answers with the views before it too, for its Undo: those say the sentence as well.
	const switched = await post({ op: 'template', id: 'minimal', keep: true });
	expect(switched.previous?.saved.find((s) => s.id === id)?.state.identity).toBe('I am someone who reads');
});
