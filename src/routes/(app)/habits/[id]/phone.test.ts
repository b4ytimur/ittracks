// A habit's page on a phone: how it goes stands first, then the habit as folded parts of one card, and every line opens in
// a sheet. The chain and the stats are pages of their own under it. A wider screen keeps its tabs and open lines.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { createRawSnippet } from 'svelte';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit, occurrence } from '#lib/server/db/schema.ts';
import { slipHabit } from '#lib/server/slip-habit.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { userToday } from '#lib/server/today.ts';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import SaidSheet from '#lib/detail/SaidSheet.svelte';
import { load } from './+page.server';
import Page from './+page.svelte';
import { load as loadChain } from './chain/+page.server';
import Chain from './chain/+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/habits/x'), data: {} } }));

let me: string;
let today: string;
let start: string;
let read: string;
let gym: string;
let smoke: string;
const id = () => crypto.randomUUID();
const pages = id();

const draw = (Part: unknown, props: Record<string, unknown>, phone = true) =>
	(render as (c: unknown, o: unknown) => { body: string })(Part, { props, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
const event = (habit: string) => ({ locals: { account: { id: me } }, params: { id: habit }, url: new URL(`http://localhost/habits/${habit}`), cookies: { get: () => undefined } });
const loaded = (habit: string) => (load as unknown as (e: unknown) => Record<string, unknown>)(event(habit));
const pageOf = (habit: string, phone = true) => draw(Page, { data: loaded(habit), form: null }, phone);
const chainOf = (habit: string, phone = true) => draw(Chain, { data: (loadChain as unknown as (e: unknown) => Record<string, unknown>)(event(habit)) }, phone);
/** Its folded lines, each with what stands under it. */
const parts = (b: string) => [...b.matchAll(/<span class="fold-name">([^<]*)(?:<span class="fold-says[^>]*>([^<]*)<\/span>)?/g)].map((m) => [m[1], m[2] ?? '']);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('phone-habit', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	start = addDays(today, -9);
	const task = (name: string, metrics: Record<string, unknown>[] = []) => saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics, parts: [] }))!;
	const book = task('Read a book', [{ id: pages, name: 'Pages', type: 'count', unit: 'pages', repeats: false }]);
	const [a, b, v] = [id(), id(), id()];
	const slot = (taskId: string, targets = {}) => ({ id: id(), taskId, fillRule: null, sets: null, targets });
	read = saveHabit(me, null, habitForm.parse({ name: 'Read', direction: 'build', startDate: start, reframe: 'I get to read', variants: [{ id: v, name: 'Main', slots: [slot(book, { [pages]: 10 })] }], schedule: { kind: 'interval', every: 1, start, variantId: v } }), today)!;
	gym = saveHabit(me, null, habitForm.parse({ name: 'Gym', direction: 'build', startDate: today, variants: [{ id: a, name: 'Push', slots: [slot(task('Bench press'))] }, { id: b, name: 'Pull', slots: [slot(task('Row'))] }], schedule: { kind: 'weekly', days: { 0: a, 1: b, 2: a, 3: b, 4: a } } }), today)!;
	smoke = saveHabit(me, null, habitForm.parse({ name: 'No smoking', direction: 'break', startDate: addDays(today, -4), variants: [], schedule: null }), today)!;
	for (let d = start; d < today; d = addDays(d, 1)) db.insert(occurrence).values({ id: id(), habitId: read, date: d, variantId: v, status: 'done', level: 'target' }).run();
});

