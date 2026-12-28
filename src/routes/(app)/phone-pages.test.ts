// Habits, the Library, History and Stats on a phone: what a page is for stands on it, and the rest waits in the ⋯'s
// sheet, in a state of its own (Select, Arrange) or in a folded line. A wider screen draws all of it in place.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { occurrence } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { changeViews } from '#lib/server/views.ts';
import { addArea } from '#lib/server/repo/areas.ts';
import { userToday } from '#lib/server/today.ts';
import { addDays } from '#lib/engine/dates.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { makeCard } from '#lib/stats/model.ts';
import { viewState } from '#lib/views.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { load as habitsLoad } from './habits/+page.server';
import { load as libraryLoad } from './library/+page.server';
import { load as historyLoad } from './history/+page.server';
import Habits from './habits/+page.svelte';
import Library from './library/+page.svelte';
import History from './history/+page.svelte';
import Stats from './stats/+page.svelte';
import HabitStats from './habits/[id]/stats/+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/library'), data: {} } }));

let me: string;
let today: string;
const run = (load: unknown, path: string) =>
	(load as (e: unknown) => Record<string, unknown>)({ locals: { account: { id: me } }, url: new URL(`http://localhost${path}`), cookies: { get: () => undefined } });
const draw = (page: unknown, data: unknown, phone = true) =>
	(render as (c: unknown, o: unknown) => { body: string })(page, { props: { data, form: null }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
/** The page's own markup, then each sheet's own: a sheet can hold others (a word of the sentence opens one). */
const layers = (b: string) => {
	const out = [''];
	const at = [0];
	for (const part of b.split(/(<dialog[^>]*>|<\/dialog>)/)) {
		if (part.startsWith('<dialog')) at.push(out.push(part) - 1);
		else if (part === '</dialog>') at.pop();
		else out[at.at(-1)!] += part;
	}
	return out;
};
/** What stands on the page itself: its sheets are closed. */
const seen = (b: string) => layers(b)[0];
const words = (b: string) => b.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
const sheet = (b: string, title: string) => layers(b).slice(1).find((s) => s.includes(`>${title}</h2>`)) ?? '';
const choices = (s: string) => [...s.matchAll(/<span class="menu-label">([^<]*)/g)].map((m) => m[1]);
const folds = (b: string) => [...b.matchAll(/<button type="button" class="fold-line" aria-expanded="(true|false)"[\s\S]*?<span class="fold-name">([^<]*)/g)].map((m) => [m[2], m[1] === 'true']);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('phone-pages', 'correct horse battery');
	today = userToday(me, undefined);
	const area = addArea(me, 'Mind')!.id;
	for (const page of ['habits', 'library'] as const) changeViews(me, { op: 'update', page, view: 'default', state: viewState.parse({ group: 'area', sort: page === 'habits' ? 'manual' : 'name' }) });
	const v = crypto.randomUUID();
	const id = saveHabit(me, null, habitForm.parse({ name: 'Read', direction: 'build', areaId: area, startDate: addDays(today, -3), variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: addDays(today, -3), variantId: v } }), today)!;
	for (const [ago, status] of [[1, 'done'], [2, 'done'], [3, 'missed']] as const) db.insert(occurrence).values({ id: crypto.randomUUID(), habitId: id, variantId: v, date: addDays(today, -ago), status }).run();
	saveTask(me, null, taskForm.parse({ name: 'Lunges', areaId: area, restTimerEnabled: false, restTimerSeconds: 90, tags: [{ name: 'legs', level: 3 }, { name: 'glutes', level: 2 }], metrics: [], parts: [] }));
});

