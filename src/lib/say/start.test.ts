// An empty Today's ways in, and the box: what they show before anything is said.
import { expect, it } from 'vitest';
import { render } from 'svelte/server';
import Box from './Box.svelte';
import Start from './Start.svelte';

const html = (c: unknown, props: Record<string, unknown> = {}) => (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(c, { props }).body.replace(/<!--.*?-->/g, '');

it('each pack chip opens the habits that use it, and Step by step opens the steps', () => {
	const page = html(Start, { areas: [] });
	for (const p of ['gym', 'running', 'music', 'reading', 'study']) expect(page).toContain(`href="/gallery?pack=${p}"`);
	expect(page).toContain('href="/habits/new?mode=guided"');
	expect(page).toContain('Add a template file');
	// Three ready-made habits to add as they come.
	expect(page.match(/<button[^>]*aria-label="Add [^"]+ as it comes"/g)).toHaveLength(3);
	// The first time, the tour stands above the box.
	expect(page).toContain('data-tour="start-tour"');
});

it('the box points its description at a line that is there, and says what it reads', () => {
	const box = html(Box, { question: 'What else do you want to track?' });
	const by = /aria-describedby="([^"]+)"/.exec(box)?.[1];
	expect(by).toBeTruthy();
	expect(box).toContain(`id="${by}"`);
	expect(box).not.toMatch(/\{\w+\}/);
});

it('says each of its turning lines in one line, with every hole filled at every turn', async () => {
	const { SAY_LINES, GALLERY_LINES, EMPTY_TODAY_LINES } = await import('#lib/hints/start.ts');
	const { fill } = await import('#lib/examples.ts');
	for (const pool of [SAY_LINES, GALLERY_LINES, EMPTY_TODAY_LINES]) {
		expect(pool.length).toBeGreaterThanOrEqual(4);
		for (const line of pool) {
			for (let turn = 0; turn < 12; turn++) {
				const said = fill(line, turn, 'say-lines');
				expect(said.length, said).toBeLessThan(160);
				expect(said).not.toMatch(/\{\w+\}/);
			}
		}
	}
});
