// Today's rows: a habit's › always opens something (its Number); a group's or routine's shows only when opening it
// changes the row. In my order the grips never offer to put a habit inside another, so their hint doesn't either.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { habitStats } from '#lib/engine/stats.ts';
import { fromTemplate, viewState } from '#lib/views.ts';
import { VIEWS_HINTS } from '#lib/hints/views.ts';
import Page from './+page.svelte';

const item = (id: string, name: string, more: Record<string, unknown> = {}) => ({
	habitId: id,
	name,
	occurrence: { id: `o-${id}`, status: 'due', variantName: null, slotCount: 0, level: null },
	streak: '',
	atRisk: false,
	earlyVariant: null,
	multiVariant: false,
	cue: { time: null, place: null, after: null, range: null },
	afterHabitId: null,
	upNext: false,
	levels: null,
	logButton: null,
	identities: [],
	reframe: null,
	bundle: null,
	reward: null,
	progression: null,
	inProgress: false,
	countsAlready: false,
	startedEarly: false,
	perWeek: null,
	canRepeat: false,
	areaId: null,
	pausedUntil: null,
	stats: habitStats([], '2026-11-27'),
	last: null,
	progress: null,
	moments: [],
	parentId: null,
	group: null,
	...more
});
const routine = (more: Record<string, unknown> = {}) =>
	item('r1', 'Morning', { group: { routine: true, target: null, minimum: null, done: 0, total: 2, kids: [], undoable: false }, ...more });
