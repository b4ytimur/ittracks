import { describe, expect, it } from 'vitest';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import TitleLine, { next, refocus } from './TitleLine.svelte';
import { TIMER, type Timer } from '#lib/focus/focus.svelte.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';

// A key pressed inside `within` (a part of next's selector: textarea, dialog, [popover]), or on the page.
const key = (k: string, { prevented = false, within = '' } = {}) => ({
	key: k,
	defaultPrevented: prevented,
	target: { closest: (sel: string) => (within && sel.split(/,\s*/).includes(within) ? {} : null) } as unknown as EventTarget
});

describe('next: what a press or a key makes of the state', () => {
	it('a press turns it on, and a second press leaves', () => {
		expect(next(false, 'press')).toBe(true);
		expect(next(true, 'press')).toBe(false);
	});
	it('Esc leaves, outside a field', () => {
		expect(next(true, key('Escape'))).toBe(false);
		expect(next(true, { key: 'Escape', defaultPrevented: false, target: null })).toBe(false);
	});
	it('Esc in a field, a popover or a dialog, or one something else took, keeps it on', () => {
		for (const within of ['textarea', 'select', '[popover]', 'dialog']) expect(next(true, key('Escape', { within }))).toBe(true);
		expect(next(true, key('Escape', { prevented: true }))).toBe(true);
	});
	it('Esc while a row is held only puts the row back (EditableList marks <html> .el-dragging)', () => {
		expect(next(true, key('Escape', { within: '.el-dragging' }))).toBe(true);
	});
	it('other keys change nothing, and Esc never turns it on', () => {
		expect(next(true, key('Enter'))).toBe(true);
		expect(next(false, key('Escape'))).toBe(false);
	});
});

describe('refocus: where focus goes once the state changed', () => {
	it('leaving Select with focus in what it hid (the bulk bar) puts it on the toggle; focus anywhere else stays', () => {
		expect(refocus(false, false, true)).toBe('toggle');
		expect(refocus(false, false, false)).toBeNull();
		expect(refocus(true, false, true)).toBeNull();
	});
	it('a state entered from the hint line moves focus between its way in and Done', () => {
		expect(refocus(true, true, false)).toBe('done');
		expect(refocus(false, true, true)).toBe('wayIn');
	});
});

describe('TitleLine', () => {
	const props = {
		title: 'Habits',
		back: { href: '/', label: 'Today' },
		add: { label: 'New habit', href: '/habits/new' },
		more: [{ label: 'Gallery', href: '/gallery' }],
		hint: '12 habits'
	};
	const state = (pressed: boolean) => ({ label: 'Select', pressed, onchange: () => {}, hint: 'Tap a habit to tick it.' });
	// The timer as the app's layout hands it over (null on a page opened from a link only; none on a page drawn on its own).
	const html = (p: Record<string, unknown>, timer: Timer | null = { initial: null, shown: false }) =>
		render(TitleLine, { props: { ...props, ...p }, context: new Map([[TIMER, () => timer]]) }).body.replace(/<!--.*?-->/g, ''); // without hydration marks

	it('in Use: live actions, the Use hint, the state off', () => {
		const b = html({ state: state(false) });
		expect(b).toMatch(/<header class="titlebar[^"]*" data-mode="use"/);
		expect(b).not.toMatch(/class="title-actions" inert/);
		expect(b).toContain('aria-pressed="false"');
		expect(b).toMatch(/<span data-hint="use">12 habits<\/span>/);
		expect(b).toMatch(/<span data-hint="state" inert[^>]*>Tap a habit to tick it\.<\/span>/);
	});
	it('while pressed: the actions are inert, the line pins and the hint states the state', () => {
		const b = html({ state: state(true) });
		expect(b).toMatch(/<header class="titlebar[^"]*" data-mode="state"/);
		expect(b).toMatch(/class="title-actions" inert/);
		expect(b).toContain('aria-pressed="true"');
		expect(b).toMatch(/<p class="hint-line meta" data-mode="state">/);
		expect(b).toMatch(/<span data-hint="use" inert[^>]*>12 habits<\/span>/);
		expect(b).toMatch(/<span data-hint="state">Tap a habit to tick it\.<\/span>/);
	});
	it('the state button stands outside the actions', () => {
		const b = html({ state: state(true) });
		expect(b).toMatch(/<\/div>\s*<button type="button" class="toggle" aria-pressed="true">[^]*?<\/button>\s*<\/header>/);
	});
	it('no state, no button; no hint, no line', () => {
		const b = html({ hint: undefined });
		expect(b).not.toContain('aria-pressed');
		expect(b).not.toContain('hint-line');
	});
	it('with nothing behind (as the server draws it), ‹ is the link to the page’s parent, named for it; › can’t act', () => {
		const b = html({});
		expect(b).toMatch(/<nav class="title-steps" aria-label="Back and forward"><a class="title-step" href="\/" aria-label="Back to Today" title="Back to Today"><svg [^>]*aria-hidden="true"/);
		expect(b).toMatch(/<button type="button" class="title-step" aria-label="Forward" disabled=""><svg/);
	});
	it('a page with no parent: ‹ can’t act either, and the arrows still stand over the title, on a line of their own', () => {
		const b = html({ back: undefined });
		expect(b).toMatch(/<nav class="title-steps" aria-label="Back and forward"><button type="button" class="title-step" aria-label="Back" disabled="">[^]*?<\/nav>\s*<header [^>]*>\s*<h1 class="page-title">/);
		expect(b).not.toContain('<a class="title-step"');
	});
	it('the focus timer follows the title, before the actions; a page from a link only has none', () => {
		expect(html({})).toMatch(/<h1 class="page-title">Habits<\/h1>\s*<button type="button" class="focus-tab"[^>]*aria-label="Focus timer"[^]*?<\/button>\s*<div class="title-actions">/);
		expect(html({}, null)).not.toContain('focus-tab');
		expect(render(TitleLine, { props }).body).not.toContain('focus-tab');
	});
	it('addHidden marks the line for the add to step back', () => {
		expect(html({ addHidden: true })).toMatch(/<header [^>]*data-add-hidden=""/);
		expect(html({})).not.toContain('data-add-hidden');
	});
});

