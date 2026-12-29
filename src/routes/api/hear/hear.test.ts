import { afterEach, expect, it } from 'vitest';
import { setScribe } from '#lib/server/hear/hear.ts';
import { SAMPLES_MAX } from '#lib/talk/hear.ts';
import { GET, POST } from './+server';

const heard: number[][] = [];
afterEach(() => (setScribe(null), void (heard.length = 0)));
async function post(query: string, body: BodyInit, account: { id: string } | null = { id: 'me' }) {
	const url = new URL(`http://x/api/hear?${query}`);
	try {
		const r = await (POST as (e: unknown) => Promise<Response>)({ request: new Request(url, { method: 'POST', body }), url, locals: { account } });
		return { status: r.status, body: await r.json() };
	} catch (e) {
		return e as { status: number; body: unknown };
	}
}
it('is only for who is signed in', async () => {
	expect((await post('id=a&n=0', '', null)).status).toBe(401);
	await expect((async () => (GET as (e: unknown) => Response)({ locals: { account: null } }))()).rejects.toMatchObject({ status: 401 });
});
it('takes sound as 16-bit samples and gives words', async () => {
	setScribe({ start: () => ({ take: async (s) => (heard.push([...s]), 'Hi'), end: async () => 'Hi.', drop() {} }), wake() {}, close() {} });
	expect(await post('id=a&n=0', Int16Array.of(0, 16384, -32768))).toEqual({ status: 200, body: { words: 'Hi' } });
	expect(heard).toEqual([[0, 0.5, -1]]);
	expect(await post('id=a&n=1&last=end', new Uint8Array(0))).toEqual({ status: 200, body: { words: 'Hi.' } });
	expect(await post('id=a&n=7', new Uint8Array(0))).toMatchObject({ status: 409 });
});
it('wakes the engine without any sound, for who is signed in', async () => {
	let woken = 0;
	setScribe({ start: () => expect.fail('nobody talks'), wake: () => woken++, close() {} });
	expect(await post('wake=1', '')).toEqual({ status: 200, body: {} });
	expect((await post('wake=1', '', null)).status).toBe(401);
	expect(woken).toBe(1);
});
it('refuses what isn’t a piece of sound', async () => {
	for (const [q, b] of [['id=a', ''], ['n=0', ''], ['id=a&n=-1', ''], ['id=a&n=0&last=no', ''], ['id=a&n=0', new Uint8Array(3)], ['id=a&n=0', new Int16Array(SAMPLES_MAX + 1)]] as const) expect((await post(q, b)).status, q).toBe(400);
});
