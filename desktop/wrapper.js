// Runs in Electron's utility process: the server process's composition root. It takes the
// database lock, listens on loopback, hands the server a HostPort, then imports the unchanged
// SvelteKit server (adapter-node's handler, not its index.js, which would take over the signals).
// Importing it runs boot (src/lib/server/boot.ts), which answers `ready` or throws a BootError.
//
// Messages are src/lib/host/protocol.ts's, plus one start message from the shell:
//   shell -> wrapper  { type: 'start', serverDir }   once, first
// The server's whole config is in ITTRACKS_CONFIG, built by the shell (server-config.js).
import http from 'node:http';
import { join, dirname } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nativeCheck } from './native-check.js';
import { takeLock } from './lock.js';

const parent = /** @type {Electron.ParentPort} */ (process.parentPort);
/** @param {Record<string, unknown>} msg */
const send = (msg) => parent.postMessage(msg);
const config = JSON.parse(process.env.ITTRACKS_CONFIG ?? '{}');

/** @type {http.Server | null} */
let server = null;
/** @type {{ release: () => void } | null} */
let lock = null;
/** @type {(() => Promise<void>) | null} */
let stopServer = null;

/**
 * Tells the shell where start-up stopped, then exits. A BootError carries its own stage and code.
 * @param {string} stage @param {unknown} e
 */
function fatal(stage, e) {
	const err = /** @type {Error & { stage?: string, code?: string }} */ (e);
	const isBoot = err?.name === 'BootError';
	send({ type: 'fatal', stage: isBoot ? err.stage : stage, code: String(err?.code ?? 'error'), message: String(isBoot ? err.message : (err?.stack ?? err)) });
	lock?.release();
	setTimeout(() => process.exit(1), 50);
}

/** The server's side of the port: messages out, calls answered by the shell, and the stop it hands over. */
let nextCall = 1;
/** @type {Map<number, { resolve: (v: unknown) => void, reject: (e: Error) => void }>} */
const calls = new Map();
/** @type {import('../src/lib/host/protocol').HostPort} */
const hostPort = {
	send: (msg) => send(/** @type {Record<string, unknown>} */ (/** @type {unknown} */ (msg))),
	call: (call) =>
		new Promise((resolve, reject) => {
			const id = nextCall++;
			calls.set(id, { resolve, reject });
			send({ type: 'call', id, call });
		}),
	onQuit: (stop) => {
		stopServer = stop;
	}
};

/** @param {{ serverDir: string }} start */
async function start({ serverDir }) {
	try {
		lock = takeLock(join(dirname(config.dbPath), 'ittracks.db.lock'));
	} catch (e) {
		return fatal('lock', e);
	}
	if (!lock) return fatal('lock', Object.assign(new Error('Another ittracks is using this data.'), { code: 'held' }));
	try {
		await nativeCheck();
	} catch (e) {
		const blocked = /Application Control policy has blocked/i.test(String(e));
		return fatal('native', Object.assign(e instanceof Error ? e : new Error(String(e)), { code: blocked ? 'blocked' : 'missing' }));
	}
	// Listen before the import, so a port that turns out to be taken costs a respawn, not a boot.
	/** @type {((req: http.IncomingMessage, res: http.ServerResponse) => void) | null} */
	let handler = null;
	server = http.createServer((req, res) => {
		if (handler) return handler(req, res);
		res.writeHead(503, { 'content-type': 'text/plain; charset=utf-8', 'retry-after': '1' }).end('ittracks is starting.');
	});
	try {
		await new Promise((resolve, reject) => {
			server?.once('error', reject);
			server?.listen({ host: '127.0.0.1', port: config.port, exclusive: true }, () => resolve(null));
		});
	} catch (e) {
		return fatal('listen', e);
	}
	/** @type {Record<symbol, unknown>} */ (globalThis)[Symbol.for('ittracks.hostPort')] = hostPort;
	try {
		// Boot runs during the import: it opens, checks and migrates the data, then sends `ready`.
		({ handler } = await import(pathToFileURL(join(serverDir, 'handler.js')).href));
	} catch (e) {
		return fatal('boot', e);
	}
}

/** Stops taking requests, lets the server stop its jobs and close the database, then exits 0. @param {number} timeoutMs */
async function quit(timeoutMs) {
	const giveUp = setTimeout(() => process.exit(1), timeoutMs);
	if (server) {
		server.closeIdleConnections();
		const closed = new Promise((r) => server?.close(() => r(null)));
		setTimeout(() => server?.closeAllConnections(), Math.max(0, timeoutMs - 1500)).unref();
		await closed;
	}
	try {
		await stopServer?.();
	} catch (e) {
		console.error('Stopping the server failed', e);
	}
	lock?.release();
	clearTimeout(giveUp);
	process.exit(0);
}

parent.on('message', ({ data }) => {
	if (data?.type === 'start') start(data);
	else if (data?.type === 'quit') quit(Number(data.timeoutMs) || 8000);
	else if (data?.type === 'reply') {
		const c = calls.get(data.id);
		calls.delete(data.id);
		if (data.ok) c?.resolve(data.value);
		else c?.reject(new Error(String(data.error)));
	}
});