// The Log's Change the plan: the way in ends the hint line, and while it is on Done is the title line's one primary.
describe('TitleLine, a state entered from the hint line', () => {
	const plan = (pressed: boolean) => ({ label: 'Change the plan', pressed, onchange: () => {}, hint: 'Changing Push day A, from now on. Esc also leaves.', way: 'hint' as const });
	const html = (pressed: boolean) =>
		render(TitleLine, { props: { title: 'Gym', back: { href: '/', label: 'Today' }, more: [{ label: 'All open', checked: false }], hint: 'Push day A · Saved', state: plan(pressed) } }).body.replace(/<!--.*?-->/g, '');

	it('off: the way in ends the hint line, quiet; no pressed button, no Done, the ⋯ live', () => {
		const b = html(false);
		expect(b).not.toContain('aria-pressed');
		expect(b).not.toContain('>Done<');
		expect(b).toMatch(/<div class="title-actions">[^]*More on Gym/);
		expect(b).toMatch(/<span data-hint="use">Push day A · Saved<span class="hint-tools"><button type="button" class="quiet">Change the plan<\/button><\/span><\/span>/);
	});
	it('on: the line pins with Done alone in the actions, the one primary, and the hint says what changes', () => {
		const b = html(true);
		expect(b).toMatch(/<header class="titlebar[^"]*" data-mode="state"/);
		const id = b.match(/<span data-hint="state" id="([^"]+)">/)?.[1];
		expect(id).toBeTruthy();
		// Done says what changes: it is described by the state's hint.
		expect(b).toContain(`<div class="title-actions" data-done=""><button type="button" class="primary" aria-describedby="${id}">Done</button></div>`);
		expect(b).toMatch(/Done<\/button><\/div>\s*<\/header>/);
		expect(b).not.toContain('More on Gym');
		expect(b.match(/primary/g)).toHaveLength(1);
		expect(b).toMatch(/<span data-hint="use" inert[^>]*>Push day A · Saved<span class="hint-tools">/);
		expect(b).toMatch(/<span data-hint="state" id="[^"]+">Changing Push day A, from now on\. Esc also leaves\.<\/span>/);
	});
});

