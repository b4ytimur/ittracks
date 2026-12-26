#!/usr/bin/env node
// The release smoke test: starts an installed release build with a fresh home folder, finds it
// the way an AI assistant does (the discovery file and its proof), checks that it is signed-in only
// and guarded, then quits it the way a person does and checks what it left behind.
//
//   node desktop/ci/smoke.mjs --exe <installed executable> [--app <macOS .app>] [--out <dir>]
//     [--target <budget target> --installer <downloaded file> --installed <install folder>]
//     [--version <version>] [--upgraded]
//
// --app: also asserts that Gatekeeper rejects the build (spctl), so the download page's steps
// (Open Anyway) stay true. --target: also checks the download and the install folder against
// desktop/budgets.json (a target's own figure where it has one). --version: also asserts that this
// is the version that ran. --upgraded: --out is a folder an older version's run left, so the app
// opens on that version's data, and has to keep it. Writes <out>/smoke.json and exits 1 if a check
// fails.
import { spawn, execFileSync, spawnSync } from 'node:child_process';
import { createHmac, randomBytes } from 'node:crypto';
import { appendFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const exe = resolve(/** @type {string} */ (opt('--exe')));
const out = resolve(opt('--out') ?? mkdtempSync(join(tmpdir(), 'ittracks-smoke-')));
mkdirSync(out, { recursive: true });
const home = join(out, 'home');
mkdirSync(home, { recursive: true });
const win = process.platform === 'win32';
// Where the release build keeps its data for this home (desktop/paths.js).
const data =
	process.platform === 'darwin' ? join(home, 'Library', 'Application Support', 'ittracks', 'data') : win ? join(home, 'AppData', 'Local', 'ittracks', 'data') : join(home, '.local', 'share', 'ittracks');
const db = join(data, 'ittracks.db');
// The window profile's folder, where the shell keeps shell.json.
const profile = process.platform === 'linux' ? join(home, '.config', 'ittracks') : dirname(data);
const discovery = join(home, '.ittracks', 'desktop.json');
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/** @type {{ name: string, pass: boolean, detail?: unknown }[]} */
const checks = [];
const check = (/** @type {string} */ name, /** @type {boolean} */ pass, /** @type {unknown} */ detail) => void checks.push({ name, pass, detail });

if (opt('--app')) {
	// A whole ad-hoc signature is what makes macOS offer Open Anyway rather than call the app damaged.
	const sig = spawnSync('codesign', ['--verify', '--deep', '--strict', '--verbose=2', /** @type {string} */ (opt('--app'))], { encoding: 'utf8' });
	check('macOS: the ad-hoc signature is whole (codesign --verify)', sig.status === 0, (sig.stderr || sig.stdout).trim());
	const status = spawnSync('spctl', ['--status'], { encoding: 'utf8' });
	const r = spawnSync('spctl', ['--assess', '--type', 'execute', '-vv', /** @type {string} */ (opt('--app'))], { encoding: 'utf8' });
	check('macOS: Gatekeeper rejects the unsigned preview, as the download page says', r.status !== 0, { status: (status.stdout || status.stderr).trim(), assess: (r.stderr || r.stdout).trim() });
}

if (opt('--target')) {
	const target = /** @type {string} */ (opt('--target'));
	const { budgets } = JSON.parse(readFileSync(join(dirname(fileURLToPath(import.meta.url)), '..', 'budgets.json'), 'utf8'));
	/** Bytes in a folder, symlinks counted as links. @param {string} p @returns {number} */
	const size = (p) => {
		const st = lstatSync(p);
		return st.isDirectory() ? readdirSync(p).reduce((sum, f) => sum + size(join(p, f)), 0) : st.size;
	};
	const mb = (/** @type {number} */ bytes) => Math.round((bytes / 1e6) * 10) / 10;
	for (const [key, path] of /** @type {const} */ ([['downloadMB', opt('--installer')], ['installedMB', opt('--installed')]])) {
		if (!path) continue;
		const budget = budgets[key];
		const limit = budget.targets?.[target] ?? budget.target;
		const got = mb(size(resolve(path)));
		check(`${key}: ${got} within ${limit} (${target})`, got <= limit, { got, limit, path });
	}
}

/** The account the data belongs to: another one would mean the app started on new data. */
const accountId = () => {
	if (!existsSync(db)) return null;
	const d = new DatabaseSync(db, { readOnly: true });
	try {
		return d.prepare('SELECT id FROM account').get()?.id ?? null;
	} finally {
		d.close();
	}
};
const accountBefore = accountId();

const env = { ...process.env, HOME: home, USERPROFILE: home, LOCALAPPDATA: join(home, 'AppData', 'Local'), XDG_CONFIG_HOME: '', XDG_DATA_HOME: '', XDG_STATE_HOME: '', ITTRACKS_HOME: '' };
// Chromium's own record of every request, from all of the app's sessions.
const netLog = join(out, 'net.json');
const argv = [`--log-net-log=${netLog}`, ...(process.getuid?.() === 0 ? ['--no-sandbox'] : [])];
const log = openSync(join(out, 'app.log'), 'w');
const t0 = Date.now();
const child = spawn(exe, argv, { env, stdio: ['ignore', log, log] });
let code = /** @type {number | null} */ (null);
let ended = false;
const exited = new Promise((r) => child.once('exit', (c) => ((ended = true), (code = c), r(null))));

while (!existsSync(discovery) && !ended && Date.now() - t0 < 90_000) await sleep(250);
await sleep(300);
const found = existsSync(discovery) ? JSON.parse(readFileSync(discovery, 'utf8')) : null;
check('starts and writes the discovery file', !!found?.url, { ms: Date.now() - t0, found: found && { url: found.url, app: found.app } });

if (found?.url) {
	const nonce = randomBytes(16).toString('base64url');
	const hello = await fetch(`${found.url}/api/v1/hello?nonce=${nonce}`).then((r) => r.json()).catch((e) => ({ error: String(e) }));
	check('answers the discovery file’s proof', hello?.result?.mac === createHmac('sha256', found.proof).update(nonce).digest('base64url'), hello);
	const page = await fetch(`${found.url}/`, { redirect: 'manual' }).then((r) => r.status).catch(String);
	check('a request without the window’s cookie gets 401', page === 401, page);
	const setup = await fetch(`${found.url}/setup`, { redirect: 'manual' }).then((r) => r.status).catch(String);
	check('/setup is not there (404 or 401)', setup === 404 || setup === 401, setup);
	check('listens on its own port range', /^http:\/\/127\.0\.0\.1:287[1-5]\d$/.test(found.url), found.url);
	await sleep(1500);
}

// Quit as a person does: SIGTERM, or on Windows a close request (taskkill without /F).
const q0 = Date.now();
if (!ended) {
	if (win) {
		try {
			execFileSync('taskkill', ['/PID', String(child.pid)]);
		} catch {
			// Already gone.
		}
	} else child.kill('SIGTERM');
}
const how = await Promise.race([exited.then(() => 'exited'), sleep(15_000).then(() => 'timeout')]);
if (how === 'timeout') child.kill('SIGKILL');
await sleep(300);
const wal = join(data, 'ittracks.db-wal');
check('quits cleanly: exit code 0 within the quit budget (12 s)', code === 0 && how === 'exited', { code, ms: Date.now() - q0 });
check('leaves no -wal behind', !existsSync(wal) || statSync(wal).size === 0, existsSync(wal) ? statSync(wal).size : null);
check('removes the discovery file', !existsSync(discovery), discovery);
check('kept its data where the release build keeps it', existsSync(db), data);
// What docs/privacy.md promises. The update check comes 30 s after the start, so GitHub is allowed but not expected.
const hosts = existsSync(netLog) ? [...new Set([...readFileSync(netLog, 'utf8').matchAll(/"url":"(?:https?|wss?):\/\/([^/:"]+)/g)].map((m) => m[1]))] : null;
check('connects to nothing but itself and GitHub', !!hosts?.includes('127.0.0.1') && hosts.every((h) => h === '127.0.0.1' || /(^|\.)github(usercontent)?\.com$/.test(h)), hosts);
if (args.includes('--upgraded')) check('kept the data of the version before', !!accountBefore && accountId() === accountBefore, { before: accountBefore, after: accountId() });
if (opt('--version')) {
	const shellJson = join(profile, 'shell.json');
	const ran = existsSync(shellJson) ? JSON.parse(readFileSync(shellJson, 'utf8')).lastGood?.version : null;
	check(`is version ${opt('--version')}`, ran === opt('--version'), ran);
}

const ok = checks.every((c) => c.pass);
writeFileSync(join(out, 'smoke.json'), JSON.stringify({ exe, ok, checks }, null, 2));
for (const c of checks) console.log(`${c.pass ? 'pass' : 'FAIL'}  ${c.name}  ${JSON.stringify(c.detail) ?? ''}`);
if (!ok) console.log(`\n--- app.log\n${readFileSync(join(out, 'app.log'), 'utf8').split('\n').slice(-40).join('\n')}`);
if (process.env.GITHUB_STEP_SUMMARY)
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| Result | Check |', '|---|---|', ...checks.map((c) => `| ${c.pass ? 'pass' : '**FAIL**'} | ${c.name} |`), ''].join('\n'));
process.exit(ok ? 0 : 1);
