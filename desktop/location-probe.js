// The real file system behind checkLocation's questions (paths.js). Each answers null when it
// can't tell, and the folder is then allowed: a wrong refusal would lock a person out of the app.
import { execFile } from 'node:child_process';
import { existsSync, realpathSync } from 'node:fs';
import { statfs } from 'node:fs/promises';
import path from 'node:path';

/** macOS mount types SQLite's locking can't trust. */
const MAC_NETWORK = new Set(['smbfs', 'nfs', 'afpfs', 'webdav', 'cifs', 'ftp', 'macfuse', 'osxfuse']);

/**
 * The type of the mount holding `p`, from `mount`'s output ("<dev> on <dir> (<type>, ...)"): the
 * longest mount point that contains it.
 * @param {string} output @param {string} p @returns {string | null}
 */
export function mountTypeOf(output, p) {
	let best = { dir: '', type: /** @type {string | null} */ (null) };
	for (const line of output.split('\n')) {
		const m = / on (.+) \(([^,)]+)/.exec(line);
		if (!m) continue;
		const [, dir, type] = m;
		const inside = p === dir || p.startsWith(dir.endsWith('/') ? dir : `${dir}/`);
		if (inside && dir.length >= best.dir.length) best = { dir, type };
	}
	return best.type;
}

const run = (/** @type {string} */ cmd, /** @type {string[]} */ args) =>
	new Promise((resolve) => execFile(cmd, args, { timeout: 5000, windowsHide: true }, (err, out) => resolve(err ? null : String(out))));

/** @type {import('./paths.js').LocationProbe} */
export const locationProbe = {
	exists: existsSync,
	statfsType: (p) => statfs(p).then((s) => s.type, () => null),
	macMountIsLocal: async (p) => {
		const out = /** @type {string | null} */ (await run('/sbin/mount', []));
		const type = out && mountTypeOf(out, realpathSync(p));
		return type ? !MAC_NETWORK.has(type) : null;
	},
	winDriveIsRemote: async (p) => {
		const drive = path.win32.parse(path.win32.resolve(p)).root.slice(0, 2).toUpperCase();
		// The system drive is never a network drive; only another letter costs a PowerShell start.
		if (!/^[A-Z]:$/.test(drive) || drive === (process.env.SystemDrive ?? 'C:').toUpperCase()) return false;
		const out = /** @type {string | null} */ (await run('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', `(New-Object System.IO.DriveInfo('${drive}')).DriveType`]));
		return out ? out.trim() === 'Network' : null;
	}
};
