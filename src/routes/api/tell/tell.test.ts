// "Say anything" from end to end, with a server standing in for the Claude API: the key goes in under Settings, a
// sentence is heard, what it saved can be taken back, what it changes waits for a Yes, and without a key nothing is asked.
import { randomUUID } from 'node:crypto';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { createAccount } from '#lib/server/auth.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { runAgreed } from '#lib/server/core/agreed.ts';
import { db, openDb, setConnection, type Conn } from '#lib/server/db/index.ts';
import { event as events, habit } from '#lib/server/db/schema.ts';
import { calls, failure, KEY, model, says, standIn } from '#lib/server/tell/stand-in.ts';
import type { Card, Told } from '#lib/tell/tell.ts';

let api: Awaited<ReturnType<typeof standIn>>;
let dir: string;
let conn: Conn;
let me: string;

beforeAll(async () => {
	api = await standIn();
	vi.stubEnv('ANTHROPIC_BASE_URL', api.url);
	dir = mkdtempSync(join(tmpdir(), 'tell-'));
	setConnection((conn = openDb(join(dir, 'ittracks.db'))));
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('say-anything', 'correct horse battery');
	const schedule = { kind: 'weekly', days: [0, 1, 2, 3, 4, 5, 6] };
	runAgreed(appActor(me), 'setup', { apply: true, changes: [...['Vitamins', 'Reading'].map((name) => ({ op: 'add_habit', habit: { name, schedule } })), { op: 'add_habit', habit: { name: 'Zqsecret', schedule } }] });
	db.update(habit).set({ private: true }).where(eq(habit.name, 'Zqsecret')).run();
});
afterAll(async () => {
	vi.unstubAllEnvs();
	conn.close();
	setConnection(null);
	rmSync(dir, { recursive: true, force: true });
	await api.close();
});
beforeEach(() => {
	api.asked.length = api.answers.length = 0;
});

const cookies = { get: () => undefined };
async function post(body: unknown, account: { id: string } | null = { id: me }): Promise<{ status: number; body: unknown }> {
	const { POST } = await import('./+server');
	const request = new Request('http://x/api/tell', { method: 'POST', body: JSON.stringify(body) });
	try {
		const r = await (POST as (e: unknown) => Promise<Response>)({ request, locals: { account }, cookies });
		return { status: r.status, body: await r.json() };
	} catch (e) {
		return e as { status: number; body: unknown };
	}
}
async function set(action: 'tell' | 'tellOff', fields: Record<string, string> = {}, account: { id: string } | null = { id: me }) {
	const { actions } = await import('../../(app)/settings/+page.server');
	const body = new FormData();
	for (const [k, v] of Object.entries(fields)) body.set(k, v);
	return (actions[action] as (e: unknown) => Promise<{ status: number; data: { error: string } } | undefined>)({ request: new Request('http://x/', { method: 'POST', body }), locals: { account }, cookies });
}
const say = async (text: string, talk?: string) => (await post({ op: 'say', id: randomUUID(), talk, say: text })).body as Told;
const HAIKU = 'claude-haiku-5-5';