const html = (today: Record<string, unknown>, build: ReturnType<typeof item>[], more: Record<string, unknown> = {}) =>
	(render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(Page, {
		props: {
			data: {
				today: '2026-11-27',
				now: '2026-11-27',
				past: false,
				window: 'ok',
				pastDays: 30,
				build,
				later: [],
				tracking: [],
				resting: [],
				paused: [],
				breaking: [],
				week: [],
				headlines: {},
				canBackfill: false,
				unlogged: [],
				finished: null,
				prep: [],
				askDay: false,
				packs: [],
				habitCount: build.length,
				hints: [],
				flash: null,
				views: { ...fromTemplate('standard'), defaults: { today: viewState.parse(today) } },
				ranges: [],
				areas: [],
				dayNote: null,
				...more
			},
			form: null
		}
	}).body.replace(/<!--.*?-->/g, '');

describe("Today: a row's ›", () => {
	const read = item('h1', 'Read');
	it("a habit's always shows, even with every line", () => {
		expect(html({ rows: 'full' }, [read, routine()])).toContain('aria-label="More about Read"');
	});
	it("a routine's doesn't when opening it would change nothing: every line already, and no line to Hide or Show", () => {
		expect(html({ rows: 'full' }, [read, routine()])).not.toContain('More about Morning');
		expect(html({ rows: 'open' }, [read, routine()])).not.toContain('More about Morning');
	});
	it("a routine's shows when opening it lists a line with its Hide or Show", () => {
		expect(html({ rows: 'full' }, [read, routine({ reframe: 'I get to start fresh' })])).toContain('aria-label="More about Morning"');
	});
	it("a routine's shows when opening it says more: where it happens, under short rows", () => {
		const at = { cue: { time: null, place: 'Kitchen', after: null, range: null } };
		expect(html({ rows: 'short' }, [read, routine(at)])).toContain('aria-label="More about Morning"');
		expect(html({ rows: 'full' }, [read, routine(at)])).not.toContain('More about Morning');
	});
});

describe('Today in my order', () => {
	it("gives the grips a hint without a move inside the row above, which the list never makes", () => {
		const b = html({ sort: 'manual' }, [item('h1', 'Read'), item('h2', 'Walk')]);
		expect(b).toContain('aria-label="Move Read"');
		expect(b).toContain('Press to choose a move, drag, or use the up and down arrow keys.');
		expect(b).not.toContain('The right arrow');
	});
	it('the grips’ hint on Today names only moves its grips make', () => {
		for (const line of VIEWS_HINTS['views-order']) expect(line).not.toContain('Put inside');
	});
	it('grouped by Area in my order, the habits have grips too', () => {
		const area = { id: 'a1', name: 'Home', icon: '', color: '#123456' };
		const b = html({ sort: 'manual', group: 'area' }, [item('h1', 'Read', { areaId: 'a1' }), item('h2', 'Walk', { areaId: 'a1' })], { areas: [area] });
		expect(b).toContain('aria-label="Move Read"');
	});
});

describe("Today: a Breaking row's ›", () => {
	const brk = (more: Record<string, unknown> = {}) => ({
		habitId: 'b1',
		name: 'Snooze',
		startDate: '2026-11-01',
		days: 3,
		longest: 5,
		slippedToday: 0,
		ifThen: { when: 'hear the alarm', then: 'stand up', habit: null },
		triggers: [],
		places: [],
		top: [],
		resistedThisWeek: 0,
		identities: [],
		reframe: null,
		cost: null,
		limit: null,
		areaId: null,
		...more
	});
	it('shows under every line while the view hides its if-then plan, so the row can open and Show brings the plan back', () => {
		expect(html({ rows: 'full', hide: ['cue'] }, [], { breaking: [brk()], habitCount: 1 })).toContain('aria-label="More about Snooze"');
		expect(html({ rows: 'full' }, [], { breaking: [brk()], habitCount: 1 })).not.toContain('More about Snooze');
	});
	it('says when a limit allows any, and what of it was not kept', () => {
		const limit = { used: 1, max: 3, period: 'day', next: null, broken: null, closed: false, hours: { from: null, to: '22:00' } };
		const row = (more: Record<string, unknown>) => html({ rows: 'full' }, [], { breaking: [brk({ limit: { ...limit, ...more } })], habitCount: 1 });
		expect(row({})).toContain('1 of 3 today, until 22:00 · 3 days within limit');
		expect(row({})).not.toMatch(/Outside|Over the limit/);
		expect(row({ broken: 'hours' })).toContain('Outside its hours.');
		expect(row({ used: 0, max: 0, closed: true, hours: null })).toContain('none allowed today · 3 days within limit');
		expect(row({ used: 1, max: 0, closed: true, hours: null, broken: 'days' })).toContain('1 today · none allowed today');
		expect(row({ used: 2, period: 'week', closed: true, hours: null })).toContain('2 of 3 this week · none allowed today');
	});
});

describe('Today with nothing due', () => {
	const resting = (id: string, name: string, nextDue: string) => ({ ...item(id, name), nextDue });
	it('says nothing is due and what comes next, never that nothing matches a filter', () => {
		const b = html({}, [], { resting: [resting('h1', 'Read', '2026-11-30'), resting('h2', 'Walk', '2026-11-28')], habitCount: 2 });
		expect(b).toContain('Nothing is due today. Next: Walk, tomorrow, ');
		expect(b).not.toContain('matches');
		expect(b).not.toContain('Clear filters');
	});
	it('with only trackers: nothing is due, and nothing about filters', () => {
		const b = html({}, [], { tracking: [item('t1', 'Weight')], habitCount: 1 });
		expect(b).toContain('Nothing is due today.');
		expect(b).not.toContain('Clear filters');
	});
	it('a filter that lets nothing through says so, with Clear filters', () => {
		const b = html({ areas: ['gone'] }, [item('h1', 'Read')], { areas: [{ id: 'a1', name: 'Home', icon: '', color: '#123456' }] });
		expect(b).toContain('Nothing today shows for “everything in an Area”.');
		expect(b).toContain('Clear filters');
	});
	it('with only Breaking habits, an Area filter that hides them all says so, with Clear filters', () => {
		const area = { id: 'a1', name: 'Home', icon: '', color: '#123456' };
		const b = html({ areas: ['a1'] }, [], { breaking: [item('b1', 'Snooze')], habitCount: 1, areas: [area] });
		expect(b).toContain('Nothing today shows for');
		expect(b).toContain('Clear filters');
	});
});

describe('Today on a wide screen', () => {
	// The server can't see the screen: it draws what this browser said last time (#lib/wide.ts), so a wide screen's
	// first paint already has the days block beside the day, the heading over it and the date as words, and nothing
	// moves when the scripts arrive.
	const block = { today: '2026-11-27', first: '2026-01-05', counts: {}, habits: [], show: 'week', habit: null };
	const read = [item('h1', 'Read')];
	it('draws the side column when the browser was wide last time', () => {
		const b = html({ group: 'none' }, read, { block, wide: true });
		expect(b).toMatch(/<section class="days[ "]/);
		expect(b).toContain('Due today');
		expect(b).not.toContain('aria-controls="today-strip"');
	});
	it("draws a phone's page otherwise, where the date opens the days block", () => {
		for (const wide of [false, undefined]) {
			const b = html({ group: 'none' }, read, { block, wide });
			expect(b).not.toMatch(/<section class="days[ "]/);
			expect(b).not.toContain('Due today');
			expect(b).toContain('aria-controls="today-strip"');
		}
	});
});
