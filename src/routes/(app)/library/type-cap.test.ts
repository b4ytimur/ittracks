// Save fields as a Task type with 60 of one's own already: nothing is dropped to make room (Undo could not bring it
// back), so a new one is refused with what to do, and one saved in place of another still saves and goes back.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { getPacks, saveSettings } from '#lib/server/settings.ts';
import { ownTypes } from '#lib/server/settings-patch.ts';
import { typeFromTask } from '#lib/task-types.ts';
import { actions } from './[id]/+page.server';

let me: string;
type Out = { status?: number; data?: Record<string, unknown> } & Record<string, unknown>;
/** Run the Task page's action as a form post would, with these fields. */
async function run(action: unknown, fields: Record<string, string>): Promise<Out> {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const request = new Request('http://localhost/x', { method: 'POST', body });
	return (action as (e: unknown) => Promise<Out>)({ request, locals: { account: { id: me } }, params: { id: 'new' }, url: new URL('http://localhost/x'), cookies: { get: () => undefined } });
}
const fields = { restTimerEnabled: false, rowOne: 'set', rowMany: 'sets', betweenName: '', metrics: [] };
const typed = (name: string) => JSON.stringify({ replace: null, type: typeFromTask(name, fields) });

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('type-cap', 'correct horse battery');
	const sixty = Array.from({ length: 60 }, (_, i) => ({ ...typeFromTask(`Type ${i + 1}`, fields), key: `t${i + 1}`, description: '' }));
	saveSettings(me, { taskTypes: sixty, packs: getPacks(me) });
});

describe('the 61st Task type of one’s own', () => {
	it('is refused with what to do, and none is dropped', async () => {
		const r = await run(actions.saveType, { type: typed('One more') });
		expect(r.status).toBe(400);
		expect(r.data?.typeError).toMatch(/^Not saved: you have 60 Task types of your own, the most there can be\. Save it in place of one, or remove one in Settings › Task types\.$/);
		expect(ownTypes(me)).toHaveLength(60);
		expect(ownTypes(me)[0].name).toBe('Type 1');
	});

	it('saved in place of one still saves, and its Undo puts the one it replaced back', async () => {
		const r = await run(actions.saveType, { type: JSON.stringify({ replace: 't1', type: typeFromTask('Swim', fields) }) });
		expect(r).toMatchObject({ typeSaved: 'Swim', key: 't1', was: { name: 'Type 1' } });
		expect(ownTypes(me)).toHaveLength(60);
		await run(actions.undoType, { payload: JSON.stringify({ key: r.key, was: r.was }) });
		expect(ownTypes(me).map((t) => t.name)).toContain('Type 1');
		expect(ownTypes(me)).toHaveLength(60);
	});
});
