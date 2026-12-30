import { spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';

// The MCP script talks to a fake ittracks server here: it only needs the two action routes.
const catalog = {
	apiVersion: 1,
	actions: [
		{
			name: 'describe',
			version: 1,
			kind: 'read',
			title: 'Describe',
			description: 'What is tracked.',
			scope: 'read',
			input: { $schema: 'https://json-schema.org/draft/2020-12/schema', type: 'object', properties: {} }
		},
		{
			name: 'values',
			version: 1,
			kind: 'read',
			title: 'Values',
			description: 'Raw values.',
			scope: 'read',
			input: { type: 'object', properties: { format: { type: 'string', enum: ['json', 'csv'] } } }
		},
		{
			name: 'log_value',
			version: 1,
			kind: 'write',
			title: 'Log a value',
			description: 'Adds a value.',
			scope: 'log',
			input: { type: 'object', properties: { habit: { type: 'string' }, value: { type: 'number' } }, required: ['habit', 'value'] }
		}
	]
};

const seen: { path: string; auth: string | undefined; client: string | undefined; body: unknown }[] = [];
let server: Server;
let base = '';

/** The desktop app's proof for this launch, as its discovery file holds it. */
const PROOF = 'q'.repeat(43);

function app(req: IncomingMessage, res: ServerResponse) {
	{
		let raw = '';
		req.on('data', (c) => (raw += c));
		req.on('end', () => {
			const body = raw ? JSON.parse(raw) : undefined;
			seen.push({ path: req.url ?? '', auth: req.headers.authorization, client: req.headers['x-ittracks-client'] as string, body });
			res.setHeader('content-type', 'application/json');
			const hello = new URL(req.url ?? '/', 'http://x');
			if (hello.pathname === '/api/v1/hello') {
				const mac = createHmac('sha256', PROOF).update(hello.searchParams.get('nonce') ?? '').digest('base64url');
				return res.end(JSON.stringify({ ok: true, result: { app: 'ittracks', mac } }));
			}
			if (req.headers.authorization !== 'Bearer itk_test') {
				res.statusCode = 401;
				return res.end(JSON.stringify({ ok: false, error: { code: 'unauthorized', message: 'That key is not valid.' } }));
			}
			if (req.url === '/api/v1/actions') return res.end(JSON.stringify({ ok: true, result: catalog }));
			if (req.url === '/api/v1/actions/describe') return res.end(JSON.stringify({ ok: true, result: { habits: [{ id: 'h1', name: 'Water' }] } }));
			if (req.url === '/api/v1/actions/values')
				return res.end(JSON.stringify({ ok: true, result: { rows: 2, csv: 'ref,date,value\nlog:a,2026-11-20,3\nlog:b,2026-11-21,5\n' } }));
			if (req.url === '/api/v1/actions/log_value') {
				res.statusCode = 404;
				return res.end(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'No habit called Tea.' } }));
			}
			res.statusCode = 404;
			res.end(JSON.stringify({ ok: false, error: { code: 'not_found', message: 'Unknown action.' } }));
		});
	}
}

async function listen(handler: (req: IncomingMessage, res: ServerResponse) => void): Promise<{ server: Server; url: string }> {
	const s = createServer(handler);
	await new Promise<void>((r) => s.listen(0, '127.0.0.1', r));
	return { server: s, url: `http://127.0.0.1:${(s.address() as AddressInfo).port}` };
}

beforeAll(async () => {
	({ server, url: base } = await listen(app));
});

afterAll(() => new Promise<void>((r) => server.close(() => r())));

/** Starts the script and returns a function that sends one message and waits for its answer. */
function start(env: Record<string, string>) {
	const child: ChildProcessWithoutNullStreams = spawn(process.execPath, ['static/ittracks-mcp.mjs'], {
		env: { PATH: process.env.PATH ?? '', ...env }
	});
	let buffer = '';
	const waiting: ((v: unknown) => void)[] = [];
	/** What it said by itself: its notifications. */
	const told: string[] = [];
	child.stdout.on('data', (chunk) => {
		buffer += chunk;
		let i;
		while ((i = buffer.indexOf('\n')) >= 0) {
			const line = buffer.slice(0, i);
			buffer = buffer.slice(i + 1);
			const msg = JSON.parse(line);
			if (msg.method) told.push(msg.method);
			else waiting.shift()?.(msg);
		}
	});
	const ask = (msg: unknown) =>
		new Promise<any>((resolve) => {
			waiting.push(resolve);
			child.stdin.write(typeof msg === 'string' ? msg + '\n' : JSON.stringify(msg) + '\n');
		});
	const tell = (msg: unknown) => child.stdin.write(JSON.stringify(msg) + '\n');
	return { ask, tell, told, stop: () => child.kill() };
}

