import { describe, expect, it } from 'vitest';
import { KEEP, UNNAMED, arrive, hushed, name, place, readTrail, towards, type Trail, type Way } from './trail';

// Walk a trail through pages: each is [href, title, way], at the next history entry unless the way says otherwise.
function walk(pages: [string, string, Way?][], start = 100): Trail {
	let t: Trail | null = null;
	let i = start;
	for (const [href, title, way = 'link'] of pages) {
		t = arrive(t, t ? i : start, href, t ? way : 'enter', title);
		i++;
	}
	return t!;
}

describe('place: what counts as the same page', () => {
	it('is the path, without the query or the hash', () => {
		expect(place('/habits?view=2#top')).toBe('/habits');
		expect(place('/?did=abc&clear=1')).toBe('/');
	});
	it('keeps Today’s day apart', () => {
		expect(place('/?day=2026-12-15&did=x')).toBe('/?day=2026-12-15');
		expect(place('/?day=2026-12-15')).not.toBe(place('/'));
	});
});

describe('towards: where ‹ and › go', () => {
	it('nothing behind a first page, and nothing ahead', () => {
		const t = walk([['/', 'Today']]);
		expect(towards(t, -1)).toBeNull();
		expect(towards(t, 1)).toBeNull();
	});
	it('‹ goes to where you came from, by its title', () => {
		const t = walk([['/', 'Today'], ['/habits', 'Habits'], ['/habits/h1', 'Spanish']]);
		expect(towards(t, -1)).toEqual({ index: 101, title: 'Habits' });
	});
	it('after going back, › goes forward again; a new page cuts what was ahead', () => {
		let t = walk([['/', 'Today'], ['/habits', 'Habits'], ['/habits/h1', 'Spanish']]);
		t = arrive(t, 101, '/habits', 'popstate');
		expect(towards(t, 1)).toEqual({ index: 102, title: 'Spanish' });
		expect(towards(t, -1)).toEqual({ index: 100, title: 'Today' });
		t = arrive(t, 102, '/library', 'link', 'Library');
		expect(towards(t, 1)).toBeNull();
		expect(t.steps[102]).toEqual({ href: '/library', title: 'Library' });
	});
	it('passes over the same place again (a query that changed)', () => {
		const t = walk([['/habits', 'Habits'], ['/', 'Today'], ['/?did=x', 'Today', 'goto']]);
		expect(towards(t, -1)).toEqual({ index: 100, title: 'Habits' });
	});
	it('passes over a page you finished: its Done took you back to the place before it', () => {
		const t = walk([['/habits', 'Habits'], ['/', 'Today'], ['/log/o1', 'Spanish'], ['/?did=o1', 'Today', 'goto']]);
		expect(t.steps[102].done).toBe(true);
		// Back on Today: not the finished log, nor Today again, but where you were before it.
		expect(towards(t, -1)).toEqual({ index: 100, title: 'Habits' });
	});
	it('a habit deleted on its own page is passed over the same way', () => {
		const t = walk([['/', 'Today'], ['/habits', 'Habits'], ['/habits/h1', 'Spanish'], ['/habits', 'Habits', 'goto']]);
		expect(towards(t, -1)).toEqual({ index: 100, title: 'Today' });
	});
	it('a link back to the place before is going somewhere: the page you left stays', () => {
		const t = walk([['/habits', 'Habits'], ['/habits/h1', 'Spanish'], ['/habits', 'Habits', 'link']]);
		expect(t.steps[101].done).toBeUndefined();
		expect(towards(t, -1)).toEqual({ index: 101, title: 'Spanish' });
	});
	it('passes over a step that drew no title line, and an index a page pushed on its own', () => {
		let t = walk([['/', 'Today'], ['/login', '']]);
		t = arrive(t, 104, '/habits', 'link', 'Habits');
		expect(towards(t, -1)).toEqual({ index: 100, title: 'Today' });
	});
	it('never goes before this tab’s first page in the app', () => {
		let t = walk([['/habits', 'Habits']]);
		t = { ...t, first: 100, steps: { ...t.steps, 99: { href: '/', title: 'Today' } } };
		expect(towards(t, -1)).toBeNull();
	});
});

