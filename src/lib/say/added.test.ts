import { expect, it } from 'vitest';
import { addedLine } from './added';

it('says what adding a template added, in one sentence', () => {
	expect(addedLine({ name: 'Reading', created: 0, reused: 0, inside: 0 })).toBe('Added Reading.');
	expect(addedLine({ name: 'Reading', created: 1, reused: 0, inside: 0 })).toBe('Added Reading, with 1 new Task.');
	expect(addedLine({ name: 'Push Pull Legs', created: 5, reused: 2, inside: 3 })).toBe('Added Push Pull Legs and the 3 habits inside it, with 5 new Tasks and 2 of your Tasks.');
	expect(addedLine({ name: 'Morning', created: 0, reused: 1, inside: 1 })).toBe('Added Morning and the habit inside it, with 1 of your Tasks.');
	expect(addedLine({ name: 'Walk', created: 1, reused: 0, inside: 0, packs: ['Running'] })).toBe('Added Walk, with 1 new Task. It brought the Running pack.');
	expect(addedLine({ name: 'Plan', created: 0, reused: 0, inside: 0, packs: ['Gym', 'Running'] })).toBe('Added Plan. It brought the Gym and Running packs.');
	expect(addedLine({ name: 'Read', created: 0, reused: 0, inside: 0, packs: [] })).toBe('Added Read.');
});
