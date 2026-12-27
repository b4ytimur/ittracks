// More on a phone: the pages without a tab, then Settings as folded lines. A group opens where it stands, one at a time, and
// each setting in it is a row that says how it is now, with its controls in a sheet. A wider screen keeps its groups.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from '#lib/server/db/index.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { addArea } from '#lib/server/repo/areas.ts';
import { ELSEWHERE } from '#lib/settings/lines.ts';
import { PHONE_SCREEN } from '#lib/wide.ts';
import { load } from './settings/+page.server';
import Settings from './settings/+page.svelte';

const at = vi.hoisted(() => ({ url: new URL('http://localhost/settings') }));
vi.mock('$app/state', () => ({ page: { get url() { return at.url; }, data: {} } }));

let data: Record<string, unknown>;
const draw = (path = '', phone = true) => {
	at.url = new URL(`http://localhost/settings${path}`);
	return (render as (c: unknown, o: unknown) => { body: string })(Settings, { props: { data, form: null }, context: new Map([[PHONE_SCREEN, { current: phone }]]) }).body.replace(/<!--.*?-->/g, '');
};
/** The folded lines: each group, and whether it is open. */
const folds = (b: string) => [...b.matchAll(/class="fold-line" aria-expanded="(true|false)"[\s\S]*?<span class="fold-name">([^<]*)/g)].map((m) => `${m[2]}${m[1] === 'true' ? ' (open)' : ''}`);
/** What a tap opens in the open group: each setting, and what it says now. */
const rows = (b: string) => [...b.matchAll(/class="su-open"[^>]*>(?:<span class="su-lab">)?<span class="su-label meta">([^<]*)<\/span>(?:<\/span>)?\s*<span class="su-words">([^<]*)/g)].map((m) => [m[1], m[2]]);

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	const me = await createAccount('phone-settings', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '04:00' });
	addArea(me, 'Mind');
	const own = await (load as unknown as (e: unknown) => Promise<Record<string, unknown>>)({ locals: { account: { id: me, username: 'phone-settings' } }, url: at.url, cookies: { get: () => undefined }, request: new Request(at.url) });
	data = { client: { auth: 'password', notify: 'webpush' }, privacy: { passcode: false, canPassword: true }, ...own, wide: false };
});

describe('Settings on a phone', () => {
	it('is More: the pages without a tab, then a folded line for each group', () => {
		const b = draw();
		expect(b).toContain('<h1 class="page-title">More</h1>');
		expect(b.indexOf('aria-label="More pages"')).toBeLessThan(b.indexOf('class="fold-line"'));
		expect(folds(b)).toEqual(['Your day', 'What you track', 'Look', 'Reminders', 'Data', 'Other apps', 'Account', 'Set where they act']);
		expect(rows(b)).toEqual([]);
		// The box to find a setting waits behind its mark.
		expect(b).toContain('aria-label="Find a setting"');
		expect(b).not.toContain('type="search"');
	});
	it('opens one group where it stands: a row for each setting, saying how it is now', () => {
		const b = draw('?g=day');
		expect(folds(b).filter((f) => f.endsWith('(open)'))).toEqual(['Your day (open)']);
		expect(rows(b).slice(0, 2)).toEqual([['Day starts', 'At 04:00.'], ['Parts of the day', expect.any(String)]]);
		expect(b).toContain('<h1 class="page-title">More</h1>');
		// Each row has its sheet, closed: no control stands on the page.
		expect(b.match(/<dialog class="sheet"/g)!.length).toBeGreaterThanOrEqual(rows(b).length);
		expect(b).not.toMatch(/su-value|<input type="time"/);
	});
	it('opens the group of the setting a link names', () => {
		expect(folds(draw('#units')).filter((f) => f.endsWith('(open)'))).toEqual(['What you track (open)']);
	});
	it('says where a phone keeps what is set elsewhere', () => {
		const b = draw('?g=elsewhere');
		expect(rows(b)).toEqual(ELSEWHERE.map((e) => [e.label, e.phone ?? e.place]));
	});
	it('keeps its groups, its box and its sentence on a wider screen', () => {
		const b = draw('', false);
		expect(b).toContain('<h1 class="page-title">Settings</h1>');
		expect(b).toContain('aria-label="Settings groups"');
		expect(b).toContain('type="search"');
		expect(b).not.toMatch(/fold-line|aria-label="More pages"/);
		const day = draw('?g=day', false);
		expect(day).toContain('su-lines');
		expect(day).not.toContain('su-open"');
	});
});
