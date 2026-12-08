#!/usr/bin/env node
// The Mac update, end to end on a real Mac: two test builds of this commit (e2e channel, ad-hoc
// signed, versions A < B), a local feed, and the real updater, helper, `open` and macOS tools.
//
//   node desktop/ci/swap-e2e.mjs --old <dist of A> --new <dist of B> [--out <dir>]
//
// 1. A, installed in a folder, finds B on the feed, downloads it (sha512 checked), stages it,
//    restarts; the helper swaps B in and opens it; B says it is ready; the old bundle is removed.
// 2. B finds C on the feed: B with its app.asar removed and signed again, so it can't start. The
//    helper goes back to B, which says C didn't install and from then on only offers C's download.
// Each dist holds the build's zip and latest-mac.yml (electron-builder with a generic publish
// config). Writes <out>/swap.json and exits 1 if a check fails.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { appendFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, openSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';

const args = process.argv.slice(2);
const opt = (/** @type {string} */ name) => {
	const i = args.indexOf(name);
	return i >= 0 ? args[i + 1] : undefined;
};
const oldDist = resolve(/** @type {string} */ (opt('--old')));
const newDist = resolve(/** @type {string} */ (opt('--new')));
const out = resolve(opt('--out') ?? mkdtempSync(join(tmpdir(), 'ittracks-swap-')));
mkdirSync(out, { recursive: true });
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));
const run = (/** @type {string} */ cmd, /** @type {string[]} */ a) => execFileSync(cmd, a, { encoding: 'utf8' });

/** @type {{ name: string, pass: boolean, detail?: unknown }[]} */
const checks = [];
const check = (/** @type {string} */ name, /** @type {boolean} */ pass, /** @type {unknown} */ detail) => {
	checks.push({ name, pass, detail });
	console.log(`${pass ? 'pass' : 'FAIL'}  ${name}  ${JSON.stringify(detail) ?? ''}`);
};

/** A dist's update file and zip. @param {string} dist */
function release(dist) {
	const yml = readFileSync(join(dist, 'latest-mac.yml'), 'utf8');
	const version = /^version: (.+)$/m.exec(yml)?.[1]?.trim() ?? '';
	const zip = readdirSync(dist).find((n) => n.endsWith('.zip'));
	if (!version || !zip) throw new Error(`No latest-mac.yml version or zip in ${dist}`);
	return { version, zip: join(dist, zip) };
}
const A = release(oldDist);
const B = release(newDist);

// Install A where this user can write, as a person who dragged it to Applications would have.
const apps = join(out, 'Applications');
rmSync(apps, { recursive: true, force: true });
mkdirSync(apps, { recursive: true });
run('/usr/bin/ditto', ['-x', '-k', A.zip, apps]);
const name = readdirSync(apps).find((n) => n.endsWith('.app'));
if (!name) throw new Error('No .app in the old zip');
const bundle = join(apps, name);
const exe = join(bundle, 'Contents', 'MacOS', readdirSync(join(bundle, 'Contents', 'MacOS'))[0]);
const stage = join(apps, `.${name}.update`);
const dataRoot = join(out, 'data');
const mainLog = join(dataRoot, 'logs', 'main.log');
const discovery = join(dataRoot, 'desktop-dev.json');
const versionOf = () => run('/usr/bin/plutil', ['-extract', 'CFBundleShortVersionString', 'raw', '-o', '-', join(bundle, 'Contents', 'Info.plist')]).trim();
const logText = () => (existsSync(mainLog) ? readFileSync(mainLog, 'utf8') : '');
const quarantined = () => run('/usr/bin/find', [bundle, '-xattrname', 'com.apple.quarantine', '-print']).trim();
const signatureWhole = () => {
	try {
		run('/usr/bin/codesign', ['--verify', '--deep', '--strict', bundle]);
		return true;
	} catch {
		return false;
	}
};

/** The feed: one folder served on 127.0.0.1. @type {string} */
let feedDir = newDist;
const server = createServer((req, res) => {
	const file = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname.slice(1));
	const path = join(feedDir, file);
	console.log(`feed: GET /${file}`);
	if (!/^[\w. -]+$/.test(file) || !existsSync(path)) return void res.writeHead(404).end();
	res.writeHead(200).end(readFileSync(path));
});
await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
const feed = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;

/** Starts the installed app with the test arguments; resolves its exit code. @param {string} logName @param {number} swapTimeout */
function launch(logName, swapTimeout) {
	const fd = openSync(join(out, logName), 'w');
	const child = spawn(exe, [`--data-root=${dataRoot}`, `--update-feed=${feed}`, '--update-auto=1', `--swap-timeout=${swapTimeout}`], { stdio: ['ignore', fd, fd] });
	return new Promise((r) => child.once('exit', (c) => r(c)));
}

/** Waits until `done()` or `ms` pass; resolves whether it happened. @param {() => boolean} done @param {number} ms */
async function until(done, ms) {
	const t0 = Date.now();
	while (Date.now() - t0 < ms) {
		if (done()) return true;
		await sleep(500);
	}
	return done();
}

