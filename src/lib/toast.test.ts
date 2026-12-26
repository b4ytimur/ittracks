import { describe, expect, it } from 'vitest';
import { answerHere, undoHere } from './toast.svelte.ts';

describe('an Undo a page takes back itself', () => {
	it('goes to the page that answers to its name, also one opened since', async () => {
		const got: string[] = [];
		const undo = undoHere('log:1', { change: 'a' }, 'Open the log to put it back.');
		expect(await undo()).toBe('Open the log to put it back.');
		const close = answerHere('log:1', async ({ change }) => got.push(change) > 0);
		expect(await undo()).toBe(true);
		expect(got).toEqual(['a']);
		close();
		expect(await undo()).toBe('Open the log to put it back.');
	});

	it('a page that closes leaves the name to the one that took it over', async () => {
		const close = answerHere('log:2', () => false);
		const last = answerHere('log:2', () => true);
		close();
		expect(await undoHere('log:2', {})()).toBe(true);
		last();
		expect(await undoHere('log:2', {})()).toBe(false);
	});

	it('is kept as a step, and one that may go unanswered is no failure', async () => {
		const undo = undoHere('log:3', {}, 'Open it.');
		expect(undo.replay).toEqual([{ here: 'log:3', fields: {}, none: 'Open it.' }]);
		const { replayUndo } = await import('./toast.svelte.ts');
		expect(await replayUndo([{ here: 'log:3', fields: {}, none: true }])()).toBe(true);
	});
});
