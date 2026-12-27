// A new Task on a phone: its name, and what is written down each time as one answer of a list. A wider screen has every
// line of the page.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { takePack } from '#lib/server/packs.ts';
import { addArea } from '#lib/server/repo/areas.ts';
import { saveTask } from '#lib/server/repo/tasks.ts';
import { getTaskTypes } from '#lib/server/settings.ts';
import { taskForm } from '#lib/forms.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { load } from './+page.server';
import Page from './+page.svelte';

vi.mock('$app/state', () => ({ page: { url: new URL('http://localhost/library/new'), data: {} } }));

let me: string;
const draw = (query = '', phone = true) => {
	const data = (load as unknown as (e: unknown) => Record<string, unknown>)({ locals: { account: { id: me } }, params: { id: 'new' }, url: new URL(`http://localhost/library/new${query}`), cookies: { get: () => undefined } });
	return (render as (c: unknown, o: unknown) => { body: string })(Page, { props: { data, form: null }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
};
/** The answers, the one picked with a ✓. */
const answers = (b: string) => [...b.matchAll(/<input class="vh" type="radio"([^>]*)\/>\s*<span class="menu-label">([^<]*)/g)].map((m) => `${m[2]}${/\schecked/.test(m[1]) ? ' ✓' : ''}`);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('by-hand', 'correct horse battery');
	takePack(me, 'gym');
});

describe('a new Task on a phone', () => {
	it('asks its name and what is written down each time: nothing, a type, or fields of one’s own', () => {
		const b = draw();
		expect(b).toContain('What is it called?');
		expect(b).toContain('What do you write down each time?');
		const types = getTaskTypes(me).filter((t) => t.key !== 'check').map((t) => t.name);
		expect(types.length).toBeGreaterThan(2);
		// Nothing to copy yet, so no way to copy.
		expect(answers(b)).toEqual(['Nothing to fill in ✓', ...types, 'Fields of your own']);
		expect(b).toMatch(/<button class="primary[^>]*>Make this Task<\/button>/);
	});
	it('offers another Task’s fields once there is one that has some', () => {
		saveTask(me, null, taskForm.parse({ name: 'Read a book', restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [], metrics: [{ id: crypto.randomUUID(), name: 'Pages', type: 'count', unit: 'pages', repeats: false }] }));
		const b = draw();
		expect(answers(b).slice(-2)).toEqual(['Fields of your own', 'A copy of another Task']);
		expect(b).toContain('Copy the fields of</h2>');
	});
	it('says where it goes, and leaves everything else to its page', () => {
		const area = addArea(me, 'Mind')!.id;
		const b = draw(`?area=${area}`);
		expect(b).toContain('It goes in Mind.');
		expect(b).not.toMatch(/Start from a type|Save these fields as a type|Save task|>Tags</);
	});
	it('is a phone’s alone', () => {
		const b = draw('', false);
		expect(b).toContain('Start from a type');
		expect(b).toContain('Save task');
		expect(b).not.toContain('What is it called?');
	});
});
