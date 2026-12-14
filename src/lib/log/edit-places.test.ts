// Change the plan's list: a Task's acts are in its ⋯ (the row's one trailing control), its rows fold on its shelf, and
// the list ends in the ghost slot.
import { describe, expect, it } from 'vitest';
import { render } from 'svelte/server';
import EditPlaces, { type EditPlace } from './EditPlaces.svelte';

const noop = () => {};
const place = (o: Partial<EditPlace>): EditPlace => ({
	id: 's1',
	name: 'Squat',
	task: 't1',
	replace: null,
	numbers: [{ id: 'sets', text: '3 sets', label: 'Sets', kind: 'count' }],
	rows: [],
	...o
});
const rows = [{ key: 's1', name: 'Squat', one: 'set', many: 'sets', fields: [], sets: [{ values: {}, done: false }], previous: [] }];
const html = (places: EditPlace[], open: string | null = null) =>
	render(EditPlaces, { props: { places, open, onorder: noop, onname: noop, onnumber: noop, onrows: noop, onremove: noop, onadd: noop, onreplace: noop } }).body;

describe('Change the plan', () => {
	it('puts Replace… and Remove in one ⋯, with no verbs of their own on the row', () => {
		const out = html([place({ replace: 'Squat' })]);
		expect(out).toMatch(/aria-label="More for Squat"/);
		expect(out).not.toMatch(/>Replace…<\/button>/);
		expect(out).not.toMatch(/class="quiet verb"[^>]*>Remove</);
	});
	it("folds a Task's rows on its shelf, open for the Task being logged", () => {
		const shut = html([place({ rows: structuredClone(rows) })]);
		expect(shut).toMatch(/class="shelf-fold meta"[^>]*aria-expanded="false"[^>]*>.*Sets in this log<\/button>/s);
		expect(shut).not.toMatch(/aria-label="Sets of Squat"/);
		const open = html([place({ rows: structuredClone(rows) })], 's1');
		expect(open).toMatch(/aria-expanded="true"/);
		expect(open).toMatch(/aria-label="Sets of Squat"/);
	});
	it('gives a Task with no rows no shelf', () => {
		expect(html([place({})])).not.toMatch(/class="shelf"/);
	});
	it('ends in the ghost slot', () => {
		expect(html([place({})])).toMatch(/class="ghost-slot add[^"]*"[^>]*aria-label="Add a Task, from now on"/);
	});
});