it('is only for who is signed in, and asks nobody while it is off', async () => {
	expect((await post({ op: 'say', id: 'a', say: 'hello' }, null)).status).toBe(401);
	expect(await set('tell', { key: KEY, model: HAIKU }, null)).toMatchObject({ status: 401 });
	expect(await set('tellOff', {}, null)).toMatchObject({ status: 401 });
	expect(await post({ op: 'say', id: 'a', say: 'hello' })).toMatchObject({ status: 409, body: { message: expect.stringContaining('off') } });
	expect(api.asked).toEqual([]);
});
it('goes on with a key that Anthropic takes, which nothing shows again', async () => {
	api.answers.push(failure(401));
	expect(await set('tell', { key: KEY, model: HAIKU })).toMatchObject({ status: 400, data: { error: expect.stringContaining('doesn’t take this key') } });
	expect((await post({ op: 'say', id: 'a', say: 'hello' })).status).toBe(409);
	api.answers.push(model);
	expect(await set('tell', { key: ` ${KEY}\n`, model: HAIKU })).toBeUndefined();
	const { load } = await import('../../(app)/settings/+page.server');
	const page = await (load as unknown as (e: unknown) => Promise<{ tell: unknown }>)({ locals: { account: { id: me, username: 'x' } }, cookies, url: new URL('http://x/settings'), depends: () => {} });
	expect(page.tell).toEqual({ model: HAIKU, hint: 'cdef' });
	expect(JSON.stringify(page)).not.toContain(KEY);
	expect(readFileSync(join(dir, 'ittracks.db')).includes(KEY)).toBe(false);
	expect(JSON.stringify(db.select().from(events).all())).not.toContain(KEY);
});
it('refuses what isn’t a request, before anyone is asked', async () => {
	for (const b of [null, {}, { op: 'say', id: 'a', say: ' ' }, { op: 'say', id: 'a', say: 'x'.repeat(2001) }, { op: 'delete' }, { op: 'card', talk: 'a', card: 'b', yes: true }]) expect((await post(b)).status).toBe(400);
	expect(await post({ op: 'undo', talk: randomUUID(), what: randomUUID() })).toMatchObject({ status: 404 });
	expect(api.asked).toEqual([]);
});
it('saves what happened and asks before it changes a habit, and both can be taken back', async () => {
	api.answers.push(calls(['log_done', { habit: 'Vitamins' }], ['setup', { changes: [{ op: 'edit_habit', habit: 'Reading', set: { name: 'Read', cue: { time: '07:00', place: null, range: null } } }] }]), says('Press Yes for the change.'));
	const t = await say('Vitamins done, and call Reading Read, at seven');
	expect(t).toMatchObject({ saved: { rows: [{ name: 'Vitamins', what: 'Done' }], undone: false }, cards: [{ title: 'Change Reading?', state: 'open' }], answer: 'Press Yes for the change.', trouble: null });
	const named = () => db.select({ name: habit.name }).from(habit).all().map((h) => h.name).sort();
	expect(named()).toEqual(['Reading', 'Vitamins', 'Zqsecret']);
	const press = async (body: object) => (await post({ talk: t.talk, ...body })).body as { card?: Card; saved?: unknown };
	expect(await press({ op: 'card', card: t.cards[0].id, yes: true })).toMatchObject({ card: { state: 'yes' } });
	expect(named()).toEqual(['Read', 'Vitamins', 'Zqsecret']);
	expect(await press({ op: 'undo', what: t.cards[0].id })).toMatchObject({ card: { state: 'undone' } });
	expect(await press({ op: 'undo', what: t.saved!.id })).toMatchObject({ saved: { undone: true } });
	expect(named()).toEqual(['Reading', 'Vitamins', 'Zqsecret']);
});
it('never tells Anthropic of a private habit, also when it is asked for by name', async () => {
	api.answers.push(calls(['logs', { habits: ['Zqsecret'] }], ['setup_read', {}], ['today', {}]), says('There is no such habit.'));
	const t = await say('How is my secret one going?');
	expect(t.saved).toBe(null);
	expect(api.asked).toHaveLength(2);
	const sent = JSON.stringify(api.asked[1].body);
	expect(sent).toContain('Vitamins');
	// The name it asked for itself comes back in its own call, and in the words that there is no such habit.
	expect(sent.replace(/"input":\{"habits":\["Zqsecret"\]\}/, '').match(/Zqsecret/g)?.length ?? 0).toBeLessThanOrEqual(1);
	expect(JSON.stringify(api.asked[0].body)).not.toContain('Zqsecret');
});
it('is off again once its key is taken out', async () => {
	expect(await set('tellOff')).toBeUndefined();
	expect((await post({ op: 'say', id: 'b', say: 'hello' })).status).toBe(409);
	expect(readFileSync(join(dir, 'secrets.json'), 'utf8')).not.toContain(KEY);
	expect(api.asked).toEqual([]);
});
