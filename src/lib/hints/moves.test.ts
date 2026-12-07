import { expect, it } from 'vitest';
import { HINTS, TOURS } from '../hints';
import type { TourPool } from './types';

// Only one wording shows a visit, so each that teaches a drag names a way without one too: a tap on the grip (its Move
// menu), an arrow key, or a Move… item. Dragging takes a steady hand and a pointer; the other ways don't.
const NO_DRAG = /\b(tap|taps|arrow|arrows|keys)\b|Move…|Move up|Put inside/i;

it('names a way without dragging wherever a hint or tour teaches a drag', () => {
	const lines = [...Object.values(HINTS).flat(), ...Object.values(TOURS as TourPool).flatMap((t) => t.steps.flatMap((s) => [...s.lines]))];
	const drags = lines.filter((l) => /\bdrag/i.test(l));
	expect(drags.length).toBeGreaterThan(0);
	for (const l of drags) expect(l, l).toMatch(NO_DRAG);
});
