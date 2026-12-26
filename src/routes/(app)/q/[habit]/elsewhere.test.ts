// A quick-log link that a page of another site opens in a signed-in browser asks before it logs. The browser says who
// started it (Sec-Fetch-Site); a link opened from here, a bookmark, a tag or a Shortcut goes on logging at once.
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { createAccount } from '#lib/server/auth.ts';
import { actorForKey, createKey } from '#lib/server/core/tokens.ts';
import { db } from '#lib/server/db/index.ts';
import { occurrence, slip } from '#lib/server/db/schema.ts';
import { saveHabit } from '#lib/server/repo/habits.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { habitForm } from '#lib/forms.ts';

let me: string;
let read: string;
let smoke: string;
const statusOf = (id: string) => db.select().from(occurrence).all().find((o) => o.habitId === id)?.status ?? null;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('elsewhere', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	const today = userToday(me);
	const v = randomUUID();
	read = saveHabit(me, null, habitForm.parse({ name: 'Read', direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today)!;
	smoke = saveHabit(me, null, habitForm.parse({ name: 'Smoking', direction: 'break', startDate: today, variants: [], schedule: null }), today)!;
});

/** What opening the link comes to: a page's data, or where it goes on to. */
async function open(path: string, site: string | null, locals: object = { account: { id: me } }) {
	const { load } = await import('./+page.server');
	const url = new URL(path, 'http://x');
	const event = { locals, params: { habit: url.pathname.split('/').at(-1) }, url, cookies: { get: () => undefined, set() {}, delete() {} }, request: new Request(url, { headers: site ? { 'sec-fetch-site': site } : {} }) };
	try {
		return await (load as (e: unknown) => unknown)(event);
	} catch (e) {
		return (e as { location: string }).location;
	}
}

it('asks when another site opened it, and says what it would log', async () => {
	for (const site of ['cross-site', 'same-site']) {
		expect(await open(`/q/${read}?go=1`, site)).toMatchObject({ name: 'Read', message: 'Another site opened this link. It marks the habit done.', link: `/q/${read}?go=1` });
		// With nothing to fill in it would be done as soon as it opens.
		expect(await open(`/q/${read}`, site)).toMatchObject({ link: `/q/${read}` });
		expect(await open(`/q/${smoke}?value=3&date=2026-12-01`, site)).toMatchObject({ message: 'Another site opened this link. It logs 3 slips on 2026-12-01.' });
		const said = await Promise.all([`/q/${smoke}?go=1`, `/q/${smoke}?craving=1`, `/q/${read}?value=250`].map((path) => open(path, site) as Promise<{ message: string }>));
		expect(said.map((a) => a.message.split('link. ')[1])).toEqual(['It logs a slip.', 'It logs a resisted craving.', 'It logs 250.']);
	}
	expect(statusOf(read)).not.toBe('done');
	expect(db.select().from(slip).all()).toEqual([]);
});

it('logs at once when a person opened it, or a page of this server, or with a key', async () => {
	expect(await open(`/q/${smoke}?value=1`, 'none')).toBe('/');
	expect(await open(`/q/${smoke}?value=1`, 'same-origin')).toBe('/');
	// A browser that doesn't say, as over plain http.
	expect(await open(`/q/${smoke}?value=1`, null)).toBe('/');
	const { secret } = createKey(me, { name: 'Tag', scopes: ['log'], habitIds: null }) as { secret: string };
	const actor = actorForKey(secret, 'link')!;
	const said = await open(`/q/${read}?key=${secret}`, 'cross-site', { account: { id: me }, actor });
	expect(said).toMatchObject({ ok: true, message: 'Read: done' });
	expect(said).not.toHaveProperty('link');
	expect(statusOf(read)).toBe('done');
	expect(db.select().from(slip).all()).toHaveLength(3);
});

it('has nothing logged by a page elsewhere that asks for the address without opening it, except with a key', async () => {
	const { GET } = await import('./+server');
	const ask = (path: string, site: string | null) => {
		const url = new URL(path, 'http://x');
		return GET({ locals: { account: { id: me } }, params: { habit: smoke }, url, cookies: { get: () => undefined }, request: new Request(url, { headers: site ? { 'sec-fetch-site': site } : {} }) } as unknown as Parameters<typeof GET>[0]);
	};
	const slips = () => db.select().from(slip).all().length;
	const before = slips();
	for (const site of ['cross-site', 'same-site']) expect((await ask(`/q/${smoke}?value=1`, site)).status).toBe(403);
	expect(slips()).toBe(before);
	expect((await ask(`/q/${smoke}?value=1`, 'same-origin')).status).toBe(200);
	const { secret } = createKey(me, { name: 'Page', scopes: ['log'], habitIds: null }) as { secret: string };
	expect((await ask(`/q/${smoke}?value=1&key=${secret}`, 'cross-site')).status).toBe(200);
	expect(slips()).toBe(before + 2);
});

it('with a key alone, tells the page nothing of the account', async () => {
	const { load } = await import('../../+layout.server');
	const { secret } = createKey(me, { name: 'Sticker', scopes: ['log'], habitIds: null }) as { secret: string };
	const said = await (load as unknown as (e: unknown) => unknown)({ locals: { account: { id: me, username: 'elsewhere' }, actor: actorForKey(secret, 'link') }, cookies: { get: () => undefined }, params: {}, url: new URL('http://x/'), depends() {} });
	expect(said).toMatchObject({ linkOnly: true, account: { username: '' }, units: [], groupings: [], tagGroups: {} });
});
