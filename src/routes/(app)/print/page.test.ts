// The page to print against a real (in-memory) database: what is in the address is on it, and nothing private is.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { runAction } from '#lib/server/core/actions.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { settleAll, userToday } from '#lib/server/today.ts';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { load } from './+page.server';
import Page from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/print'), data: {} } }));

let me: string;
let today: string;
const d = (n: number) => addDays(today, n);
type Data = Awaited<ReturnType<typeof load>> & { from: string; to: string; dated: boolean; picked: string[]; parts: { name: string; columns: string[]; days: { date: string; cells: string[]; result: string; note: string }[]; lists: { name: string; items: { date: string; more: string }[] }[] }[]; habits: { id: string; name: string; depth: number }[] };
const at = (query: string, locked?: Set<string>) =>
	(load as unknown as (e: unknown) => Data)({ locals: { account: { id: me }, privacy: locked && { locked, ids: locked, hidden: locked.size, quiet: true } }, url: new URL(`http://localhost/print${query}`), cookies: { get: () => undefined } });
const draw = (data: Data) => (render as unknown as (c: unknown, o: unknown) => { body: string })(Page, { props: { data } }).body.replace(/<!--.*?-->/g, '');

const task = (name: string, metrics: Record<string, unknown>[] = []) => saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics, parts: [] }))!;
function add(name: string, taskIds: string[], more: Record<string, unknown> = {}) {
	const v = randomUUID();
	return saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: d(-5), variants: [{ id: v, name: 'Main', slots: taskIds.map((taskId) => ({ id: randomUUID(), taskId, fillRule: null, sets: null, targets: {} })) }], schedule: { kind: 'interval', every: 1, start: d(-5), variantId: v }, ...more }), today)!;
}

let pressure: string;
let pills: string;
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('print', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	const [high, low] = [randomUUID(), randomUUID()];
	pressure = add('Pressure', [task('Cuff', [{ id: high, name: 'High', type: 'number', unit: 'mmHg', repeats: false }, { id: low, name: 'Low', type: 'number', unit: 'mmHg', repeats: false }])]);
	pills = add('Tablets', [task('White'), task('Blue')], { minimumCounts: false });
	settleAll(me, today);
	const app = appActor(me);
	runAction(app, 'log_task', { habit: pressure, date: d(-3), task: 'Cuff', values: { High: 128, Low: 82 }, finish: 'yes' });
	runAction(app, 'write_log_note', { habit: pressure, date: d(-3), text: 'After a walk' });
	runAction(app, 'log_done', { habit: pills, date: d(-2) });
	runAction(app, 'log_task', { habit: pills, date: d(-1), task: 'White', finish: 'yes' });
});

describe('the page to print', () => {
	it('is empty until a habit is picked, for the last 30 days', () => {
		const data = at('');
		expect([data.from, data.to, data.dated, data.parts]).toEqual([d(-29), today, false, []]);
		expect(draw(data)).toContain('Pick a habit');
	});

	it('has each day’s values, the days missed, what was left out of one, and the notes', () => {
		const [p, t] = at(`?habit=${pills}&habit=${pressure}&from=${d(-3)}&to=${d(-1)}`).parts;
		expect([p.name, p.columns]).toEqual(['Pressure', ['High (mmHg)', 'Low (mmHg)']]);
		expect(p.days.map((x) => [x.date, x.result, x.cells, x.note])).toEqual([[d(-3), '', ['128', '82'], 'After a walk'], [d(-2), 'Missed', [], ''], [d(-1), 'Missed', [], '']]);
		expect([t.name, t.columns]).toEqual(['Tablets', ['White', 'Blue']]);
		expect(t.days.map((x) => [x.date, x.result, x.cells])).toEqual([[d(-3), 'Missed', []], [d(-2), '', ['✓', '✓']], [d(-1), 'Missed, 1 of 2 steps', ['✓', 'no']]]);
	});

	it('leaves notes out when they are off, and puts dates the right way round, none after today', () => {
		const data = at(`?habit=${pressure}&from=2999-01-01&to=${d(-3)}&notes=off`);
		expect([data.from, data.to]).toEqual([d(-3), today]);
		expect(draw(data)).not.toContain('After a walk');
		expect(draw(at(`?habit=${pressure}`))).toContain('After a walk');
	});

	it('knows nothing of a hidden private habit, also when the address names it', () => {
		const data = at(`?habit=${pressure}&habit=${pills}`, new Set([pressure]));
		expect([data.picked, data.parts.map((x) => x.name), data.habits.map((h) => h.name)]).toEqual([[pills], ['Tablets'], ['Tablets']]);
	});
});
