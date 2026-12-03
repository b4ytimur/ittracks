// Where everything lives, per OS and channel, as one pure function; and the check that refuses a
// data folder where SQLite can be damaged (a network drive, a folder a sync app copies). The
// check asks the file system through an injected probe, so every rule is testable on any OS.
import path from 'node:path';
import { IDENTITY } from './identity.js';

/** @typedef {import('./identity.js').Channel} Channel */
/**
 * @typedef {object} ShellPaths
 * @property {string} profile    Chromium's userData: the window's cookies and caches, disposable
 * @property {string} config     shell.json
 * @property {string} data       ittracks.db, its lock, backups/
 * @property {string} logs       main.log, server.log
 * @property {string} discovery  the file AI assistants find the app by
 */

/**
 * @param {NodeJS.Platform} os
 * @param {Record<string, string | undefined>} env
 * @param {string} home
 * @param {{ channel?: Channel, dataRoot?: string | null, dataDir?: string | null }} [o]
 *   dataRoot: every path under one folder (dev and e2e builds only); dataDir: the data folder the person chose
 * @returns {ShellPaths}
 */
export function resolvePaths(os, env, home, { channel = 'release', dataRoot = null, dataDir = null } = {}) {
	const p = os === 'win32' ? path.win32 : path.posix;
	const id = IDENTITY[channel];
	const discoveryHome = env.ITTRACKS_HOME || (dataRoot && id.dataRoot ? dataRoot : p.join(home, '.ittracks'));
	const discovery = p.join(discoveryHome, id.discovery);
	if (dataRoot && id.dataRoot) {
		const profile = p.join(dataRoot, 'profile');
		return { profile, config: p.join(profile, 'shell.json'), data: dataDir || p.join(dataRoot, 'data'), logs: p.join(dataRoot, 'logs'), discovery };
	}
	/** @type {{ profile: string, data: string, logs: string }} */
	let at;
	if (os === 'darwin') {
		const profile = p.join(home, 'Library', 'Application Support', id.dir);
		at = { profile, data: p.join(profile, 'data'), logs: p.join(home, 'Library', 'Logs', id.dir) };
	} else if (os === 'win32') {
		// The local, non-roaming folder: a roaming profile would copy the database to other PCs.
		const profile = p.join(env.LOCALAPPDATA || p.join(home, 'AppData', 'Local'), id.dir);
		at = { profile, data: p.join(profile, 'data'), logs: p.join(profile, 'logs') };
	} else {
		const xdg = (/** @type {string} */ k, /** @type {string[]} */ fallback) => env[k] || p.join(home, ...fallback);
		at = {
			profile: p.join(xdg('XDG_CONFIG_HOME', ['.config']), id.dir),
			data: p.join(xdg('XDG_DATA_HOME', ['.local', 'share']), id.dir),
			logs: p.join(xdg('XDG_STATE_HOME', ['.local', 'state']), id.dir, 'logs')
		};
	}
	return { profile: at.profile, config: p.join(at.profile, 'shell.json'), data: dataDir || at.data, logs: at.logs, discovery };
}

/** Linux file system types SQLite's locking and WAL can't trust: NFS, SMB, SMB2, CIFS, FUSE (sshfs, rclone). */
export const NETWORK_FS = new Set([0x6969, 0x517b, 0xfe534d42, 0xff534d42, 0x65735546]);
/** Files a sync app keeps at the top of the folder it copies. */
const SYNC_MARKERS = /** @type {const} */ ([
	['.dropbox', 'Dropbox'],
	['.stfolder', 'Syncthing'],
	['.sync', 'Resilio Sync']
]);

/**
 * What checkLocation asks the file system. Each answers null when it can't tell; the folder is
 * then allowed.
 * @typedef {object} LocationProbe
 * @property {(p: string) => boolean} exists
 * @property {(p: string) => Promise<number | null>} statfsType     Linux
 * @property {(p: string) => Promise<boolean | null>} macMountIsLocal  macOS
 * @property {(p: string) => Promise<boolean | null>} winDriveIsRemote Windows
 */

/**
 * @typedef {{ ok: true } | { ok: false, why: 'network' | 'sync-root', name: string }} LocationVerdict
 */

/**
 * Whether ittracks may keep its database in `dir`. Run at every launch, before the server starts.
 * @param {NodeJS.Platform} os
 * @param {string} dir
 * @param {{ home: string, env: Record<string, string | undefined>, probe: LocationProbe }} ctx
 * @returns {Promise<LocationVerdict>}
 */
export async function checkLocation(os, dir, { home, env, probe }) {
	const p = os === 'win32' ? path.win32 : path.posix;
	const inside = (/** @type {string} */ root) => {
		const r = p.relative(root, dir);
		return r === '' || (!r.startsWith('..') && !p.isAbsolute(r));
	};
	if (os === 'darwin') {
		if (inside(p.join(home, 'Library', 'Mobile Documents'))) return { ok: false, why: 'sync-root', name: 'iCloud Drive' };
		const cloud = p.join(home, 'Library', 'CloudStorage');
		if (inside(cloud)) return { ok: false, why: 'sync-root', name: p.relative(cloud, dir).split(p.sep)[0].split('-')[0] || 'a sync app' };
	}
	if (os === 'win32') {
		for (const k of ['OneDrive', 'OneDriveConsumer', 'OneDriveCommercial']) if (env[k] && inside(env[k])) return { ok: false, why: 'sync-root', name: 'OneDrive' };
		if (dir.startsWith('\\\\')) return { ok: false, why: 'network', name: 'a network drive' };
	}
	// A sync app's marker in this folder or any folder above it.
	for (let d = dir; ; d = p.dirname(d)) {
		for (const [marker, name] of SYNC_MARKERS) if (probe.exists(p.join(d, marker))) return { ok: false, why: 'sync-root', name };
		if (p.dirname(d) === d) break;
	}
	// The nearest folder that exists: the data folder itself may not be made yet.
	let near = dir;
	while (!probe.exists(near) && p.dirname(near) !== near) near = p.dirname(near);
	const network =
		os === 'linux' ? await probe.statfsType(near).then((t) => (t === null ? null : NETWORK_FS.has(t))) : os === 'darwin' ? await probe.macMountIsLocal(near).then((l) => (l === null ? null : !l)) : os === 'win32' ? await probe.winDriveIsRemote(near) : null;
	return network ? { ok: false, why: 'network', name: 'a network drive' } : { ok: true };
}