// On a phone: marks for a thumb, and no more of them than the page needs.
describe('TitleLine on a phone', () => {
	const html = (p: Record<string, unknown>, phone = true) =>
		render(TitleLine, {
			props: { title: 'Habits', add: { label: 'New habit', href: '/habits/new' }, more: [{ label: 'Gallery', href: '/gallery' }], ...p },
			context: new Map<unknown, unknown>([
				[TIMER, () => ({ initial: null, shown: false })],
				[PHONE_SCREEN, { current: phone }]
			])
		}).body.replace(/<!--.*?-->/g, '');
	const select = (pressed: boolean) => ({ label: 'Select', pressed, onchange: () => {}, hint: 'Tap a habit to tick it.' });

	it('the ⋯ is a mark named in words, and what the page adds is in the bar; a page with a tab has no arrows, and a timer that isn’t running no button', () => {
		const b = html({});
		expect(b).not.toMatch(/data-add=|New habit/);
		expect(html({ more: [] })).not.toContain('title-actions');
		expect(b).toMatch(/<button type="button" class="icon-button" aria-label="More on Habits" aria-haspopup="menu"/);
		expect(b).not.toContain('title-steps');
		expect(b).not.toContain('focus-tab');
	});
	it('a page under another has one arrow, back, at the start of the title’s own line', () => {
		const b = html({ back: { href: '/habits', label: 'Habits' } });
		expect(b).toMatch(/<header [^>]*>\s*<a class="icon-button title-back" href="\/habits" aria-label="Back to Habits"><svg[^]*?<\/a>\s*<h1 class="page-title">/);
		expect(b).not.toContain('title-steps');
	});
	it('a state entered from the hint line on a wider screen is in the ⋯ here too', () => {
		const b = html({ hint: 'Push day A', state: { ...select(false), label: 'Change the plan', way: 'hint' } });
		expect([...b.matchAll(/<span class="menu-label">([^<]*)/g)].map((m) => m[1])).toEqual(['Change the plan', 'Gallery']);
		expect(b).not.toContain('hint-tools');
	});
	it('the state is entered from the ⋯, before what else is there, and its line waits for it', () => {
		const b = html({ state: select(false) });
		expect(b).not.toContain('aria-pressed');
		expect([...b.matchAll(/<span class="menu-label">([^<]*)/g)].map((m) => m[1])).toEqual(['Select', 'Gallery']);
		expect(b).not.toContain('hint-line');
	});
	it('what is done with the thing itself opens the ⋯, in a frame of its own', () => {
		const b = html({ first: [{ label: 'Log a slip…', onselect: () => {} }], state: select(false) });
		expect([...b.matchAll(/<span class="menu-label">([^<]*)/g)].map((m) => m[1])).toEqual(['Log a slip…', 'Select', 'Gallery']);
		expect(b.match(/class="card ways/g)).toHaveLength(2);
	});
	it('several states stand in the ⋯ each by its name; the one that is on has the line', () => {
		const arrange = (pressed: boolean) => ({ label: 'Arrange', pressed, onchange: () => {}, hint: 'Drag to move a habit.' });
		const b = html({ state: [select(false), arrange(false)] });
		expect([...b.matchAll(/<span class="menu-label">([^<]*)/g)].map((m) => m[1])).toEqual(['Select', 'Arrange', 'Gallery']);
		const on = html({ state: [select(false), arrange(true)] });
		expect(on).toMatch(/<span data-hint="state" id="[^"]+">Drag to move a habit\.<\/span>/);
		expect(on).toContain('>Done</button>');
	});
	it('what the page shows stands in the ⋯’s sheet, over the choices, and not on a wider screen', () => {
		const view = createRawSnippet(() => ({ render: () => '<p class="view-sentence">Shows every habit</p>' }));
		const b = html({ view, state: select(false) });
		expect(b).toMatch(/<button type="button" class="icon-button" aria-label="More on Habits" aria-haspopup="dialog"/);
		expect(b).toMatch(/<dialog class="sheet".*view-sentence.*<div class="card ways">.*Select.*Gallery.*<\/dialog>/s);
		expect(html({ view }, false)).not.toContain('view-sentence');
	});
	it('while it is on, Done stands alone in the actions and the line says what a tap does', () => {
		const b = html({ state: select(true) });
		const id = b.match(/<span data-hint="state" id="([^"]+)">Tap a habit to tick it\.<\/span>/)?.[1];
		expect(id).toBeTruthy();
		expect(b).toContain(`<div class="title-actions" data-done=""><button type="button" class="primary" aria-describedby="${id}">Done</button></div>`);
		expect(b).not.toContain('icon-button" aria-label="More on Habits"');
	});
});
