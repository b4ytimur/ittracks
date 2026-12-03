// The shell's settings, read from the environment only: this is the spike's whole
// configuration surface. Pure functions, no Electron import, so every part can be tested
// or swapped on its own.
import { join } from 'node:path';

/** Values that hold for every run unless the environment says otherwise. */
export const DEFAULTS = Object.freeze({
	appId: 'io.github.b4ytimur.ittracks.dev',
	productName: 'ittracks dev',
	host: '127.0.0.1',
	/** Dev and e2e builds use this range; release builds will use 28710-28759. */
	portRange: /** @type {[number, number]} */ ([28760, 28809]),
	bodySizeLimit: '50M',
	/** How long the server may take to start before the shell gives up. */
	readyTimeoutMs: 30_000,
	/** How long a graceful quit may take before the shell kills the server. */
	quitTimeoutMs: 3_000
});

/**
 * Where the database lives when ITTRACKS_DATA_DIR is not set: per-user, non-roaming storage.
 * @param {NodeJS.Platform} platform
 * @param {Record<string, string | undefined>} env
 * @param {string} appDataDir Electron's app.getPath('appData')
 * @param {string} dirName
 */
export function defaultDataDir(platform, env, appDataDir, dirName) {
	if (platform === 'win32' && env.LOCALAPPDATA) return join(env.LOCALAPPDATA, dirName);
	return join(appDataDir, dirName);
}

/**
 * @typedef {object} ShellConfig
 * @property {string} appId
 * @property {string} productName
 * @property {string} host
 * @property {number | null} port  null: the first free port in portRange
 * @property {[number, number]} portRange
 * @property {string} dataDir      the database and Chromium's profile
 * @property {string} dbPath
 * @property {string} serverDir    adapter-node's output, holding handler.js
 * @property {string} serverCwd    the server's working directory; it reads ./drizzle from there
 * @property {string} bodySizeLimit
 * @property {number} readyTimeoutMs
 * @property {number} quitTimeoutMs
 * @property {string | null} probeOut  when set, run the probe and write its result here
 * @property {number} probeNotifyMs     how long the probe waits for the OS to show its notification
 */

/**
 * @param {object} input
 * @param {Record<string, string | undefined>} input.env
 * @param {NodeJS.Platform} input.platform
 * @param {string} input.appDataDir
 * @param {string} input.appRoot      the folder holding package.json (an asar archive when packaged)
 * @param {string} input.resourcesDir process.resourcesPath
 * @param {boolean} input.packaged
 * @returns {ShellConfig}
 */
export function readConfig({ env, platform, appDataDir, appRoot, resourcesDir, packaged }) {
	const d = DEFAULTS;
	const dataDir = env.ITTRACKS_DATA_DIR || defaultDataDir(platform, env, appDataDir, 'ittracks-dev');
	return {
		appId: d.appId,
		productName: d.productName,
		host: d.host,
		port: env.ITTRACKS_PORT ? parsePort(env.ITTRACKS_PORT) : null,
		portRange: d.portRange,
		dataDir,
		dbPath: join(dataDir, 'ittracks.db'),
		serverDir: join(appRoot, 'server-build'),
		// A process can't change into a folder inside an asar archive, so a packaged app keeps
		// the migrations next to it in resources/ (electron-builder's extraResources).
		serverCwd: packaged ? resourcesDir : appRoot,
		bodySizeLimit: d.bodySizeLimit,
		readyTimeoutMs: d.readyTimeoutMs,
		quitTimeoutMs: d.quitTimeoutMs,
		probeOut: env.ITTRACKS_PROBE || null,
		// A person may need to answer the OS's permission prompt first (macOS).
		probeNotifyMs: env.ITTRACKS_PROBE_NOTIFY_MS ? Number(env.ITTRACKS_PROBE_NOTIFY_MS) : 10_000
	};
}

/** @param {string} value */
function parsePort(value) {
	const n = Number(value);
	if (!Number.isInteger(n) || n < 1 || n > 65535) throw new Error(`ITTRACKS_PORT is not a port: ${value}`);
	return n;
}

/** The variables the server may see from the shell's own environment, by OS need. */
const PASS_THROUGH = ['TZ', 'LANG', 'LC_ALL', 'HOME', 'TMPDIR', 'USERPROFILE', 'TEMP', 'TMP', 'SystemRoot'];

/**
 * The server's whole environment, built from the config. The shell's environment is never
 * spread into it; only the OS variables above pass through.
 * @param {ShellConfig} config
 * @param {number} port
 * @param {Record<string, string | undefined>} shellEnv
 * @returns {Record<string, string>}
 */
export function serverEnv(config, port, shellEnv) {
	/** @type {Record<string, string>} */
	const env = {};
	for (const k of PASS_THROUGH) if (shellEnv[k]) env[k] = /** @type {string} */ (shellEnv[k]);
	return {
		...env,
		NODE_ENV: 'production',
		DATABASE_PATH: config.dbPath,
		ORIGIN: originOf(config.host, port),
		BODY_SIZE_LIMIT: config.bodySizeLimit
	};
}

/** @param {string} host @param {number} port */
export const originOf = (host, port) => `http://${host}:${port}`;