describe('ittracks MCP server', () => {
	it('initializes, lists tools from the catalog and calls them with the key', async () => {
		const mcp = start({ ITTRACKS_URL: base + '/', ITTRACKS_KEY: 'itk_test' });
		try {
			const init = await mcp.ask({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } } });
			expect(init.result.protocolVersion).toBe('2025-06-18');
			expect(init.result.serverInfo.name).toBe('ittracks');
			expect(init.result.capabilities.tools).toBeTruthy();
			expect(init.result.instructions).toContain('describe');
			mcp.tell({ jsonrpc: '2.0', method: 'notifications/initialized' });

			const unknownVersion = await mcp.ask({ jsonrpc: '2.0', id: 2, method: 'initialize', params: { protocolVersion: '1999-01-01' } });
			expect(unknownVersion.result.protocolVersion).toBe('2025-06-18');

			const list = await mcp.ask({ jsonrpc: '2.0', id: 3, method: 'tools/list' });
			const tools = list.result.tools;
			expect(tools.map((t: { name: string }) => t.name)).toEqual(['describe', 'values', 'log_value']);
			for (const t of tools) {
				expect(t.inputSchema.type).toBe('object');
				expect(t.inputSchema.$schema).toBeUndefined();
			}
			expect(tools[0].annotations.readOnlyHint).toBe(true);
			expect(tools[2].annotations.readOnlyHint).toBe(false);
			expect(tools[2].description).toContain("Changes the user's data");

			const described = await mcp.ask({ jsonrpc: '2.0', id: 4, method: 'tools/call', params: { name: 'describe', arguments: {} } });
			expect(described.result.isError).toBeUndefined();
			expect(JSON.parse(described.result.content[0].text)).toEqual({ habits: [{ id: 'h1', name: 'Water' }] });

			const csv = await mcp.ask({ jsonrpc: '2.0', id: 5, method: 'tools/call', params: { name: 'values', arguments: { format: 'csv' } } });
			expect(csv.result.content[0].text).toBe('{"rows":2}\n\nref,date,value\nlog:a,2026-11-20,3\nlog:b,2026-11-21,5\n');

			const failed = await mcp.ask({ jsonrpc: '2.0', id: 6, method: 'tools/call', params: { name: 'log_value', arguments: { habit: 'Tea', value: 1 } } });
			expect(failed.result.isError).toBe(true);
			expect(failed.result.content[0].text).toBe('No habit called Tea.');

			const unknown = await mcp.ask({ jsonrpc: '2.0', id: 7, method: 'tools/call', params: { name: 'delete_everything' } });
			expect(unknown.result.isError).toBe(true);

			const prompts = await mcp.ask({ jsonrpc: '2.0', id: 8, method: 'prompts/list' });
			expect(prompts.result.prompts.map((p: { name: string }) => p.name)).toEqual(['start_habit', 'weekly_review', 'find_patterns']);
			const prompt = await mcp.ask({ jsonrpc: '2.0', id: 9, method: 'prompts/get', params: { name: 'weekly_review', arguments: { days: '14' } } });
			expect(prompt.result.messages[0].content.text).toContain('last 14 days');

			const missing = await mcp.ask({ jsonrpc: '2.0', id: 10, method: 'nope' });
			expect(missing.error.code).toBe(-32601);
			const parse = await mcp.ask('{not json');
			expect(parse.error.code).toBe(-32700);
			const ping = await mcp.ask({ jsonrpc: '2.0', id: 'p', method: 'ping' });
			expect(ping).toEqual({ jsonrpc: '2.0', id: 'p', result: {} });

			// Every call carried the key and said it came from MCP; the trailing slash was dropped.
			const calls = seen.filter((s) => s.auth === 'Bearer itk_test');
			expect(calls.every((s) => s.client === 'mcp' && s.path.startsWith('/api/v1/actions'))).toBe(true);
			expect(calls.find((s) => s.path === '/api/v1/actions/values')?.body).toEqual({ format: 'csv' });
		} finally {
			mcp.stop();
		}
	});

	it('tells the client once when the server has other tools than it listed', async () => {
		let actions = catalog.actions.slice(0, 2);
		const s = await listen((req, res) => {
			req.on('data', () => {});
			req.on('end', () => (res.setHeader('content-type', 'application/json'), res.end(JSON.stringify({ ok: true, result: req.url === '/api/v1/actions' ? { ...catalog, actions } : {} }))));
		});
		// Its clock runs so fast that it asks for the list anew at every call.
		const fast = 'const now = Date.now, t = now(); Date.now = () => t + (now() - t + 1) * 1e6;';
		const mcp = start({ ITTRACKS_URL: s.url, ITTRACKS_KEY: 'itk_test', NODE_OPTIONS: `--import=data:text/javascript,${encodeURIComponent(fast)}` });
		const list = async () => (await mcp.ask({ jsonrpc: '2.0', id: 'l', method: 'tools/list' })).result.tools.length;
		const call = () => mcp.ask({ jsonrpc: '2.0', id: 'c', method: 'tools/call', params: { name: 'describe' } });
		try {
			expect((await mcp.ask({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} })).result.capabilities.tools).toEqual({ listChanged: true });
			expect(await list()).toBe(2);
			await call();
			expect(mcp.told).toEqual([]);
			actions = catalog.actions;
			await call();
			await call();
			expect(mcp.told).toEqual(['notifications/tools/list_changed']);
			expect(await list()).toBe(3);
			await call();
			expect(mcp.told).toHaveLength(1);
		} finally {
			mcp.stop();
			s.server.close();
		}
	});

	it('explains a missing or wrong key instead of failing silently', async () => {
		const none = start({ ITTRACKS_URL: base });
		try {
			const list = await none.ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
			expect(list.error.message).toContain('ITTRACKS_KEY');
		} finally {
			none.stop();
		}
		const wrong = start({ ITTRACKS_URL: base, ITTRACKS_KEY: 'itk_wrong' });
		try {
			const list = await wrong.ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
			expect(list.error.message).toBe('That key is not valid.');
		} finally {
			wrong.stop();
		}
		const down = start({ ITTRACKS_URL: 'http://127.0.0.1:9', ITTRACKS_KEY: 'itk_test' });
		try {
			const list = await down.ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
			expect(list.error.message).toContain("Can't reach ittracks");
		} finally {
			down.stop();
		}
	});

	describe('a log whose answer got lost', () => {
		/** A server that counts what arrives under each id, as the real one does, and loses the answers `drop` says. */
		async function shaky(drop: (n: number) => 'cut' | 'bad gateway' | 'slow' | null, safeRetries = true) {
			const arrived: string[] = [];
			const counted = new Set<string>();
			const s = await listen((req, res) => {
				req.on('data', () => {});
				req.on('end', () => {
					res.setHeader('content-type', 'application/json');
					if (req.url === '/api/v1/actions') return res.end(JSON.stringify({ ok: true, result: { ...catalog, safeRetries } }));
					const id = String(req.headers['idempotency-key']);
					arrived.push(id);
					counted.add(id);
					const how = drop(arrived.length);
					if (how === 'cut') return res.socket!.destroy();
					if (how === 'bad gateway') return void ((res.statusCode = 502), res.end('<html>Bad gateway</html>'));
					const end = () => res.end(JSON.stringify({ ok: true, result: { value: counted.size } }));
					if (how === 'slow') setTimeout(end, 300);
					else end();
				});
			});
			const mcp = start({ ITTRACKS_URL: s.url, ITTRACKS_KEY: 'itk_test' });
			let n = 0;
			const log = () => mcp.ask({ jsonrpc: '2.0', id: ++n, method: 'tools/call', params: { name: 'log_value', arguments: { habit: 'Tea', value: 1 } } });
			return { arrived, counted, mcp, log, stop: () => (mcp.stop(), s.server.close()) };
		}

		it('goes again under the same id, and the next one like it has its own', async () => {
			const t = await shaky((n) => (n === 1 ? 'cut' : n === 2 ? 'bad gateway' : null));
			try {
				const first = await t.log();
				expect(first.result.content[0].text).toBe('{"value":1}');
				expect([t.arrived.length, t.counted.size]).toEqual([3, 1]);
				await t.log();
				expect([t.arrived.length, t.counted.size]).toEqual([4, 2]);
			} finally {
				t.stop();
			}
		});

		it('when no answer comes at all, the assistant is told that asking again counts once, and it does', async () => {
			const t = await shaky((n) => (n <= 3 ? 'cut' : null));
			try {
				const lost = await t.log();
				expect(lost.result.isError).toBe(true);
				expect(lost.result.content[0].text).toContain('Call log_value again with the same arguments: it counts once.');
				await t.log();
				expect([t.arrived.length, t.counted.size]).toEqual([4, 1]);
				await t.log();
				expect(t.counted.size).toBe(2);
			} finally {
				t.stop();
			}
		});

		it('one the assistant stopped waiting for counts once when it asks again', async () => {
			const t = await shaky((n) => (n === 1 ? 'slow' : null));
			try {
				const first = t.log();
				await vi.waitFor(() => expect(t.arrived).toHaveLength(1));
				t.mcp.tell({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } });
				await first;
				await t.log();
				expect([t.arrived.length, t.counted.size]).toEqual([2, 1]);
			} finally {
				t.stop();
			}
		});

		it('so does one it stopped waiting for at once, before it was sent', async () => {
			const t = await shaky(() => null);
			try {
				const first = t.log();
				t.mcp.tell({ jsonrpc: '2.0', method: 'notifications/cancelled', params: { requestId: 1 } });
				await first;
				await t.log();
				expect([t.arrived.length, t.counted.size]).toEqual([2, 1]);
				await t.log();
				expect(t.counted.size).toBe(2);
			} finally {
				t.stop();
			}
		});

		it('is not sent again to a server that would count it twice', async () => {
			const t = await shaky(() => 'cut', false);
			try {
				const lost = await t.log();
				expect(lost.result.content[0].text).toContain('It may have been saved: look before you try again.');
				expect(t.arrived).toHaveLength(1);
			} finally {
				t.stop();
			}
		});
	});

	describe('the ittracks app on this computer', () => {
		/** A folder like ~/.ittracks, with the app's discovery file pointing at `url`. */
		const home = (url: string | null, proof = PROOF) => {
			const dir = mkdtempSync(join(tmpdir(), 'ittracks-home-'));
			if (url) writeFileSync(join(dir, 'desktop.json'), JSON.stringify({ fmt: 1, url, app: '1.0.0', pid: 1, proof }));
			return dir;
		};
		const list = async (env: Record<string, string>) => {
			const mcp = start({ ITTRACKS_KEY: 'itk_test', ...env });
			try {
				return await mcp.ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' });
			} finally {
				mcp.stop();
			}
		};

		it('says so when the app is not running, rather than guessing an address', async () => {
			const r = await list({ ITTRACKS_HOME: home(null) });
			expect(r.error.message).toBe("ittracks isn't running on this computer. Open the app, or set ITTRACKS_URL to your server's address.");
		});

		it('finds it through its file and sends the key once it proved it is ittracks', async () => {
			seen.length = 0;
			const r = await list({ ITTRACKS_HOME: home(base) });
			expect(r.result.tools.map((t: { name: string }) => t.name)).toEqual(['describe', 'values', 'log_value']);
			expect(seen[0].path).toMatch(/^\/api\/v1\/hello\?nonce=[A-Za-z0-9_-]{22}$/);
			expect(seen[0].auth).toBeUndefined();
			expect(seen[1]).toMatchObject({ path: '/api/v1/actions', auth: 'Bearer itk_test' });
		});

		it('sends no key to another program on the port', async () => {
			const squatter = await listen(app);
			seen.length = 0;
			try {
				// The file names this launch's proof; whatever answers doesn't know it.
				const r = await list({ ITTRACKS_HOME: home(squatter.url, 'w'.repeat(43)) });
				expect(r.error.message).toBe(`Something other than ittracks is answering at ${new URL(squatter.url).host}. Your key was not sent. Quit the program using that port, then open ittracks.`);
				expect(seen.every((s) => s.auth === undefined)).toBe(true);
			} finally {
				squatter.server.close();
			}
		});

		it('looks again when the app stops answering, and checks the proof again', async () => {
			const first = await listen(app);
			const dir = home(first.url);
			const mcp = start({ ITTRACKS_KEY: 'itk_test', ITTRACKS_HOME: dir });
			try {
				expect((await mcp.ask({ jsonrpc: '2.0', id: 1, method: 'tools/list' })).result.tools).toHaveLength(3);
				// The app restarted on another port.
				await new Promise<void>((r) => first.server.close(() => r()));
				writeFileSync(join(dir, 'desktop.json'), JSON.stringify({ fmt: 1, url: base, app: '1.0.0', pid: 2, proof: PROOF }));
				seen.length = 0;
				const r = await mcp.ask({ jsonrpc: '2.0', id: 2, method: 'tools/call', params: { name: 'describe', arguments: {} } });
				expect(r.result.isError).toBeUndefined();
				expect(seen.map((s) => s.path.split('?')[0])).toEqual(['/api/v1/hello', '/api/v1/actions/describe']);
			} finally {
				mcp.stop();
			}
		});

		it('an address that is set wins over the file', async () => {
			seen.length = 0;
			const r = await list({ ITTRACKS_URL: base, ITTRACKS_HOME: home('http://127.0.0.1:9') });
			expect(r.result.tools).toHaveLength(3);
			expect(seen.some((s) => s.path.startsWith('/api/v1/hello'))).toBe(false);
		});
	});
});