describe("A habit's page on a phone", () => {
	it('opens with how it goes, and leads to the whole chain and the stats', () => {
		const b = pageOf(read);
		expect(b).toMatch(/goes-figure">9<\/span> <span class="meta">days in a row</);
		expect(b).toMatch(/goes-figure">100%<\/span> <span class="meta">kept in \d+ days</);
		expect(b.match(/<i data-day="done"/g)).toHaveLength(9);
		expect(b).toContain(`href="/habits/${read}/chain"`);
		expect(b).toContain(`href="/habits/${read}/stats"`);
		expect(b).not.toContain('su-tabs');
		expect(b.indexOf('goes-figure')).toBeLessThan(b.indexOf('fold-line'));
	});
	it('folds the habit into parts, each saying what it holds', () => {
		expect(parts(pageOf(read))).toEqual([
			['When', 'Every day'],
			['What you do', 'Read a book · 10 pages'],
			['What keeps you at it', 'Reframe'],
			['About', expect.stringMatching(/^Since /)]
		]);
		expect(parts(pageOf(gym)).slice(0, 2)).toEqual([['When', 'Monday to Friday'], ['Variants', 'Push and Pull']]);
	});
	it('counts from the last slip on a habit to break', () => {
		const b = pageOf(smoke);
		expect(b).toMatch(/goes-figure">4<\/span> <span class="meta">days without a slip</);
		expect(parts(b)[0]).toEqual(['Quit or cut down', 'Quit: no limit']);
	});
	it('logs a slip from the ⋯ of a habit to break, first in it, and of no other', () => {
		const b = pageOf(smoke);
		expect(b).toMatch(/Log a slip…[\s\S]*>Arrange<[\s\S]*>Rename</);
		expect(b).toMatch(/<h2 class="sheet-title"[^>]*>Log a slip<\/h2>/);
		expect(pageOf(read)).not.toContain('Log a slip');
		// Archived, or not started: no slip can be logged for it.
		const of = db.select().from(habit).where(eq(habit.id, smoke)).get()!;
		expect(slipHabit(of, today)).toMatchObject({ habitId: smoke, limited: false, startDate: addDays(today, -4) });
		expect(slipHabit({ ...of, archived: true }, today)).toBeNull();
		expect(slipHabit(of, addDays(today, -5))).toBeNull();
	});
	it('keeps the tabs and the open lines on a wider screen', () => {
		const b = pageOf(read, false);
		expect(b).toContain('su-tabs');
		expect(b).toContain('id="line-days"');
		expect(b).not.toMatch(/class="[^"]*(goes|fold-line)/);
	});
	it('leaves the step from nothing as it is: a new habit has no days to show', () => {
		const b = draw(Page, { data: loaded('new'), form: null });
		expect(b).not.toMatch(/class="[^"]*(goes|fold-line)/);
	});
});

describe('A line in a sheet', () => {
	const children = createRawSnippet(() => ({ render: () => '<input id="in-it">' }));
	const line = (more: Record<string, unknown>) => draw(SaidSheet, { id: 'started', label: 'Started', words: 'Dec 2, 2026', children, ...more });
	it('is a row with its words, and draws its controls once it is open', () => {
		const b = line({});
		expect(b).toMatch(/<button type="button" class="su-open" aria-haspopup="dialog">/);
		expect(b).toContain('Dec 2, 2026');
		expect(b).not.toMatch(/in-it|not saved/);
		expect(line({ open: true })).toMatch(/in-it[\s\S]*class="sheet-act">Done</);
	});
	it('waits for its Save where a change is held, and the row says so', () => {
		const b = line({ open: true, held: true, was: 'Dec 5, 2026' });
		expect(b).toContain('not saved');
		expect(b).toContain('Was Dec 5, 2026');
		expect(b).toMatch(/>\s*Save started\s*</);
		expect(b).not.toContain('sheet-act');
	});
	it('can be the sheet alone, opened from a ⋯', () => {
		expect(line({ row: false, title: 'Rename' })).not.toContain('su-open');
	});
});

describe('The whole chain on a phone', () => {
	it('is a week a line, from the week it began', () => {
		const b = chainOf(read);
		const weeks = Number(b.match(/The last (\d+) weeks, a line a week/)?.[1]);
		expect([2, 3]).toContain(weeks);
		expect(b.match(/class="cell/g)).toHaveLength(weeks * 7);
		expect(b).toMatch(/<h1[^>]*>Whole chain<\/h1>/);
		expect(b).toContain(`href="/habits/${read}"`);
		expect(chainOf(gym)).toContain('This week, a line a week');
	});
	it('keeps its twelve weeks, a column each, on a wider screen', () => {
		const b = chainOf(read, false);
		expect(b).toContain('The last 12 weeks, a column a week');
		expect(b.match(/class="cell/g)).toHaveLength(84);
	});
});
