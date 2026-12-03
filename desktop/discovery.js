// The file AI assistants find the running app by (static/ittracks-mcp.mjs reads it): where the
// server answers and the proof it answers /api/v1/hello with. Written at every ready, readable by
// this user only, and removed at quit, so a stale file never points at another program's port.
import { chmodSync, mkdirSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * The file's content. fmt 1: { fmt, url, app, pid, proof }.
 * @param {{ origin: string, app: string, pid: number, proof: string }} o
 */
export const discoveryJson = ({ origin, app, pid, proof }) => JSON.stringify({ fmt: 1, url: origin, app, pid, proof }, null, 2);

/** @param {string} file @param {Parameters<typeof discoveryJson>[0]} o */
export function writeDiscovery(file, o) {
	const dir = dirname(file);
	mkdirSync(dir, { recursive: true, mode: 0o700 });
	if (process.platform !== 'win32') chmodSync(dir, 0o700);
	writeFileSync(`${file}.partial`, discoveryJson(o), { mode: 0o600 });
	renameSync(`${file}.partial`, file);
}

/** @param {string} file */
export function removeDiscovery(file) {
	try {
		rmSync(file, { force: true });
	} catch {
		// Gone already, or never written.
	}
}
