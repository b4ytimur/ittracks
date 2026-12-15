// Settings › Task types as a first visit sees it: each type a line to open, the Add a type slot to make one, and where else a type
// comes from, with a link to the Library.
import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
// The page's units: the starter ones, as a new account has.
vi.mock('$app/state', () => ({ page: { data: {} } }));
import TaskTypes from './settings/TaskTypes.svelte';
import { PACKS } from './packs';
import { PLAIN_TASK_TYPES, type TaskType } from './task-types';

const html = (props: Record<string, unknown>) => (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(TaskTypes, { props }).body.replace(/<!--.*?-->/g, '');

it('lists a pack’s type and one’s own, ends in the Add a type slot, and points to the Library for saving a Task’s fields', () => {
	const strength = PACKS.find((p) => p.id === 'gym')!.types[0];
	const mine: TaskType = { key: 'user-swim', name: 'Swim', description: 'Laps', restTimerEnabled: false, metrics: [{ name: 'Laps', type: 'count', unit: '', repeats: true, step: 1 }] };
	const b = html({ types: [strength, mine], plain: PLAIN_TASK_TYPES, onsave: () => {} });
	expect(b).toContain('>Strength<');
	expect(b).toContain('>Swim<');
	expect(b).toContain('Laps. One row is an entry.');
	expect(b).toContain('One row is a set, with a rest clock between two.');
	expect(b).toMatch(/<button type="button" class="ghost-slot se-add[^"]*" id="type-add"><span aria-hidden="true">\+<\/span><span>Add a type<\/span><\/button>/);
	expect(b).toContain('Always there: Count, Timed, Yes or no.');
	expect(b).toContain('href="/library"');
	expect(b).not.toContain('to change one’s fields');
});

it('with no types of one’s own, still ends in the Add a type slot', () => {
	const b = html({ types: [], plain: PLAIN_TASK_TYPES, onsave: () => {} });
	expect(b).toMatch(/<button type="button" class="ghost-slot se-add[^"]*" id="type-add"><span aria-hidden="true">\+<\/span><span>Add a type<\/span><\/button>/);
	expect(b).not.toContain('se-sub');
});
