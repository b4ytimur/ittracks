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
				build, later: [], tracking: [], resting: [], paused: [], breaking: [], week: [], headlines: {}, canBackfill: false, unlogged: [], finished: null, prep: [], askDay: false, packs: [],
				habitCount: build.length, hints: [], flash: null, ranges: [], areas: [{ id: 'a1', name: 'Learning', icon: '', color: '#123456' }], dayNote: null,
				views: { ...settings, today: { ...settings.today, phone: { ...settings.today.phone, ...own } }, defaults: { today: viewState.parse(today) } },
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

describe('Today on a phone', () => {
	it('says a name, one line and a circle a row, and leaves the rest to the sheet its name opens', () => {
		const b = html([read]);
		expect(rowsOf(b, 'Today')).toEqual(['Read 07:30']);
		expect(b).toMatch(/<button type="button" class="name[^"]*" aria-haspopup="dialog"[^>]*>Read<\/button>/);
		expect(b).toContain('aria-label="Done: Read"');
		expect(b).not.toContain('More for Read');
		expect(b).not.toContain('More about Read');
	});
	it('is one list whatever the view groups by, until the phone is asked for Areas', () => {
		expect(rowsOf(html([read, item('h3', 'Stretch')], {}, { today: { group: 'area' } }), 'Today')).toHaveLength(2);
		const b = html([read, item('h3', 'Stretch')], { group: 'area' });
		expect(rowsOf(b, 'Learning')).toEqual(['Read 07:30']);
	});
	it('says when its view leaves habits out, as the view is behind the ⋯', () => {
		expect(html([read])).not.toContain('today-shows');
		expect(html([read], {}, { today: { direction: 'break' } })).toMatch(/<span class="today-shows[^"]*">Shows only breaking<\/span>/);
		expect(html([read], {}, { today: { direction: 'break' }, phone: false })).not.toContain('today-shows');
	});
	it('says streaks only once asked', () => {
		expect(rowsOf(html([read]), 'Today')[0]).not.toContain('streak');
		expect(rowsOf(html([read], { num: true }), 'Today')).toEqual(['Read 07:30 · streak 19']);
	});
	it('folds what is done and what is not for today into lines with their counts', () => {
		const b = html([read, done], {}, { resting: [{ ...item('h4', 'Deep work'), nextDue: '2026-11-30' }] });
		expect(rowsOf(b, 'Today')).toEqual(['Read 07:30']);
		const lines = [...b.matchAll(/<span class="fold-name">([^<]+)<\/span><span class="meta num">(\d+)<\/span>/g)].map((m) => `${m[1]} ${m[2]}`);
		expect(lines).toEqual(['Not due today 1', 'Done 1']);
		expect(b).not.toContain('>Walk<');
		expect(b).toContain('1 of 2 done');
	});
	it('has its view, another day and the timer behind ⋯, and what can be added behind +', () => {
		const b = html([read]);
		const sheets = [...b.matchAll(/<h2 class="sheet-title"[^>]*>([^<]+)<\/h2>/g)].map((m) => m[1]);
		expect(sheets).toContain('Add');
		expect(b).toMatch(/Group habits.*By Area.*Streak on each row|Group habits.*By Area.*Streaks on each row/s);
		expect(b).toContain('Another day');
		expect(b.indexOf('view-sentence')).toBeGreaterThan(b.indexOf('<dialog'));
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
