import { expect, it } from 'vitest';
import { hintCount, hintNow, hintText, HINTS, HINTS_OFF, TOURS, tourText, type HintId, type TourId } from './hints';
import type { TourPool } from './hints/types';
import { EXAMPLES } from './examples';

it('shows a hint until it is retired, then never again', () => {
	expect(hintNow([], ['done'])).toBe('done');
	expect(hintNow(['done'], ['done'])).toBeNull();
	expect(hintNow([], [])).toBeNull();
	// One at a time: the days block's hint waits for the first one.
	expect(hintNow([], ['done', 'days'])).toBe('done');
	expect(hintNow(['done'], ['done', 'days'])).toBe('days');
	expect(hintNow(['done', 'days'], ['done', 'days'])).toBeNull();
});

it('shows none while hints are off', () => {
	expect(hintNow([HINTS_OFF], ['done', 'days'])).toBeNull();
	expect(hintCount([HINTS_OFF]).off).toBe(true);
	expect(hintCount(['done']).retired).toBe(1);
});

it('says each hint in a few ways, each one line, with no hole left unfilled', () => {
	for (const [id, lines] of Object.entries(HINTS) as [HintId, readonly string[]][]) {
		expect(lines.length, id).toBeGreaterThanOrEqual(2);
		for (const l of lines) {
			expect(l.length, l).toBeLessThan(160);
			for (const [, k] of l.matchAll(/\{(\w+)\}/g)) expect(Object.keys(EXAMPLES), `${id}: {${k}}`).toContain(k);
		}
		for (let t = 0; t < 12; t++) expect(hintText(id, t)).not.toMatch(/\{\w+\}/);
	}
	// Undo stands on the logged row, never in the ⋯ (LogControl's ways have none).
	for (const l of HINTS.done) expect(l).not.toMatch(/⋯[^.]*undo/i);
});

it('turns: the wording changes between turns and stays within one', () => {
	const seen = new Set(Array.from({ length: 20 }, (_, t) => hintText('done', t)));
	expect(seen.size).toBe(HINTS.done.length);
	expect(hintText('done', 7)).toBe(hintText('done', 7));
});

it('keeps tours short: three to five steps, each said in two ways or more, one line each', () => {
	for (const [id, t] of Object.entries(TOURS) as [TourId, TourPool[string]][]) {
		expect(t.steps.length, id).toBeGreaterThanOrEqual(3);
		expect(t.steps.length, id).toBeLessThanOrEqual(5);
		t.steps.forEach((step, i) => {
			expect(step.lines.length, `${id} ${i}`).toBeGreaterThanOrEqual(2);
			for (const l of step.lines) expect(l.length, l).toBeLessThan(160);
			for (let turn = 0; turn < 8; turn++) expect(tourText(id, i, turn)).not.toMatch(/\{\w+\}/);
		});
	}
});

it('never gives a hint and a tour the same id', () => {
	const hints = Object.keys(HINTS);
	for (const id of Object.keys(TOURS)) expect(hints).not.toContain(id);
});
