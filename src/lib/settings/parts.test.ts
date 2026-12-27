// The Settings lines that build things, drawn as a first visit sees them: Areas kept whatever the lists are grouped by,
// the app icon's menu with what waits off it, vacations changed where they stand, ready parts of the day in its order,
// groupings in theirs, and what a pack brings.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import Areas from './Areas.svelte';
import Groupings from './Groupings.svelte';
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
	it('gives each Area its grip, its name to tap, and a ⋯ with Colour and icon and Delete, with New Area at the end', () => {
		const b = html(Areas, { areas });
		for (const n of ['Home', 'Work']) {
			expect(b).toContain(`aria-label="Move ${n}"`);
			const menu = b.match(new RegExp(`aria-label="More for ${n}"[^>]*>.*?</button> <div class="menu" role="menu"[^>]*>(.*?)</div>`))?.[1];
			expect(menu?.match(/<span class="menu-label">([^<]+)<\/span>/g)).toEqual(['<span class="menu-label">Colour and icon</span>', '<span class="menu-label">Delete</span>']);
		}
		// The row has no verbs of its own: its acts are in the ⋯.
		expect(b).not.toContain('class="quiet verb"');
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
		expect(b).toMatch(/aria-label="More for Walk"[^>]*>.*?<\/button> <div class="menu" role="menu"[^>]*><button[^>]*><span class="menu-label">Take out<\/span>/);
		expect(b).toContain('2 of 4 places left.');
		// A menu that adds one when it is pressed, never a select that adds one as the arrows pass it; its button is the
		// ghost slot ending the list.
		expect(b).not.toContain('<select');
		const menu = b.match(/<button type="button" class="ghost-slot se-add"[^>]*aria-haspopup="menu"[^>]*><span aria-hidden="true">\+<\/span><span>Add a habit<\/span><\/button> <div class="menu start" role="menu"[^>]*>(.*?)<\/div>/)?.[1];
		expect(menu).toContain('<span class="menu-label">Stretch</span>');
		expect(menu).not.toContain('<span class="menu-label">Walk</span>');
	});
	it('says the menu is full instead of taking the oldest out', () => {
		const b = html(Shortcuts, { pinned: ['h0', 'h1', 'h2', 'h3'], habits });
		expect(b).toContain('The menu holds 4. Take one out to add another.');
		expect(b).not.toContain('>Add a habit<');
	});
	it('names an archived one under the list, holding no place, with Take out', () => {
		const b = html(Shortcuts, { pinned: ['h0', 'gym', 'h1'], habits, waiting: [{ id: 'gym', name: 'Gym', deleted: false }] });
		expect(b).toContain('2 of 4 places left.');
		expect(b).toContain('Archived, so it is off the menu and holds no place.');
		expect(b).toMatch(/aria-label="More for Gym"[^>]*>.*?<\/button> <div class="menu" role="menu"[^>]*><button[^>]*><span class="menu-label">Take out<\/span>/);
	});
	it('with no habit a quick link logs, says which ones can be put here', () => {
		const b = html(Shortcuts, { pinned: [], habits: [] });
		expect(b).toContain('Add a habit first');
		expect(b).toContain('A group can’t');
	});
	it('says what a tap on a habit to break logs, and its ⋯ offers the other', () => {
		const b = html(Shortcuts, { pinned: ['s1'], habits: [{ id: 's1', name: 'Snacks', iconTap: 'slip' }] });
		expect(b).toContain('A tap logs a slip.');
		expect(b).toContain('Count a resisted craving instead');
		const c = html(Shortcuts, { pinned: ['s1'], habits: [{ id: 's1', name: 'Snacks', iconTap: 'resisted' }] });
		expect(c).toContain('A tap counts a resisted craving.');
		expect(c).toContain('Log a slip instead');
	});
});

describe('Settings › Vacation', () => {
	const today = '2026-12-05';
	it('makes each vacation a line of its own, and ends them with the Plan a vacation slot', () => {
		const b = html(Vacations, { today, vacations: [{ id: 'v1', start: '2026-12-01', end: '2026-12-10', note: 'Trip' }, { id: 'v2', start: '2026-11-01', end: '2026-11-03', note: null }] });
		expect(b).toContain('id="line-vac-v1"');
		expect(b).toContain('Under way.');
		expect(b).toContain('Over.');
		// The new one's dates open in the slot's place when it is pressed.
		expect(b).toMatch(/<button type="button" class="ghost-slot se-add" id="vac-add"><span aria-hidden="true">\+<\/span><span>Plan a vacation<\/span><\/button>$/);
		expect(b).not.toContain('id="vac-from"');
	});
});

describe('Settings › Parts of the day', () => {
	it('offers ready parts that fit, and puts a gone part back, naming its habits', () => {
		const b = html(Parts, { ranges: [], used: ['Evening'], habits: [{ id: 'h1', name: 'Read', range: 'Evening' }], onsave: noop });
		expect(b).toContain('aria-label="Add Morning, 06:00 to 10:00"');
		expect(b).toContain('Put Evening back');
		expect(b).toContain('<a href="/habits/h1">Read</a>');
	});
	it('shows the parts in the order of the day from when it starts, and says they stay so', () => {
		const ranges = [
			{ name: 'Evening', start: '18:00', end: '22:00' },
			{ name: 'Late', start: '02:00', end: '04:00' },
			{ name: 'Morning', start: '06:00', end: '10:00' }
		];
		const b = html(Parts, { ranges, dayStart: '04:00', used: [], onsave: noop });
		const at = (n: string) => b.indexOf(`aria-label="Name of ${n}"`);
		expect(at('Morning')).toBeLessThan(at('Evening'));
		expect(at('Evening')).toBeLessThan(at('Late'));
		expect(b).toContain('The parts stay in the order of the day, from 04:00');
	});
});

describe('Settings › Groupings', () => {
	const tags = { id: 'tags', name: 'Tags', one: 'tag', levels: [{ id: 1, name: 'main', weight: 1 }] };
	const skills = { id: 'skills', name: 'Skills', one: 'skill', levels: [{ id: 1, name: 'main', weight: 1 }] };
	it('gives each grouping a grip once there are two, and says what the first is for', () => {
		const b = html(Groupings, { groupings: [tags, skills], tags: [], onsave: noop });
		expect(b).toContain('aria-label="Move Tags"');
		expect(b).toContain('aria-label="Move Skills"');
		expect(b).toContain('Drag or tap a grouping’s ⠿ to reorder; a member typed on a Task’s page goes to the first, Tags.');
	});
	it('with one, has nothing to move', () => {
		const b = html(Groupings, { groupings: [tags], tags: [], onsave: noop });
		expect(b).not.toContain('aria-label="Move Tags"');
		expect(b).not.toContain('goes to the first');
	});
});

describe('Settings › Starter packs', () => {
	it('says what each pack brings, and what you have already', () => {
		const b = html(Packs, { packs: [], have: { units: [], groupings: [{ name: 'Muscle groups' }], measures: [], taskTypes: [] } });
		expect(b).toContain('What Gym brings');
		expect(b).toContain('yours is kept');
	});
});

