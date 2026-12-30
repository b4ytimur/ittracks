// A note on a past day that isn't finished, against a real (in-memory) database and the log page's own actions: ?/note
// keeps it and the day stays skipped or missed, and a Finish sent after it still goes through, since the page knows the
// version of the log each note it sent leaves (Log.svelte's noteSent), also once a draft comes back after the note was
// changed on Today (places.ts's notedDraft).
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import { db } from './db';
import { occurrence } from './db/schema';
import { createAccount } from './auth';
import { saveSettings } from './settings';
import { loadToday, userToday } from './today';
import { getHabitForm, saveHabit } from './repo/habits';
import { habitForm } from '#lib/forms.ts';
import { addDays } from '#lib/engine/dates.ts';
import { appActor } from './core/actor';
import { runAction } from './core/actions';
import { revOf } from '#lib/logrev.ts';
import { contentOf } from './stale';
import { notedDraft, withBase } from '#lib/log/places.ts';
import { actions } from '../../routes/(app)/log/[id]/+page.server';

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
const rowOn = (habitId: string, date: string) => db.select().from(occurrence).where(and(eq(occurrence.habitId, habitId), eq(occurrence.date, date))).get()!;

/** A tick-off habit due every day from `ago` days back. */
function daily(name: string, ago: number): string {
	const v = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-ago), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: d(-ago), variantId: v } }), today)!;
}

/** Post one of the log page's actions for the log `id`. */
async function post(name: 'note' | 'save', id: string, fields: Record<string, string>) {
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	const event = { request: new Request('http://x/', { method: 'POST', body }), locals: { account: { id: me } }, params: { id }, cookies: { get: () => undefined } };
	return (await (actions[name] as unknown as (e: unknown) => Promise<unknown>)(event)) as { noted?: boolean; saved?: boolean; status?: number; data?: { error?: string } };
}

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('past-note', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
});

describe('a note on a past day that is not finished', () => {
	it('keeps the note on a skipped day, which stays skipped', async () => {
		const read = daily('Read', 4);
		runAction(appActor(me), 'log_skip', { habit: read, date: d(-2) });
		const occ = rowOn(read, d(-2));
		expect(await post('note', occ.id, { occurrence: occ.id, text: 'Away for the day' })).toEqual({ noted: true });
		expect(rowOn(read, d(-2))).toMatchObject({ status: 'skipped', notes: 'Away for the day' });
	});

	it('keeps the note on a missed day, which stays missed; an empty note clears it', async () => {
		const walk = daily('Walk', 4);
		loadToday(me, today); // settles the days nobody logged
		const occ = rowOn(walk, d(-3));
		expect(occ.status).toBe('missed');
		await post('note', occ.id, { occurrence: occ.id, text: 'Rained all day' });
		expect(rowOn(walk, d(-3))).toMatchObject({ status: 'missed', notes: 'Rained all day' });
		await post('note', occ.id, { occurrence: occ.id, text: '' });
		expect(rowOn(walk, d(-3))).toMatchObject({ status: 'missed', notes: null });
	});

	it('can be written again right after it was cleared, on a miss that was there for it alone', async () => {
		const swim = daily('Swim', 4);
		saveHabit(me, swim, { ...getHabitForm(me, swim)!, unlogged: 'ignore' }, today);
		loadToday(me, today);
		runAction(appActor(me), 'write_log_note', { habit: swim, date: d(-3), text: 'Pool closed' });
		loadToday(me, today);
		const occ = rowOn(swim, d(-3));
		expect(occ).toMatchObject({ status: 'missed', notes: 'Pool closed' });
		expect(await post('note', occ.id, { occurrence: occ.id, text: '' })).toEqual({ noted: true });
		expect(rowOn(swim, d(-3))).toBeUndefined();
		// The page is still open on it.
		expect(await post('note', occ.id, { occurrence: occ.id, text: 'Pool closed all week' })).toEqual({ noted: true });
		loadToday(me, today);
		expect(rowOn(swim, d(-3))).toMatchObject({ id: occ.id, status: 'missed', notes: 'Pool closed all week' });
	});

	it('lets Finish through after a note, from the version the note left', async () => {
		const run = daily('Run', 4);
		runAction(appActor(me), 'log_skip', { habit: run, date: d(-1) });
		const occ = rowOn(run, d(-1));
		const loaded = contentOf(occ);
		const base = { entries: loaded.entries, level: loaded.level };
		await post('note', occ.id, { occurrence: occ.id, text: 'Done late in the evening' });
		const finish = (bases: string[]) =>
			post('save', occ.id, { payload: JSON.stringify({ finish: true, stay: true, notes: 'Done late in the evening', level: 'minimum', entries: [], bases }) });
		// Only what the page loaded: the note made it another version, so it would be taken for another device's change.
		expect((await finish([revOf(loaded)])).status).toBe(409);
		// With the version the note left, as the page adds it when the note is sent: it finishes.
		expect(await finish([revOf(loaded), revOf({ ...base, notes: 'Done late in the evening' })])).toMatchObject({ saved: true, status: 'done' });
		expect(rowOn(run, d(-1))).toMatchObject({ status: 'done', notes: 'Done late in the evening' });
	});

	it('brings a draft back with the note changed on Today since, and Finish still goes through with that note', async () => {
		const stretch = daily('Stretch', 4);
		runAction(appActor(me), 'log_skip', { habit: stretch, date: d(-2) });
		const occ = rowOn(stretch, d(-2));
		// The log screen: a note is sent, and its version goes into the draft's bases (noteSent).
		const first = contentOf(occ);
		const draft = { notes: 'Short one', bases: withBase([revOf(first)], revOf({ ...first, notes: 'Short one' })) };
		await post('note', occ.id, { occurrence: occ.id, text: 'Short one' });
		// Today's row changes the note, then the log is opened again.
		await post('note', occ.id, { occurrence: occ.id, text: 'Short one, then a long one' });
		const now = rowOn(stretch, d(-2));
		const loaded = contentOf(now);
		const finish = (notes: string, bases: string[]) => post('save', occ.id, { payload: JSON.stringify({ finish: true, stay: true, notes, level: 'target', entries: [], bases }) });
		// The draft's versions alone are taken for another device's change.
		expect((await finish(draft.notes, draft.bases)).status).toBe(409);
		const back = notedDraft(draft, { rev: revOf(loaded), notes: now.notes ?? '' }, (text) => revOf({ ...loaded, notes: text }));
		expect(back.notes).toBe('Short one, then a long one');
		expect(await finish(back.notes, back.bases)).toMatchObject({ saved: true, status: 'done' });
		expect(rowOn(stretch, d(-2))).toMatchObject({ status: 'done', notes: 'Short one, then a long one' });
	});

	it('is refused for a day further back than Settings allow, and keeps what was there', async () => {
		const swim = daily('Swim', 6);
		runAction(appActor(me), 'log_skip', { habit: swim, date: d(-5) });
		const occ = rowOn(swim, d(-5));
		saveSettings(me, { pastDays: 2 });
		try {
			const r = await post('note', occ.id, { occurrence: occ.id, text: 'Too late' });
			expect(r.status).toBe(400);
			expect(r.data?.error).toMatch(/too far back/);
			expect(rowOn(swim, d(-5)).notes).toBeNull();
		} finally {
			saveSettings(me, { pastDays: null });
		}
	});
});
