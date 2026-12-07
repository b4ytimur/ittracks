// A view an assistant made keeps an identity's id; every answer the page gets back says it by its sentence, as the load does.
// What the page sends back for an Undo keeps the id: the views before a layout switch go out as kept, and a deleted view
// put back is kept by the id again, so rewording the identity later still finds the view's habits.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { addIdentity, renameIdentity } from '#lib/server/repo/identities.ts';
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

	// A layout switch answers with the views before it too, for its Undo: those are as they were kept, with the id.
	const switched = await post({ op: 'template', id: 'minimal', keep: true });
	expect(switched.previous?.saved.find((s) => s.id === id)?.state.identity).toBe(reader);
	const back = await post({ op: 'restore', views: switched.previous });
	expect(getViews(me).saved.find((s) => s.id === id)?.state.identity).toBe(reader);
	expect(back.views.saved.find((s) => s.id === id)?.state.identity).toBe('I am someone who reads');
});

it('keeps the id when a deleted view is put back as the page had it, by the sentence', async () => {
	const runner = addIdentity(me, 'I am a runner');
	const id = changeViews(me, { op: 'save', page: 'habits', name: 'Runs', state: viewState.parse({ identity: runner }) }).id!;
	const shown = (await post({ op: 'select', page: 'habits', view: id })).views.saved.find((s) => s.id === id)!;
	expect(shown.state.identity).toBe('I am a runner');
	await post({ op: 'delete', id });
	await post({ op: 'undelete', view: shown, index: 0 });
	expect(getViews(me).saved.find((s) => s.id === id)?.state.identity).toBe(runner);
	// Reworded since: the view still finds the identity, and says it by its new sentence.
	renameIdentity(me, runner, 'I run most days');
	expect((await post({ op: 'select', page: 'habits', view: id })).views.saved.find((s) => s.id === id)?.state.identity).toBe('I run most days');
});
