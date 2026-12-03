// The server's config and environment, built from the shell's paths and choices. Pure. The server
// reads nothing else (src/lib/server/config-schema.ts): its whole config travels as ITTRACKS_CONFIG,
// and the shell's own environment is never passed on, only the OS variables a process needs.
import path from 'node:path';

export const HOST = '127.0.0.1';
export const BODY_SIZE_LIMIT = '50M';
export const originOf = (/** @type {number} */ port) => `http://${HOST}:${port}`;

/**
 * The desktop preset's config for one launch.
 * @param {object} o
 * @param {import('./paths.js').ShellPaths} o.paths
 * @param {number} o.port
 * @param {string} o.migrationsDir
 * @param {string} o.sessionHash  sha256 hex of the launch's session token; the token itself stays in the shell
 * @param {string} o.proof        this launch's proof for AI assistants (also written to the discovery file)
 * @param {boolean} o.checkIntegrity  the first boot after a restore
 * @param {NodeJS.Platform} [o.os]
 */
export function desktopServerConfig({ paths, port, migrationsDir, sessionHash, proof, checkIntegrity, os = process.platform }) {
	const p = os === 'win32' ? path.win32 : path.posix;
	return {
		preset: 'desktop',
		dbPath: p.join(paths.data, 'ittracks.db'),
		migrationsDir,
		backupsDir: p.join(paths.data, 'backups'),
		checkIntegrity,
		port,
		origin: originOf(port),
		allowedHosts: [`${HOST}:${port}`, `localhost:${port}`],
		bodySizeLimit: BODY_SIZE_LIMIT,
		auth: { mode: 'local', sessionHash },
		mcpDiscovery: { file: paths.discovery, proof }
	};
}

/** The OS variables the server may see from the shell's environment. */
const PASS_THROUGH = ['TZ', 'LANG', 'LC_ALL', 'HOME', 'TMPDIR', 'USERPROFILE', 'TEMP', 'TMP', 'SystemRoot'];

/**
 * The server's whole environment. adapter-node's handler reads ORIGIN and BODY_SIZE_LIMIT itself,
 * so they are set from the same config.
 * @param {ReturnType<typeof desktopServerConfig>} config
 * @param {Record<string, string | undefined>} shellEnv
 * @returns {Record<string, string>}
 */
export function serverEnv(config, shellEnv) {
	/** @type {Record<string, string>} */
	const env = {};
	for (const k of PASS_THROUGH) if (shellEnv[k]) env[k] = /** @type {string} */ (shellEnv[k]);
	return {
		...env,
		NODE_ENV: 'production',
		ITTRACKS_CONFIG: JSON.stringify(config),
		ORIGIN: config.origin,
		BODY_SIZE_LIMIT: config.bodySizeLimit,
		UV_THREADPOOL_SIZE: '8'
	};
}
