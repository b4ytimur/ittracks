import { brotliDecompressSync, gunzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import { compressed, encodingFor, WORTH } from './compress';

const words = 'Read ten pages. '.repeat(400);
const ask = (accept?: string, method = 'GET') => new Request('https://habits.example.org/', { method, headers: accept ? { 'accept-encoding': accept } : {} });
const answer = (body: string, headers: Record<string, string> = {}) =>
	new Response(body, { status: 201, headers: { 'content-type': 'text/html', 'content-length': String(Buffer.byteLength(body)), ...headers } });
const bytes = async (r: Response) => Buffer.from(await r.arrayBuffer());

describe('encodingFor', () => {
	it('takes the best the browser does', () => {
		expect(encodingFor('gzip, deflate, br, zstd')).toBe('br');
		expect(encodingFor('gzip, deflate')).toBe('gzip');
		expect(encodingFor('GZIP;q=0.5')).toBe('gzip');
	});
	it('takes none that is refused, unknown or not asked for', () => {
		expect(encodingFor('br;q=0, gzip')).toBe('gzip');
		expect(encodingFor('br; q=0')).toBeNull();
		expect(encodingFor('zstd')).toBeNull();
		expect(encodingFor(null)).toBeNull();
	});
});

describe('compressed', () => {
	it('sends the same words in fewer bytes, and says how long they are', async () => {
		for (const [accept, open] of [['br', brotliDecompressSync], ['gzip', gunzipSync]] as const) {
			const r = await compressed(ask(accept), answer(words, { etag: '"a"', 'set-cookie': 'turn=1' }));
			const body = await bytes(r);
			expect(open(body).toString()).toBe(words);
			expect(body.byteLength).toBeLessThan(words.length / 10);
			expect(r.status).toBe(201);
			expect(Object.fromEntries(r.headers)).toMatchObject({ 'content-encoding': accept, 'content-length': String(body.byteLength), vary: 'Accept-Encoding', etag: 'W/"a"', 'set-cookie': 'turn=1' });
		}
	});
	it('leaves an answer as it is for a browser that takes none, and says that it could differ', async () => {
		const r = await compressed(ask(), answer(words));
		expect(r.headers.get('content-encoding')).toBeNull();
		expect(r.headers.get('vary')).toBe('Accept-Encoding');
		expect((await bytes(r)).toString()).toBe(words);
	});
	it('keeps every cookie', async () => {
		const plain = answer(words);
		plain.headers.append('set-cookie', 'turn=1');
		plain.headers.append('set-cookie', 'left=; max-age=0');
		expect((await compressed(ask('br'), plain)).headers.getSetCookie()).toEqual(['turn=1', 'left=; max-age=0']);
	});
	it('keeps what else an answer varies by', async () => {
		expect((await compressed(ask('br'), answer(words, { vary: 'Accept' }))).headers.get('vary')).toBe('Accept, Accept-Encoding');
	});
	it('leaves small answers, pictures, streams and what is compressed already', async () => {
		const small = answer('x'.repeat(WORTH - 1));
		const picture = answer(words, { 'content-type': 'image/png' });
		const packed = answer(words, { 'content-encoding': 'gzip' });
		const stream = new Response(words, { headers: { 'content-type': 'text/html' } });
		const none = new Response(null, { status: 303, headers: { location: '/' } });
		for (const r of [small, picture, packed, stream, none]) expect(await compressed(ask('br'), r)).toBe(r);
	});
});
