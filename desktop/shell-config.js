// The shell's own state, as data in shell.json beside Chromium's profile: the port it chose, the
// window's place, the page last open, and the one-time questions already asked. Read with every
// field checked (a damaged or hand-edited file falls back field by field), written atomically.
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname } from 'node:path';

/**
 * @typedef {object} WindowState
 * @property {number} [x]
 * @property {number} [y]
 * @property {number} width
 * @property {number} height
 * @property {boolean} maximized
 * @property {boolean} fullScreen
 */
/**
 * @typedef {object} ShellConfig
 * @property {1} fmt
 * @property {string} installId      spreads first ports, so two people on one computer rarely collide
 * @property {number | null} port    chosen once and kept: the origin keys the page's unsent changes
 * @property {string | null} dataDir the data folder the person chose; null for the default
 * @property {WindowState} window
 * @property {string} lastPath       the page to open next time, a same-origin path
 * @property {boolean} closeHintShown
 * @property {boolean} remindersAsked the one question switching on reminders brings (Start at login, or macOS's own Allow)
 * @property {{ version: string, schema: number } | null} lastGood  the app version and data version of
 *   the last start that reached ready; after an update that fails, the app offers that version
 * @property {string | null} updateFailed  a version whose install was undone (the Mac's swap); it is
 *   then only offered as a download, so a broken release isn't installed again every day
 */

export const WINDOW_DEFAULT = Object.freeze({ width: 1100, height: 780, maximized: false, fullScreen: false });
export const WINDOW_MIN = Object.freeze({ width: 360, height: 520 });

/** A path on the app's own origin, or '/'. Never a protocol-relative or backslash path that could leave it. */
export const samePath = (/** @type {unknown} */ p) => (typeof p === 'string' && p.startsWith('/') && !p.startsWith('//') && !/[\\\0\r\n]/.test(p) && p.length <= 2000 ? p : '/');

const num = (/** @type {unknown} */ v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : undefined);
const bool = (/** @type {unknown} */ v, d = false) => (typeof v === 'boolean' ? v : d);

/**
 * shell.json's text as a config, each field checked on its own.
 * @param {string | null} text
 * @returns {ShellConfig}
 */
export function readShellConfig(text) {
	/** @type {Record<string, any>} */
	let raw = {};
	try {
		const parsed = text ? JSON.parse(text) : {};
		if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) raw = parsed;
	} catch {
		// Damaged: every field takes its default.
	}
	const w = raw.window && typeof raw.window === 'object' ? raw.window : {};
	const port = num(raw.port);
	return {
		fmt: 1,
		installId: typeof raw.installId === 'string' && /^[\w-]{8,64}$/.test(raw.installId) ? raw.installId : randomUUID(),
		port: port && port >= 1024 && port <= 65535 ? port : null,
		dataDir: typeof raw.dataDir === 'string' && raw.dataDir ? raw.dataDir : null,
		window: {
			x: num(w.x),
			y: num(w.y),
			width: Math.max(WINDOW_MIN.width, num(w.width) ?? WINDOW_DEFAULT.width),
			height: Math.max(WINDOW_MIN.height, num(w.height) ?? WINDOW_DEFAULT.height),
			maximized: bool(w.maximized),
			fullScreen: bool(w.fullScreen)
		},
		lastPath: samePath(raw.lastPath),
		closeHintShown: bool(raw.closeHintShown),
		remindersAsked: bool(raw.remindersAsked),
		lastGood:
			raw.lastGood && typeof raw.lastGood.version === 'string' && Number.isInteger(raw.lastGood.schema) ? { version: raw.lastGood.version, schema: raw.lastGood.schema } : null,
		updateFailed: typeof raw.updateFailed === 'string' && /^[\w.+-]{1,64}$/.test(raw.updateFailed) ? raw.updateFailed : null
	};
}

/** @param {string} file @returns {ShellConfig} */
export function loadShellConfig(file) {
	let text = null;
	try {
		text = readFileSync(file, 'utf8');
	} catch {
		// First run.
	}
	return readShellConfig(text);
}

/** Written to a temp file, then renamed over the old one, so a crash never leaves half a file. @param {string} file @param {ShellConfig} cfg */
export function saveShellConfig(file, cfg) {
	mkdirSync(dirname(file), { recursive: true });
	writeFileSync(`${file}.partial`, JSON.stringify(cfg, null, 2));
	renameSync(`${file}.partial`, file);
}
