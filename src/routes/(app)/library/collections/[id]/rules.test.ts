// What a Collection's page works out before it saves.
import { expect, it } from 'vitest';
import { caught, draftOf, found, hasRule, NAME_MAX, problemOf, ruleTag, tasksChange } from './rules';

const tasks = [
	{ id: 'a', name: 'Morning walk', tags: [{ name: 'Outdoors', level: 2 }], areaId: 'health' },
	{ id: 'b', name: 'Read', tags: [{ name: 'focus', level: 3 }], areaId: 'mind' },
	{ id: 'c', name: 'Evening walk', tags: [{ name: 'outdoors', level: 1 }, { name: 'Focus', level: 1 }], areaId: null }
];
const none = { tags: [], areaId: null, text: '' };

it('catches nothing until it has a rule, then every Task that matches all of it', () => {
	expect(hasRule(none)).toBe(false);
	expect(caught(tasks, none)).toEqual([]);
	expect(caught(tasks, { ...none, tags: ['OUTDOORS'] }).map((t) => t.id)).toEqual(['a', 'c']);
	expect(caught(tasks, { ...none, tags: ['outdoors', 'focus'] }).map((t) => t.id)).toEqual(['c']);
	expect(caught(tasks, { ...none, text: ' Walk ', areaId: 'health' }).map((t) => t.id)).toEqual(['a']);
});

it('says what stops it from saving, as what to do', () => {
	expect(problemOf({ name: ' ', smart: false, filter: none })).toMatch(/^Name/);
	expect(problemOf({ name: 'x'.repeat(NAME_MAX + 1), smart: false, filter: none })).toMatch(/fewer/);
	expect(problemOf({ name: 'Walks', smart: true, filter: none })).toMatch(/rule/);
	expect(problemOf({ name: 'Walks', smart: true, filter: { ...none, text: 'walk' } })).toBe('');
});

it('finds Tasks by name, tag or Area', () => {
	const area = (id: string | null) => ({ health: 'Health', mind: 'Mind' })[id ?? ''] as string | undefined;
	expect(found(tasks, '', area)).toHaveLength(3);
	expect(found(tasks, 'focus', area).map((t) => t.id)).toEqual(['b', 'c']);
	expect(found(tasks, 'heal', area).map((t) => t.id)).toEqual(['a']);
});

it('takes a typed tag in the spelling a Task has, once', () => {
	expect(ruleTag(' outdoors ', ['Outdoors'], [])).toBe('Outdoors');
	expect(ruleTag('new one', ['Outdoors'], [])).toBe('new one');
	expect(ruleTag('OUTDOORS', ['Outdoors'], ['Outdoors'])).toBe('');
	expect(ruleTag('  ', [], [])).toBe('');
});

it('sends the whole Tasks line, so going Smart and back keeps the picked Tasks', () => {
	const picked = draftOf({ name: 'Walks', parentId: null, filter: null, taskIds: ['a', 'c'] });
	const smart = { ...picked, smart: true, filter: { ...none, tags: ['Outdoors'] } };
	const one = tasksChange(smart, picked)!;
	expect(one.set).toEqual({ smart: true, filter: smart.filter, taskIds: ['a', 'c'] });
	// Its Undo puts the picks back, not only the switch.
	expect(one.was).toEqual({ smart: false, filter: none, taskIds: ['a', 'c'] });
	// The server keeps no picks for a smart one, so Hand-picked again sends them.
	const saved = { ...picked, ...one.set };
	expect(tasksChange({ ...saved, smart: false }, saved)!.set).toMatchObject({ smart: false, taskIds: ['a', 'c'] });
	// A rule kept aside while Hand-picked, or picks kept aside while Smart, change nothing.
	expect(tasksChange({ ...picked, filter: smart.filter }, picked)).toBeNull();
	expect(tasksChange({ ...smart, taskIds: [] }, smart)).toBeNull();
	expect(tasksChange({ ...picked, taskIds: ['a'] }, picked)!.set.taskIds).toEqual(['a']);
});

it('edits a stored Collection with an empty rule kept ready for Smart', () => {
	expect(draftOf({ name: 'A', parentId: null, filter: null, taskIds: ['a'] })).toEqual({ name: 'A', parentId: null, smart: false, filter: none, taskIds: ['a'] });
	expect(draftOf({ name: 'B', parentId: 'p', filter: { tags: ['x'], areaId: null, text: '' }, taskIds: [] }).smart).toBe(true);
});
