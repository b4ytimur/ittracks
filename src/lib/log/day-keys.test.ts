import { describe, expect, it } from 'vitest';
import { moveDayKeys } from './day-keys';

/** A Storage over a Map, in insertion order. */
function store(init: Record<string, string>) {
	const m = new Map(Object.entries(init));
	return {
		m,
		get length() {
			return m.size;
		},
		key: (i: number) => [...m.keys()][i] ?? null,
		getItem: (k: string) => m.get(k) ?? null,
		setItem: (k: string, v: string) => void m.set(k, v),
		removeItem: (k: string) => void m.delete(k)
	};
}

describe('a day’s keys in this browser', () => {
	it('follow the day to its new id', () => {
		const s = store({ 'log-draft:old': 'draft', 'timer:old:pages': 'running', 'log-draft:older': 'x', 'log-draft:oldish': 'other day', theme: 'dark' });
		expect(moveDayKeys(s, ['old'], 'new')).toBe(2);
		expect(Object.fromEntries(s.m)).toEqual({ 'log-draft:new': 'draft', 'timer:new:pages': 'running', 'log-draft:older': 'x', 'log-draft:oldish': 'other day', theme: 'dark' });
	});

	it('leave a key the new id already has, and the old one beside it', () => {
		const s = store({ 'log-draft:old': 'from before', 'log-draft:new': 'from now' });
		expect(moveDayKeys(s, ['old'], 'new')).toBe(0);
		expect(s.m.get('log-draft:new')).toBe('from now');
		expect(s.m.get('log-draft:old')).toBe('from before');
	});

	it('do nothing for a day that never had another id', () => {
		const s = store({ 'log-draft:a': '1' });
		expect(moveDayKeys(s, [], 'a')).toBe(0);
	});
});
