// What every store does, whatever it keeps files in. The engine relies on this and nothing else of it.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { httpStore, Refused } from '#lib/sync/http-store.ts';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { fileName } from '#lib/sync/names.ts';
import { serveFiles, type Serving } from '#lib/sync/serve.ts';
import type { BlobStore } from '#lib/sync/types.ts';
import { folderStore } from './folder-store';

const made: string[] = [];
const folder = () => {
	made.push(mkdtempSync(join(tmpdir(), 'ittracks-store-')));
	return made.at(-1)!;
};
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const name = (seq: number, device = A) => fileName({ kind: 'seg', device, seq, hash8: '0123abcd' });
const bytes = (...b: number[]) => new Uint8Array(b);

/** Files a server keeps, as each of two devices gets at them. */
function server(over: Partial<Serving> = {}, answered: (answer: Response) => unknown = () => {}) {
	const store = memoryStore();
	const asked: Request[] = [];
	const as = (device: string) =>
		httpStore({
			url: 'https://habits.example.org',
			key: `key of ${device}`,
			fetch: async (url, init) => {
				const request = new Request(url as string, { ...init, duplex: 'half' } as RequestInit);
				asked.push(request);
				const answer = await serveFiles({ store, own: (d) => d === device, check: async () => true, ...over }, request, new URL(request.url).pathname.split('/blobs/')[1] ?? '');
				await answered(answer);
				return answer;
			}
		});
	return { store, asked, as };
}
/** The test's devices each write their own files. */
function twoOf(as: (device: string) => BlobStore): BlobStore {
	const [a, b] = [as(A), as(B)];
	const own = (name: string) => (name.includes(B) ? b : a);
	return { list: a.list, get: a.get, put: (name, bytes) => own(name).put(name, bytes), remove: (name) => own(name).remove(name) };
}

describe.each<[string, () => BlobStore]>([
	['in memory', () => memoryStore()],
	['in a folder', () => folderStore(folder())],
	['on a server', () => twoOf(server().as)]
])('a store %s', (_, make) => {
	it('gives back what was put, by name', async () => {
		const s = make();
		await s.put(name(1), bytes(1, 2, 0, 255));
		await s.put(name(2), bytes());
		expect(await s.get(name(1))).toEqual(bytes(1, 2, 0, 255));
		expect(await s.get(name(2))).toEqual(bytes());
	});
	it('lists names by how they start, and nothing before there is any', async () => {
		const s = make();
		expect(await s.list('changes/')).toEqual([]);
		await s.put(name(1), bytes(1));
		await s.put(name(1, B), bytes(2));
		expect((await s.list('changes/')).sort()).toEqual([name(1), name(1, B)]);
		expect(await s.list(`changes/${B}/`)).toEqual([name(1, B)]);
		expect(await s.list('other/')).toEqual([]);
	});
	it("says a file it doesn't have is unavailable", async () => {
		expect(await make().get(name(9))).toBe('unavailable');
	});
	it('takes the same file twice, and removes one that is not there', async () => {
		const s = make();
		await s.put(name(1), bytes(1));
		await s.put(name(1), bytes(1));
		expect(await s.list('')).toEqual([name(1)]);
		await s.remove(name(1));
		await s.remove(name(1));
		expect(await s.list('')).toEqual([]);
		expect(await s.get(name(1))).toBe('unavailable');
	});
	it('keeps its own copy of the bytes', async () => {
		const s = make();
		const b = bytes(1);
		await s.put(name(1), b);
		b[0] = 9;
		expect(await s.get(name(1))).toEqual(bytes(1));
	});
});

describe('a folder', () => {
	it('passes over everything that is not a file of ours', async () => {
		const root = folder();
		const s = folderStore(root);
		await s.put(name(1), bytes(1));
		const dir = dirname(join(root, name(1)));
		// What a sync client or a person may leave beside it.
		for (const f of ['0000000001-0123abcd (1).seg', "0000000001-0123abcd (Ana's conflicted copy).seg", '.DS_Store', '.0000000002-0123abcd.seg.icloud']) writeFileSync(join(dir, f), 'x');
		writeFileSync(join(root, 'notes.txt'), 'x');
		expect(await s.list('')).toEqual([name(1)]);
	});
	it('puts a cut file right, and leaves nothing half written', async () => {
		const root = folder();
		const s = folderStore(root);
		await s.put(name(1), bytes(1, 2, 3));
		writeFileSync(join(root, name(1)), bytes(1));
		await s.put(name(1), bytes(1, 2, 3));
		expect(await s.get(name(1))).toEqual(bytes(1, 2, 3));
		expect(readdirSync(join(root, '.staging'))).toEqual([]);
	});
	it('never leaves its own folder', async () => {
		const s = folderStore(folder());
		for (const bad of ['../x', '/etc/passwd', 'changes/../../x', `changes/${'a'.repeat(32)}/../x.seg`]) {
			await expect(s.put(bad, bytes(1))).rejects.toThrow('Not a sync file');
			await expect(s.get(bad)).rejects.toThrow('Not a sync file');
			await expect(async () => s.remove(bad)).rejects.toThrow('Not a sync file');
		}
	});
});

