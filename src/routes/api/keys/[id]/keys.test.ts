import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { actorForKey, createKey } from '#lib/server/core/tokens.ts';
import { GET } from './+server';

let me = '';
let other = '';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('keys-tester', 'correct horse battery');
	other = await createAccount('someone-else', 'correct horse battery');
});

/** What the settings page sees for a key, as whoever is signed in. */
async function ask(id: string, account: string | null): Promise<{ status: number; body?: { lastUsedAt: string | null } }> {
	try {
		const res = await GET({ params: { id }, locals: { account: account ? { id: account, username: 'x' } : null } } as unknown as Parameters<typeof GET>[0]);
		return { status: res.status, body: await res.json() };
	} catch (e) {
		return { status: (e as { status: number }).status };
	}
}

describe('when a key was last used', () => {
	it('is never at first, and the time of the first call an assistant makes with it', async () => {
		const made = createKey(me, { name: 'Claude Desktop', scopes: ['read'], habitIds: null });
		if ('error' in made) throw new Error(made.error);
		expect(await ask(made.id, me)).toEqual({ status: 200, body: { lastUsedAt: null } });
		actorForKey(made.secret);
		const r = await ask(made.id, me);
		expect(r.status).toBe(200);
		expect(Date.now() - Date.parse(r.body!.lastUsedAt!)).toBeLessThan(5000);
	});

	it("only for its owner, signed in; someone else's key is not there", async () => {
		const made = createKey(me, { name: 'Mine', scopes: ['read'], habitIds: null });
		if ('error' in made) throw new Error(made.error);
		expect((await ask(made.id, null)).status).toBe(401);
		expect((await ask(made.id, other)).status).toBe(404);
		expect((await ask('no-such-key', me)).status).toBe(404);
	});
});
