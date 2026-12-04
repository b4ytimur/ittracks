// The desktop app's proof, as the AI assistant script checks it; a server has no such route.
import { createHmac } from 'node:crypto';
import { afterEach, expect, it } from 'vitest';
import { getConfig, setConfigForTests } from '#lib/server/config.ts';
import { GET } from './+server';

const proof = 'k'.repeat(43);
const hello = async (query: string) => {
	const res = await GET({ url: new URL(`http://127.0.0.1:28711/api/v1/hello${query}`) } as Parameters<typeof GET>[0]);
	return { status: res.status, body: await res.json() };
};
afterEach(() => setConfigForTests(null));

it('answers HMAC-SHA256 of the nonce under this launch’s proof', async () => {
	setConfigForTests({ ...getConfig(), mcpDiscovery: { file: '/tmp/desktop.json', proof } });
	const nonce = 'abcdefghijklmnopqrstuv';
	const r = await hello(`?nonce=${nonce}`);
	expect(r.status).toBe(200);
	expect(r.body.result).toEqual({ app: 'ittracks', mac: createHmac('sha256', proof).update(nonce).digest('base64url') });
	expect((await hello('?nonce=short')).status).toBe(400);
	expect((await hello('')).status).toBe(400);
});

it('is not there on a server', async () => {
	setConfigForTests({ ...getConfig(), mcpDiscovery: null });
	expect((await hello('?nonce=abcdefghijklmnopqrstuv')).status).toBe(404);
});
