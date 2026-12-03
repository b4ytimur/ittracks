// Finds a port the server can listen on. The spike tries a fixed range in order; saving the
// chosen port per install comes later.
import net from 'node:net';

/**
 * @param {string} host
 * @param {number} port
 * @returns {Promise<boolean>}
 */
export function isFree(host, port) {
	return new Promise((resolve) => {
		const probe = net.createServer();
		probe.once('error', () => resolve(false));
		probe.listen({ host, port, exclusive: true }, () => probe.close(() => resolve(true)));
	});
}

/**
 * The first free port in [lo, hi], or the given port if it is set (taken or not: the server
 * then reports the clash itself).
 * @param {string} host
 * @param {number | null} port
 * @param {[number, number]} range
 */
export async function pickPort(host, port, [lo, hi]) {
	if (port) return port;
	for (let p = lo; p <= hi; p++) if (await isFree(host, p)) return p;
	throw new Error(`No free port between ${lo} and ${hi} on ${host}`);
}