describe('Habits on a phone', () => {
	it('is a name and a line a row, in one card an Area, with nothing to press beside them', () => {
		const b = seen(draw(Habits, run(habitsLoad, '/habits')));
		expect(b).toMatch(/<div class="card day-list">\s*<ul [^>]*elist/);
		expect(b).toContain('>Read</a>');
		expect(b).not.toMatch(/aria-label="Move |More on Read|New Area|view-sentence|side-fold/);
	});
	it('has what it shows, Select, Arrange and the rest in the ⋯', () => {
		const s = sheet(draw(Habits, run(habitsLoad, '/habits')), 'Habits');
		expect(s).toContain('view-sentence');
		expect(choices(s)).toEqual(['Select', 'Arrange', 'Areas', 'Identities', 'Gallery', 'Add a template file']);
	});
	it('keeps its grips, ⋯ and sentence in place on a wider screen', () => {
		const b = draw(Habits, run(habitsLoad, '/habits'), false);
		expect(b).toMatch(/aria-label="Move Read"/);
		expect(b).toContain('More on Read');
		expect(b).toContain('New Area');
		expect(b).not.toMatch(/day-list|class="sheet"/);
	});
});

describe('the Library on a phone', () => {
	it('says a Task’s tags with their levels, how many Tasks there are, and keeps the search box', () => {
		const b = seen(draw(Library, run(libraryLoad, '/library')));
		expect(words(b)).toMatch(/Lunges .*Legs: \w+, glutes: \w+/);
		expect(words(b)).toContain('Library 1 Task');
		expect(b).toContain('type="search"');
		expect(b).not.toMatch(/More on Lunges|aria-label="Move |view-sentence|side-fold/);
	});
});

describe('History on a phone', () => {
	it('is the days block and the day it is on; the 12 months and the earlier days are folded lines', () => {
		const b = seen(draw(History, run(historyLoad, '/history')));
		expect(b.match(/class="hi-day"/g)).toHaveLength(1);
		expect(words(b)).toContain('Nothing logged yet. Log it on Today .');
		expect(b).toMatch(/class="day-cell chosen"[^>]*aria-current="page"/);
		expect(folds(b)).toEqual([['Last 12 months', false], ['Earlier days', false]]);
		expect(b).not.toMatch(/type="search"|view-sentence|year-grid|Show older/);
	});
	it('goes from a day of the block to that day under it, also one with nothing on it', () => {
		const b = draw(History, run(historyLoad, '/history'));
		const hrefs = [...b.matchAll(/<a class="day-cell[^"]*" href="([^"]*)"/g)].map((m) => m[1]);
		expect(hrefs.length).toBeGreaterThan(0);
		// The days of this week still to come are on Look ahead.
		for (const h of hrefs) {
			const day = h.slice(-10);
			expect(h).toBe(day > today ? `/ahead?day=${day}` : `#d-${day}`);
		}
	});
	it('opens the lines the phone left open, each earlier day a line with its count', () => {
		const data = run(historyLoad, '/history') as { views: { history: Record<string, unknown> } };
		data.views = { ...data.views, history: { ...data.views.history, phone: { year: true, earlier: true } } };
		const b = seen(draw(History, data));
		const lines = folds(b);
		expect(lines.map(([, open]) => open)).toEqual([true, true, false, false, false]);
		expect(b).toContain('year-grid');
		expect(words(b)).toMatch(/1 of 1 .* 1 of 1 .* 0 of 1/);
		expect(b).toContain('Show older');
	});
	it('has Search, Notes only and Select days in the ⋯', () => {
		const s = sheet(draw(History, run(historyLoad, '/history')), 'History');
		expect(s).toContain('view-sentence');
		expect(choices(s)).toEqual(['Select days', 'Search', 'Notes only', 'Show what a log holds', 'A page to print', 'Export the journal']);
	});
	it('a search is about many days, so it lists them, with the box', () => {
		const b = seen(draw(History, run(historyLoad, '/history?q=read')));
		expect(b).toContain('type="search"');
		expect(b.match(/class="hi-day" id="d-/g)!.length).toBeGreaterThan(1);
		expect(b).not.toContain('fold-lines');
	});
	it('is every day under the sentence on a wider screen', () => {
		const b = draw(History, run(historyLoad, '/history'), false);
		expect(b.match(/class="hi-day" id="d-/g)).toHaveLength(3);
		expect(b).toMatch(/type="search"[\s\S]*view-sentence[\s\S]*year-grid/);
		expect(b).not.toMatch(/day-list|fold-lines|class="sheet"/);
	});
});

describe('Stats on a phone', () => {
	const catalog = { habits: [{ id: 'h1', name: 'Read', direction: 'build', archived: false, areaId: null, hasCost: false, logged: 3 }], tasks: [], metrics: [], tags: [], groupings: [], areas: [], identities: [] };
	const result = { chart: 'tile', range: { from: '2026-11-06', to: '2026-12-05' }, unit: 'times', kind: 'count', empty: false, notes: [], total: 14, previousTotal: 10, buckets: [], series: [{ key: 'a', label: 'Done', values: [1, 3, 2, 4] }], previous: null, rolling: null, goal: null };
	const cards = [makeCard({ id: 'c1', title: 'Done', range: '90d' }), makeCard({ id: 'c2', title: 'Consistency' })];
	const items = cards.map((card, i) => ({ card, result: i ? { ...result, unit: '%', kind: 'percent', total: 89 } : result, warnings: [], rangeKey: i ? '30d' : '90d' }));
	const board = { id: 'b1', name: 'Overview', range: '30d', filter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' }, template: 'overview', cards };
	const data = (filter = {}) => ({
		today: '2026-12-05', boards: [{ id: 'b1', name: 'Overview', cards: 2, template: 'overview' }, { id: 'b2', name: 'Gym', cards: 0, template: null }], board: { ...board, filter: { ...board.filter, ...filter } },
		items, catalog, measures: [], hidden: [], open: 'last', suggested: [], gallery: [], templates: { first: [], more: [] }, logged: 4
	});

	it('is a range, a board and the cards: a name, a number with its unit small, and its line', () => {
		const b = seen(draw(Stats, data()));
		expect(b).toMatch(/aria-label="Range: Last 30 days"/);
		expect(b).toMatch(/aria-label="Board: Overview"/);
		expect(b).not.toMatch(/subtabs-row|<details|More for |aria-label="Move |class="sentence/);
		expect(words(b.slice(b.indexOf('<ul')))).toMatch(/^Done Last 90 days 14 times Consistency 89%$/);
		expect(b).toMatch(/<button type="button" class="opens[^"]*" aria-haspopup="dialog">Done<\/button>/);
	});
	it('says a card’s change, its words and its choices in the card’s sheet, without its kinds and sizes', () => {
		const s = sheet(draw(Stats, data()), 'Done');
		expect(words(s)).toMatch(/14 times · \+4 times vs/);
		expect(s).toContain('class="sentence');
		expect(choices(s)).toEqual(['Show the logs', 'Download CSV', 'Rename', 'All settings…', 'Add a card after this', 'Duplicate', 'Remove']);
	});
	it('picks a board, and changes this one, behind the board’s name', () => {
		const s = sheet(draw(Stats, data()), 'Boards');
		expect(choices(s)).toEqual(['Overview', 'Gym', 'New board…', 'Copy this board', 'Rename this board', 'Move…', 'Delete board', 'Stats opens with the last board', 'Stats opens with this board']);
	});
	it('has Arrange and Filter in the ⋯, and says when a filter is on', () => {
		const b = draw(Stats, data({ direction: 'break' }));
		expect(choices(sheet(b, 'Stats')).slice(0, 2)).toEqual(['Arrange', 'Filter']);
		expect(words(seen(b))).toContain('Filter is on (1)');
		expect(sheet(b, 'Filter')).toContain('Clear filters');
	});
	it('a habit’s Stats tab draws its cards the same way', () => {
		const tab = { habit: { id: 'h1', name: 'Read', direction: 'build' }, customized: true, items, headline: null, catalog, measures: [], hidden: [], suggested: [], gallery: [] };
		expect(seen(draw(HabitStats, tab))).not.toMatch(/More for |aria-label="Move |class="sentence/);
		expect(choices(sheet(draw(HabitStats, tab), 'Stats'))[0]).toBe('Arrange');
		expect(draw(HabitStats, tab, false)).toMatch(/More for Done[\s\S]*class="sentence|class="sentence[\s\S]*More for Done/);
	});
});
