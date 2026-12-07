// Hints as they are drawn: a tour's Next is the one button that becomes Got it on its last step, so focus stays on
// it, and the card picker's hint waits while a hint of the page's (its tour) stands.
import { expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
vi.mock('$app/state', () => ({ page: { data: { hints: [] } } }));
import Tour from './Tour.svelte';
import AddCard from '#lib/stats/ui/AddCard.svelte';

const html = (c: unknown, props: Record<string, unknown>) => (render as (c: unknown, o: { props: Record<string, unknown> }) => { body: string })(c, { props }).body.replace(/<!--.*?-->/g, '');

it('opens a tour on its first step with Next and a Got it that closes it, and no Back', () => {
	const b = html(Tour, { id: 'stats-tour' });
	expect(b).toContain('1 of 4');
	expect(b).toMatch(/<span class="notice-acts">\s*<button type="button" class="quiet">Next<\/button>\s*<button type="button" class="quiet" aria-label="Got it: close Stats in four steps">Got it<\/button><\/span>/);
	expect(b).not.toContain('>Back<');
});

it('shows the card picker’s hint unless told it waits', () => {
	const props = { suggested: [], gallery: [], onadd: () => {}, onbuild: () => {}, oncancel: () => {} };
	expect(html(AddCard, props)).toContain('data-hint="stats-add-card"');
	expect(html(AddCard, { ...props, hint: false })).not.toContain('data-hint');
});
