#!/usr/bin/env node
// Drives the desktop spike's checks on one machine: launches the app twice on a fresh data
// folder with the probe on, stops it gracefully each time and checks what it left behind.
//
//   node desktop/spike/run.mjs                      the dev app (electron .), after npm run build
//   node desktop/spike/run.mjs --app <executable>   a packaged build
//   options: --out <dir> (default: a new temp folder), --notify-ms <ms>,
//            --app-arg <arg> (repeatable), --notify-log <file> (the Linux stub's log: then
//            the notification check is required), --build-dir <dir> and --archive <file>
//            (sizes to record)
//
// The second launch also opens Chromium's remote debugging port, to record whether a
// production-fused build still answers on it.
//
// Writes <out>/summary.json and prints it. Exits 1 if a required check fails.
import { spawn, execFileSync } from 'node:child_process';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const out = resolve(opt('--out') ?? mkdtempSync(join(tmpdir(), 'ittracks-spike-')));
mkdirSync(out, { recursive: true });
const dataDir = join(out, 'data');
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

/** @param {number} n @param {string[]} [more] */
async function run(n, more = []) {
	const probe = join(out, `probe-${n}.json`);
	const log = openSync(join(out, `app-${n}.log`), 'w');
	const t0 = Date.now();
	const child = spawn(exe, [...exeArgs, ...more], {
		env: { ...process.env, ITTRACKS_DATA_DIR: dataDir, ITTRACKS_PROBE: probe, ...(opt('--notify-ms') ? { ITTRACKS_PROBE_NOTIFY_MS: opt('--notify-ms') } : {}) },
		stdio: ['ignore', log, log]
	});
	const state = { exitCode: /** @type {number | null} */ (null) };
	const exited = new Promise((r) => child.once('exit', (code) => r((state.exitCode = code))));

	while (!existsSync(probe) && state.exitCode === null && Date.now() - t0 < 120_000) await sleep(200);
	await sleep(300); // the file is written in one call; let it land
	const result = readJson(probe);
	if (state.exitCode !== null)
		return { result, launchToProbeMs: null, cdp: undefined, quit: { exitCode: state.exitCode, ms: null, timedOut: false, walBytes: sizeOf(join(dataDir, 'ittracks.db-wal')), shell: null, note: 'exited before it was told to quit' } };
	const launchToProbeMs = Date.now() - t0;
	const cdp = more.length ? await cdpVersion() : undefined;

	const q0 = Date.now();
	if (process.platform === 'win32') execFileSync('taskkill', ['/PID', String(child.pid)]); // no /F: a polite close
	else child.kill('SIGTERM');
	const timeout = sleep(15_000).then(() => 'timeout');
	const how = await Promise.race([exited.then(() => 'exited'), timeout]);
	if (how === 'timeout') child.kill('SIGKILL');
	const quitMs = Date.now() - q0;
	await sleep(200);
	return {
		result,
		launchToProbeMs,
		cdp,
		quit: {
			exitCode: state.exitCode,
			ms: quitMs,
			timedOut: how === 'timeout',
			walBytes: sizeOf(join(dataDir, 'ittracks.db-wal')),
			shell: readJson(join(out, `probe-${n}.quit.json`))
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
const checks = [
	{ name: 'ready: better-sqlite3 and argon2 load in the utility process', required: true, pass: !!r1.server?.native?.argon2?.verified && /^13\./.test(r1.server?.native?.betterSqlite3?.version ?? ''), detail: r1.server?.native ?? r1.fatal },
	{ name: 'forms: a same-origin form post saves (303)', required: true, pass: r1.forms?.ownStatus === 303 && r1.forms?.signedIn === true, detail: r1.forms },
	{ name: 'forms: the same post from http://evil.example gets 403', required: true, pass: r1.forms?.evilStatus === 403 && r2.forms?.evilStatus === 403, detail: [r1.forms?.evilStatus, r2.forms?.evilStatus] },
	{ name: 'relaunch: the logged habit is still there', required: true, pass: r1.forms?.habit?.logged === true && r2.forms?.phase === 'relaunch' && r2.forms?.habit?.logsFound >= 1, detail: r2.forms },
	{ name: 'window: signs in through the page and shows Today with the habit', required: true, pass: path(r1.window?.landedAt) === '/' && r1.window?.seesHabit === true, detail: r1.window && { landedAt: r1.window.landedAt, seesHabit: r1.window.seesHabit } },
	{ name: 'window: the session survives a relaunch', required: false, pass: r2.window?.signedInBy === 'saved session', detail: r2.window?.signedInBy },
	{ name: 'quit: graceful stop, exit code 0, within 3 s', required: true, pass: [first, second].every(({ quit: { exitCode, ms } }) => exitCode === 0 && typeof ms === 'number' && ms <= 3000), detail: [first.quit, second.quit].map((q) => ({ exitCode: q.exitCode, ms: q.ms })) },
	{ name: 'quit: the -wal file is empty or gone', required: true, pass: [first, second].every((r) => !r.quit.walBytes), detail: [first.quit.walBytes, second.quit.walBytes] },
	{ name: 'notification: the OS showed it', required: false, pass: r1.notification?.outcome === 'show', detail: r1.notification },
	...(notifyLog ? [{ name: 'notification: the desktop notification service got the call', required: true, pass: (notifyCalls?.length ?? 0) > 0, detail: notifyCalls }] : []),
	{ name: 'web push: a subscription works', required: false, pass: r1.window?.push?.subscribe === 'ok', detail: r1.window?.push },
	{ name: 'cdp: the remote debugging port answers', required: false, pass: second.cdp?.answered === true, detail: second.cdp }
];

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
	ok: checks.every((c) => c.pass || !c.required)
};
writeFileSync(join(out, 'summary.json'), JSON.stringify(summary, null, 2));
console.log(JSON.stringify(summary, null, 2));
if (process.env.GITHUB_STEP_SUMMARY) {
	const rows = checks.map((c) => `| ${c.pass ? 'pass' : c.required ? '**FAIL**' : 'no'} | ${c.name}${c.required ? '' : ' (recorded)'} |`);
	appendFileSync(
		process.env.GITHUB_STEP_SUMMARY,
		[`### ${summary.target}${extraArgs.length ? ` (${extraArgs.join(' ')})` : ''}`, '', '| Result | Check |', '|---|---|', ...rows, '',
			`Server ready ${summary.coldStart.serverReadyMs} ms, first page ${summary.coldStart.firstPageMs} ms after launch; memory ${summary.memory?.totalPssMB ?? summary.memory?.totalWorkingSetMB} MB ${summary.memory?.totalPssMB != null ? 'PSS' : 'working set'}; unpacked ${summary.size.unpackedMB} MB, archive ${summary.size.archiveMB} MB.`, ''].join('\n')
	);
}
console.log(`\n${summary.ok ? 'PASS' : 'FAIL'}: ${checks.filter((c) => c.pass).length}/${checks.length} checks (files in ${out})`);
process.exit(summary.ok ? 0 : 1);
