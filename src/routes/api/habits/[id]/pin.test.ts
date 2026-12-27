// A habit's box for the app icon's menu, saved at once: one to build or to break goes in, a group is refused by the
// same rule as Settings, and taking one out always works. Against a real (in-memory) database.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { getSettings, saveSettings } from '#lib/server/settings.ts';
import { habitForm } from '#lib/forms.ts';
import { PATCH } from './+server';

let me = '';
const start = '2026-12-01';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('habit-pin-route', 'correct horse battery');
});

const pin = (id: string, pinned: boolean) => patch(id, { pinned });
const patch = (id: string, change: object) =>
	PATCH({
		request: new Request(`http://localhost/api/habits/${id}`, { method: 'PATCH', body: JSON.stringify({ set: {}, was: {}, ...change }) }),
		locals: { account: { id: me } },
		params: { id },
		cookies: { get: () => undefined }
	} as unknown as Parameters<typeof PATCH>[0]);

it('pins a habit to break, refuses a group, and takes any one out', async () => {
	const snacks = saveHabit(me, null, habitForm.parse({ name: 'Snacks', direction: 'break', startDate: start, variants: [], schedule: null }), start)!;
	const group = saveHabit(me, null, habitForm.parse({ name: 'Health', direction: 'build', startDate: start, variants: [], schedule: { kind: 'group', target: null, minimum: null } }), start)!;
	expect((await pin(snacks, true)).status).toBe(200);
	const refused = await pin(group, true);
	expect(refused.status).toBe(400);
	expect(((await refused.json()) as { error: string }).error).toMatch(/group/);
	expect(getSettings(me).pinned).toEqual([snacks]);
	// One pinned another way (the assistant may) still comes out from its page.
	saveSettings(me, { pinned: [snacks, group] });
	expect((await pin(group, false)).status).toBe(200);
	expect(getSettings(me).pinned).toEqual([snacks]);
});

it('says what a tap on a habit to break logs, and refuses it for one to build', async () => {
	const smoking = saveHabit(me, null, habitForm.parse({ name: 'Smoking', direction: 'break', startDate: start, variants: [], schedule: null }), start)!;
	const v = crypto.randomUUID();
	const walk = saveHabit(me, null, habitForm.parse({ name: 'Walk', direction: 'build', startDate: start, variants: [{ id: v, name: 'A', slots: [] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), start)!;
	expect((await patch(smoking, { iconTap: 'resisted' })).status).toBe(200);
	expect(getSettings(me).iconTaps).toEqual({ [smoking]: 'resisted' });
	expect((await patch(walk, { iconTap: 'resisted' })).status).toBe(400);
	expect((await patch(smoking, { iconTap: 'slip' })).status).toBe(200);
	expect(getSettings(me).iconTaps).toEqual({});
});
