// The port the server listens on. Chosen once per install and kept, because the page's unsent
// changes and drafts are stored per origin; when it is taken, another one serves this launch only.
import net from 'node:net';

/**
 * Whether a port can be listened on. Any error counts as taken: Windows reports Hyper-V's and
 * WSL's reserved ports as EACCES.
 * @param {string} host @param {number} port @returns {Promise<boolean>}
 */
export function isFree(host, port) {
	return new Promise((resolve) => {
		const probe = net.createServer();
		probe.once('error', () => resolve(false));
		probe.listen({ host, port, exclusive: true }, () => probe.close(() => resolve(true)));
	});
}

/** Where in the range a new install starts looking: two people on one computer rarely pick the same port. @param {string} installId @param {number} size */
export function offsetOf(installId, size) {
	let h = 0x811c9dc5; // FNV-1a
	for (const ch of installId) h = Math.imul(h ^ ch.charCodeAt(0), 0x01000193) >>> 0;
	return h % size;
}

/**
 * @typedef {{ port: number, save: boolean, fallbackFrom: number | null }} PortChoice
 *   save: a first choice, to keep; fallbackFrom: the saved port was taken, so this one serves this launch only
 */

/**
 * @param {object} o
 * @param {number | null} o.saved
 * @param {[number, number]} o.range
 * @param {string} o.installId
 * @param {(port: number) => Promise<boolean>} o.isFree
 * @param {number[]} [o.skip] ports that just failed to listen
 * @returns {Promise<PortChoice | null>} null: every port in the range is taken
 */
export async function choosePort({ saved, range: [from, to], installId, isFree, skip = [] }) {
	const size = to - from + 1;
	const ok = async (/** @type {number} */ p) => !skip.includes(p) && (await isFree(p));
	if (saved && (await ok(saved))) return { port: saved, save: false, fallbackFrom: null };
	const start = saved && saved >= from && saved <= to ? saved - from + 1 : offsetOf(installId, size);
	for (let i = 0; i < size; i++) {
		const p = from + ((start + i) % size);
		if (p !== saved && (await ok(p))) return { port: p, save: !saved, fallbackFrom: saved };
	}
	return null;
}
