// A rotation's order as it is drawn: its own list of turns, apart from the Variant list, a Variant there more than once,
// each turn with its rest days, a grip and Remove while there are two or more, and + Turn under them.
import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
vi.mock('$app/state', () => ({ page: { data: { hints: [] } } }));
import { PHONE_SCREEN } from '#lib/wide.ts';
import ScheduleFields from './ScheduleFields.svelte';

const html = (props: Record<string, unknown>) =>
	(render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(ScheduleFields, { props }).body.replace(/<!--.*?-->/g, '');

const A = { id: 'a', name: 'Push' };
const B = { id: 'b', name: 'Pull' };
const rotation = (order: [string, number][], step: 'variant' | 'week' = 'variant') => ({
	kind: 'rotation',
	step,
	onMiss: 'wait',
	weekdays: [0, 3],
	start: '2026-12-07',
	order: order.map(([variantId, restDays]) => ({ variantId, restDays }))
});

it('draws each turn in its own order, a Variant twice included, with its rest days', () => {
	// The Variant list says Pull, Push; the rotation still goes Push, Pull, Push.
	const b = html({ value: rotation([['a', 1], ['b', 2], ['a', 3]]), variants: [B, A], start: '2026-12-07' });
	expect([...b.matchAll(/aria-label="Move (turn \d, \w+)"/g)].map((m) => m[1])).toEqual(['turn 1, Push', 'turn 2, Pull', 'turn 3, Push']);
	expect([...b.matchAll(/aria-label="Rest days after turn \d, \w+"[^>]*/g)].length).toBe(3);
	expect(b).toMatch(/value="3"[^>]*aria-label="Rest days after turn 3, Push"|aria-label="Rest days after turn 3, Push"[^>]*value="3"/);
	expect(b).toContain('aria-label="Remove turn 2, Pull"');
	expect(b).toContain('+ Turn');
	expect(b).toContain('data-hint="habit-rotation-order"');
});

it('leaves out the grip and Remove on the only turn, and the hint inside a phase or where another stands', () => {
	const one = html({ value: rotation([['a', 1]]), variants: [A, B], start: '2026-12-07', inPhase: true });
	expect(one).not.toContain('aria-label="Move turn');
	expect(one).not.toContain('aria-label="Remove turn');
	expect(one).not.toContain('data-hint');
	expect(html({ value: rotation([['a', 1]]), variants: [A, B], start: '2026-12-07', hint: false })).not.toContain('data-hint');
});

it('says each turn of a rotation by week as a week, with no rest days', () => {
	const b = html({ value: rotation([['a', 0], ['b', 0]], 'week'), variants: [A, B], start: '2026-12-07' });
	expect(b).toContain('Week 1');
	expect(b).toContain('Week 2');
	expect(b).not.toContain('Rest days after');
	expect(b).toContain('Order: each turn is a week');
});

it('on a phone asks each question by its name, and has the usual weeks as the picker’s first choices', () => {
	const draw = (phone: boolean) =>
		(render as (c: unknown, o: { props: Record<string, unknown>; context: Map<unknown, unknown> }) => { body: string })(ScheduleFields, {
			props: { value: rotation([['a', 1], ['b', 0]]), variants: [A, B], start: '2026-12-07', quick: [{ value: 'weekdays', label: 'Weekdays' }] },
			context: new Map([[PHONE_SCREEN, { current: phone }]])
		}).body.replace(/<!--.*?-->/g, '');
	const b = draw(true);
	expect([...b.matchAll(/<span class="sp-name[^"]*"[^>]*>([^<]+)</g)].map((m) => m[1])).toEqual(['How often', 'Order', 'If you miss a day', 'Counted from']);
	expect(b).toMatch(/<optgroup label="Often used"><option value="weekdays">Weekdays/);
	expect(draw(false)).not.toMatch(/sp-name|Often used/);
});
