// Today's lines that answer for themselves: the raise suggestion's Raise and Not yet act in place (no form posting
// away), a habit's own number wins over the one picked on its Stats tab, the line under the title never counts
// nothing, and a Breaking row's cost line can come back when the view hides it.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { habitStats } from '#lib/engine/stats.ts';
import { fromTemplate, viewState } from '#lib/views.ts';
import { EMPTY_TODAY_LINES } from '#lib/hints/start.ts';
import { numberMenu } from '#lib/view-words.ts';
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
const brk = (more: Record<string, unknown> = {}) => ({
	habitId: 'b1',
	name: 'Snooze',
	startDate: '2026-11-01',
	days: 3,
	longest: 5,
	slippedToday: 0,
	ifThen: null,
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
const html = (state: Record<string, unknown>, more: Record<string, unknown> = {}, today: Record<string, unknown> = {}) => {
	const views = fromTemplate('standard');
	return (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(Page, {
		props: {
			data: {
				today: '2026-11-27',
				now: '2026-11-27',
				past: false,
				window: 'ok',
				pastDays: 30,
				build: [],
				later: [],
				tracking: [],
				resting: [],
				paused: [],
				breaking: [],
				headlines: {},
				canBackfill: false,
				unlogged: [],
				finished: null,
				prep: [],
				askDay: false,
				packs: [],
				habitCount: 1,
				hints: ['*'],
				flash: null,
				views: { ...views, today: { ...views.today, ...today }, defaults: { today: viewState.parse(state) } },
				ranges: [],
				areas: [],
				dayNote: null,
				...more
			},
			form: null
		}
	}).body.replace(/<!--.*?-->/g, '');
};

describe("Today's raise suggestion", () => {
	const progression = { hits: 6, by: 5, unit: 'percent', changes: [{ slots: ['s1'], name: 'Read', what: 'Pages 10→11' }] };
	it('answers in place with Raise and Not yet, each naming the habit', () => {
		const b = html({ rows: 'full' }, { build: [item('h1', 'Read', { progression })] });
		expect(b).toContain("You've hit your targets 6 times in a row. Raise them by 5%? Read: Pages 10→11");
		expect(b).toMatch(/<button type="button" class="quiet" aria-label="Raise the targets of Read"[^>]*>Raise<\/button>/);
		expect(b).toMatch(/<button type="button" class="quiet" aria-label="Not yet for Read"[^>]*>Not yet<\/button>/);
		expect(b).not.toContain('action="?/raise"');
		expect(b).not.toContain('Targets raised. Keep going.');
	});
	it('says Raise? on a row that says less, and nothing while the view hides suggestions to raise', () => {
		expect(html({ rows: 'short' }, { build: [item('h1', 'Read', { progression })] })).toContain('<span class="tag">Raise?</span>');
		const hidden = html({ rows: 'full', hide: ['progression'] }, { build: [item('h1', 'Read', { progression })] });
		expect(hidden).not.toContain('Raise?');
		expect(hidden).not.toContain('Raise the targets of Read');
	});
});

describe("Today's number on a row", () => {
	const picked = { headlines: { h1: 'Pages this week: 42' } };
	it('shows the number picked on the Stats tab until the row picks its own', () => {
		expect(html({ rows: 'short' }, { build: [item('h1', 'Read')], ...picked })).toContain('Pages this week: 42');
		expect(html({ rows: 'short' }, { build: [item('h1', 'Read')], ...picked }, { headlineFor: { h1: 'none' } })).not.toContain('Pages this week');
	});
	it('shows the number the row picked instead of the Stats one', () => {
		const total = html({ rows: 'short' }, { build: [item('h1', 'Read')], ...picked }, { headlineFor: { h1: 'total' } });
		expect(total).not.toContain('Pages this week');
		expect(total).toContain('0 done in total');
	});
	it('shows the Stats number also where the view’s number is Nothing, as its menu says', () => {
		expect(html({ rows: 'short', num: 'none' }, { build: [item('h1', 'Read')], ...picked })).toContain('Pages this week: 42');
		expect(html({ rows: 'short', num: 'none' }, { build: [item('h1', 'Read')] })).not.toContain('done in total');
		expect(numberMenu('h1', undefined, 'none', picked.headlines.h1, () => {}).shown).toBe('its Stats number');
	});
	it('names the Stats number first in the row’s Number menu, with what it comes to and the way to its Stats tab', () => {
		const said: string[] = [];
		const n = numberMenu('h1', undefined, 'streak', picked.headlines.h1, (v) => said.push(v));
		expect(n.shown).toBe('its Stats number');
		const [stats, tab, rule] = n.items;
		expect(stats).toMatchObject({ label: 'Its Stats number: Pages this week', value: '42', checked: true });
		expect(tab).toEqual({ label: 'Pick another on its Stats tab', href: '/habits/h1/stats' });
		expect(rule).toBe('-');
		expect(n.items.some((w) => w !== '-' && w.label === "This view's")).toBe(false);
		// A number of the row's own: the word says it, and its item is the one checked.
		const own = numberMenu('h1', 'total', 'streak', picked.headlines.h1, (v) => said.push(v));
		expect(own.shown).toBe('times done');
		expect(own.items.filter((w) => w !== '-' && w.checked).map((w) => w !== '-' && w.label)).toEqual(['Times done']);
		const back = own.items[0];
		if (back !== '-') back.onselect?.();
		expect(said).toEqual(['']);
	});
	it("offers the view's number when nothing is picked on the Stats tab", () => {
		const n = numberMenu('h1', undefined, 'week', undefined, () => {});
		expect(n.shown).toBe('done this week');
		expect(n.items[0]).toMatchObject({ label: "This view's", value: 'Done this week', checked: true });
		expect(n.items.some((w) => w !== '-' && w.href)).toBe(false);
	});
});

describe('The line under Today’s title', () => {
	it('points to the box while there are no habits, and never counts nothing', () => {
		const empty = html({}, { habitCount: 0 });
		expect(empty).not.toContain('0 of 0 done');
		expect(empty).toContain('today-empty');
		expect(EMPTY_TODAY_LINES.some((l) => empty.includes(l))).toBe(true);
		// Each is one plain sentence that starts with what to do.
		for (const l of EMPTY_TODAY_LINES) expect(l, l).toMatch(/^(Say|Write|Start|Add|Pick|Open) [^.;]*\.$/);
		const resting = html({}, { resting: [{ ...item('h1', 'Read'), nextDue: '2026-11-30' }] });
		expect(resting).not.toContain('of 0 done');
		expect(resting).not.toContain('today-empty');
		expect(html({}, { build: [item('h1', 'Read')] })).toContain('0 of 1 done');
	});
});

describe("A Breaking row's cost line", () => {
	const cost = { month: 12, unit: '€', saved: 30 };
	it('shows at full rows, and while the view hides jars and savings the row opens to bring it back', () => {
		const b = html({ rows: 'full' }, { breaking: [brk({ cost })] });
		expect(b).toContain('Slips this month cost €12 · saved €30 so far');
		expect(b).not.toContain('More about Snooze');
		const hid = html({ rows: 'full', hide: ['reward'] }, { breaking: [brk({ cost })] });
		expect(hid).not.toContain('Slips this month cost');
		expect(hid).toContain('aria-label="More about Snooze"');
	});
	it('stays out with the Cost feature off', () => {
		const views = fromTemplate('standard');
		const b = html({ rows: 'full' }, { breaking: [brk({ cost })], views: { ...views, hidden: ['cost'], defaults: { today: viewState.parse({ rows: 'full' }) } } });
		expect(b).not.toContain('Slips this month cost');
	});
});
