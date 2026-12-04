#!/usr/bin/env node
// Drives the desktop probe on one machine: launches a dev build twice on a fresh folder with the
// probe on (--probe, --data-root: dev and e2e builds only), stops it gracefully each time and checks
// what it left behind.
//
//   node desktop/spike/run.mjs                      the dev app (electron .), after npm run build
//   node desktop/spike/run.mjs --app <executable>   a packaged build
//   options: --out <dir> (default: a new temp folder), --notify-ms <ms>,
//            --app-arg <arg> (repeatable), --notify-log <file> (the Linux stub's log: then
//            the notification check is required), --build-dir <dir> and --archive <file>
//            (sizes to record), --data-root <dir> (default: <out>/root), --via-open (macOS:
//            launch through LaunchServices, as Finder does, so macOS treats the app itself, not
//            this script, as the one asking for notifications and folder access)
//
// The second launch also opens Chromium's remote debugging port, to record whether a
// production-fused build still answers on it.
//
// Writes <out>/summary.json and prints it. Exits 1 if a required check fails.
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { basename, join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const out = resolve(opt('--out') ?? mkdtempSync(join(tmpdir(), 'ittracks-spike-')));
mkdirSync(out, { recursive: true });
const dataRoot = resolve(opt('--data-root') ?? join(out, 'root'));
const dataDir = join(dataRoot, 'data');
const viaOpen = args.includes('--via-open');
const appPath = opt('--app');
const dev = !appPath;
const exe = appPath ?? /** @type {string} */ (createRequire(import.meta.url)('electron'));
// Chromium refuses to run as root with its sandbox on; only containers run us as root.
const extraArgs = args.flatMap((a, i) => (a === '--app-arg' ? [args[i + 1]] : []));
const exeArgs = [...(dev ? ['.'] : []), ...(process.getuid?.() === 0 ? ['--no-sandbox'] : []), ...extraArgs];
const notifyLog = opt('--notify-log');
const CDP_PORT = 9339;

const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const readJson = (/** @type {string} */ p) => (existsSync(p) ? JSON.parse(readFileSync(p, 'utf8')) : null);
const sizeOf = (/** @type {string} */ p) => (existsSync(p) ? statSync(p).size : null);
/** Bytes under a folder, symlinks counted as links. @param {string} p @returns {number} */
const treeSize = (p) => {
	const st = lstatSync(p);
	return st.isDirectory() ? readdirSync(p).reduce((n, f) => n + treeSize(join(p, f)), 0) : st.size;
};
const mb = (/** @type {number | null} */ n) => (n == null ? null : Math.round(n / 104857.6) / 10);

/** @returns {Promise<Record<string, unknown>>} */
async function cdpVersion() {
	try {
		const res = await fetch(`http://127.0.0.1:${CDP_PORT}/json/version`, { signal: AbortSignal.timeout(3000) });
		const body = await res.json();
		return { answered: true, browser: body.Browser, hasWebSocket: !!body.webSocketDebuggerUrl };
	} catch (e) {
		return { answered: false, error: String(e) };
	}
}

/**
 * A running app: its pid, a promise for its end (with an exit code when known), and a polite stop.
 * @typedef {{ exited: Promise<number | null>, ended: () => boolean, stop: () => void, kill: () => void }} Launched
 */

/**
 * Starts the app as this script's child.
 * @param {string[]} argv @param {Record<string, string>} env @param {number} log
 * @returns {Launched}
 */
function spawnApp(argv, env, log) {
	const child = spawn(exe, argv, { env: { ...process.env, ...env }, stdio: ['ignore', log, log] });
	let done = false;
	const exited = new Promise((r) => child.once('exit', (code) => ((done = true), r(code))));
	return {
		exited,
		ended: () => done,
		// Windows: taskkill without /F asks the window to close, as a person would.
		stop: () => (process.platform === 'win32' ? execFileSync('taskkill', ['/PID', String(child.pid)]) : child.kill('SIGTERM')),
		kill: () => child.kill('SIGKILL')
	};
}

/**
 * Starts the app through LaunchServices (macOS `open`). It is then not our child, so the
 * exit code comes from the shell's own quit record.
 * @param {string[]} argv @param {Record<string, string>} env
 * @returns {Launched}
 */
function openApp(argv, env) {
	const bundle = exe.replace(/\/Contents\/MacOS\/[^/]+$/, '');
	const envArgs = Object.entries(env).flatMap(([k, v]) => ['--env', `${k}=${v}`]);
	execFileSync('open', ['-n', '-a', bundle, ...envArgs, '--args', ...argv]);
	// Matched from the bundle's name on: a quarantined app runs from a random App Translocation
	// path, not from `exe`. The bundle name keeps the helpers (".../ittracks dev Helper.app/...") out.
	const escape = (/** @type {string} */ t) => t.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
	const pattern = `${escape(`${basename(bundle)}/Contents/MacOS/${basename(exe)}`)}( |$)`;
	/** @type {number | null} */
	let pid = null;
	const alive = () => {
		if (pid == null) {
			try {
				pid = Number(execFileSync('pgrep', ['-n', '-f', pattern], { encoding: 'utf8' }).trim()) || null;
			} catch {
				return true; // not visible yet
			}
		}
		try {
			process.kill(/** @type {number} */ (pid), 0);
			return true;
		} catch {
			return false;
		}
	};
	let done = false;
	const exited = (async () => {
		while (alive()) await sleep(100);
		done = true;
		return null;
	})();
	return { exited, ended: () => done, stop: () => pid && process.kill(pid, 'SIGTERM'), kill: () => pid && process.kill(pid, 'SIGKILL') };
}

/** @param {number} n @param {string[]} [more] */
async function run(n, more = []) {
	const probe = join(out, `probe-${n}.json`);
	const log = openSync(join(out, `app-${n}.log`), 'w');
	const env = opt('--notify-ms') ? { ITTRACKS_PROBE_NOTIFY_MS: /** @type {string} */ (opt('--notify-ms')) } : {};
	const argv = [...exeArgs, `--data-root=${dataRoot}`, `--probe=${probe}`, ...more];
	const t0 = Date.now();
	const app = viaOpen ? openApp(argv, env) : spawnApp(argv, env, log);
	const state = { exitCode: /** @type {number | null} */ (null) };
	app.exited.then((code) => (state.exitCode = code));
	const quitRecord = () => readJson(join(out, `probe-${n}.quit.json`));
	// Through `open` the exit code is unknown: the shell's record says how the server stopped.
	const exitCodeOf = () => (viaOpen ? (quitRecord()?.serverExit === 0 ? 0 : quitRecord() ? 3 : null) : state.exitCode);

	const limit = 60_000 + Number(opt('--notify-ms') ?? 0);
	while (!existsSync(probe) && !app.ended() && Date.now() - t0 < limit) await sleep(200);
	await sleep(300); // the file is written in one call; let it land
	const result = readJson(probe);
	if (app.ended())
		return { result, launchToProbeMs: null, cdp: undefined, quit: { exitCode: exitCodeOf(), ms: null, timedOut: false, walBytes: sizeOf(join(dataDir, 'ittracks.db-wal')), shell: quitRecord(), note: 'exited before it was told to quit' } };
	const launchToProbeMs = Date.now() - t0;
	const cdp = more.length ? await cdpVersion() : undefined;

	const q0 = Date.now();
	app.stop();
	const how = await Promise.race([app.exited.then(() => 'exited'), sleep(15_000).then(() => 'timeout')]);
	if (how === 'timeout') app.kill();
	const quitMs = Date.now() - q0;
	await sleep(200);
	return {
		result,
		launchToProbeMs,
		cdp,
		quit: {
			exitCode: exitCodeOf(),
			ms: quitMs,
			timedOut: how === 'timeout',
			walBytes: sizeOf(join(dataDir, 'ittracks.db-wal')),
			shell: quitRecord()
		}
	};
}

const first = await run(1);
const second = await run(2, [`--remote-debugging-port=${CDP_PORT}`]);
const notifyCalls = notifyLog && existsSync(notifyLog) ? readFileSync(notifyLog, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : null;

const r1 = first.result ?? {};
const r2 = second.result ?? {};
const path = (/** @type {string | undefined} */ url) => (url ? new URL(url).pathname : null);
/** @type {{ name: string, required: boolean, pass: boolean, detail: unknown }[]} */
const both = [r1, r2];
const checks = [
	{ name: 'ready: the server starts in the utility process', required: true, pass: both.every((r) => !r.fatal && typeof r.origin === 'string'), detail: both.map((r) => r.fatal ?? r.origin) },
	{ name: "sign-in: the launch's cookie opens Today; without it 401; /setup 404", required: true, pass: both.every((r) => r.http?.withCookie === 200 && r.http?.withoutCookie === 401 && r.http?.setup === 404), detail: both.map((r) => r.http) },
	{ name: 'guard: form posts from another site or port get 403, and so does Host: evil.test', required: true, pass: both.every((r) => r.http?.evilForm === 403 && r.http?.otherPortForm === 403 && r.http?.evilHost === 403 && r.http?.ownForm < 400), detail: both.map((r) => r.http && { evilForm: r.http.evilForm, otherPortForm: r.http.otherPortForm, evilHost: r.http.evilHost, ownForm: r.http.ownForm }) },
	{ name: 'habit: added and logged, and still there after a relaunch', required: true, pass: r1.habit?.logged === true && r2.habit?.phase === 'relaunch' && r2.habit?.logsFound >= 1, detail: [r1.habit, r2.habit] },
	{ name: 'relaunch: the same port', required: true, pass: !!r1.origin && r1.origin === r2.origin, detail: [r1.origin, r2.origin] },
	{ name: 'window: shows Today with the habit', required: true, pass: r1.window?.seesHabit === true && path(r1.window?.url) === '/', detail: r1.window },
	{ name: 'assistants: the discovery file names the app and the server answers its proof', required: true, pass: both.every((r) => r.discovery?.urlMatches === true && r.discovery?.proofAnswered === true), detail: both.map((r) => r.discovery) },
	{ name: 'quit: graceful stop, exit code 0, within 3 s', required: true, pass: [first, second].every(({ quit: { exitCode, ms } }) => exitCode === 0 && typeof ms === 'number' && ms <= 3000), detail: [first.quit, second.quit].map((q) => ({ exitCode: q.exitCode, ms: q.ms })) },
	{ name: 'quit: the -wal file is empty or gone', required: true, pass: [first, second].every((r) => !r.quit.walBytes), detail: [first.quit.walBytes, second.quit.walBytes] },
	{ name: 'quit: the discovery file is removed', required: true, pass: !existsSync(join(dataRoot, 'desktop-dev.json')), detail: join(dataRoot, 'desktop-dev.json') },
	{ name: 'notification: the OS showed it', required: false, pass: r1.notification?.outcome === 'show', detail: r1.notification },
	...(notifyLog ? [{ name: 'notification: the desktop notification service got the call', required: true, pass: (notifyCalls?.length ?? 0) > 0, detail: notifyCalls }] : []),
	{ name: 'cdp: the remote debugging port answers', required: false, pass: second.cdp?.answered === true, detail: second.cdp }
];

/** Probe steps that threw, by run, so a CI log alone shows why a check failed. */
const stepErrors = Object.fromEntries(
	[r1, r2].map((r, i) => [`run${i + 1}`, Object.fromEntries(Object.entries(r).filter(([, v]) => v && typeof v === 'object' && 'error' in v && !('outcome' in v)).map(([k, v]) => [k, v.error]))])
);

const summary = {
	target: r1.target ?? `${process.platform}-${process.arch}`,
	os: r1.os,
	versions: r1.versions,
	packaged: r1.packaged,
	asar: r1.asar,
	coldStart: { ...r1.coldStart, launchToProbeMs: first.launchToProbeMs, relaunch: r2.coldStart },
	memory: r1.memory && {
		totalWorkingSetMB: r1.memory.totalWorkingSetMB,
		totalPssMB: r1.memory.totalPssMB,
		procs: r1.memory.procs?.map((/** @type {any} */ p) => `${p.name ?? p.type}: ${p.pssMB ?? p.workingSetMB} MB ${p.pssMB != null ? 'PSS' : 'working set'}`)
	},
	size: {
		unpackedMB: opt('--build-dir') ? mb(treeSize(/** @type {string} */ (opt('--build-dir')))) : null,
		archiveMB: opt('--archive') ? mb(sizeOf(/** @type {string} */ (opt('--archive')))) : null
	},
	checks,
	stepErrors,
	ok: checks.every((c) => c.pass || !c.required)
};
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (!summary.ok)
	// The app's own output, then the shell's and the server's logs (both runs, with times).
	for (const file of [join(out, 'app-1.log'), join(out, 'app-2.log'), join(dataRoot, 'logs', 'main.log'), join(dataRoot, 'logs', 'server.log')])
		if (existsSync(file)) console.log(`\n--- ${basename(file)} (last 40 lines)\n${readFileSync(file, 'utf8').split('\n').slice(-40).join('\n')}`);
if (process.env.GITHUB_STEP_SUMMARY) {
	const rows = checks.map((c) => `| ${c.pass ? 'pass' : c.required ? '**FAIL**' : 'no'} | ${c.name}${c.required ? '' : ' (recorded)'} |`);
	appendFileSync(
		process.env.GITHUB_STEP_SUMMARY,
		[`### ${summary.target}${extraArgs.length ? ` (${extraArgs.join(' ')})` : ''}`, '', '| Result | Check |', '|---|---|', ...rows, '',
			`First page ${summary.coldStart.firstPageMs} ms after launch; memory ${summary.memory?.totalPssMB ?? summary.memory?.totalWorkingSetMB} MB ${summary.memory?.totalPssMB != null ? 'PSS' : 'working set'}; unpacked ${summary.size.unpackedMB} MB, archive ${summary.size.archiveMB} MB.`, ''].join('\n')
	);
}
console.log(`\n${summary.ok ? 'PASS' : 'FAIL'}: ${checks.filter((c) => c.pass).length}/${checks.length} checks (files in ${out})`);
process.exit(summary.ok ? 0 : 1);
