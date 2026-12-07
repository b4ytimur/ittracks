// Undo on a day logged though the habit isn't due (an extra): the day goes only when nothing is in it, by the same
// measure Today uses (emptyExtra), so a routine's day with habits done inside it stays. Against a real (in-memory)
// database, through Today's own form actions.
import { beforeAll, describe, expect, it } from 'vitest';
import { randomUUID } from 'node:crypto';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { and, eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { occurrence } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';

let me: string;
let today: string;
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get();

/** Post one of Today's form actions. */
async function post(name: string, fields: Record<string, string>) {
	const { actions } = await import('./+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return (actions[name] as (e: unknown) => unknown)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, cookies: { get: () => undefined } });
}

/** A tick-off habit due yesterday and tomorrow, not today. */
function everyOther(name: string) {
	const v = randomUUID();
	const start = addDays(today, -1);
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: start, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 2, start, variantId: v } }), today)!;
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('extra-undo', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('Undo on an extra day', () => {
	it('takes an empty one away', async () => {
		const id = everyOther('Sweep the porch');
		await post('open', { habit: id, date: today, done: '1' });
		await post('undo', { occurrence: rowOn(id, today)!.id, clear: '0' });
		expect(rowOn(id, today)).toBeUndefined();
	});

	it('keeps one with habits done inside it, as Today counts it', async () => {
		const id = everyOther('Evening wind-down');
		await post('open', { habit: id, date: today, done: '1' });
		const row = rowOn(id, today)!;
		// As a routine's day has it with one of the habits inside done.
		db.update(occurrence).set({ rollup: { done: 1, total: 2 } }).where(eq(occurrence.id, row.id)).run();
		await post('undo', { occurrence: row.id, clear: '0' });
		expect(rowOn(id, today)).toMatchObject({ id: row.id, status: 'due', extra: true, rollup: { done: 1, total: 2 } });
	});
});
