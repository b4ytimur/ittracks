// What an open page knows after a save, when another device changed the same thing meanwhile.
import { expect, it } from 'vitest';
import { TASK_CHILDREN } from './child-sets';
import { knownAfter, same } from './known';

const page = { name: 'Read', notes: '', metrics: [{ id: 'a', name: 'Pages' }], order: { a: 1, b: [1, 2] } };
type Page = typeof page;
const after = (known: Page, set: Partial<Page>, before: Page, form: Page = { ...before, ...set }) => knownAfter(known, set, { before, form }, TASK_CHILDREN);

it('is all of what the server has while nothing changed elsewhere, also what the save changed besides', () => {
	expect(after(page, { notes: 'x' }, page, { ...page, notes: 'as kept', order: { a: 2, b: [] } })).toEqual({ ...page, notes: 'as kept', order: { a: 2, b: [] } });
	const turned = { ...page, order: { b: [1, 2], a: 1 } };
	expect(after(page, { notes: 'x' }, turned, { ...turned, order: { a: 2, b: [] } }).order).toEqual({ a: 2, b: [] });
});

it('is not what changed elsewhere, until the page has saved that field itself', () => {
	const elsewhere = { ...page, name: 'Read more' };
	const known = after(page, { notes: 'x' }, elsewhere);
	expect(known).toEqual({ ...page, notes: 'x' });
	expect(after(known, { name: 'Mine' }, { ...elsewhere, notes: 'x' })).toEqual({ ...page, name: 'Mine', notes: 'x' });
});

it('stands when two answers come in the other order', () => {
	const first = { ...page, name: 'New' };
	const known = after(after(page, { notes: 'x' }, first), { name: 'New' }, page);
	expect(known).toEqual({ ...page, name: 'New', notes: 'x' });
});

it('has the children added elsewhere, but not another change to the list', () => {
	const added = { ...page, metrics: [...page.metrics, { id: 'b', name: 'Minutes' }] };
	expect(after(page, { notes: 'x' }, added).metrics).toEqual(added.metrics);
	const renamed = { ...page, metrics: [{ id: 'a', name: 'Leaves' }, { id: 'b', name: 'Minutes' }] };
	expect(after(page, { notes: 'x' }, renamed).metrics).toEqual(page.metrics);
	expect(after(page, { notes: 'x' }, { ...page, metrics: [] }).metrics).toEqual(page.metrics);
});

it('compares values whatever order their keys are in', () => {
	expect([same({ a: 1, b: 2 }, { b: 2, a: 1 }), same([1, 2], [2, 1]), same(undefined, null)]).toEqual([true, false, true]);
});
