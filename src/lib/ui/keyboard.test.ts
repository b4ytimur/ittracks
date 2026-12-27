import { describe, expect, it } from 'vitest';
import { keyboardOver } from './keyboard.ts';

const seen = (height: number, more = {}) => ({ height, offsetTop: 0, scale: 1, ...more });

describe('A phone’s keyboard over a sheet', () => {
	it('covers what is no longer seen at the foot of the page', () => {
		expect(keyboardOver(844, seen(508))).toEqual({ covers: 336, room: 508 });
	});
	it('covers less of a page the phone has moved up by itself, and none of one moved all the way', () => {
		expect(keyboardOver(844, seen(508, { offsetTop: 100 }))).toEqual({ covers: 236, room: 508 });
		expect(keyboardOver(844, seen(508, { offsetTop: 340 }))).toEqual({ covers: 0, room: 508 });
	});
	it('is not there for a bar that comes or goes, nor for a page zoomed in', () => {
		expect(keyboardOver(844, seen(844))).toBeNull();
		expect(keyboardOver(844, seen(820, { offsetTop: 24 }))).toBeNull();
		expect(keyboardOver(844, seen(422, { scale: 2 }))).toBeNull();
	});
});
