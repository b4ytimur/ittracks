// The parts of a phone's list: the circle that logs a row, the sheet its name opens, a folded line and a sheet's choice.
import { describe, expect, it } from 'vitest';
import type { Component } from 'svelte';
import { createRawSnippet } from 'svelte';
import { render } from 'svelte/server';
import Choice from './Choice.svelte';
import FoldLine from './FoldLine.svelte';
import LogCircle from './LogCircle.svelte';
import LogSheet from './LogSheet.svelte';

const draw = (part: unknown, props: Record<string, unknown>) => render(part as Component<Record<string, unknown>>, { props }).body.replace(/<!--.*?-->/g, '');
const says = (b: string) => b.match(/class="log-circle[^"]*"[^>]*aria-label="([^"]+)"/)?.[1];
const open = { label: 'Done', action: '?/open', fields: { habit: 'h1', done: '1' } };

describe("LogCircle, a row's log on a phone", () => {
	it('is an empty circle that sends what Done sends', () => {
		const b = draw(LogCircle, { name: 'Read', act: open });
		expect(says(b)).toBe('Done: Read');
		const form = b.match(/<form id="([^"]+)" method="POST" action="\?\/open" hidden/)?.[1];
		expect(b).toMatch(new RegExp(`<button type="submit" class="log-circle log-act" form="${form}"`));
		expect(b).toContain('<input type="hidden" name="done" value="1"/>');
		expect(b).not.toContain('<svg');
	});
	it('shows a + and how far the day is when a tap adds a step', () => {
		const b = draw(LogCircle, { name: 'Drink water', act: { ...open, label: '+1 glass' }, part: 0.25 });
		expect(says(b)).toBe('+1 glass: Drink water');
		expect(b).toContain('stroke-dasharray="25 100"');
		expect(b).not.toContain('log-disc word');
	});
	it('says a word where one tap is not enough, as a link where it opens the log', () => {
		const b = draw(LogCircle, { name: 'Gym', act: { label: 'Log', href: '/log/o1' } });
		expect(b).toMatch(/<a class="log-circle log-act" href="\/log\/o1" aria-label="Log: Gym">/);
		expect(b).toMatch(/class="log-disc word"[^>]*>\s*Log/);
	});
	it('is full once logged, says so, and a tap takes it back', () => {
		const b = draw(LogCircle, { name: 'Read', act: open, done: { said: 'Done at Target', skipped: false }, undo: { label: 'Undo', action: '?/undo', fields: { occurrence: 'o1' } } });
		expect(says(b)).toBe('Done at Target: Read. Undo');
		expect(b).toContain('class="log-disc full"');
		expect(b).toContain('action="?/undo"');
		expect(b).not.toContain('action="?/open"');
	});
	it('is only a mark, with its words for a screen reader, where nothing can be taken back', () => {
		const b = draw(LogCircle, { name: 'Read', done: { said: 'Missed', skipped: false, mark: 'missed' } });
		expect(b).toContain('<span class="log-circle"><span class="vh">Missed</span>');
		expect(b).not.toMatch(/<button|<form|<a /);
	});
	it('draws nothing for a row with nothing to log', () => {
		expect(draw(LogCircle, { name: 'Read' }).trim()).toBe('');
	});
});

describe('LogSheet, the rest of a row', () => {
	it("has the row's own log as its one large button, then every other way", () => {
		const b = draw(LogSheet, { title: 'Read', line: '10 pages · Evening', act: open, ways: [{ label: 'Skip today', action: '?/skip', fields: { habit: 'h1' } }, { label: 'Open Read', href: '/habits/h1' }] });
		expect(b).toContain('<p class="meta num">10 pages · Evening</p>');
		expect(b).toMatch(/<button type="submit" class="sheet-act primary" form="[^"]+">Done<\/button>/);
		expect(b.indexOf('sheet-act')).toBeLessThan(b.indexOf('Skip today'));
		// Rows of a sheet, not of a menu: Tab goes through them.
		expect(b).not.toMatch(/role="menuitem"|tabindex="-1"[^>]*>\s*<span class="menu-label"/);
		expect(b).toMatch(/<a href="\/habits\/h1"><span class="menu-label">Open Read<\/span><\/a>/);
	});
	it('makes taking a log back a plain button', () => {
		expect(draw(LogSheet, { title: 'Read', act: { label: 'Undo', action: '?/undo', quiet: true } })).toMatch(/class="sheet-act" form=/);
	});
});

describe('FoldLine, a list as one line', () => {
	const children = createRawSnippet(() => ({ render: () => '<p>rows</p>' }));
	it('says its name and how many it holds, and draws its rows only once open', () => {
		const shut = draw(FoldLine, { title: 'To-dos', count: 2, open: false, onfold: () => {}, children });
		expect(shut).toMatch(/<button type="button" class="fold-line" aria-expanded="false">/);
		expect(shut).toContain('<span class="meta num">2</span>');
		expect(shut).not.toContain('rows');
		const b = draw(FoldLine, { title: 'To-dos', count: 0, open: true, onfold: () => {}, children });
		const id = b.match(/aria-expanded="true" aria-controls="([^"]+)"/)?.[1];
		expect(b).toMatch(new RegExp(`<div class="fold-body" id="${id}"><p>rows</p>`));
		expect(b).not.toContain('meta num');
	});
});

describe('Choice, one question in a sheet', () => {
	it('names its answers together and presses the one now', () => {
		const b = draw(Choice, { label: 'Group habits', value: 'area', options: [{ value: 'none', label: 'By time' }, { value: 'area', label: 'By Area' }], onpick: () => {} });
		const id = b.match(/<span class="meta" id="([^"]+)">Group habits<\/span>/)?.[1];
		expect(b).toContain(`role="group" aria-labelledby="${id}"`);
		expect([...b.matchAll(/aria-pressed="(true|false)"><span data-reserve="([^"]+)"/g)].map((m) => [m[2], m[1]])).toEqual([['By time', 'false'], ['By Area', 'true']]);
	});
});
