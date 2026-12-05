// A tap that adds up, sent again because no answer came, counts once; two taps count twice.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { db } from './db';
import { opApplied } from './db/schema';
import { createAccount } from './auth';
import { once, OP_KEEP_MS } from './ops';

let me: string;
let other: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('ops', 'correct horse battery');
	other = await createAccount('ops-other', 'correct horse battery');
});

/** A counter standing in for a +1: what it answers is the total after the tap. */
function counter() {
	let n = 0;
	return () => ({ total: ++n });
}

describe('a tap that adds up', () => {
	it('sent twice with one id counts once, and the second time gets the first answer', () => {
		const tap = counter();
		const op = randomUUID();
		expect(once(me, op, tap)).toEqual({ total: 1 });
		expect(once(me, op, tap)).toEqual({ total: 1 });
		expect(tap()).toEqual({ total: 2 });
	});

	it('two taps, two ids: both count', () => {
		const tap = counter();
		once(me, randomUUID(), tap);
		expect(once(me, randomUUID(), tap)).toEqual({ total: 2 });
	});

	it('with no id, or not an id this app makes, it runs every time', () => {
		const tap = counter();
		once(me, null, tap);
		once(me, '', tap);
		expect(once(me, 'not-an-id', tap)).toEqual({ total: 3 });
	});

	it('what applied nothing is not kept, so the same tap can apply later', () => {
		const op = randomUUID();
		expect(once(me, op, () => null)).toBeNull();
		expect(once(me, op, () => ({ total: 1 }))).toEqual({ total: 1 });
	});

	it("another account's tap with the same id isn't answered from this one", () => {
		const op = randomUUID();
		once(me, op, () => ({ total: 1 }));
		expect(once(other, op, () => ({ total: 7 }))).toEqual({ total: 7 });
	});

	it('nothing is kept if the tap fails', () => {
		const op = randomUUID();
		expect(() =>
			once(me, op, () => {
				throw new Error('refused');
			})
		).toThrow('refused');
		expect(once(me, op, () => ({ total: 1 }))).toEqual({ total: 1 });
	});

	it('forgets ids older than it keeps', () => {
		const old = randomUUID();
		const then = new Date('2026-01-01T00:00:00Z');
		once(me, old, () => ({ total: 1 }), then);
		once(me, randomUUID(), () => ({ total: 2 }), new Date(then.getTime() + OP_KEEP_MS + 1));
		expect(db.select().from(opApplied).all().map((r) => r.id)).not.toContain(old);
	});
});
