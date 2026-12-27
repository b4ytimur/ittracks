import { expect, it } from 'vitest';
import { hintCount, hintNow, hintText, HINTS, HINTS_OFF, TOURS, tourText, type HintId, type TourId } from './hints';
import type { TourPool } from './hints/types';
import { EXAMPLES } from './examples';
import { PHONE_HINTS } from './hints/phone';
import { STARTER_KINDS } from './units';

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

it('on a phone, names the ⋯ for the view and nothing a phone leaves out', () => {
	for (const l of PHONE_HINTS['phone-view']) expect(l).toMatch(/⋯/);
	for (const l of Object.values(PHONE_HINTS).flat()) expect(l, l).not.toMatch(/⠿|title line|line above|beside a Task|dashed/);
});

it('names only what stands on the screen wherever the hint or tour shows', () => {
	const stepLines = (id: TourId, i: number) => (TOURS[id] as TourPool[string]).steps[i].lines;
	// Today's button beside a tracker or a habit that isn't due reads Done when there is nothing to fill in.
	for (const l of [...HINTS['log-extra'], ...HINTS['log-tracker']]) expect(l, l).not.toMatch(/Press Log (beside|on)\b|with Log\b/);
	// Finish keeps suggestions only in a Task with something logged, and a quick log's button is Save.
	for (const l of HINTS['log-suggestions']) {
		expect(l).not.toMatch(/Finish|keep them all/);
		expect(l).toMatch(/logged/);
	}
	expect(stepLines('log-first', 2).join(' ')).not.toMatch(/keep them all|or press Finish/);
	// The tour shows on past days and logs with no plan, where Change the plan isn't there.
	for (const l of stepLines('log-first', 3)) expect(l).not.toMatch(/Change the plan/);
	// Settings has a few buttons with no Undo (password, keys, restore).
	for (const l of stepLines('settings-tour', 0)) expect(l).not.toMatch(/every change has Undo|Each change/);
	// The Units line's own field hint says what = and ± are; this one says something else.
	for (const l of HINTS['settings-units-step']) expect(l).not.toMatch(/[=±]/);
	// Every account starts with these kinds, so an example of a kind of your own never names one.
	for (const k of EXAMPLES.unitKind) expect(STARTER_KINDS.map((x) => x.name.toLowerCase()), k).not.toContain(k.toLowerCase());
	for (let t = 0; t < 12; t++) for (const x of STARTER_KINDS) expect(hintText('settings-units-step', t)).not.toMatch(new RegExp(`\\b${x.name}\\b`));
	// Cost is a feature that can be off; Its words shows only once a field is For each.
	for (const l of HINTS['habit-guided-limit']) expect(l).not.toMatch(/cost/i);
	for (const l of HINTS['task-per-row']) expect(l).not.toMatch(/under Its words/);
	// A past day opens to look at, whatever Settings says about logging past days.
	for (const l of HINTS.days) expect(l).not.toMatch(/late|forgot|log it/i);
	// Today's first hints: one plain line each, verb first.
	for (const l of [...HINTS.done, ...HINTS.days]) {
		expect(l.replace(/\.$/, ''), l).not.toMatch(/\.\s/);
		expect(l, l).toMatch(/^(Press|Log|Use|Open)\b/);
	}
});
