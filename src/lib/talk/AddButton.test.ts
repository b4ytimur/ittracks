// Before a page's code has run, and where talking is off, the + is a button that opens a panel.
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import AddButton from './AddButton.svelte';

it('is a plain button before anything else is fetched', () => {
	const { body } = render(AddButton, { props: { onadd: () => {}, can: true, told: async () => {}, edit: () => {}, broke: () => {} } });
	expect(body).toContain('aria-label="Add"');
	expect(body).toContain('aria-haspopup="dialog"');
	expect(body.match(/<svg/g)).toHaveLength(1);
	expect(body).not.toMatch(/can-hold|talk-card/);
});
