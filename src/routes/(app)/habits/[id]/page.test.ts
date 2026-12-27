// A habit's page has no Edit: the title line has no switch, its sections carry the grip whenever more than one shows,
// Reset section order is in the title line's ⋯ while the order isn't as it came, and On every new {kind} is a fold.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import { habitForm } from '#lib/forms.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import Editor from './Editor.svelte';

const V = '00000000-0000-4000-8000-000000000001';
const habit = (more: Record<string, unknown> = {}) =>
	habitForm.parse({
		name: 'Gym',
		direction: 'build',
		startDate: '2026-11-01',
		variants: [{ id: V, name: 'A', slots: [] }],
		schedule: { kind: 'weekly', days: { '1': V, '3': V, '5': V } },
		...more
	});
const data = (more: Record<string, unknown> = {}) => ({
	id: 'h1',
	isNew: false,
	mode: 'full',
	copiedFrom: null,
	habit: habit(),
	fixed: [],
	tasks: [],
	metrics: {},
	repeating: [],
	withParts: [],
	tags: [],
	habits: [],
	groups: [],
	inside: [],
	ownLogs: false,
	identities: [],
	areas: [],
	ranges: [],
	newLines: {},
	detail: {},
	hidden: [],
	pinned: false,
	iconTap: 'slip',
	archived: false,
	deleteAfter: null,
	pauses: [],
	today: '2026-11-27',
	directionLocked: false,
	usedFeelings: [],
	device: { kind: 'webpush', vapidKey: '' },
	usedVariants: [],
	archivedVariants: [],
	hasLogs: false,
	types: [],
	movable: [],
	taskTags: [],
	make: null,
	justAdded: null,
	raise: null,
	...more
});
const html = (d: Record<string, unknown>, openLines: string[] = [], phone = false) =>
	(render as (c: unknown, o: unknown) => { body: string })(Editor, { props: { data: data(d), form: null, onreset: () => {}, openLines }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
const grips = (b: string) => b.match(/aria-label="Move [^"]+"/g) ?? [];

describe("A habit's page", () => {
	it('has a title line with no switch and no second state', () => {
		const b = html({});
		expect(b).toContain('<h1 class="page-title">Gym</h1>');
		expect(b).not.toMatch(/role="radiogroup"|<button type="button" class="toggle" aria-pressed="(true|false)"><span data-reserve|data-hint="edit"/);
		expect(b).toMatch(/<header class="titlebar[^"]*" data-mode="use"/);
	});
	it('gives each section heading a grip when more than one section shows, naming the scope', () => {
		const b = html({ habit: habit({ reframe: 'I get to do this' }) }); // What you do, What keeps you at it, About
		expect(b).toContain('aria-label="Sections, in this order on every habit"');
		for (const s of ['What you do', 'What keeps you at it', 'About']) expect(grips(b)).toContain(`aria-label="Move ${s}"`);
	});
	it('has no grip on a lone section: a group with nothing on it shows only About', () => {
		const b = html({ habit: habit({ variants: [], schedule: { kind: 'group', target: null, minimum: null } }) });
		expect(b.match(/data-key="(what|counts|slip|keeps|about)"/g)).toEqual(['data-key="about"']);
		expect(grips(b)).toEqual([]);
		expect(b).toContain('</span>On every new group</summary>');
	});
	it('a new habit gets the grips too: the order is yours there as well', () => {
		expect(grips(html({ isNew: true, id: 'new' }))).toEqual(['aria-label="Move What you do"', 'aria-label="Move About"']);
	});
	it('offers Reset section order in the ⋯ only while the order of this kind is not as it came', () => {
		const reset = '<button type="button" role="menuitem" tabindex="-1"><span class="menu-label">Reset section order</span></button>';
		expect(html({})).not.toContain(reset);
		expect(html({ detail: { build: ['what', 'counts', 'slip', 'keeps', 'about'] } })).not.toContain(reset); // moved back by hand
		expect(html({ detail: { break: ['about'] } })).not.toContain(reset); // another kind's order
		const b = html({ detail: { build: ['about'] } });
		expect(b).toMatch(/Keep as a template<\/span><span class="menu-note meta">[^<]*<\/span><\/button><button type="button" role="menuitem" tabindex="-1"><span class="menu-label">Reset section order<\/span><\/button><hr\/>/);
		expect(html({ isNew: true, id: 'new', detail: { build: ['about'] } })).toContain(reset); // a new habit's ⋯ holds only that
		expect(html({ isNew: true, id: 'new' })).not.toContain('More on New habit');
	});
	it('has On every new habit as a closed fold, in Use', () => {
		const b = html({});
		expect(b).toMatch(/<details class="disclosure new-lines[^"]*"><summary class="meta"><span class="chev" aria-hidden="true">›<\/span>On every new habit<\/summary>/);
		expect(b).toMatch(/<button type="button" class="toggle" aria-pressed="false">Levels<\/button>/);
		expect(html({ habit: habit({ direction: 'break', variants: [], schedule: null }) })).toContain('</span>On every new habit you break</summary>');
	});
});

describe("A habit's ⋯ and Today's suggestion", () => {
	it('keeps the habit as a template in one press, beside Share as a template', () => {
		const b = html({});
		expect(b).toMatch(/<form id="[^"]+" method="POST" action="\/habits\/h1\/share\?\/keep" hidden="">/);
		expect(b).toMatch(/Share as a template<\/span><\/a><button type="submit" role="menuitem" tabindex="-1" form="[^"]+"><span class="menu-label">Keep as a template<\/span>/);
		// A group with nothing inside can't be one: neither way shows.
		const empty = html({ habit: habit({ variants: [], schedule: { kind: 'group', target: null, minimum: null } }) });
		expect(empty).not.toContain('Keep as a template');
		expect(empty).not.toContain('Share as a template');
	});
	it('answers a raise Today suggests under the Raise targets line, with Raise and Not yet', () => {
		const raise = { hits: 6, by: 5, unit: 'percent', changes: [{ slots: ['s1'], name: 'Push-ups', what: 'Reps 10→11' }] };
		const b = html({ habit: habit({ progression: { after: 6, by: 5, unit: 'percent' } }), raise });
		expect(b).toContain('Today suggests raising the targets: they were hit 6 times in a row. Raise them by 5%? Push-ups: Reps 10→11');
		expect(b).toContain('aria-label="Raise the targets of Gym"');
		expect(b).toContain('aria-label="Not yet for Gym"');
		expect(b).not.toContain('Choose…');
		// Several Tasks: all of them at once, or which ones.
		const two = html({ habit: habit({ progression: { after: 6, by: 5, unit: 'percent' } }), raise: { ...raise, changes: [...raise.changes, { slots: ['s2'], name: 'Bench', what: 'Weight 60→63 kg' }] } });
		expect(two).toContain('aria-label="Raise all of the targets of Gym"');
		expect(two).toContain('aria-label="Choose which targets of Gym to raise"');
		// Nothing suggested, or the feature off: no notice.
		expect(html({ habit: habit({ progression: { after: 6, by: 5, unit: 'percent' } }) })).not.toContain('Today suggests raising');
		expect(html({ habit: habit({ progression: { after: 6, by: 5, unit: 'percent' } }), raise, hidden: ['progression'] })).not.toContain('Today suggests raising');
	});
});

describe('Starting the page over after an action', () => {
	it('marks the controls focus goes back to on the new page: Put inside, a pause’s Remove and Pause, Raise targets now', () => {
		const m = { id: 'h2', name: 'Stretch', parentId: null, in: null };
		const pause = { id: 'p1', start: '2026-11-20', end: '2026-11-21', note: null };
		const b = html({ habit: habit({ variants: [], schedule: { kind: 'group', target: null, minimum: null } }), movable: [m] }, ['days']);
		expect(b).toMatch(/<div class="row" data-put-inside=""><label class="grow[^"]*">A habit to put inside <select>/);
		const p = html({ pauses: [pause] });
		expect(p).toMatch(/<section class="card stack" id="pause">/);
		expect(p).toContain('data-unpause="" aria-label="Remove the pause');
		expect(p).toMatch(/<form class="row">[\s\S]*?<button>Pause<\/button><\/form>/);
		const r = html({ habit: habit({ progression: { after: 6, by: 5, unit: 'percent' } }) }, ['raise']);
		expect(r).toContain('id="line-raise"');
	});
});

describe('Building a habit by hand', () => {
	const isNew = { isNew: true, id: 'new', habit: habitForm.parse({ name: 'x', direction: 'build', startDate: '2026-11-27', variants: [], schedule: { kind: 'group', target: null, minimum: null } }) };
	const fresh = { ...isNew, habit: { ...isNew.habit, name: '', schedule: null } };
	it('asks what kind of habit it is right under its name, open, on a new habit', () => {
		const b = html(fresh);
		const name = b.indexOf('id="line-name"');
		const kind = b.indexOf('id="line-kind"');
		expect(kind).toBeGreaterThan(name);
		expect(kind).toBeLessThan(b.indexOf('id="line-days"'));
		expect(b).toMatch(/<legend class="muted">Kind<\/legend>/);
		// Once, never again under About.
		expect(b.match(/id="line-kind"/g)).toHaveLength(1);
	});
	it('offers a group or a routine on the start page, keeping the habit it goes inside', () => {
		const g = { id: 'g1', name: 'Morning', archived: false, startDate: '2026-11-01', holds: 2, routine: true, rotates: false, variants: [] };
		const b = html({ ...fresh, mode: 'choose', groups: [g], habit: { ...fresh.habit, parentId: 'g1' } });
		expect(b).toContain('Make a group or routine');
		expect(b).toContain('href="?make=routine&amp;parent=g1"');
		expect(b).toContain('href="?mode=guided&amp;parent=g1"');
		expect(b).toContain('It goes inside Morning.');
		// The Gallery can't put a habit inside one, nor can the box.
		expect(b).not.toContain('href="/gallery"');
		expect(b).not.toContain('What do you want to track?');
		// A group can't sit in a routine: no way to make one there, and one line says why.
		expect(b).not.toContain('?make=group');
		expect(b).toContain("Morning is a routine, so a group can't go inside it for now.");
		const inGroup = html({ ...fresh, mode: 'choose', groups: [{ ...g, id: 'g2', routine: false }], habit: { ...fresh.habit, parentId: 'g2' } });
		expect(inGroup).toContain('href="?make=group&amp;parent=g2"');
	});
	it('starts the chooser with the box, to say it in a line', () => {
		const b = html({ ...fresh, mode: 'choose' });
		expect(b).toContain('What do you want to track?');
		expect(b.indexOf('What do you want to track?')).toBeLessThan(b.indexOf('Pick a ready-made habit'));
	});
	it('copies into a group or routine only the habits that can sit in it', () => {
		const g = { id: 'g1', name: 'Morning', archived: false, startDate: '2026-11-01', holds: 2, routine: true, rotates: false, variants: [] };
		const habits = [
			{ id: 'a', name: 'Read', direction: 'build', kind: 'build' },
			{ id: 'b', name: 'Health', direction: 'build', kind: 'group' },
			{ id: 'c', name: 'Weight', direction: 'build', kind: 'track' },
			{ id: 'd', name: 'Snacks', direction: 'break', kind: 'break' }
		];
		const copies = (b: string) => [...b.matchAll(/href="\?from=(\w)(?:&amp;parent=(\w+))?"/g)].map((m) => `${m[1]}${m[2] ? `>${m[2]}` : ''}`);
		expect(copies(html({ ...fresh, mode: 'choose', habits, groups: [g], habit: { ...fresh.habit, parentId: 'g1' } }))).toEqual(['a>g1']);
		expect(copies(html({ ...fresh, mode: 'choose', habits, groups: [{ ...g, routine: false }], habit: { ...fresh.habit, parentId: 'g1' } }))).toEqual(['a>g1', 'b>g1']);
		expect(copies(html({ ...fresh, mode: 'choose', habits }))).toEqual(['a', 'b', 'c', 'd']);
	});
	describe('on a phone', () => {
		const routine = { id: 'g1', name: 'Morning', archived: false, startDate: '2026-11-01', holds: 2, routine: true, rotates: false, variants: [] };
		const start = (more: Record<string, unknown> = {}) => html({ ...fresh, mode: 'choose', ...more }, [], true);
		const into = (g: typeof routine) => ({ groups: [g], habit: { ...fresh.habit, parentId: g.id } });
		/** The other ways to start, as listed on the page. */
		const ways = (b: string) => [...b.slice(b.indexOf('aria-label="Other ways to start"'), b.indexOf('</nav>', b.indexOf('Other ways to start'))).matchAll(/class="menu-label">([^<]*)</g)].map((m) => m[1]);
		it('starts with the box, and the other ways are a row each', () => {
			const b = start({ habits: [{ id: 'a', name: 'Read', direction: 'build', kind: 'build' }] });
			expect(b.indexOf('What do you want to track?')).toBeLessThan(b.indexOf('Other ways to start'));
			expect(ways(b)).toEqual(['A ready-made habit', 'A copy of one of mine', 'A group or routine', 'By hand', 'A daily journal']);
			for (const href of ['/gallery', '?mode=full']) expect(b).toContain(`href="${href}"`);
			expect(b).not.toMatch(/start-ways|mode=guided/);
			// Nothing to copy: no way to copy.
			expect(ways(start())).not.toContain('A copy of one of mine');
		});
		it('has no box and no Gallery inside a routine, and keeps what it goes inside', () => {
			const b = start(into(routine));
			expect(b).toContain('It goes inside Morning.');
			expect(b).not.toContain('What do you want to track?');
			// A group can't sit in a routine, so only a routine is offered.
			expect(ways(b)).toEqual(['A routine', 'By hand']);
			for (const how of ['make=routine', 'mode=full']) expect(b).toContain(`href="?${how}&amp;parent=g1"`);
			expect(ways(start(into({ ...routine, routine: false })))).toEqual(['A group or routine', 'By hand']);
		});
		describe('by hand', () => {
			const hand = (more: Record<string, unknown> = {}, phone = true) => html({ ...fresh, mode: 'full', ...more }, [], phone);
			/** The kinds asked for, the one picked with a ✓. */
			const kinds = (b: string) => [...b.matchAll(/<input class="vh" type="radio"([^>]*)\/>\s*<span class="menu-label">([^<]*)/g)].map((m) => `${m[2]}${/\schecked/.test(m[1]) ? ' ✓' : ''}`);
			it('asks its name and its kind, and nothing else', () => {
				const b = hand();
				expect(b).toContain('What is it called?');
				expect(b).toContain('What kind is it?');
				expect(kinds(b)).toEqual(['Something to do ✓', 'Something to stop', 'Something to keep track of']);
				expect(b).toMatch(/<button class="primary[^>]*>Start tracking<\/button>/);
				expect(b).toContain('Its page opens next');
				expect(b).not.toMatch(/On every new|What you do|aria-label="Move |type="date"/);
			});
			it('says nothing about a slip to a Task, which only something done or kept track of logs', () => {
				const b = hand({ fromTask: { id: 't1', name: 'Read a book' } });
				expect(b).toContain('It starts with Read a book under What you do.');
				expect(kinds(b)).toEqual(['Something to do ✓', 'Something to keep track of']);
			});
			it('asks only the name of what has its kind already: a copy, a group or routine, one inside a parent', () => {
				for (const [more, title] of [[{ copiedFrom: 'Read' }, 'Copy of Read'], [{ make: 'group' }, 'New group'], [{ make: 'routine' }, 'New routine'], [into(routine), 'New habit']] as const) {
					const b = hand(more);
					expect(b).toContain(`<h1 class="page-title">${title}</h1>`);
					expect(b).toContain('What is it called?');
					expect(kinds(b)).toEqual([]);
				}
				expect(hand(into(routine))).toContain('It goes inside Morning.');
			});
			it('is a phone’s alone: a wider screen has the full page', () => {
				expect(hand({}, false)).not.toContain('What is it called?');
				expect(hand({}, false)).toContain('What you do');
			});
		});
		it('is a phone’s alone: a wider screen keeps its cards', () => {
			const b = html({ ...fresh, mode: 'choose' });
			expect(b).toContain('start-ways');
			expect(b).not.toContain('Other ways to start');
		});
	});
	it('steps through a habit to break by what it is, instead, and its limit', () => {
		const b = html({ ...fresh, mode: 'guided', habit: habitForm.parse({ name: 'x', direction: 'break', startDate: '2026-11-27', variants: [], schedule: null }) });
		expect(b).toMatch(/1\. What<\/button>.*2\. Instead<\/button>.*3\. Limit and cost<\/button>.*4\. Check<\/button>/s);
		expect(html({ ...fresh, mode: 'guided' })).toMatch(/2\. Days<\/button>.*3\. When and where<\/button>/s);
	});
	it('says it was just made at the top, and a routine just made holds habits before anything is inside', () => {
		const inside = 'href="/habits/new?parent=h1">+ New habit inside';
		const b = html({ justAdded: 'routine' });
		expect(b).toContain('Made Gym.');
		expect(b).toContain(inside);
		expect(b).not.toContain('data-tour="habit-page"');
		const plain = html({ justAdded: '' });
		expect(plain).toContain('Made Gym.');
		expect(plain).not.toContain(inside);
		expect(html({})).not.toContain('Made Gym.');
		expect(html({})).toContain('data-tour="habit-page"');
	});
	it('puts a habit to break in the app icon’s menu too, with its own quick links', () => {
		const b = html({ habit: habit({ direction: 'break', variants: [], schedule: null }) });
		expect(b).toContain("In the app icon's menu (long-press the icon)");
		expect(b).not.toContain('A tap there logs');
		const inMenu = html({ habit: habit({ direction: 'break', variants: [], schedule: null }), pinned: true, iconTap: 'resisted' });
		expect(inMenu).toMatch(/A tap there logs.*aria-pressed="false">A slip<.*aria-pressed="true">A resisted craving</s);
		expect(b).toContain('<code>?craving=1</code>');
	});
	it('leaves out + Auto-filled until the Library has tags, and says where they come from', () => {
		const b = html({ tasks: [{ id: 't1', name: 'Reading' }] });
		expect(b).not.toContain('+ Auto-filled');
		expect(b).toContain('href="/library"');
		expect(html({ tasks: [{ id: 't1', name: 'Reading' }], tags: ['focus'] })).toContain('+ Auto-filled');
	});
	it('picks weekdays with chips for one Variant, and shows the days ahead', () => {
		const b = html({}, ['days']);
		expect(b).toContain('aria-label="Days it is on"');
		expect(b).toMatch(/<button type="button" class="toggle" aria-pressed="true">Tue<\/button>/);
		expect(b).toMatch(/Next due: [^<]+\./);
	});
	it('says a weekly plan with no day never comes up, by its line', () => {
		const b = html({ habit: habit({ schedule: { kind: 'weekly', days: {} } }) }, ['days']);
		expect(b).toContain('Nothing comes up in the next two months.');
		expect(b).toContain('Heads up: No day is picked, so it never comes up.');
	});
	it('a new group says habits go inside once it is saved', () => {
		expect(html({ ...isNew, make: 'group' })).toContain('Habits go inside once it is saved');
	});
});
