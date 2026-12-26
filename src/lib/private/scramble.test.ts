// What a screen reader hears where a locked name is drawn in pixels.
import { describe, expect, it } from 'vitest';
import { hasPixels, scrambleOf, spoken } from './scramble.ts';

describe('spoken', () => {
	const name = scrambleOf('a habit');
	it('says Private habit for a locked name, also inside a sentence and twice', () => {
		expect(spoken(name)).toBe('Private habit');
		expect(spoken(`Logged ${name}.`)).toBe('Logged Private habit.');
		expect(spoken(`${name}, ${scrambleOf('another')}`)).toBe('Private habit, Private habit');
		expect(hasPixels(spoken(`Undone. ${name} is open again.`))).toBe(false);
	});
	it('leaves other words as they are', () => expect(spoken('Logged Café 🎨 · 5 of 8.')).toBe('Logged Café 🎨 · 5 of 8.'));
});
