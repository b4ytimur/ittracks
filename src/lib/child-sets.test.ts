import { describe, expect, it } from 'vitest';
import { HABIT_CHILDREN, keepAddedElsewhere, loadedIds, onlyLoaded, takeAddedElsewhere, TASK_CHILDREN, withAddedElsewhere } from './child-sets';

const habit = (variants: { id: string; slots: string[] }[]) => ({ name: 'Gym', variants: variants.map((v) => ({ id: v.id, name: v.id, slots: v.slots.map((id) => ({ id })) })) });
const shape = (f: ReturnType<typeof habit>) => f.variants.map((v) => [v.id, v.slots.map((s) => s.id)]);

describe('a save of a set of children', () => {
	it('knows the ids the editor loaded, nested lists too', () => {
		expect(loadedIds(habit([{ id: 'A', slots: ['a1', 'a2'] }, { id: 'B', slots: [] }]), HABIT_CHILDREN)).toEqual({ variants: ['A', 'B'], slots: ['a1', 'a2'] });
		expect(loadedIds({ metrics: [{ id: 'm' }], parts: [{ id: 'p', kind: 'step' }] }, TASK_CHILDREN)).toEqual({ metrics: ['m'], parts: ['p'] });
	});

	it('keeps what another device added since the editor opened, and takes away what the editor took away', () => {
		const opened = habit([{ id: 'A', slots: ['a1', 'a2'] }]);
		const loaded = loadedIds(opened, HABIT_CHILDREN);
		// Here: a2 taken away. Elsewhere, meanwhile: a3 added to A, and a whole Variant B.
		const submitted = habit([{ id: 'A', slots: ['a1'] }]);
		const current = habit([
			{ id: 'A', slots: ['a1', 'a2', 'a3'] },
			{ id: 'B', slots: ['b1'] }
		]);
		expect(shape(keepAddedElsewhere(submitted, current, loaded, HABIT_CHILDREN))).toEqual([
			['A', ['a1', 'a3']],
			['B', ['b1']]
		]);
		// Nothing changed in place.
		expect(shape(submitted)).toEqual([['A', ['a1']]]);
	});

	it('keeps the edited version of a child both have', () => {
		const loaded = { metrics: ['m'] };
		const r = keepAddedElsewhere({ metrics: [{ id: 'm', name: 'Mine' }] }, { metrics: [{ id: 'm', name: 'Theirs' }, { id: 'n', name: 'New' }] }, loaded, TASK_CHILDREN);
		expect(r.metrics).toEqual([
			{ id: 'm', name: 'Mine' },
			{ id: 'n', name: 'New' }
		]);
	});

	it('sees what a list was before children were added to it', () => {
		const now = habit([
			{ id: 'A', slots: ['a1', 'a3'] },
			{ id: 'B', slots: ['b1'] }
		]);
		expect(shape(onlyLoaded(now, { variants: ['A'], slots: ['a1'] }, HABIT_CHILDREN))).toEqual([['A', ['a1']]]);
	});

	it('takes a change to a list that grew elsewhere since, and asks about any other change', () => {
		const same = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
		const [list] = HABIT_CHILDREN;
		const was = habit([{ id: 'A', slots: ['a1', 'a2'] }]).variants;
		const set = habit([{ id: 'A', slots: ['a2'] }]).variants;
		const grew = habit([{ id: 'A', slots: ['a1', 'a2', 'a3'] }]).variants;
		expect(shape({ name: '', variants: withAddedElsewhere(list, set, was, grew, same) as typeof set })).toEqual([['A', ['a2', 'a3']]]);
		// a2 taken away elsewhere, or A renamed there: asked.
		expect(withAddedElsewhere(list, set, was, habit([{ id: 'A', slots: ['a1'] }]).variants, same)).toBeUndefined();
		expect(withAddedElsewhere(list, set, was, [{ ...was[0], name: 'Other' }], same)).toBeUndefined();
		// A Slot moved to another Variant elsewhere: asked too.
		const moved = habit([
			{ id: 'A', slots: ['a1'] },
			{ id: 'B', slots: ['a2'] }
		]).variants;
		expect(withAddedElsewhere(list, set, was, moved, same)).toBeUndefined();
	});

	it('shows on the page what the server kept, and never puts back what the page took away', () => {
		const started = { metrics: [{ id: 'm' }, { id: 'gone' }], parts: [] };
		const sent = { metrics: [{ id: 'm' }] };
		const page = { name: 'Row', metrics: [{ id: 'm' }, { id: 'typing' }], parts: [] };
		const server = { name: 'Row', metrics: [{ id: 'm' }, { id: 'gone' }, { id: 'n' }], parts: [{ id: 'p' }] };
		// `gone` is still on the server here (another save of it under way): the page took it away, so it stays away.
		expect(takeAddedElsewhere(page, server, [started, sent], TASK_CHILDREN)).toEqual({ name: 'Row', metrics: [{ id: 'm' }, { id: 'typing' }, { id: 'n' }], parts: [{ id: 'p' }] });
		expect(takeAddedElsewhere(page, { metrics: [{ id: 'm' }] }, [started, sent], TASK_CHILDREN)).toBeNull();
	});
});
