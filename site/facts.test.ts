// What the page says about the app, held against the app: a change there that makes a line here wrong fails.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { metricTypes } from '../src/lib/metric-types.ts';
import { formulaProblem } from '../src/lib/stats/formula.ts';
import { CHARTS } from '../src/lib/stats/model.ts';
import { FEATURES as APP_FEATURES } from '../src/lib/views.ts';
import { FEATURES, inWords, MEASURES, ORDERS, ROWS, SCOPES, TRACKED, WAYS_TO_DRAW } from './facts.ts';
import { LINKS, REPO } from './links.ts';
import { computerOf } from './platform.ts';

const root = join(import.meta.dirname, '..');
const read = (path: string) => readFileSync(join(root, path), 'utf8');

describe('what the page says', () => {
	it('counts the ways to draw a card', () => expect(Object.keys(CHARTS)).toHaveLength(WAYS_TO_DRAW));
	it('shows every kind of field, and no other', () => expect(new Set(TRACKED.flatMap((t) => t.kinds))).toEqual(new Set(metricTypes)));
	it.each(FEATURES.map((f) => [f.key, f.name] as const))('names the feature %s as the app does', (key, name) => expect(APP_FEATURES[key]).toMatch(new RegExp(`^${name}\\b`)));
	it('uses words of the app’s own sentence', () => {
		const words = read('src/lib/view-words.ts');
		for (const w of [...SCOPES, ...ORDERS, ...ROWS]) expect(words).toContain(`'${w}'`);
	});
	it.each(MEASURES.map((m) => [m.formula]))('writes a formula the app takes: %s', (formula) => expect(formulaProblem(formula)).toBeNull());
	it('says a number in words, and one past them in digits', () => expect([inWords(13), inWords(34)]).toEqual(['thirteen', '34']));
});

describe('where the page links', () => {
	it('finds each page of the docs, and its heading', () => {
		const docs = Object.values(LINKS).filter((l) => l.startsWith(`${REPO}/blob/main/`));
		expect(docs.length).toBeGreaterThan(3);
		for (const link of docs) {
			const [path, heading] = link.slice(`${REPO}/blob/main/`.length).split('#');
			expect(existsSync(join(root, path)), path).toBe(true);
			const headings = [...read(path).matchAll(/^#+ (.+)$/gm)].map(([, h]) => h.toLowerCase().replace(/[^\w\- ]/g, '').replaceAll(' ', '-'));
			if (heading) expect(headings).toContain(heading);
		}
	});
	it('keeps the repository’s address in package.json alone', () => {
		const files = readdirSync(join(root, 'site'), { recursive: true, encoding: 'utf8' }).filter((f) => !f.startsWith('dist') && /\.(svelte|ts|html|css|md)$/.test(f) && !f.endsWith('.test.ts'));
		expect(files).toContain('Page.svelte');
		for (const f of files) expect(read(join('site', f)), f).not.toContain('github.com/');
	});
});

describe('which download comes first', () => {
	it.each([
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 0, 'Mac'],
		['Mozilla/5.0 (Windows NT 10.0; Win64; x64) Chrome/140.0.0.0', 10, 'Windows'],
		['Mozilla/5.0 (X11; Linux x86_64; rv:140.0) Gecko/20100101 Firefox/140.0', 0, 'Linux'],
		// An iPad says it is a Mac.
		['Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 Safari/605.1.15', 5, null],
		['Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) Mobile/15E148', 5, null],
		['Mozilla/5.0 (Linux; Android 15) Chrome/140.0.0.0 Mobile', 5, null],
		['Mozilla/5.0 (X11; CrOS x86_64 14541.0.0) Chrome/140.0.0.0', 0, null]
	])('%s, %i touch points: %s', (agent, touch, computer) => expect(computerOf(agent, touch)).toBe(computer));
});
