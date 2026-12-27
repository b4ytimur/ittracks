// A log sent again because no answer came, by a link, a script or an AI tool: with the id it carries it counts once and
// gets the first answer. Through the routes, as a program calls them.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { randomUUID } from 'node:crypto';
import { like } from 'drizzle-orm';
import { habitForm, taskForm } from '#lib/forms.ts';
import { db } from '../db';
import { opApplied } from '../db/schema';
import { createAccount } from '../auth';
import { onceAsked, RETRY_KEEP_MS } from '../ops';
import { saveSettings } from '../settings';
import { userToday } from '../today';
import { saveHabit } from '../repo/habits';
import { saveTask } from '../repo/tasks';
import { appActor } from './actor';
import { runAction } from './actions';
import { createKey } from './tokens';

type Endpoint = Record<'GET' | 'POST', (e: unknown) => Promise<Response>>;
const at = import.meta.glob<Endpoint>('../../../routes/**/+server.ts');
const route = async (end: string) => (await Object.entries(at).find(([p]) => p.endsWith(`${end}/+server.ts`))![1]());

let me: string;
let key: string;
let other: string;

/** A habit of `target` minutes a day. */
function minutes(name: string, target = 100) {
	const m = randomUUID();
	const v = randomUUID();
	const today = userToday(me);
	const taskId = saveTask(me, null, taskForm.parse({ name, restTimerEnabled: false, restTimerSeconds: 90, tags: [], parts: [], metrics: [{ id: m, name: 'Minutes', type: 'duration', unit: 'min', repeats: false }] }))!;
	saveHabit(me, null, habitForm.parse({ name, direction: 'build', startDate: today, variants: [{ id: v, name: 'Main', slots: [{ id: randomUUID(), taskId, fillRule: null, sets: null, targets: { [m]: target } }] }], schedule: { kind: 'interval', every: 1, start: today, variantId: v } }), today);
}
const total = (habit: string) => Number(String((runAction(appActor(me), 'today', {}) as { build: { habit: string; progress: string | null }[] }).build.find((h) => h.habit === habit)?.progress ?? '0').split(' ')[0]);

const act = async (name: string, input: unknown, id?: string, secret = key) => {
	const request = new Request(`http://x/api/v1/actions/${name}`, { method: 'POST', headers: { 'content-type': 'application/json', authorization: `Bearer ${secret}`, ...(id === undefined ? {} : { 'idempotency-key': id }) }, body: JSON.stringify(input) });
	return (await (await route('actions/[name]')).POST({ request, params: { name }, locals: {}, cookies: { get: () => undefined }, url: new URL(request.url) })).json();
};
const link = async (method: 'GET' | 'POST', habit: string, query: string, init: RequestInit = {}) => {
	const url = new URL(`http://x/q/${habit}?key=${key}&${query}`);
	return (await (await route('q/[habit]'))[method]({ request: new Request(url, { method, ...init }), params: { habit }, locals: {}, cookies: { get: () => undefined }, url })).json();
};

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('retries', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	const made = () => (createKey(me, { name: 'Phone', scopes: ['read', 'log'], habitIds: null }) as { secret: string }).secret;
	[key, other] = [made(), made()];
});

describe('an action sent again', () => {
	it('under the same Idempotency-Key counts once and gets the first answer; another id, or none, counts', async () => {
		minutes('Read');
		const first = await act('log_value', { habit: 'Read', value: 10 }, 'a');
		expect(first).toMatchObject({ ok: true, result: { status: 'due' } });
		expect(first.repeated).toBeUndefined();
		expect(await act('log_value', { habit: 'Read', value: 10 }, 'a')).toEqual({ ...first, repeated: true });
		expect(total('Read')).toBe(10);
		await act('log_value', { habit: 'Read', value: 10 }, 'b');
		await act('log_value', { habit: 'Read', value: 10 });
		await act('log_value', { habit: 'Read', value: 10 });
		expect(total('Read')).toBe(40);
	});
	it('another request, or another key, under an id that was used is a request of its own', async () => {
		minutes('Walk');
		await act('log_value', { habit: 'Walk', value: 10 }, 'same');
		await act('log_value', { habit: 'Walk', value: 20 }, 'same');
		await act('log_value', { habit: 'Walk', value: 10 }, 'same', other);
		expect(total('Walk')).toBe(40);
	});
	it('that failed is tried again', async () => {
		expect(await act('log_value', { habit: 'Swim', value: 10 }, 'c')).toMatchObject({ ok: false, error: { code: 'not_found' } });
		minutes('Swim');
		expect(await act('log_value', { habit: 'Swim', value: 10 }, 'c')).toMatchObject({ ok: true });
		expect(total('Swim')).toBe(10);
	});
	it('reads anew when it only reads, and an id that is too long is refused', async () => {
		minutes('Row');
		await act('today', {}, 'r');
		await act('log_value', { habit: 'Row', value: 7 });
		expect((await act('today', {}, 'r')).result.build.find((h: { habit: string }) => h.habit === 'Row').progress).toMatch(/^7 /);
		expect((await act('log_value', { habit: 'Row', value: 7 }, 'x'.repeat(201))).error.message).toBe('An Idempotency-Key has at most 200 characters.');
		expect(total('Row')).toBe(7);
	});
});

describe('a link sent again', () => {
	it('with the same id counts once and says so, by GET, by POST, in the body or in the header', async () => {
		minutes('Tea');
		expect(await link('GET', 'Tea', 'value=5&id=1')).toMatchObject({ message: 'Tea: 5 of 100 min', repeated: false });
		expect(await link('POST', 'Tea', 'value=5&id=1')).toMatchObject({ message: 'Tea: 5 of 100 min · counted already', repeated: true });
		const json = { headers: { 'content-type': 'application/json' }, body: JSON.stringify({ value: 5, id: 2 }) };
		await link('POST', 'Tea', '', json);
		await link('POST', 'Tea', '', json);
		const header = { headers: { 'idempotency-key': 'three' } };
		await link('POST', 'Tea', 'value=5', header);
		await link('POST', 'Tea', 'value=5', header);
		expect(total('Tea')).toBe(15);
		await link('POST', 'Tea', 'value=5');
		await link('POST', 'Tea', 'value=5');
		expect(total('Tea')).toBe(25);
	});
	it('with a new id counts even within the seconds in which the same link counts once', async () => {
		minutes('Milk');
		await link('GET', 'Milk', 'value=5', { headers: { 'idempotency-key': 'm1' } });
		await link('GET', 'Milk', 'value=5', { headers: { 'idempotency-key': 'm2' } });
		expect(total('Milk')).toBe(10);
	});
});

it('an id is kept for a day', () => {
	const who = { accountId: me, tokenId: null };
	let n = 0;
	const run = (now: Date) => onceAsked(who, 'day', 'x', () => ++n, now);
	const start = new Date('2026-12-01T00:00:00Z');
	expect(run(start)).toEqual({ result: 1, repeated: false });
	expect(run(new Date(start.getTime() + RETRY_KEEP_MS - 1000))).toEqual({ result: 1, repeated: true });
	expect(run(new Date(start.getTime() + RETRY_KEEP_MS + 1000))).toEqual({ result: 2, repeated: false });
	expect(db.select().from(opApplied).where(like(opApplied.id, 'retry:%')).all().filter((r) => r.appliedAt < start)).toEqual([]);
});
