// The log on a phone: a place in sets is a table with every set in sight, a place that is one thing to answer is a row,
// and each has a circle that logs it.
import { describe, expect, it, vi } from 'vitest';
import { createRawSnippet, type Component, type ComponentProps } from 'svelte';
import { render } from 'svelte/server';
import Place from './Place.svelte';
import PlaceRow from './PlaceRow.svelte';
import SetEntry from './SetEntry.svelte';
import SetMarks from './SetMarks.svelte';
import SetTable from './SetTable.svelte';
import { cellsOf, partOf, rowMark, rowName, type LogField, type RowState } from './run';
import { KIND } from '../set-kind';

vi.mock('$app/state', () => ({ page: { data: {} } }));

const noop = () => {};
const children = createRawSnippet(() => ({ render: () => '<i>sheet</i>' }));
const draw = <P extends Record<string, unknown>>(c: Component<P>, props: P) => render(c as Component<Record<string, unknown>>, { props }).body.replace(/<!--.*?-->/g, '');
const field = (o: Partial<LogField>): LogField => ({ id: 'w', name: 'Weight', type: 'number', unit: 'kg', prefill: 'last', choices: null, step: 2.5, required: false, ...o });
const fields = [field({}), field({ id: 'r', name: 'Reps', type: 'count', unit: null, step: 1 })];
const set = (w: number, r: number, done = false): RowState => ({ done, values: { w, r } });
const rowsOf = (sets: RowState[]) => sets.map((s, k) => ({ done: s.done, cells: cellsOf(fields, s.values), name: rowName(sets, k, 'set'), mark: rowMark(sets, k), part: !!partOf(sets, k) }));
const many = (b: string, re: RegExp) => (b.match(re) ?? []).length;

describe('a place in sets', () => {
	const table = (o: Partial<ComponentProps<typeof SetTable>> = {}) =>
		draw(SetTable, { id: 's1', name: 'Squat', last: 'Last 3 × 80 kg × 5', rows: rowsOf([set(82.5, 5, true), set(82.5, 5)]), onopen: noop, ontick: noop, children, ...o });
	it('shows every set with its values in boxes and a circle', () => {
		const b = table();
		expect(many(b, /class="lg-cell num/g)).toBe(4);
		expect(b).toContain('aria-label="Set 2 of Squat: Weight, 82.5 kg"');
		expect(b).toContain('Last 3 × 80 kg × 5');
		expect(many(b, /<button[^>]*log-act/g)).toBe(1);
		expect(many(b, /<button[^>]*log-undo/g)).toBe(1);
		expect(b).toMatch(/aria-label="Done: set 1 of Squat. Undo"/);
	});
	it('shows a drop under its set, with an arrow in place of a number', () => {
		const b = table({ rows: rowsOf([set(80, 5, true), { ...set(65, 6), values: { ...set(65, 6).values, [KIND]: 'drop' } }, set(80, 5)]) });
		expect(b).toContain('aria-label="Set 1, drop of Squat: Weight, 65 kg"');
		expect(b).toContain('aria-label="Set 2 of Squat: Weight, 80 kg"');
		expect(b).toMatch(/<li class="part"><span class="meta num" aria-hidden="true">↓<\/span>/);
	});
	it('only shows what was done on a day that is only looked at', () => {
		const b = table({ live: false });
		expect(many(b, /<button[^>]*log-act/g)).toBe(0);
		expect(many(b, /<button[^>]*log-undo/g)).toBe(0);
	});
});

describe('a place that is one thing to answer', () => {
	it('is a row whose name opens its sheet, with a circle beside it', () => {
		const b = draw(PlaceRow, { id: 'p1', name: 'Walk', line: '25 min', circle: { act: { label: 'Done', onselect: noop } }, onopen: noop, children });
		expect(b).toMatch(/<li data-place="p1"/);
		expect(b).toMatch(/<button type="button" class="name" aria-haspopup="dialog">Walk<\/button>/);
		expect(b).toContain('25 min');
		expect(many(b, /<button[^>]*log-act/g)).toBe(1);
	});
	it('has no circle where it only holds others', () => {
		expect(draw(PlaceRow, { id: 'p1', name: 'Stretching', onopen: noop, children })).not.toMatch(/log-act|log-undo/);
	});
});

describe("a place's sheet", () => {
	it('marks its sets, says which one is open, and adds one', () => {
		const b = draw(SetMarks, { rows: [{ done: true }, { done: false }], open: 1, onopen: noop, onadd: noop });
		expect(b).toMatch(/aria-label="Set 1, done"/);
		expect(b).toMatch(/aria-current="step"[^>]*aria-label="Set 2"/);
		expect(b).toMatch(/aria-label="Add a set"/);
		expect(draw(SetMarks, { rows: [{ done: false }], open: 0, onopen: noop })).not.toContain('lg-mark-add');
	});
	it('has the open set with large numbers and one act, and leaves which set it is to its own head', () => {
		const sets = [set(82.5, 5, true), set(82.5, 5)];
		const props: ComponentProps<typeof SetEntry> = { name: 'Squat', fields, sets, base: structuredClone(sets), previous: [], open: 1, stage: 'run', toFinish: false, logged: null, targetOf: () => undefined, onopen: noop, ondone: noop, onvalue: noop, onfinish: noop };
		expect(draw(SetEntry, props)).toContain('Set 2 of 2');
		const b = draw(SetEntry, { ...props, head: false });
		expect(b).not.toContain('Set 2 of 2');
		expect(b).toMatch(/class="lg-act primary"/);
		expect(b).toContain('Done set 2');
	});
});

describe('a place with no rows', () => {
	it('opens in a finished log, where it only offers to add one', () => {
		const b = draw(Place, {
			name: 'Pull-up', words: { one: 'set', many: 'sets' }, fields, sets: [], base: [], previous: [], head: '0 sets', recap: '', open: -1, folded: false, stage: 'correct', toFinish: true, logged: null, menu: [],
			targetOf: () => undefined, onopen: noop, onunfold: noop, ondone: noop, ontick: noop, onvalue: noop, onadd: noop, onremove: noop, onfinish: noop
		} as ComponentProps<typeof Place>);
		expect(b).toContain('Add set');
		expect(b).not.toMatch(/lg-open|Remove set/);
	});
});
