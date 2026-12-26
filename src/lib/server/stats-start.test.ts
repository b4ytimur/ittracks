// The boards Stats starts with, on two devices that each open it first.
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { beforeAll, expect, it } from 'vitest';
import { createAccount } from './auth';
import { db } from './db';
import { boardsOf, statsContext } from './stats';

beforeAll(() => migrate(db, { migrationsFolder: './drizzle' }));

it('are the same ones, down to the cards', async () => {
	const start = async (name: string) => {
		const me = await createAccount(name, 'correct horse battery');
		return boardsOf(me, statsContext(me).P).boards;
	};
	const [a, b] = [await start('one'), await start('two')];
	expect(a).toEqual(b);
	const ids = a.flatMap((x) => [x.id, ...x.cards.map((c) => c.id)]);
	expect(new Set(ids).size).toBe(ids.length);
});
