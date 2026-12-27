// Today on a phone: every habit on one list, each row a name, one line and a circle; the rest folded into lines.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { habitStats } from '#lib/engine/stats.ts';
import { fromTemplate, viewState } from '#lib/views.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import Page from './+page.svelte';

const item = (id: string, name: string, more: Record<string, unknown> = {}) => ({
	habitId: id,
	name,
	occurrence: { id: `o-${id}`, status: 'due', variantName: null, slotCount: 0, level: null },
	streak: 'streak 19',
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
const read = item('h1', 'Read', { cue: { time: '07:30', place: 'The kitchen table', after: 'I pour my coffee', range: null }, reframe: 'I get to read', areaId: 'a1' });
const done = item('h2', 'Walk', { occurrence: { id: 'o-h2', status: 'done', variantName: null, slotCount: 0, level: null, completedAt: '2026-11-27T08:10' } });
const html = (build: unknown[], own: Record<string, unknown> = {}, { today = {}, phone = true, ...more }: Record<string, unknown> = {}) => {
	const settings = fromTemplate('standard');
	return (render as (c: unknown, o: { props: Record<string, unknown>; context: Map<unknown, unknown> }) => { body: string })(Page, {
		context: new Map([[PHONE_SCREEN, { current: phone }]]),
		props: {
			data: {
				today: '2026-11-27', now: '2026-11-27', past: false, window: 'ok', pastDays: 30,
				build, later: [], tracking: [], resting: [], paused: [], breaking: [], week: [], headlines: {}, canBackfill: false, unlogged: [], finished: null, dayStart: '00:00', prep: [], askDay: false, packs: [],
				habitCount: build.length, hints: [], flash: null, ranges: [], areas: [{ id: 'a1', name: 'Learning', icon: '', color: '#123456' }], dayNote: null,
				views: { ...settings, today: { ...settings.today, ...own }, defaults: { today: viewState.parse(today) } },
				...more
			},
			form: null
		}
	}).body.replace(/<!--.*?-->/g, '');
};
/** The rows of the list named `name`, as text. */
const rowsOf = (b: string, name: string) => {
	const list = b.split(new RegExp(`<ul[^>]*aria-label="${name}"[^>]*>`))[1]?.split('</ul>')[0] ?? '';
	return list.split('<li').slice(1).map((r) => r.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
};

/** The rows of the day, whatever list each stands in, as text: by time, each time has a list of its own. */
const dayRows = (b: string) => {
	const day = b.split('class="today-day')[1]?.split('class="today-side')[0] ?? '';
	return [...day.matchAll(/<ul [^>]*class="elist[\s\S]*?<\/ul>/g)].flatMap((m) => m[0].split('<li').slice(1)).map((x) => x.replace(/^[^>]*>/, '').replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim());
};
/** Due before the rest, so it is the one Up next. */
const first = item('h0', 'Stand up', { cue: { time: '06:00', place: null, after: null, range: null } });

describe('Today on a phone', () => {
	it('says a name, one line and a circle a row, and leaves the rest to the sheet its name opens', () => {
		const b = html([first, read]);
		expect(dayRows(b)).toEqual(['Stand up Up next 06:00', 'Read 07:30']);
		expect(b).toMatch(/<button type="button" class="name[^"]*" aria-haspopup="dialog"[^>]*>Read<\/button>/);
		expect(b).toContain('aria-label="Done: Read"');
		expect(b).not.toContain('More for Read');
		expect(b).not.toContain('More about Read');
	});
	it('by time, parts what is past from what is ahead with the Now line; no other order has one', () => {
		const later = item('h9', 'Lock the door', { cue: { time: '23:59', place: null, after: null, range: null } });
		const early = item('h8', 'Stand up', { cue: { time: '00:00', place: null, after: null, range: null } });
		const b = html([early, later], {}, { today: { sort: 'cue' } });
		const now = b.indexOf('class="now-line');
		expect(now).toBeGreaterThan(b.indexOf('>Stand up<'));
		expect(b.indexOf('>Lock the door<')).toBeGreaterThan(now);
		expect(html([early, later], {}, { today: { sort: 'name' } })).not.toContain('class="now-line');
	});
	it("groups as its view does, or as the phone's own word says", () => {
		const two = [first, read, item('h3', 'Stretch')];
		expect(rowsOf(html(two, {}, { today: { group: 'area' } }), 'Learning')).toEqual(['Read 07:30']);
		expect(dayRows(html(two, {}, { today: { group: 'area', phone: { group: 'none' } } }))).toHaveLength(3);
		expect(rowsOf(html(two, {}, { today: { phone: { group: 'area' } }, phone: false }), 'Today by time')).toEqual([]);
	});
	it('says as much on a row as the view asks', () => {
		const h = item('h1', 'Read', { cue: { time: '07:30', place: 'The kitchen table', after: 'I pour my coffee', range: null }, reframe: 'I get to read', areaId: 'a1', levels: { minimum: 'One page', target: null, stretch: null }, identities: ['I am a reader'] });
		const row = (rows: string) => dayRows(html([first, h], {}, { today: { rows } }))[1];
		expect(row('names')).toBe('Read');
		expect(row('short')).toBe('Read 07:30');
		expect(row('open')).toBe('Read Learning · after I pour my coffee · 07:30 · The kitchen table Minimum: One page');
		expect(row('full')).toMatch(/Minimum: One page I get to read I am a reader$/);
		// Up next is open, as on a wider screen.
		expect(dayRows(html([h]))[0]).toMatch(/^Read Up next .*Minimum: One page$/);
	});
	it("has the view's whole sentence in its ⋯, every word to press", () => {
		const b = html([read]);
		const s = b.split('class="view-sentence')[1];
		const said = [...s.matchAll(/<button[^>]*aria-label="([^"]*)"/g)].map((m) => m[1]).filter((l) => l !== 'Close');
		expect(said.slice(0, 6)).toEqual(['Default: the views of Today', 'What it shows: everything', 'How it is arranged: by time', 'How rows look: short rows', 'The number on a row: without a number', 'Where done habits go: folded']);
	});
	it('says when its view leaves habits out, as the view is behind the ⋯', () => {
		expect(html([read])).not.toContain('today-shows');
		expect(html([read], {}, { today: { direction: 'break' } })).toMatch(/<span class="today-shows[^"]*">Shows only breaking<\/span>/);
		expect(html([read], {}, { today: { direction: 'break' }, phone: false })).not.toContain('today-shows');
	});
	it('says streaks only once asked, and a number of its own for one habit', () => {
		expect(dayRows(html([read]))[0]).not.toContain('streak');
		expect(dayRows(html([first, read], {}, { today: { phone: { num: 'streak' } } }))[1]).toBe('Read 07:30 · streak 19');
		expect(dayRows(html([first, read, item('h3', 'Stretch')], { headlineFor: { h1: 'streak' } })).slice(1)).toEqual(['Read 07:30 · streak 19', 'Stretch']);
	});
	it('has its grips only while it is arranged, which the ⋯ starts', () => {
		const b = html([read, item('h3', 'Stretch')], {}, { today: { sort: 'manual' } });
		expect(b).not.toContain('class="drag-handle');
		expect(b).toMatch(/<span class="menu-label">Arrange<\/span>/);
	});
	it('folds what is done and what is not for today into lines with their counts', () => {
		const b = html([first, read, done], {}, { resting: [{ ...item('h4', 'Deep work'), nextDue: '2026-11-30' }] });
		expect(dayRows(b)).toEqual(['Stand up Up next 06:00', 'Read 07:30']);
		const lines = [...b.matchAll(/<span class="fold-name">([^<]+)<\/span><span class="meta num">(\d+)<\/span>/g)].map((m) => `${m[1]} ${m[2]}`);
		expect(lines).toEqual(['Not due today 1', 'Done 1']);
		expect(b).not.toContain('>Walk<');
		expect(b).toContain('1 of 3 done');
	});
	it('has its view, another day and the timer behind ⋯, and what can be added behind +', () => {
		const b = html([read]);
		const sheets = [...b.matchAll(/<h2 class="sheet-title"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
		expect(sheets).toContain('Add');
		expect(b).toContain('Another day');
		expect(b.indexOf('view-sentence')).toBeGreaterThan(b.indexOf('<dialog'));
	});
	it('writes a to-do in the sheet + opens, over what else can be added, never at the top of the page', () => {
		const add = (more: Record<string, unknown>) => html([read], {}, more).split('<dialog').find((d) => d.includes('>Add</h2>')) ?? '';
		const rows = (d: string) => [...d.matchAll(/<span class="menu-label">([^<]+)<\/span>/g)].map((m) => m[1]);
		const own = add({ todos: [], todosDone: [], reminds: true, canBackfill: true, dayNote: '' });
		expect(own.indexOf('<input')).toBeLessThan(own.indexOf('Something else'));
		expect(own).toMatch(/<input[^>]*aria-label="Add a to-do"/);
		expect(rows(own)).toEqual(['Habit', 'Task in the Library', 'Log a past day', 'Note for today']);
		// Without To-dos there is no line for one, and nothing else to tell the rest from.
		const bare = add({ todos: null, dayNoteOff: true });
		expect(bare).not.toContain('<input');
		expect(bare).not.toContain('Something else');
		expect(rows(bare)).toEqual(['Habit', 'Task in the Library', 'Note for today']);
	});
	it('has the day note on the page once it has words, and a sheet of its own to write it in', () => {
		const titles = (b: string) => [...b.matchAll(/<h2 class="sheet-title"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
		const none = html([read], {}, { dayNote: '' });
		expect(none).not.toContain('aria-label="Day note"');
		expect(titles(none)).toContain('Note for today');
		expect(html([read], {}, { dayNote: 'Slept well.' })).toMatch(/aria-label="Day note"[\s\S]*Slept well\./);
		expect(titles(html([read], {}, { dayNote: '', past: true }))).toContain('Note for this day');
	});
	it('asks for the passcode at a hidden private habit, and never opens its sheet', () => {
		const b = html([item('h5', '#####', { locked: true, occurrence: { id: 'o-h5', status: 'due', variantName: null, slotCount: 0, level: null } })]);
		const names = [...b.matchAll(/<button type="button" class="(name[^"]*)" aria-haspopup="dialog" aria-label="([^"]*)"/g)];
		expect(names.map((m) => m[2])).toEqual(['Private habit: show it']);
		expect(b).not.toContain('Open #####');
	});
	it('is not what a wider screen draws', () => {
		const b = html([read], {}, { phone: false });
		expect(b).toContain('More about Read');
		expect(b).not.toMatch(/log-circle|day-list|fold-lines/);
	});
});