describe('a server', () => {
	const why = (run: Promise<unknown>) => run.then(() => 'fine', (e) => (e instanceof Refused ? e.why : e));
	it('lets a device read everything, and write and remove only its own', async () => {
		const { as, store } = server();
		await as(A).put(name(1), bytes(1));
		expect(await as(B).get(name(1))).toEqual(bytes(1));
		expect(await why(as(B).put(name(2), bytes(2)))).toBe('not-yours');
		expect(await why(as(B).remove(name(1)))).toBe('not-yours');
		expect(await store.list('')).toEqual([name(1)]);
	});
	it('sends the names once, and again only when there are others', async () => {
		const sent: [number, number][] = [];
		const { store, as } = server({}, async (answer) => sent.push([answer.status, (await answer.clone().text()).length]));
		await store.put(name(1), bytes(1));
		const a = as(A);
		const first = await a.list('');
		// A list is the asker's own.
		first.pop();
		expect([await a.list(''), await a.list('snapshots/')]).toEqual([[name(1)], []]);
		await store.put(name(1, B), bytes(1));
		expect(await a.list('')).toEqual([name(1), name(1, B)]);
		await store.remove(name(1));
		expect([await a.list(''), await a.list(''), await as(B).list('')]).toEqual([[name(1, B)], [name(1, B)], [name(1, B)]]);
		expect(sent.map(([status]) => status)).toEqual([200, 304, 200, 200, 200, 304, 200]);
		expect(sent.filter(([status]) => status === 304).map(([, size]) => size)).toEqual([0, 0]);
	});
	it('takes only a whole file that is what its name says, and says when one came', async () => {
		let came = 0;
		const { as, store } = server({ check: async ({ seq }, b) => b.length === seq, came: () => came++, maxBytes: 3 });
		expect(await why(as(A).put(name(3), bytes(1, 2)))).toBe('damaged');
		expect(await why(as(A).put(name(4), bytes(1, 2, 3, 4)))).toBe('too-big');
		expect([await store.list(''), came]).toEqual([[], 0]);
		await as(A).put(name(3), bytes(1, 2, 3));
		expect([await store.list(''), came]).toEqual([[name(3)], 1]);
	});
	it('counts what comes, whatever the request says of its length', async () => {
		const body = new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1000)) });
		const request = new Request(`https://x/blobs/${name(1)}`, { method: 'PUT', body, duplex: 'half' } as RequestInit);
		const answer = await serveFiles({ store: memoryStore(), own: () => true, check: async () => true, maxBytes: 5000 }, request, name(1));
		expect([answer.status, await answer.json()]).toEqual([413, { code: 'too-big' }]);
	});
	it('takes no name that is not of a file of ours, and nothing but reading, writing and removing', async () => {
		const { store } = server();
		const ask = (path: string, method = 'GET') => serveFiles({ store, own: () => true, check: async () => true }, new Request('https://x/', { method }), path);
		for (const bad of ['../x', '/etc/passwd', 'changes/../../x', `changes/${A}/../x.seg`, `changes/${A}/%2e%2e/x`, `changes\\${A}`, `${name(1)}\0`, 'devices/x.json'])
			for (const method of ['GET', 'PUT', 'DELETE']) expect((await ask(bad, method)).status, `${method} ${bad}`).toBe(400);
		expect((await ask('', 'PUT')).status).toBe(405);
		expect((await ask(name(1), 'POST')).status).toBe(405);
	});
	it('gets the key with every request, never goes on to another address, and is asked over https', async () => {
		const { as, asked } = server();
		await as(A).list('changes/');
		await as(A).put(name(1), bytes(1));
		expect(asked.map((r) => [r.headers.get('authorization'), r.redirect])).toEqual([[`Bearer key of ${A}`, 'error'], [`Bearer key of ${A}`, 'error']]);
		// Without one a SvelteKit server takes it for a form from another site.
		expect(asked[1].headers.get('content-type')).toBe('application/octet-stream');
		for (const url of ['http://habits.example.org', 'http://localhost.example.org', 'ftp://localhost']) expect(() => httpStore({ url, key: '' }), url).toThrow('https://');
		for (const url of ['https://habits.example.org/some/page', 'http://localhost:3000', 'http://127.0.0.1:3000', 'http://[::1]:3000']) expect(() => httpStore({ url, key: '' }), url).not.toThrow();
	});
	it('that says no is heard, with its word for it, and one that is away is no missing file', async () => {
		const says = (answer: () => Response) => httpStore({ url: 'https://x', key: '', fetch: async () => answer() });
		expect(await why(says(() => Response.json({ code: 'revoked' }, { status: 401 })).get(name(1)))).toBe('revoked');
		expect(await why(says(() => new Response('<h1>Bad gateway</h1>', { status: 502 })).get(name(1)))).toBe('status 502');
		// Nothing there answers for files.
		expect(await why(says(() => new Response('Not found', { status: 404 })).list(''))).toBe('no-sync');
		const away = httpStore({ url: 'https://x', key: '', fetch: () => Promise.reject(new TypeError('fetch failed')) });
		await expect(away.get(name(1))).rejects.toThrow('fetch failed');
	});
});
