// The shell's side of the server: runs wrapper.js in a utility process and turns the protocol
// (src/lib/host/protocol.ts) into a small interface. The rest of the shell never sees a message
// it didn't ask for: it subscribes to the ones it handles.
import { utilityProcess } from 'electron';

/** The shell's quit timing and exit codes, as src/lib/host/protocol.ts defines them (a test keeps them equal). */
export const QUIT = Object.freeze({ windowsMs: 2_000, serverMs: 8_000, killAfterMs: 10_000 });
export const EXIT = Object.freeze({ clean: 0, killed: 3 });

/** @typedef {import('../src/lib/host/protocol').ServerMsg} ServerMsg */
/** @typedef {import('../src/lib/host/protocol').HostCall} HostCall */

/**
 * @typedef {object} ServerHandle
 * @property {Promise<{ origin: string, schema: number }>} ready  rejects with { stage, code } on a fatal or an early exit
 * @property {(timeoutMs: number, killAfterMs: number) => Promise<'clean' | 'killed'>} stop
 * @property {Promise<number>} exited  settles when the process ends, for any reason
 * @property {(fn: (msg: ServerMsg) => void) => void} onMessage  notify, keepAlive
 * @property {(fn: (call: HostCall) => Promise<unknown>) => void} onCall  the shell's answer to each call
 */

/**
 * @param {object} o
 * @param {string} o.wrapperPath
 * @param {string} o.serverDir
 * @param {Record<string, string>} o.env  the server's whole environment
 * @param {string} o.cwd
 * @param {number} o.readyTimeoutMs
 * @param {(line: string) => void} o.log  the server's own output
 * @returns {ServerHandle}
 */
export function startServer({ wrapperPath, serverDir, env, cwd, readyTimeoutMs, log }) {
	const child = utilityProcess.fork(wrapperPath, [], { env, cwd, serviceName: 'ittracks server', stdio: 'pipe' });
	child.stdout?.on('data', (b) => log(String(b).trimEnd()));
	child.stderr?.on('data', (b) => log(String(b).trimEnd()));

	/** @type {number | null} */
	let exitCode = null;
	/** @type {Promise<number>} */
	const exited = new Promise((resolve) => child.once('exit', (code) => resolve((exitCode = code))));
	/** @type {((msg: ServerMsg) => void)[]} */
	const listeners = [];
	/** @type {(call: HostCall) => Promise<unknown>} */
	let answer = async () => {
		throw new Error('This call is not handled here.');
	};

	/** @type {Promise<{ origin: string, schema: number }>} */
	const ready = new Promise((resolve, reject) => {
		const timer = setTimeout(() => reject(Object.assign(new Error('The server did not start in time.'), { stage: 'boot', code: 'timeout' })), readyTimeoutMs);
		child.on('message', (/** @type {any} */ msg) => {
			if (msg?.type === 'ready') {
				clearTimeout(timer);
				resolve({ origin: msg.origin, schema: msg.schema });
			} else if (msg?.type === 'fatal') {
				clearTimeout(timer);
				reject(Object.assign(new Error(msg.message), { stage: msg.stage, code: msg.code }));
			} else if (msg?.type === 'call') {
				answer(msg.call).then(
					(value) => child.postMessage({ type: 'reply', id: msg.id, ok: true, value }),
					(e) => child.postMessage({ type: 'reply', id: msg.id, ok: false, error: String(e?.message ?? e) })
				);
			} else if (msg?.type) for (const fn of listeners) fn(msg);
		});
		exited.then((code) => {
			clearTimeout(timer);
			reject(Object.assign(new Error(`The server stopped before it was ready (exit ${code}).`), { stage: 'boot', code: 'exit' }));
		});
	});
	ready.catch(() => {}); // a caller that never awaits it must not crash the shell

	child.once('spawn', () => child.postMessage({ type: 'start', serverDir }));

	/** @type {Promise<'clean' | 'killed'> | null} */
	let stopping = null;
	/** Asks the server to quit; kills it if it hasn't exited by killAfterMs. @param {number} timeoutMs @param {number} killAfterMs @returns {Promise<'clean' | 'killed'>} */
	function stop(timeoutMs, killAfterMs) {
		if (exitCode !== null) return Promise.resolve(exitCode === 0 ? 'clean' : 'killed');
		return (stopping ??= new Promise((resolve) => {
			const timer = setTimeout(() => {
				child.kill();
				resolve('killed');
			}, killAfterMs);
			exited.then((code) => {
				clearTimeout(timer);
				resolve(code === 0 ? 'clean' : 'killed');
			});
			child.postMessage({ type: 'quit', timeoutMs });
		}));
	}

	return {
		ready,
		stop,
		exited,
		onMessage: (fn) => void listeners.push(fn),
		onCall: (fn) => void (answer = fn)
	};
}
