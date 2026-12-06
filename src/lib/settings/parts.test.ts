// The Settings lines that build things, drawn as a first visit sees them: Areas kept whatever the lists are grouped by,
// the app icon's menu, vacations changed where they stand, ready parts of the day, and what a pack brings.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Areas from './Areas.svelte';
import Packs from './Packs.svelte';
import Parts from './Parts.svelte';
import Shortcuts from './Shortcuts.svelte';
import Vacations from './Vacations.svelte';

const html = (c: unknown, props: Record<string, unknown>) => (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(c, { props }).body.replace(/<!--.*?-->/g, '');
const noop = () => {};

describe('Settings › Areas', () => {
	const areas = [
		{ id: 'a1', name: 'Home', color: '#16a34a', icon: '', habits: 2, tasks: 1 },
		{ id: 'a2', name: 'Work', color: '#dc2626', icon: 'W', habits: 0, tasks: 0 }
	];
	it('gives each Area its grip, its name to tap, Colour and icon, and Delete, with New Area at the end', () => {
		const b = html(Areas, { areas });
		for (const n of ['Home', 'Work']) {
			expect(b).toContain(`aria-label="Move ${n}"`);
			expect(b).toContain(`aria-label="Delete ${n}"`);
		}
		expect(b).toContain('Colour and icon');
		expect(b).toContain('2 habits and 1 Task');
		expect(b).toContain('Nothing in it yet');
		expect(b).toContain('<span>New Area</span>');
	});
	it('with none, says how to add the first', () => {
		expect(html(Areas, { areas: [] })).toMatch(/Add your first, such as \w+, with New Area above\./);
	});
});

describe('Settings › App icon shortcuts', () => {
	const habits = ['Read', 'Walk', 'Stretch', 'Write', 'Call'].map((name, i) => ({ id: `h${i}`, name }));
	it('lists the pinned in order, each with Take out, and adds from the rest while there is room', () => {
		const b = html(Shortcuts, { pinned: ['h1', 'h0'], habits });
		expect(b.indexOf('>Walk<')).toBeLessThan(b.indexOf('>Read<'));
		expect(b).toContain('aria-label="Take out Walk"');
		expect(b).toContain('2 of 4 places left.');
		// A menu that adds one when it is pressed, never a select that adds one as the arrows pass it.
		expect(b).not.toContain('<select');
		const menu = b.match(/aria-haspopup="menu"[^>]*>Add a habit<\/button> <div class="menu start" role="menu"[^>]*>(.*?)<\/div>/)?.[1];
		expect(menu).toContain('<span class="menu-label">Stretch</span>');
		expect(menu).not.toContain('<span class="menu-label">Walk</span>');
	});
	it('says the menu is full instead of taking the oldest out', () => {
		const b = html(Shortcuts, { pinned: ['h0', 'h1', 'h2', 'h3'], habits });
		expect(b).toContain('The menu holds 4. Take one out to add another.');
		expect(b).not.toContain('>Add a habit<');
	});
	it('with no habit a quick log logs, says which ones can be put here', () => {
		expect(html(Shortcuts, { pinned: [], habits: [] })).toContain('Add a habit to build first');
	});
});

describe('Settings › Vacation', () => {
	const today = '2026-12-05';
	it('makes each vacation a line of its own; one under way can end today', () => {
		const b = html(Vacations, { today, vacations: [{ id: 'v1', start: '2026-12-01', end: '2026-12-10', note: 'Trip' }, { id: 'v2', start: '2026-11-01', end: '2026-11-03', note: null }] });
		expect(b).toContain('id="line-vac-v1"');
		expect(b).toContain('Under way.');
		expect(b).toContain('Over.');
		expect(b).toMatch(/placeholder="Optional, such as [^"]+"/);
	});
});

describe('Settings › Parts of the day', () => {
	it('offers ready parts that fit, and puts a gone part back, naming its habits', () => {
		const b = html(Parts, { ranges: [], used: ['Evening'], habits: [{ id: 'h1', name: 'Read', range: 'Evening' }], onsave: noop });
		expect(b).toContain('aria-label="Add Morning, 06:00 to 10:00"');
		expect(b).toContain('Put Evening back');
		expect(b).toContain('<a href="/habits/h1">Read</a>');
	});
});

describe('Settings › Starter packs', () => {
	it('says what each pack brings, and what you have already', () => {
		const b = html(Packs, { packs: [], have: { units: [], groupings: [{ name: 'Muscle groups' }], measures: [], taskTypes: [] } });
		expect(b).toContain('What Gym brings');
		expect(b).toContain('yours is kept');
	});
});

