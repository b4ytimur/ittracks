// Before a page's code has run, and for as long as the test of the held + is off, the + is a button that opens a panel.
import { render } from 'svelte/server';
import { expect, it } from 'vitest';
import AddButton from './AddButton.svelte';

it('is a plain button while the test is off', () => {
	const { body } = render(AddButton, { props: { onadd: () => {} } });
	expect(body).toContain('aria-label="Add"');
	expect(body).toContain('aria-haspopup="dialog"');
	expect(body.match(/<svg/g)).toHaveLength(1);
	expect(body).not.toMatch(/can-hold|talk-card/);
});
