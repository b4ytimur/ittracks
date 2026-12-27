// The log on a phone: every set stands on the page with a circle of its own, a step or a few minutes is a row, and all
// that isn't logging waits in a sheet (a place's, or the ⋯'s). A wider screen keeps its places and open row.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { entry, occurrence } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { userToday } from '#lib/server/today.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { buildDay, occurrenceFor } from '#lib/server/core/day.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { load } from './+page.server';
import Page from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/log/x'), data: {} } }));

let me: string;
let today: string;
const id = () => crypto.randomUUID();
const [weight, reps, minutes] = [id(), id(), id()];
const slots = { squat: id(), walk: id(), bed: id(), alone: id() };
let squat: string;
let gym: string;
let alone: string;

function task(name: string, metrics: Record<string, unknown>[] = []) {
	return saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics, parts: [] }))!;
}
function habit(name: string, plan: Record<string, unknown>[]) {
	const v = id();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: plan }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
}
const dayOf = (habitId: string) => occurrenceFor(appActor(me), buildDay(appActor(me), habitId, today));
function draw(habitId: string, phone = true) {
	const day = dayOf(habitId).id;
	const data = (load as unknown as (e: unknown) => Record<string, unknown>)({ locals: { account: { id: me } }, params: { id: day }, url: new URL(`http://localhost/log/${day}`), cookies: { get: () => undefined } });
	return (render as (c: unknown, o: unknown) => { body: string })(Page, { props: { data, form: null }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
}
/** What stands on the page itself: its sheets are closed. */
function seen(b: string) {
	let deep = 0;
	return b
		.split(/(<dialog[^>]*>|<\/dialog>)/)
		.filter((x) => (x.startsWith('<dialog') ? (deep++, false) : x === '</dialog>' ? (deep--, false) : !deep))
		.join('');
}
const many = (b: string, re: RegExp) => (b.match(re) ?? []).length;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('phone-log', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	squat = task('Squat', [
		{ id: weight, name: 'Weight', type: 'number', unit: 'kg', repeats: true },
		{ id: reps, name: 'Reps', type: 'count', repeats: true, times: true }
	]);
	const walk = task('Walk', [{ id: minutes, name: 'Minutes', type: 'duration', unit: 'min', repeats: false }]);
	const bed = task('Make the bed');
	gym = habit('Gym', [
		{ id: slots.squat, taskId: squat, fillRule: null, sets: 3, targets: { [reps]: 5 } },
		{ id: slots.walk, taskId: walk, fillRule: null, sets: null, targets: { [minutes]: 20 } },
		{ id: slots.bed, taskId: bed, fillRule: null, sets: null, targets: {} }
	]);
	alone = habit('Evening walk', [{ id: slots.alone, taskId: walk, fillRule: null, sets: null, targets: { [minutes]: 20 } }]);
});

describe('The log on a phone', () => {
	it('has every set in sight, a circle each, and a row for what is one thing to answer', () => {
		const b = seen(draw(gym));
		expect(many(b, /aria-label="Done: set \d of Squat"/g)).toBe(3);
		expect(many(b, /<button[^>]*class="lg-cell/g)).toBe(6);
		expect(b).toContain('aria-label="Done: Walk"');
		expect(b).toContain('aria-label="Done: Make the bed"');
		expect(b).toMatch(/0 of 5 done/);
		expect(b).toMatch(/>\s*Finish with 0 of 5\s*</);
	});
	it('keeps the large numbers, a swap and the Task in the sheets', () => {
		const b = draw(gym);
		expect(seen(b)).not.toMatch(/<input[^>]*inputmode|Swap for today|lg-act/);
		expect(b).toContain('Swap for today');
		expect(b).toMatch(/class="lg-act primary"/);
	});
	it('puts one place with a few fields on the page itself', () => {
		const b = seen(draw(alone));
		expect(b).toContain('class="lg-once');
		expect(b).toMatch(/>\s*Finish\s*</);
		expect(b).not.toMatch(/log-circle/);
	});
	it('draws a finished log with what was done, each to take back', () => {
		const day = dayOf(gym);
		db.insert(entry).values([1, 2].map((n) => ({ id: id(), occurrenceId: day.id, taskId: squat, values: { [weight]: 80 + n, [reps]: 5 }, sortOrder: n, path: slots.squat }))).run();
		db.update(occurrence).set({ status: 'done' }).where(eq(occurrence.id, day.id)).run();
		const b = seen(draw(gym));
		expect(many(b, /aria-label="Done: set \d of Squat\. Undo"/g)).toBe(2);
		expect(b).toContain('81 kg');
		expect(b).toContain('Saves as you change it.');
		expect(b).not.toMatch(/>\s*Finish/);
	});
	it('stays as it was on a wider screen', () => {
		const b = draw(gym, false);
		expect(b).not.toMatch(/lg-table|lg-cell/);
		expect(b).toContain('Squat');
	});
});
