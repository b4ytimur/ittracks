// To-dos on Today: a card of their own beside the habits, never in the count, and only where the whole day shows.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { fromTemplate, viewState } from '#lib/views.ts';
import type { Todo } from '#lib/todos.ts';
import { habitStats } from '#lib/engine/stats.ts';
import Page from './+page.svelte';

const T = '2026-11-27';
const todo = (text: string, more: Partial<Todo> = {}): Todo => ({ id: text, text, date: null, by: false, time: null, someday: false, since: T, kept: null, list: false, repeat: null, doneOn: null, items: [], at: 1, ...more });
const habit = {
	...{ habitId: 'h', name: 'Read', occurrence: { id: 'o', status: 'due', variantName: null, slotCount: 0, level: null }, streak: '', atRisk: false, earlyVariant: null, multiVariant: false },
	...{ cue: { time: null, place: null, after: null, range: null }, afterHabitId: null, upNext: false, levels: null, logButton: null, identities: [], reframe: null, bundle: null, reward: null },
	...{ progression: null, inProgress: false, countsAlready: false, startedEarly: false, perWeek: null, canRepeat: false, areaId: null, pausedUntil: null, stats: habitStats([], T), last: null },
	...{ progress: null, moments: [], parentId: null, group: null }
};
const html = (todos: Todo[] | null, more: Record<string, unknown> = {}, state: Record<string, unknown> = {}, folded: string[] = []) => {
	const views = fromTemplate('standard');
	return (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(Page, {
		props: {
			data: {
				...{ today: T, now: T, past: false, window: 'ok', pastDays: 30, build: [habit], later: [], tracking: [], resting: [], paused: [], breaking: [], headlines: {} },
				...{ canBackfill: false, unlogged: [], finished: null, prep: [], askDay: false, packs: [], habitCount: 1, hints: ['*'], flash: null, ranges: [], areas: [], dayNote: null },
				views: { ...views, today: { ...views.today, folded }, defaults: { today: viewState.parse(state) } },
				todos,
				todosDone: [],
				reminds: true,
				...more
			},
			form: null
		}
	}).body.replace(/<!--.*?-->/g, '');
};
const card = (b: string) => b.match(/<section class="todos[^]*?<\/section>/)?.[0] ?? '';

describe('To-dos on Today', () => {
	it('has a card with a place to add, also before there is one, and a + in the title line', () => {
		const b = html([]);
		expect(card(b)).toContain('Add a to-do');
		expect(b).toMatch(/<button[^>]*aria-label="Add a to-do"[^>]*aria-expanded="false"/);
	});
	it('is not there when To-dos are switched off, nor its +, nor on a past day', () => {
		for (const b of [html(null), html(null, { past: true, today: '2026-11-26' })]) {
			expect(card(b)).toBe('');
			expect(b).not.toContain('Add a to-do');
		}
	});
	it('leaves a view that keeps to some habits alone, but keeps the +', () => {
		for (const state of [{ todos: false }, { direction: 'break' }]) {
			const b = html([todo('Buy stamps')], {}, state);
			expect(card(b)).toBe('');
			expect(b).toContain('aria-label="Add a to-do"');
		}
	});
	it('shows what is for now, and keeps what waits behind Later until it is opened', () => {
		const l = [todo('Buy stamps'), todo('Pay rent', { date: '2026-11-28' }), todo('Sort photos', { someday: true })];
		const shut = card(html(l));
		expect(shut).toContain('Buy stamps');
		expect(shut).not.toContain('Pay rent');
		expect(shut).toMatch(/aria-expanded="false"[^>]*>[^]*Later[^]*2/);
		const open = card(html(l, {}, {}, ['todos-later']));
		expect(open).toContain('Pay rent');
		expect(open).toContain('Someday');
	});
	it('ties a line about when to its tick, and names each control after its to-do', () => {
		const b = card(html([todo('Post it', { date: '2026-11-24' }), todo('Bins', { date: T, repeat: { kind: 'every', every: 7 } })]));
		expect(b).toMatch(/was for Tue/);
		expect(b).toMatch(/<h3[^>]*>Today<\/h3>/);
		expect(b).toMatch(/>every week</);
		const [, id] = b.match(/aria-label="Post it" aria-describedby="([^"]+)"/)!;
		expect(b).toContain(`id="${id}"`);
		expect(b).toContain('aria-label="More for Bins"');
	});
	it('says when a ticked one that repeats is there again, and offers what was done lately', () => {
		const b = card(html([todo('Bins', { date: T, repeat: { kind: 'every', every: 7 }, doneOn: T })], { todosDone: [todo('Post it', { doneOn: '2026-11-26' })] }));
		expect(b).toMatch(/every week · again Fri/);
		expect(b).toMatch(/aria-expanded="false"[^>]*>[^]*Done lately/);
		expect(b).not.toContain('Post it');
		expect(card(html([]))).not.toContain('Done lately');
	});
	it('counts today’s open ones in the title line, apart from the habits, as the way to the card', () => {
		const b = html([todo('Buy stamps'), todo('Card', { date: '2026-12-02', by: true }), todo('Done one', { doneOn: T, date: T }), todo('Rent', { date: '2026-11-26' })]);
		expect(b).toContain('0 of 1 habits done');
		expect(b).toMatch(/<button[^>]*>1 to-do<\/button>/);
		// None for today: the way there, with no number.
		expect(html([todo('Buy stamps')])).toMatch(/<button[^>]*>To-dos<\/button>/);
		expect(html([])).not.toContain('go to your To-dos');
		expect(html([])).not.toContain('Go to your To-dos');
	});
	it('keeps one to do by a day in sight, and says by when', () => {
		expect(card(html([todo('Card', { date: '2026-12-02', by: true })]))).toMatch(/by Wed/);
	});
	it('says a folded card’s count, and none while its rows show', () => {
		const l = [todo('Buy stamps'), todo('Done one', { doneOn: T })];
		expect(card(html(l, {}, {}, ['todos']))).toMatch(/To-dos[^]*>1</);
		expect(card(html(l))).not.toContain('class="tag count"');
	});
});
