// An empty Today's ways in, and the box: what they show before anything is said.
import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { PHONE_SCREEN } from '#lib/wide.ts';
import Box from './Box.svelte';
import Start from './Start.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/'), data: {} } }));

const html = (c: unknown, props: Record<string, unknown> = {}, phone = false) =>
	(render as (c: unknown, o: unknown) => { body: string })(c, { props, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');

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

it('on a phone the last link is By hand, which asks for a name and a kind', () => {
	const page = html(Start, { areas: [] }, true);
	expect(page).toMatch(/<a [^>]*href="\/habits\/new\?mode=guided"[^>]*>By hand<\/a>/);
	expect(page).not.toContain('Step by step');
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

const AREAS = [{ id: 'm', name: 'Mind' }];
/** The rows of what it understood on a phone: each name with what it is now. */
const rows = (b: string) => [...b.matchAll(/<span class="menu-label">([^<]*)<\/span><span class="menu-note">([^<]*)<\/span>/g)].map((m) => `${m[1]}: ${m[2]}`);

it('reads a line back on a phone as a row for each part, over one large button', () => {
	const b = html(Box, { text: 'read 10 pages every evening', areas: AREAS }, true);
	expect(rows(b)).toEqual(['Name: Read', 'What kind: Something to do', 'How much: 10 pages', 'How often: Every day', 'When: In the evening', 'Area: None']);
	expect(b).toContain('Start tracking');
	expect(b).toContain('Everything else is on its page, once it is started.');
	// The sentence and its words are the wider screen's.
	expect(b).not.toContain('ob-said');
	expect(b).not.toContain('<select');
	// What the box points at is the card of rows.
	expect(b).toContain(`id="${/aria-describedby="([^"]+)"/.exec(b)![1]}"`);
});

it('says under the rows what a tracker and one to stop mean for a day', () => {
	expect(html(Box, { text: 'track my weight in kg' }, true)).toContain('Logged in kg, any day, never missed.');
	expect(html(Box, { text: 'no more than 3 coffees a week' }, true)).toContain('At most 3 a week. A slip is logged when it happens.');
});

it('has nothing to press on a phone until something is said', () => {
	const b = html(Box, {}, true);
	expect(b).not.toContain('Start tracking');
	expect(rows(b)).toEqual([]);
	expect(html(Box)).toContain('Start tracking');
});

it('keeps the sentence and its words on a wider screen', () => {
	const b = html(Box, { text: 'read 10 pages every evening', areas: AREAS });
	expect([...b.matchAll(/<span class="vh">([^<]*)<\/span><span class="shown[^>]*>([^<]*)</g)].map((m) => `${m[1]}: ${m[2]}`)).toEqual(['What kind: to do', 'How much: 10 pages', 'How often: every day', 'When: in the evening', 'Area: no Area']);
	expect(b).not.toContain('ways-said');
});
