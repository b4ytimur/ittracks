// Deleting an Area from its heading and pressing Undo puts it back as it was, in the views kept to it too. An icon is one
// symbol, however many code units it takes, or two letters, and a new account's Areas start without one.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { listAreas } from '#lib/server/repo/areas.ts';
import { getViews } from '#lib/server/settings.ts';
import { changeViews } from '#lib/server/views.ts';
import { viewState } from '#lib/views.ts';
import { POST } from './+server';

let me = '';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('areas-route', 'correct horse battery');
});

/** What the page posts, as the one signed in. */
const send = (body: unknown) =>
	POST({ request: new Request('http://localhost/api/areas', { method: 'POST', body: JSON.stringify(body) }), locals: { account: { id: me, username: 'x' } } } as unknown as Parameters<typeof POST>[0]);

/** The answer as JSON. */
async function post(body: unknown) {
	return (await send(body)).json();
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

it('takes an icon of one symbol however many code units it takes, or two letters, and refuses more', async () => {
	const home = (await post({ op: 'add', name: 'Home' })).id as string;
	const four = '👨‍👩‍👧‍👦';
	expect(await post({ op: 'change', id: home, icon: four })).toEqual({ ok: true });
	expect(listAreas(me).find((a) => a.id === home)?.icon).toBe(four);
	// A family of four with skin tones is 19 code units and one symbol.
	const toned = '👨🏻‍👩🏻‍👧🏻‍👦🏻';
	expect(await post({ op: 'change', id: home, icon: toned })).toEqual({ ok: true });
	expect(listAreas(me).find((a) => a.id === home)?.icon).toBe(toned);
	// Its Undo of a Delete takes the same icon back.
	const { deleted } = await post({ op: 'delete', id: home });
	expect(await post({ op: 'restore', deleted })).toEqual({ ok: true });
	expect(listAreas(me).find((a) => a.id === home)?.icon).toBe(toned);
	expect(await post({ op: 'change', id: home, icon: 'Hm' })).toEqual({ ok: true });
	await expect(send({ op: 'change', id: home, icon: 'Hom' })).rejects.toMatchObject({ status: 400 });
	await expect(send({ op: 'change', id: home, icon: '★'.repeat(17) })).rejects.toMatchObject({ status: 400 });
});

it('starts a new account with its four Areas named and coloured, without an icon', async () => {
	const fresh = await createAccount('areas-route-new', 'correct horse battery');
	const areas = listAreas(fresh);
	expect(areas.map((a) => a.name)).toEqual(['Fitness', 'Learning', 'Health', 'Mind']);
	expect(areas.every((a) => a.icon === '' && /^#[0-9a-f]{6}$/.test(a.color))).toBe(true);
});
