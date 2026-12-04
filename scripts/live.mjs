#!/usr/bin/env node
// `make live`: the app from this clone with the dev server, following main. Every few minutes it
// fetches main; when main moved, it fast-forwards, installs packages if the lockfile changed, and
// restarts the server, so the app picks up new migrations too. The open page reloads itself once
// the server is back (Vite's client does that), and your own edits still reload as you save.
//
// It never touches work in progress: it starts only on a clean main, and skips a pull while the
// tree has changes. It doesn't migrate up front either: the app does when it starts, after copying
// the database into backups/pre-update.
//
//   node scripts/live.mjs [--host localhost] [--port 5173] [--every 300]
//   DATABASE_PATH is read from the environment, as the app reads it.
import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, statSync } from 'node:fs';
import { dirname } from 'node:path';

const opt = (/** @type {string} */ name, /** @type {string} */ fallback) => {
	const i = process.argv.indexOf(`--${name}`);
	return i > 0 && process.argv[i + 1] ? process.argv[i + 1] : fallback;
};
const host = opt('host', 'localhost');
const port = opt('port', '5173');
const everyMs = Number(opt('every', '300')) * 1000;
const branch = 'main';
const url = `http://${host}:${port}`;
const db = process.env.DATABASE_PATH || './data/ittracks.db';

const say = (/** @type {string} */ line) => console.log(`[live ${new Date().toTimeString().slice(0, 5)}] ${line}`);
const git = (/** @type {string[]} */ ...args) => execFileSync('git', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const tracked = () => git('status', '--porcelain', '--untracked-files=no');

/** Packages, when the lockfile is newer than what was installed. */
function install() {
	const installed = 'node_modules/.package-lock.json';
	if (existsSync(installed) && statSync(installed).mtimeMs >= statSync('package-lock.json').mtimeMs) return;
	say('installing packages');
	execFileSync('npm', ['ci', '--no-audit', '--no-fund'], { stdio: 'inherit' });
}

/** @type {import('node:child_process').ChildProcess | null} */
let server = null;

function start() {
	server = spawn('npm', ['run', '--silent', 'dev', '--', '--host', host, '--port', port, '--strictPort', '--logLevel', 'warn'], {
		stdio: 'inherit',
		env: { ...process.env, DATABASE_PATH: db }
	});
	const mine = server;
	mine.on('exit', (code, signal) => {
		if (server !== mine) return; // stopped on purpose
		if (signal === 'SIGINT' || signal === 'SIGTERM') process.exit(0); // Ctrl+C reached it first
		say(`the server stopped (${signal ?? `exit ${code}`}); make live ends`);
		process.exit(code ?? 1);
	});
}

/** @returns {Promise<void>} */
function stop() {
	const s = server;
	server = null;
	if (!s || s.exitCode !== null) return Promise.resolve();
	return new Promise((resolve) => {
		const timer = setTimeout(() => s.kill('SIGKILL'), 10_000);
		s.once('exit', () => (clearTimeout(timer), resolve()));
		s.kill('SIGTERM');
	});
}

let busy = false;

/** Fetches main and, when it moved and the tree is clean, fast-forwards and restarts. */
async function follow() {
	if (busy) return;
	busy = true;
	try {
		await pull();
	} finally {
		busy = false;
	}
}

async function pull() {
	try {
		git('fetch', '--quiet', 'origin', branch);
	} catch (e) {
		return say(`fetch failed, trying again later: ${String(/** @type {Error} */ (e).message).split('\n')[0]}`);
	}
	const [here, there] = [git('rev-parse', 'HEAD'), git('rev-parse', `origin/${branch}`)];
	if (here === there) return;
	if (tracked()) return say('main moved, but this clone has uncommitted changes: not pulling');
	const lockBefore = git('rev-parse', 'HEAD:package-lock.json');
	try {
		git('merge', '--ff-only', '--quiet', `origin/${branch}`);
	} catch (e) {
		return say(`main moved but can't fast-forward (local commits?): ${String(/** @type {Error} */ (e).message).split('\n')[0]}`);
	}
	say(`updated to ${git('log', '-1', '--format=%h %s')}`);
	await stop();
	try {
		if (git('rev-parse', 'HEAD:package-lock.json') !== lockBefore) install();
	} catch {
		say('installing packages failed; starting with the ones there');
	}
	start();
}

// Start only on a clean main: pulling into anything else could lose or mix work.
const at = git('rev-parse', '--abbrev-ref', 'HEAD');
if (at !== branch) {
	console.error(`make live follows ${branch}, and this clone is on ${at}. Switch first: git switch ${branch}`);
	process.exit(1);
}
if (tracked()) {
	console.error('make live pulls main into this clone, and it has uncommitted changes. Commit or stash them first.');
	process.exit(1);
}
mkdirSync(dirname(db), { recursive: true });
install();
await follow();
if (!server) start();
say(`${url} follows ${branch}, checked every ${everyMs / 60_000} min. Ctrl+C stops it.`);
const timer = setInterval(() => void follow(), everyMs);
for (const sig of /** @type {const} */ (['SIGINT', 'SIGTERM']))
	process.on(sig, async () => {
		clearInterval(timer);
		await stop();
		process.exit(0);
	});
