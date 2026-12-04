// A problem report: the file a person attaches to a new issue. It holds the app's versions, the
// system, and the end of the shell's and the server's logs, with keys, secrets in links, email
// addresses and the user name taken out. The shell builds it, so it works when the server can't
// start, and only saves it: nothing is sent anywhere.
import { zip } from '../src/lib/zip.js';

/** What is taken out of a log before it goes into a report, in order. Each rule says what it hides. */
export const REDACT = Object.freeze([
	{ hides: 'API keys and quick-log keys', find: /\bitk_[A-Za-z0-9_-]+/g, put: 'itk_…' },
	{ hides: 'the session cookie', find: /(ittracks_session=)[^;\s"']+/g, put: '$1…' },
	{ hides: 'secrets in links and form fields', find: /\b(key|token|proof|password|secret)=[^&\s"';]+/gi, put: '$1=…' },
	{ hides: 'bearer tokens', find: /\b(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, put: '$1…' },
	{ hides: 'email addresses', find: /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, put: '…@…' },
	{ hides: 'user names in paths', find: /([\\/](?:Users|home)[\\/]+)[^\\/\n"':]+/gi, put: '$1…' }
]);

/**
 * A log with the person's home folder written as ~ and every REDACT rule applied.
 * @param {string} text @param {string} home
 */
export function redact(text, home) {
	let out = home ? text.split(home).join('~') : text;
	for (const r of REDACT) out = out.replace(r.find, r.put);
	return out;
}

/**
 * The last maxBytes of a log, from the start of a line.
 * @param {string} text @param {number} maxBytes
 */
export function tail(text, maxBytes) {
	const bytes = Buffer.from(text, 'utf8');
	if (bytes.length <= maxBytes) return text;
	const cut = bytes.subarray(bytes.length - maxBytes).toString('utf8');
	const nl = cut.indexOf('\n');
	return `[the first ${bytes.length - maxBytes} bytes are left out]\n${nl === -1 ? cut : cut.slice(nl + 1)}`;
}

/** The logs a report takes: the newest of each, the rolled-over one when the current is missing. */
export const REPORT_LOGS = Object.freeze([
	['main.log', 'main.1.log'],
	['server.log', 'server.1.log']
]);

/**
 * @typedef {object} About
 * @property {string} app        the app's version
 * @property {string} channel    release, dev or e2e
 * @property {Record<string, string>} versions  electron, chrome, node
 * @property {string} platform   darwin, win32, linux
 * @property {string} system     the system's own version number
 * @property {string} arch
 * @property {number | null} schema  the data version the server last started on
 */

/** @param {About} a */
export function aboutText(a) {
	const os = { darwin: 'macOS', win32: 'Windows', linux: 'Linux' }[a.platform] ?? a.platform;
	return [
		`ittracks ${a.app} (${a.channel})`,
		`Electron ${a.versions.electron ?? '?'}, Chromium ${a.versions.chrome ?? '?'}, Node ${a.versions.node ?? '?'}`,
		`${os} ${a.system}, ${a.arch}`,
		`Data version ${a.schema ?? 'unknown'}`
	].join('\n');
}

/**
 * The report's files: about.txt, then each log that could be read, redacted and cut to its end.
 * @param {object} o
 * @param {About} o.about
 * @param {(name: string) => string | null} o.readLog  a log's text by file name, null when it can't be read
 * @param {string} o.home
 * @param {number} [o.maxBytes]  per log
 * @returns {{ name: string, text: string }[]}
 */
export function reportFiles({ about, readLog, home, maxBytes = 1024 * 1024 }) {
	/** @type {{ name: string, text: string }[]} */
	const files = [{ name: 'about.txt', text: `${aboutText(about)}\n` }];
	for (const names of REPORT_LOGS) {
		for (const name of names) {
			const text = readLog(name);
			if (text === null) continue;
			files.push({ name, text: tail(redact(text, home), maxBytes) });
			break;
		}
	}
	return files;
}

/** @param {Parameters<typeof reportFiles>[0]} o @param {Date} [when] */
export const reportZip = (o, when) => zip(reportFiles(o), when);

/** The report's file name, by local date. @param {Date} [at] */
export function reportName(at = new Date()) {
	const p = (/** @type {number} */ n) => String(n).padStart(2, '0');
	return `ittracks-report-${at.getFullYear()}-${p(at.getMonth() + 1)}-${p(at.getDate())}.zip`;
}

/**
 * The new-issue page with a few headings to fill in and the version line.
 * @param {string} site  the repository's page
 * @param {About} about
 */
export function issueUrl(site, about) {
	const body = ['**What happened**', '', '', '**What you expected**', '', '', '**Steps to see it**', '', '', '---', aboutText(about).split('\n').slice(0, 3).join(' · '), 'Attach the report ittracks saved by dragging it into this box.'].join('\n');
	return `${site}/issues/new?body=${encodeURIComponent(body)}`;
}

/** The dialog before the report is saved. */
export const reportAsk = Object.freeze({
	message: 'Report a problem',
	detail:
		"ittracks saves a report you can attach to a new issue on GitHub: the app's versions, your system, and the end of its logs, with keys and your user name taken out. Logs can name your habits or pages, so look through it before you attach it. ittracks sends nothing itself.",
	buttons: ['Save report…', 'Cancel'],
	defaultId: 0,
	cancelId: 1
});

/** The notice at the first launch after the app closed without quitting. */
export const closedUnexpectedly = Object.freeze({
	message: 'ittracks closed unexpectedly last time',
	detail: 'Your data is saved up to your last change. If something went wrong, a report helps fix it.',
	buttons: ['Report a problem…', 'Not now'],
	defaultId: 1,
	cancelId: 1
});
