// The shell's side of the server: starts wrapper.js in a utility process and turns its
// messages into a small interface. The rest of the shell knows nothing of the protocol.
import { utilityProcess } from 'electron';

/** Exit code when the shell had to kill the server. */
export const KILLED = 3;

/**
 * @typedef {object} ServerHandle
 * @property {Promise<{ port: number, ms: number, native: Record<string, unknown> }>} ready
 * @property {(timeoutMs: number) => Promise<{ exitCode: number, checkpoint: unknown }>} quit
 * @property {Promise<number>} exited  settles when the server process ends, for any reason
 * @property {() => number | undefined} pid
 */

/**
 * @param {object} opts
 * @param {string} opts.wrapperPath
 * @param {Record<string, string>} opts.env     the server's whole environment
 * @param {string} opts.cwd
 * @param {{ serverDir: string, host: string, port: number }} opts.start
 * @param {number} opts.readyTimeoutMs
 * @param {(line: string) => void} [opts.log]
 * @returns {ServerHandle}
 */
export function startServer({ wrapperPath, env, cwd, start, readyTimeoutMs, log = console.log }) {
	const child = utilityProcess.fork(wrapperPath, [], {
		env,
		cwd,
		serviceName: 'ittracks server',
		stdio: 'pipe'
	});
	child.stdout?.on('data', (b) => log(`[server] ${String(b).trimEnd()}`));
	child.stderr?.on('data', (b) => log(`[server] ${String(b).trimEnd()}`));

	/** @type {number | null} */
	let exitCode = null;
	/** What the WAL checkpoint during quit reported, if it ran. */
	/** @type {unknown} */
	let checkpoint = null;
	/** @type {Promise<number>} */
	const exited = new Promise((resolve) =>
		child.once('exit', (code) => {
			exitCode = code;
			resolve(code);
		})
	);

	const ready = new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(Object.assign(new Error('The server did not start in time'), { stage: 'timeout' })), readyTimeoutMs);
		child.on('message', (msg) => {
			if (msg?.type === 'ready') {
				clearTimeout(timer);
				resolve(msg);
			} else if (msg?.type === 'checkpoint') {
				checkpoint = msg.result ?? { error: msg.error };
			} else if (msg?.type === 'fatal') {
				clearTimeout(timer);
				reject(Object.assign(new Error(msg.message), { stage: msg.stage, code: msg.code }));
			}
		});
		exited.then((code) => {
			clearTimeout(timer);
			reject(Object.assign(new Error(`The server stopped before it was ready (exit ${code})`), { stage: 'exit' }));
		});
	});
	ready.catch(() => {}); // a caller that never awaits it must not crash the shell

	child.once('spawn', () => child.postMessage({ type: 'start', ...start }));

	/** @type {Promise<{ exitCode: number, checkpoint: unknown }> | null} */
	let quitting = null;
	/** @param {number} timeoutMs */
	function quit(timeoutMs) {
		if (exitCode !== null) return Promise.resolve({ exitCode, checkpoint });
		quitting ??= new Promise((resolve) => {
			const timer = setTimeout(() => {
				child.kill();
				resolve({ exitCode: KILLED, checkpoint });
			}, timeoutMs);
			exited.then((code) => {
				clearTimeout(timer);
				resolve({ exitCode: code, checkpoint });
			});
			child.postMessage({ type: 'quit', timeoutMs });
		});
		return quitting;
	}

	return { ready, quit, exited, pid: () => child.pid };
}
