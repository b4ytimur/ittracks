import { expect, it } from 'vitest';
import { startedLine, type Started } from './started';

const s = (more: Partial<Started> = {}): Started => ({ habit: 'h', task: null, name: 'Read', part: null, undo: 'u', ...more });

it('says where a habit just started is on Today, by its kind', () => {
	expect(startedLine(s(), 'do')).toBe('Read is on Today.');
	expect(startedLine(s({ name: 'Smoking' }), 'stop')).toBe('Smoking is on Today, under Breaking.');
	expect(startedLine(s({ name: 'Weight' }), 'track')).toBe('Weight is on Today, under Tracking.');
});
it('names a part of the day made for it', () => {
	expect(startedLine(s({ part: { name: 'Evening', start: '18:00', end: '22:00' } }), 'do')).toBe('Read is on Today. Evening (18:00–22:00) is a new part of the day, in Settings.');
});
