import { describe, expect, it } from 'vitest';
import { cut, isDocCell, join, type Doc } from './doc';

const doc: Doc = {
	col: 'data',
	rules: { zone: { local: 'where it is' }, unit: 'whole', layouts: 'keys', views: { parts: { start: 'whole', open: 'keys', saved: { items: 'id' } } } },
	read: (raw) => ({ unit: 'kg', ...raw, views: { start: 'today', open: {}, saved: [{ id: 'given' }], ...(raw.views as object) } })
};
const list = '["views","saved"]';
const item = (id: string) => `["views","saved","${id}"]`;

describe('cut', () => {
	it('gives nothing for what the app assumes, written out or not', () => {
		expect(cut(doc, {})).toEqual({});
		expect(cut(doc, { zone: 'Europe/Berlin', unit: 'kg', views: { start: 'today', saved: [{ id: 'given' }] } })).toEqual({});
	});
	it('gives one cell for each thing someone set', () => {
		expect(cut(doc, { unit: 'lb', layouts: { h1: 'all' }, views: { open: { today: 'v1' }, saved: [{ id: 'v1', n: 1 }, { id: 'given' }] } })).toEqual({
			'["unit"]': ['lb'],
			'["layouts","h1"]': ['all'],
			'["views","open","today"]': ['v1'],
			[item('v1')]: [{ id: 'v1', n: 1 }],
			[list]: [['v1', 'given']]
		});
	});
	it('says so where something assumed was taken out', () => {
		expect(cut(doc, { views: { saved: [] } })).toEqual({ [item('given')]: [], [list]: [[]] });
	});
});

describe('join', () => {
	const back = (raw: Record<string, unknown>, cells: Record<string, unknown>) => cut(doc, join(doc, raw, { ...cut(doc, raw), ...cells }));
	it('puts cells where they were cut from', () => {
		const raw = { unit: 'lb', layouts: { h1: 'all', h2: 'all' }, views: { start: 'week', open: { today: 'v1' }, saved: [{ id: 'v2' }, { id: 'v1', n: 1 }] } };
		expect(join(doc, {}, cut(doc, raw))).toEqual(raw);
	});
	it('leaves alone what stays on the device and what it has no rule for', () => {
		expect(join(doc, { zone: 'Europe/Berlin', old: 1, views: { older: 2 } }, { '["unit"]': ['lb'], '["zone"]': ['UTC'], '["views","start"]': ['week'], '["new","er"]': [3] })).toEqual({
			zone: 'Europe/Berlin',
			old: 1,
			unit: 'lb',
			views: { older: 2, start: 'week' }
		});
	});
	it('goes back to what the app starts with', () => {
		expect(back({ unit: 'lb', layouts: { h1: 'all' } }, { '["unit"]': null, '["layouts","h1"]': null })).toEqual({});
	});
	it('writes out what the app starts with, where it would read a gap as something else', () => {
		const gaps: Doc = { ...doc, read: (raw) => ({ views: raw.views ? { start: 'list', ...(raw.views as object) } : { start: 'today' } }) };
		expect(cut(gaps, join(gaps, { views: { start: 'week' } }, {}))).toEqual({});
		expect(cut(gaps, join(gaps, {}, { '["views","open","today"]': ['v1'] }))).toEqual({ '["views","open","today"]': ['v1'] });
	});
	it('tells empty from not set', () => {
		for (const raw of [{ layouts: {} }, {}, { views: { saved: [] } }, { views: { open: {} } }]) {
			expect(join(doc, { layouts: { h1: 'all' } }, cut(doc, raw)).layouts).toEqual(raw.layouts);
			expect(cut(doc, join(doc, { layouts: { h1: 'all' }, views: { open: { today: 'v1' } } }, cut(doc, raw)))).toEqual(cut(doc, raw));
		}
	});
	it('orders a list as its cell says, with the things that names not after them', () => {
		const saved = (cells: Record<string, unknown>) => ((join(doc, {}, cells).views as { saved: { id: string }[] }).saved).map((x) => x.id);
		const all = { [item('c')]: [{ id: 'c' }], [item('a')]: [{ id: 'a' }], [item('b')]: [{ id: 'b' }] };
		expect(saved({ ...all, [list]: [['b', 'gone', 'given']] })).toEqual(['b', 'given', 'a', 'c']);
		expect(saved(all)).toEqual(['given', 'a', 'b', 'c']);
	});
	it('leaves out what the app had stopped reading, once what it points at is there again', () => {
		const pointing: Doc = {
			...doc,
			read: (raw) => {
				const { open, saved, ...views } = doc.read(raw).views as { open: Record<string, string>; saved: { id: string }[] };
				return { views: { ...views, saved, open: Object.fromEntries(Object.entries(open).filter(([, id]) => saved.some((x) => x.id === id))) } };
			}
		};
		const gone = { views: { open: { habits: 'a' }, saved: [{ id: 'b' }] } };
		const back = cut(pointing, { views: { open: {}, saved: [{ id: 'a' }, { id: 'b' }] } });
		expect(cut(pointing, join(pointing, gone, back))).toEqual(back);
		const open = cut(pointing, { views: { open: { habits: 'b' }, saved: [{ id: 'a' }, { id: 'b' }] } });
		expect(cut(pointing, join(pointing, gone, open))).toEqual(open);
	});
	it('does not write out what is still only assumed', () => {
		expect(join(doc, { views: {} }, { '["views","start"]': ['week'] })).toEqual({ views: { start: 'week' } });
	});
});

describe('a cell that arrives', () => {
	it('is a path and one value, or none', () => {
		for (const [cell, value] of [['["a"]', null], ['["a","b"]', []], ['["a"]', [{ b: [1] }]]] as const) expect(isDocCell(cell, value)).toBe(true);
		for (const [cell, value] of [['a', null], ['[]', null], ['[1]', null], ['["a", "b"]', null], ['["__proto__","x"]', [1]], ['["a"]', 1], ['["a"]', [1, 2]], ['["a"]', [Infinity]], ['["a"]', [JSON.parse('{"__proto__":1}')]]] as const) expect(isDocCell(cell, value), cell).toBe(false);
		expect(isDocCell('["a"]', [JSON.parse('['.repeat(5000) + ']'.repeat(5000))])).toBe(false);
	});
});