describe('arrive', () => {
	it('a reload keeps the trail, and so does Back into a page it has', () => {
		let t = walk([['/', 'Today'], ['/habits', 'Habits']]);
		t = arrive(t, 101, '/habits', 'enter');
		expect(towards(t, -1)?.title).toBe('Today');
		t = arrive(t, 100, '/', 'enter');
		expect(towards(t, 1)?.title).toBe('Habits');
	});
	it('a page loaded afresh at an entry the trail never had starts again', () => {
		let t = walk([['/', 'Today'], ['/habits', 'Habits']]);
		t = arrive(t, 1_800_000_000_000, '/stats', 'enter', 'Stats');
		expect(towards(t, -1)).toBeNull();
		expect(Object.keys(t.steps)).toHaveLength(1);
	});
	it('a replaced entry that moved to another place forgets the old title', () => {
		let t = walk([['/private', 'Private habit']]);
		t = arrive(t, 100, '/habits/h1', 'goto');
		expect(t.steps[100]).toEqual({ href: '/habits/h1', title: '' });
	});
	it('keeps at most KEEP steps behind', () => {
		const pages: [string, string][] = Array.from({ length: KEEP + 20 }, (_, i) => [`/habits/h${i}`, `H${i}`]);
		const t = walk(pages, 0);
		expect(Object.keys(t.steps).length).toBeLessThanOrEqual(KEEP + 1);
		expect(t.first).toBe(t.at - KEEP);
	});
});

describe('hushed: a page named while private habits showed', () => {
	const t = name(name({ at: 1, first: 0, steps: { 0: { href: '/habits/a', title: '' }, 1: { href: '/', title: '' } } }, 0, '/habits/a', 'Quit smoking', true), 1, '/', 'Today');

	it('goes by its name on the page, and is kept without it', () => {
		expect(t.steps[0].title).toBe('Quit smoking');
		expect(JSON.stringify(hushed(t))).not.toContain('smoking');
		expect(towards(hushed(t), -1)?.title).toBe(UNNAMED);
		expect(hushed(t).steps[1].title).toBe('Today');
	});

	it('named again once they hide, it is kept as it is', () => {
		expect(hushed(name(t, 0, '/habits/a', 'Habits')).steps[0]).toEqual({ href: '/habits/a', title: 'Habits' });
	});
});

describe('name', () => {
	it('names the step when it is still that page, and not otherwise', () => {
		const t = arrive(null, 5, '/habits/h1', 'enter');
		expect(name(t, 5, '/habits/h1?x=1', 'Spanish').steps[5].title).toBe('Spanish');
		expect(name(t, 5, '/library', 'Library')).toBe(t);
		expect(name(t, 6, '/habits/h1', 'Spanish')).toBe(t);
	});
});

describe('readTrail', () => {
	it('reads a kept trail and drops what isn’t a step of this app', () => {
		const t = readTrail({ at: 3, first: 1, steps: { 1: { href: '/', title: 'Today' }, 2: { href: 'https://elsewhere.example', title: 'X' }, 3: { href: '//evil', title: 'Y' }, 4: { href: '/habits', title: 'Habits', done: true } } });
		expect(t).toEqual({ at: 3, first: 1, steps: { 1: { href: '/', title: 'Today' }, 4: { href: '/habits', title: 'Habits', done: true } } });
	});
	it('refuses what isn’t a trail', () => {
		expect(readTrail(null)).toBeNull();
		expect(readTrail({ at: 'x', first: 1, steps: {} })).toBeNull();
		expect(readTrail('[]')).toBeNull();
	});
});