/** The running app's pid, from its discovery file. */
const runningPid = () => {
	try {
		return JSON.parse(readFileSync(discovery, 'utf8')).pid;
	} catch {
		return null;
	}
};
const alive = (/** @type {number | null} */ pid) => {
	if (!pid) return false;
	try {
		process.kill(pid, 0);
		return true;
	} catch {
		return false;
	}
};
/** Quits the app the helper opened, as a person does, and waits for it. */
async function quitRunning() {
	const pid = runningPid();
	if (!alive(pid)) return;
	process.kill(pid, 'SIGTERM');
	await until(() => !alive(pid), 20_000);
}

try {
	// 1. A → B.
	check(`installed ${A.version}`, versionOf() === A.version, versionOf());
	const t0 = Date.now();
	const exitA = await Promise.race([launch('app-a.log', 120), sleep(240_000).then(() => 'timeout')]);
	check(`${A.version} found ${B.version}, staged it and quit to install it`, exitA === 0 && /\[update\] .* is staged and checked/.test(logText()), { exitA, ms: Date.now() - t0 });
	const swapped = await until(() => !existsSync(stage) && /is running; removing the old version/.test(logText()), 240_000);
	check(`the helper swapped in ${B.version}, which said it is ready; the old bundle is gone`, swapped, { ms: Date.now() - t0 });
	await until(() => alive(runningPid()), 30_000);
	check(`${B.version} is installed and running`, versionOf() === B.version && alive(runningPid()), { version: versionOf(), pid: runningPid() });
	check(`${B.version} opened on the same data with the same arguments`, logText().includes(`[update] opened by the update from ${A.version}`), null);
	check('the new bundle has a whole signature and no quarantine flag', signatureWhole() && quarantined() === '', { quarantined: quarantined() });
	await quitRunning();

	// 2. B → a broken C → back to B.
	const C = { version: B.version.replace(/(\d+)$/, (n) => String(Number(n) + 1)) };
	const cDir = join(out, 'feed-c');
	const cSrc = join(out, 'src-c');
	rmSync(cDir, { recursive: true, force: true });
	rmSync(cSrc, { recursive: true, force: true });
	mkdirSync(cDir, { recursive: true });
	const cApp = join(cSrc, name);
	run('/usr/bin/ditto', [bundle, cApp]);
	run('/usr/bin/plutil', ['-replace', 'CFBundleShortVersionString', '-string', C.version, join(cApp, 'Contents', 'Info.plist')]);
	rmSync(join(cApp, 'Contents', 'Resources', 'app.asar'));
	run('/usr/bin/codesign', ['--force', '--deep', '--sign', '-', cApp]);
	const cZip = `ittracks-${C.version}-mac-${process.arch === 'arm64' ? 'arm64' : 'x64'}.zip`;
	run('/usr/bin/ditto', ['-c', '-k', '--keepParent', cApp, join(cDir, cZip)]);
	const bytes = readFileSync(join(cDir, cZip));
	const sha512 = createHash('sha512').update(bytes).digest('base64');
	writeFileSync(join(cDir, 'latest-mac.yml'), `version: ${C.version}\nfiles:\n  - url: ${cZip}\n    sha512: ${sha512}\n    size: ${bytes.length}\npath: ${cZip}\nsha512: ${sha512}\nreleaseDate: '${new Date().toISOString()}'\n`);
	feedDir = cDir;

	const t1 = Date.now();
	const exitB = await Promise.race([launch('app-b.log', 45), sleep(240_000).then(() => 'timeout')]);
	check(`${B.version} found ${C.version}, staged it and quit to install it`, exitB === 0, { exitB, ms: Date.now() - t1 });
	const back = await until(() => logText().includes(`[update] ${C.version} did not start, so the helper put ${B.version} back`), 240_000);
	check(`${C.version} could not start, so the helper put ${B.version} back and opened it`, back && /\[swap\] going back: /.test(logText()), { ms: Date.now() - t1, why: /\[swap\] going back: (.*)/.exec(logText())?.[1] });
	await until(() => alive(runningPid()) && /download page of .* would open/.test(logText()), 60_000);
	check(`${B.version} is installed and running again, with a whole signature`, versionOf() === B.version && alive(runningPid()) && signatureWhole(), { version: versionOf(), pid: runningPid() });
	check(`${B.version} said ${C.version} didn't install, and only offers its download page now`, logText().includes(`asked "ittracks dev ${C.version} didn't install"`) && logText().includes(`the download page of ${C.version} would open`), null);
	check('the stage folder is gone', !existsSync(stage), stage);
	await quitRunning();
} catch (e) {
	check('the run finished', false, String(/** @type {Error} */ (e)?.stack ?? e));
} finally {
	server.close();
}

const ok = checks.every((c) => c.pass);
writeFileSync(join(out, 'swap.json'), JSON.stringify({ ok, checks }, null, 2));
if (existsSync(mainLog)) cpSync(mainLog, join(out, 'main.log'));
if (!ok) console.log(`\n--- main.log\n${logText().split('\n').slice(-80).join('\n')}`);
if (process.env.GITHUB_STEP_SUMMARY)
	appendFileSync(process.env.GITHUB_STEP_SUMMARY, ['| Result | Check |', '|---|---|', ...checks.map((c) => `| ${c.pass ? 'pass' : '**FAIL**'} | ${c.name} |`), ''].join('\n'));
process.exit(ok ? 0 : 1);
