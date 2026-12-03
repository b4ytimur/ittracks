// Runs in Electron's utility process. It imports the unchanged SvelteKit server (adapter-node's
// handler, not its index.js, which would take over the process signals), listens on loopback
// and talks to the shell only through process.parentPort.
//
// shell -> server   { type: 'start', serverDir, host, port }   once, first
//                   { type: 'quit', timeoutMs }
// server -> shell   { type: 'ready', port, ms, native }
//                   { type: 'fatal', stage, code, message }
//                   { type: 'checkpoint', result | error }   while quitting
//
// Exit code 0 means a clean stop; the shell uses 3 for "had to kill it".
import http from 'node:http';
import { createRequire } from 'node:module';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { nativeCheck } from './native-check.js';

const parent = /** @type {Electron.ParentPort} */ (process.parentPort);
const t0 = performance.now();

/** @type {http.Server | null} */
let server = null;

/** @param {Record<string, unknown>} msg */
const send = (msg) => parent.postMessage(msg);

/**
 * @param {string} stage
 * @param {unknown} e
 */
function fatal(stage, e) {
	const err = /** @type {NodeJS.ErrnoException} */ (e);
	send({ type: 'fatal', stage, code: err?.code ?? 'error', message: String(err?.stack ?? err) });
	setTimeout(() => process.exit(1), 50);
}

/** @param {{ serverDir: string, host: string, port: number }} opts */
async function start({ serverDir, host, port }) {
	let native;
	try {
		native = await nativeCheck();
	} catch (e) {
		return fatal('native', e);
	}
	/** @type {(req: http.IncomingMessage, res: http.ServerResponse) => void} */
	let handler;
	try {
		// Importing the handler runs the server's start-up: migrations, timers, the database.
		({ handler } = await import(pathToFileURL(join(serverDir, 'handler.js')).href));
	} catch (e) {
		return fatal('import', e);
	}
	server = http.createServer(handler);
	server.once('error', (e) => fatal('listen', e));
	server.listen({ host, port, exclusive: true }, () => {
		send({ type: 'ready', port, ms: Math.round(performance.now() - t0), native });
	});
}

/**
 * Folds the WAL back into the database and empties it, through a second connection: the
 * server's own connection is out of reach here (and the process exit does not close it in
 * a utility process). Once the server takes part in the quit, it does this itself.
 * @returns {Record<string, unknown>}
 */
function checkpoint() {
	const dbPath = process.env.DATABASE_PATH;
	if (!dbPath || dbPath === ':memory:') return { skipped: true };
	const Database = createRequire(import.meta.url)('better-sqlite3');
	const db = new Database(dbPath, { fileMustExist: true });
	try {
		return db.pragma('wal_checkpoint(TRUNCATE)')[0];
	} finally {
		db.close();
	}
}

/** @param {number} timeoutMs */
function quit(timeoutMs) {
	const done = () => process.exit(0);
	if (!server) return done();
	// Idle keep-alive connections would hold close() open until they time out.
	server.closeIdleConnections();
	server.close(() => {
		// adapter-node's signal for app code to stop its timers and close what it holds.
		process.emit(/** @type {any} */ ('sveltekit:shutdown'), 'SIGTERM');
		try {
			send({ type: 'checkpoint', result: checkpoint() });
		} catch (e) {
			send({ type: 'checkpoint', error: String(e) });
		}
		setTimeout(done, 20); // lets the message above leave first
	});
	setTimeout(() => server?.closeAllConnections(), Math.max(0, timeoutMs - 500)).unref();
}

parent.on('message', ({ data }) => {
	if (data?.type === 'start') start(data);
	else if (data?.type === 'quit') quit(Number(data.timeoutMs) || 3000);
});
