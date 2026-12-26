import { describe, expect, it } from 'vitest';
import { merge, same } from './merge';

const t = (id: string, more: Record<string, unknown> = {}) => ({ id, name: id, light: { page: '#fff', card: '#eee' }, ...more });

describe('two changes from the same start', () => {
	it('keeps both when they touch different parts', () => {
		const base = [t('a'), t('b')];
		const mine = [t('a', { light: { page: '#111', card: '#eee' } }), t('b')];
		const theirs = [t('a', { light: { page: '#fff', card: '#222' } }), t('b', { name: 'B' })];
		expect(merge(base, mine, theirs)).toEqual({ value: [t('a', { light: { page: '#111', card: '#222' } }), t('b', { name: 'B' })], clash: false });
	});
	it('puts back one that was taken out, where it was, beside later changes', () => {
		const now = [t('a'), t('c')];
		const before = [t('a'), t('b'), t('c')];
		const later = [t('a', { name: 'A' }), t('c'), t('d')];
		expect(merge(now, before, later)).toEqual({ value: [t('a', { name: 'A' }), t('b'), t('c'), t('d')], clash: false });
	});
	it('takes one out that nobody else changed, and keeps one that was changed since, as a clash', () => {
		expect(merge([t('a'), t('b')], [t('a')], [t('a', { name: 'A' }), t('b')])).toEqual({ value: [t('a', { name: 'A' })], clash: false });
		const r = merge([t('a'), t('b')], [t('a')], [t('a'), t('b', { name: 'B' })]);
		expect(r).toEqual({ value: [t('a'), t('b', { name: 'B' })], clash: true });
	});
	it('keeps theirs where both changed the same part, and says so', () => {
		expect(merge({ x: 1, y: 1 }, { x: 2, y: 2 }, { x: 3, y: 1 })).toEqual({ value: { x: 3, y: 2 }, clash: true });
		expect(merge(1, 2, 2)).toEqual({ value: 2, clash: false });
	});
	it('drops a key both sides dropped, or one did', () => {
		expect(merge({ a: 1, b: 1 }, { a: 1 }, { a: 2, b: 1 })).toEqual({ value: { a: 2 }, clash: false });
		// A whole part gone on one side, one of its keys on the other.
		expect(merge({ x: { a: true, b: true } }, {}, { x: { a: true } })).toEqual({ value: {}, clash: false });
		expect(merge([t('a')], [t('a', { name: 'A' })], [])).toEqual({ value: [], clash: true });
	});
	it('reads missing and null alike, in any order of keys', () => {
		expect(same({ a: 1, b: null }, { a: 1 })).toBe(true);
		expect(same({ a: 1, b: 2 }, { b: 2, a: 1 })).toBe(true);
		expect(same([1, 2], [2, 1])).toBe(false);
	});
});
