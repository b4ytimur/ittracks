// The Mac's bundle swap: where it may run, what it stages, and the helper run for real by /bin/sh
// with fake bundles, a fake `open` and a fake app that uses settleSwap, so the swap, the
// confirmation and every way back are tested on any Unix. Then the engine against a local feed:
// electron-updater's check and download, the sha512 check, the zip for this Mac, the staging.
import { execFileSync, spawn } from 'node:child_process';
import { createHash } from 'node:crypto';
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { bundleOf, pickMacZip, plistValue, settleSwap, stageDirOf, stageUpdate, startSwap, swapPlace, SWAP } from './mac-swap.js';
import { MacSwapUpdater } from './mac-updater.js';
import { createUpdater } from './updater.js';

const require = createRequire(import.meta.url);
const unix = process.platform !== 'win32';
const root = process.getuid?.() === 0;
const APP_ID = 'io.github.b4ytimur.ittracks';
/** @type {string[]} */
const cleanup = [];
afterEach(() => {
	for (const p of cleanup.splice(0)) rmSync(p, { recursive: true, force: true });
});
const tmp = () => {
	const d = mkdtempSync(join(tmpdir(), 'ittracks-swap-'));
	cleanup.push(d);
	return d;
};
const sleep = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

const plist = (/** @type {string} */ id, /** @type {string} */ version) =>
	`<?xml version="1.0" encoding="UTF-8"?>\n<plist version="1.0">\n<dict>\n\t<key>CFBundleIdentifier</key>\n\t<string>${id}</string>\n\t<key>CFBundleShortVersionString</key>\n\t<string>${version}</string>\n</dict>\n</plist>\n`;

/** A stand-in .app: Info.plist, an executable, and what the fake app does when opened. */
function fakeBundle(/** @type {string} */ path, { id = APP_ID, version = '1.0.0', behavior = 'ok' } = {}) {
	mkdirSync(join(path, 'Contents', 'MacOS'), { recursive: true });
	writeFileSync(join(path, 'Contents', 'Info.plist'), plist(id, version));
	writeFileSync(join(path, 'Contents', 'MacOS', 'ittracks'), '#!/bin/sh\n');
	writeFileSync(join(path, 'behavior'), behavior);
	return path;
}

/** Tools that copy instead of unzipping and record what ran. @param {Record<string, string>} zips zip path → folder holding the .app */
function fakeTools(zips, { quarantined = false, signatureOk = true } = {}) {
	/** @type {string[]} */
	const ran = [];
	return {
		ran,
		tools: {
			unzip: async (/** @type {string} */ zip, /** @type {string} */ into) => void (ran.push('unzip'), cpSync(zips[zip], into, { recursive: true })),
			infoXml: async (/** @type {string} */ app) => readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8'),
			verify: async () => {
				ran.push('verify');
				if (!signatureOk) throw new Error('a sealed resource is missing or invalid');
			},
			clearQuarantine: async () => void ran.push('clear'),
			quarantined: async () => (ran.push('quarantined?'), quarantined),
			arm64Mac: async () => true
		}
	};
}

describe('where the Mac app can replace itself', () => {
	it('finds the bundle an executable runs from, and the stage folder beside it', () => {
		expect(bundleOf('/Applications/ittracks.app/Contents/MacOS/ittracks')).toBe('/Applications/ittracks.app');
		expect(bundleOf('/opt/ittracks/ittracks')).toBeNull();
		expect(stageDirOf('/Applications/ittracks.app')).toBe('/Applications/.ittracks.app.update');
		expect(stageDirOf('/Users/a/Apps/ittracks 2.app')).toBe('/Users/a/Apps/.ittracks 2.app.update');
	});
	it('not from a translocated copy, a read-only disk image or a folder this user cannot write', () => {
		const ok = () => {};
		const fail = (/** @type {string} */ code, /** @type {string} */ only) => (/** @type {string} */ p) => {
			if (p === only) throw Object.assign(new Error(code), { code });
		};
		expect(swapPlace('/Applications/ittracks.app', ok)).toEqual({ ok: true });
		expect(swapPlace('/private/var/folders/x/T/AppTranslocation/ABC/d/ittracks.app', ok)).toEqual({ ok: false, why: 'translocated' });
		expect(swapPlace('/Volumes/ittracks 1.0.0/ittracks.app', fail('EROFS', '/Volumes/ittracks 1.0.0'))).toEqual({ ok: false, why: 'read-only' });
		expect(swapPlace('/Applications/ittracks.app', fail('EACCES', '/Applications'))).toEqual({ ok: false, why: 'not-writable' });
		expect(swapPlace('/Applications/ittracks.app', fail('EACCES', '/Applications/ittracks.app'))).toEqual({ ok: false, why: 'not-writable' });
	});
	it("picks this Mac's zip: arm64 on Apple silicon (x64 when that's all there is), never arm64 on Intel", () => {
		const f = (/** @type {string} */ name) => ({ url: new URL(`https://example.test/v1/${name}`) });
		const both = [f('ittracks-1.1.0-mac-x64.dmg'), f('ittracks-1.1.0-mac-x64.zip'), f('ittracks-1.1.0-mac-arm64.dmg'), f('ittracks-1.1.0-mac-arm64.zip')];
		expect(pickMacZip(both, true)?.url.pathname).toBe('/v1/ittracks-1.1.0-mac-arm64.zip');
		expect(pickMacZip(both, false)?.url.pathname).toBe('/v1/ittracks-1.1.0-mac-x64.zip');
		expect(pickMacZip([f('ittracks-1.1.0-mac-x64.zip')], true)?.url.pathname).toBe('/v1/ittracks-1.1.0-mac-x64.zip');
		expect(pickMacZip([f('ittracks-1.1.0-mac-arm64.zip')], false)).toBeNull();
		expect(pickMacZip([f('ittracks-1.1.0-mac-arm64.dmg')], true)).toBeNull();
	});
	it('reads strings from an XML property list', () => {
		const xml = plist('a.b&amp;c', '1.0.0-beta.2');
		expect([plistValue(xml, 'CFBundleIdentifier'), plistValue(xml, 'CFBundleShortVersionString'), plistValue(xml, 'Nope')]).toEqual(['a.b&c', '1.0.0-beta.2', null]);
	});
});

describe('staging an update', () => {
	/** This app in a folder, and a "zip" (a folder) holding the next version. */
	function setup(/** @type {{ id?: string, version?: string, apps?: number }} */ next = {}) {
		const dir = tmp();
		const bundle = fakeBundle(join(dir, 'Applications', 'ittracks.app'));
		const zip = join(dir, 'zip');
		for (let i = 0; i < (next.apps ?? 1); i++) fakeBundle(join(zip, i ? `other${i}.app` : 'ittracks.app'), { id: next.id, version: next.version ?? '1.1.0' });
		return { bundle, zips: { [join(dir, 'u.zip')]: zip }, file: join(dir, 'u.zip') };
	}
	it('unzips beside the app, checks id, version, quarantine and signature, and gives the staged path', async () => {
		const { bundle, zips, file } = setup();
		const { tools, ran } = fakeTools(zips);
		const app = await stageUpdate({ zip: file, bundle, version: '1.1.0', tools });
		expect(app).toBe(join(stageDirOf(bundle), 'new', 'ittracks.app'));
		expect(readFileSync(join(app, 'Contents', 'Info.plist'), 'utf8')).toContain('1.1.0');
		expect(ran).toEqual(['unzip', 'clear', 'quarantined?', 'verify']);
	});
	it('refuses another app, another version, two apps, a flag that stays and a broken signature', async () => {
		const cases = /** @type {const} */ ([
			[{ id: 'com.example.other' }, {}, 'ERR_SWAP_BUNDLE'],
			[{ version: '1.0.9' }, {}, 'ERR_SWAP_BUNDLE'],
			[{ apps: 2 }, {}, 'ERR_SWAP_BUNDLE'],
			[{}, { quarantined: true }, 'ERR_SWAP_QUARANTINE'],
			[{}, { signatureOk: false }, 'ERR_SWAP_SIGNATURE']
		]);
		for (const [next, tool, code] of cases) {
			const { bundle, zips, file } = setup(next);
			await expect(stageUpdate({ zip: file, bundle, version: '1.1.0', tools: fakeTools(zips, tool).tools })).rejects.toMatchObject({ code });
		}
	});
});

/** The fake app `open` starts: settleSwap as main.js uses it, then what the bundle's `behavior` says. */
const FAKE_APP = (/** @type {string} */ swapModule) => `
import { appendFileSync, readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { settleSwap, plistValue } from ${JSON.stringify(swapModule)};
const exe = process.argv[2];
const bundle = dirname(dirname(dirname(exe)));
const version = plistValue(readFileSync(join(bundle, 'Contents', 'Info.plist'), 'utf8'), 'CFBundleShortVersionString');
const behavior = readFileSync(join(bundle, 'behavior'), 'utf8').trim();
const report = (o) => appendFileSync(process.env.FAKE_REPORT, JSON.stringify({ version, pid: process.pid, args: process.argv.slice(3), ...o }) + '\\n');
process.on('SIGTERM', () => (report({ event: 'term' }), process.exit(0)));
setInterval(() => {}, 1000);
if (behavior === 'stuck') report({ event: 'open' });
else {
  const swap = settleSwap({ bundle, version, log: (l) => appendFileSync(process.env.FAKE_LOG, l + '\\n') });
  report({ event: 'open', rolledBack: swap.rolledBack });
  if (behavior === 'ok') setTimeout(() => (swap.ready(), report({ event: 'ready' })), 300);
  if (behavior === 'crash') setTimeout(() => process.exit(1), 300);
}
`;

/** `open -n <app> --args …` as macOS does it: starts the app and returns, or fails for an unopenable bundle. */
const FAKE_OPEN = (/** @type {string} */ fakeApp) => `#!/bin/sh
app=$1; shift; [ "$1" = "--args" ] && shift
[ "$(cat "$app/behavior")" = "unopenable" ] && exit 1
nohup "${process.execPath}" "${fakeApp}" "$app/Contents/MacOS/ittracks" "$@" > /dev/null 2>&1 &
exit 0
`;

describe.skipIf(!unix)('the helper, run for real', () => {
	/** @type {number[]} */
	let apps = [];
	afterEach(() => {
		for (const pid of apps.splice(0)) {
			try {
				process.kill(pid, 'SIGKILL');
			} catch {
				// Gone.
			}
		}
	});

	/**
	 * What each version did, without the old version's own ready: it says so 300 ms after it is back, which lands before
	 * or after the reports are read depending on the machine.
	 * @param {{ version: string, event: string }[]} reports
	 */
	const settled = (reports) => reports.filter((x) => !(x.version === '1.0.0' && x.event === 'ready')).map((x) => [x.version, x.event]);

	/**
	 * Version 1.0.0 installed, 1.1.0 staged with `behavior`, an "old app" that quits after 300 ms,
	 * then the helper. Resolves once the helper exits and, when it opened 1.0.0 again, that one opened.
	 * @param {string} behavior @param {{ timeoutS?: number, before?: (o: { bundle: string, dir: string }) => void }} [o]
	 */
	async function swapRun(behavior, { timeoutS = 3, before } = {}) {
		const dir = tmp();
		const scripts = tmp();
		const fakeApp = join(scripts, 'fake-app.mjs');
		writeFileSync(fakeApp, FAKE_APP(pathToFileURL(resolve('desktop/mac-swap.js')).href));
		writeFileSync(join(scripts, 'open'), FAKE_OPEN(fakeApp));
		chmodSync(join(scripts, 'open'), 0o755);
		const bundle = fakeBundle(join(dir, 'Apps', 'ittracks.app'), { version: '1.0.0' });
		const staged = fakeBundle(join(stageDirOf(bundle), 'new', 'ittracks.app'), { version: '1.1.0', behavior });
		const logFile = join(dir, 'main.log');
		const reportFile = join(dir, 'report.jsonl');
		process.env.FAKE_REPORT = reportFile;
		process.env.FAKE_LOG = logFile;
		before?.({ bundle, dir: stageDirOf(bundle) });
		const old = spawn('sleep', ['0.3']);
		const child = startSwap({ bundle, staged, version: '1.1.0', from: '1.0.0', logFile, args: ['--data-root=/tmp/x'], timeoutS, opener: [join(scripts, 'open')], pid: /** @type {number} */ (old.pid), spawn: (cmd, args, opts) => spawn(cmd, args, { ...opts, env: { ...opts.env, FAKE_REPORT: reportFile, FAKE_LOG: logFile } }) });
		const code = await new Promise((r) => child.on('exit', r));
		const reports = () => (existsSync(reportFile) ? readFileSync(reportFile, 'utf8').trim().split('\n').filter(Boolean).map((l) => JSON.parse(l)) : []);
		// The version opened last settles in its own time.
		for (let i = 0; i < 50 && !reports().some((r) => r.event === (code === 0 ? 'ready' : 'open') && r.version === (code === 0 ? '1.1.0' : '1.0.0')); i++) await sleep(100);
		await sleep(200);
		apps.push(...reports().map((r) => r.pid));
		const version = plistValue(readFileSync(join(bundle, 'Contents', 'Info.plist'), 'utf8'), 'CFBundleShortVersionString');
		return { code, version, reports: reports(), log: existsSync(logFile) ? readFileSync(logFile, 'utf8') : '', stage: stageDirOf(bundle), bundle };
	}

	it('swaps in the new version, opens it with the same arguments, and removes the old one once it is ready', async () => {
		const r = await swapRun('ok');
		expect(r.code).toBe(0);
		expect(r.version).toBe('1.1.0');
		expect(r.reports.filter((x) => x.event === 'open')).toMatchObject([{ version: '1.1.0', args: ['--data-root=/tmp/x'], rolledBack: null }]);
		expect(existsSync(r.stage)).toBe(false);
		expect(r.log).toMatch(/replaced .* with 1\.1\.0; opening it/);
		expect(r.log).toContain('1.1.0 is running; removing the old version');
	});
	it('a new version that quits before it is ready: the old one is back, opened, and told which version failed', async () => {
		const r = await swapRun('crash');
		expect(r.code).toBe(1);
		expect(r.version).toBe('1.0.0');
		expect(r.reports.filter((x) => x.event === 'open').map((x) => [x.version, x.rolledBack])).toEqual([
			['1.1.0', null],
			['1.0.0', '1.1.0']
		]);
		expect(r.log).toContain('going back: 1.1.0 quit before it was ready');
		expect(existsSync(r.stage)).toBe(false);
	});
	it('a new version that is not ready in time is stopped (SIGTERM) and the old one is back', async () => {
		const r = await swapRun('hang', { timeoutS: 2 });
		expect(r.code).toBe(1);
		expect(r.version).toBe('1.0.0');
		expect(settled(r.reports)).toEqual([
			['1.1.0', 'open'],
			['1.1.0', 'term'],
			['1.0.0', 'open']
		]);
		expect(r.log).toContain('going back: 1.1.0 was not ready within 2 s');
	});
	it('a new version that never got to write its pid is found by its path and stopped', async () => {
		const r = await swapRun('stuck', { timeoutS: 2 });
		expect(r.version).toBe('1.0.0');
		expect(settled(r.reports)).toEqual([
			['1.1.0', 'open'],
			['1.1.0', 'term'],
			['1.0.0', 'open']
		]);
	});
	it('a new version macOS cannot open: the old one is back at once', async () => {
		const r = await swapRun('unopenable');
		expect(r.version).toBe('1.0.0');
		expect(r.reports.filter((x) => x.event === 'open')).toMatchObject([{ version: '1.0.0', rolledBack: '1.1.0' }]);
		expect(r.log).toContain('going back: macOS could not open 1.1.0');
	});
	it.skipIf(root)('a folder it cannot change: nothing moves, the old one opens and is told', async () => {
		const r = await swapRun('ok', { before: ({ bundle }) => chmodSync(resolve(bundle, '..'), 0o555) });
		chmodSync(resolve(r.bundle, '..'), 0o755);
		expect(r.version).toBe('1.0.0');
		expect(r.log).toContain('nothing changed');
		expect(r.reports.filter((x) => x.event === 'open')).toMatchObject([{ version: '1.0.0', rolledBack: '1.1.0' }]);
	});
});

describe('what a launch finds', () => {
	it('a staged update the app quit without installing is removed; a running helper is left alone', () => {
		const dir = tmp();
		const bundle = join(dir, 'ittracks.app');
		const stage = stageDirOf(bundle);
		mkdirSync(join(stage, 'new'), { recursive: true });
		writeFileSync(join(stage, SWAP.files.plan), JSON.stringify({ fmt: 1, version: '1.1.0' }));
		writeFileSync(join(stage, SWAP.files.helper), '4242');
		expect(settleSwap({ bundle, version: '1.0.0', log: () => {}, isAlive: () => true }).rolledBack).toBeNull();
		expect(existsSync(stage)).toBe(true);
		settleSwap({ bundle, version: '1.0.0', log: () => {}, isAlive: () => false });
		expect(existsSync(stage)).toBe(false);
	});
	it('the version a swap opened writes its pid, then started once; with the helper gone it cleans up itself', () => {
		const dir = tmp();
		const bundle = join(dir, 'ittracks.app');
		const stage = stageDirOf(bundle);
		mkdirSync(join(stage, 'previous.app'), { recursive: true });
		writeFileSync(join(stage, SWAP.files.plan), JSON.stringify({ fmt: 1, version: '1.1.0', from: '1.0.0' }));
		writeFileSync(join(stage, SWAP.files.helper), '4242');
		let helperAlive = true;
		const s = settleSwap({ bundle, version: '1.1.0', log: () => {}, pid: 99, isAlive: () => helperAlive });
		expect(readFileSync(join(stage, 'pid'), 'utf8')).toBe('99');
		s.ready();
		expect(readFileSync(join(stage, 'started'), 'utf8')).toBe('1.1.0');
		expect(existsSync(join(stage, 'previous.app'))).toBe(true);

		rmSync(join(stage, 'started'));
		helperAlive = false;
		const again = settleSwap({ bundle, version: '1.1.0', log: () => {}, pid: 99, isAlive: () => helperAlive });
		again.ready();
		again.ready();
		expect(existsSync(stage)).toBe(false);
	});
});

/** electron-updater's HTTP client over plain node:http, as ElectronHttpExecutor does it over Chromium's. */
function testExecutor() {
	const { HttpExecutor, configureRequestUrl } = require('builder-util-runtime');
	return new (class extends HttpExecutor {
		/** @param {any} options @param {any} callback */
		createRequest(options, callback) {
			return require('node:http').request(options, callback);
		}
		/** @param {URL} url @param {string} destination @param {any} options */
		download(url, destination, options) {
			return options.cancellationToken.createPromise((/** @type {any} */ ok, /** @type {any} */ fail, /** @type {any} */ onCancel) => {
				const req = { headers: options.headers || undefined };
				configureRequestUrl(url, req);
				this.doDownload(req, { destination, options, onCancel, callback: (/** @type {any} */ e) => (e == null ? ok(destination) : fail(e)), responseHandler: null }, 0);
			});
		}
	})();
}

describe.skipIf(!unix)('the engine against a local feed', () => {
	/** A release 1.1.0 with an arm64 and an x64 zip, served on 127.0.0.1; `tamper` serves other bytes than the feed's sha512. */
	async function feed({ tamper = false } = {}) {
		const dir = tmp();
		const files = join(dir, 'feed');
		mkdirSync(files);
		/** @type {Record<string, string>} */
		const zips = {};
		const entries = [];
		for (const arch of ['x64', 'arm64']) {
			const src = join(dir, `src-${arch}`);
			fakeBundle(join(src, 'ittracks.app'), { version: '1.1.0' });
			writeFileSync(join(src, 'ittracks.app', 'arch'), arch);
			const name = `ittracks-1.1.0-mac-${arch}.zip`;
			execFileSync('zip', ['-qr', join(files, name), 'ittracks.app'], { cwd: src });
			const bytes = readFileSync(join(files, name));
			entries.push(`  - url: ${name}\n    sha512: ${createHash('sha512').update(bytes).digest('base64')}\n    size: ${bytes.length}`);
			zips[name] = src;
			if (tamper) writeFileSync(join(files, name), Buffer.concat([bytes, Buffer.from('x')]));
		}
		writeFileSync(join(files, 'latest-mac.yml'), `version: 1.1.0\nfiles:\n${entries.join('\n')}\npath: ittracks-1.1.0-mac-x64.zip\nreleaseDate: '2026-12-08T00:00:00.000Z'\n`);
		/** @type {string[]} */
		const served = [];
		const server = createServer((req, res) => {
			const name = decodeURIComponent(new URL(req.url ?? '/', 'http://x').pathname.slice(1));
			served.push(name);
			if (!/^[\w.-]+$/.test(name) || !existsSync(join(files, name))) return void res.writeHead(404).end();
			res.writeHead(200).end(readFileSync(join(files, name)));
		});
		await new Promise((r) => server.listen(0, '127.0.0.1', () => r(null)));
		cleanup.push(dir);
		const url = `http://127.0.0.1:${/** @type {import('node:net').AddressInfo} */ (server.address()).port}`;
		return { dir, url, zips, served, close: () => new Promise((r) => server.close(r)) };
	}

	/** The engine for an app 1.0.0 in <dir>/Applications, with fake macOS tools that unzip for real. */
	function engine(/** @type {Awaited<ReturnType<typeof feed>>} */ f, { place = () => ({ ok: true }), arm64 = true } = {}) {
		const bundle = fakeBundle(join(f.dir, 'Applications', 'ittracks.app'), { version: '1.0.0' });
		writeFileSync(join(f.dir, 'app-update.yml'), `provider: generic\nurl: ${f.url}\nupdaterCacheDirName: ittracks-updater\n`);
		const spawnSwap = vi.fn(() => ({ unref() {} }));
		const { tools } = fakeTools({});
		const app = { version: '1.0.0', name: 'ittracks', isPackaged: true, appUpdateConfigPath: join(f.dir, 'app-update.yml'), userDataPath: join(f.dir, 'profile'), baseCachePath: join(f.dir, 'cache'), whenReady: async () => {}, quit() {}, relaunch() {}, onQuit() {} };
		const u = new MacSwapUpdater(
			{
				bundle,
				place: /** @type {any} */ (place),
				tools: { ...tools, unzip: async (zip, into) => void execFileSync('unzip', ['-q', zip, '-d', into]), arm64Mac: async () => arm64 },
				logFile: join(f.dir, 'main.log'),
				spawn: /** @type {any} */ (spawnSwap)
			},
			undefined,
			/** @type {any} */ (app)
		);
		u.httpExecutor = testExecutor();
		u.autoDownload = false;
		// electron-updater picks latest-mac.yml by platform; the test runs anywhere.
		/** @type {any} */ (u)._testOnlyOptions = { platform: 'darwin', isUseDifferentialDownload: false };
		return { u, bundle, spawnSwap };
	}

	it('checks, downloads this Mac’s zip with its sha512 checked, stages it, and starts the swap at the quit', async () => {
		const f = await feed();
		try {
			const { u, bundle, spawnSwap } = engine(f);
			/** @type {string[]} */
			const asked = [];
			const restart = vi.fn();
			const updater = createUpdater({ autoUpdater: u, policy: 'install', version: '1.0.0', productName: 'ittracks', ask: async (q) => (asked.push(q.message), asked.length === 1 ? 0 : 1), openDownload: () => {}, restart, log: () => {}, timing: { firstMs: 0, everyMs: 3_600_000 } });
			updater.start();
			for (let i = 0; i < 100 && asked.length < 2; i++) await sleep(50);
			expect(asked).toEqual(['ittracks 1.1.0 is available', 'ittracks 1.1.0 is ready to install']);
			expect(f.served).toContain('ittracks-1.1.0-mac-arm64.zip');
			expect(f.served).not.toContain('ittracks-1.1.0-mac-x64.zip');
			const staged = join(stageDirOf(bundle), 'new', 'ittracks.app');
			expect(readFileSync(join(staged, 'arch'), 'utf8')).toBe('arm64');
			expect(updater.pending()).toBe('1.1.0');
			expect(restart).not.toHaveBeenCalled();

			updater.install();
			expect(spawnSwap).toHaveBeenCalledOnce();
			const [cmd, argv, opts] = /** @type {any[]} */ (spawnSwap.mock.calls[0]);
			expect([cmd, argv[0], argv[2]]).toEqual(['/bin/sh', '-c', 'ittracks-swap']);
			expect(opts).toMatchObject({ detached: true, env: { SWAP_APP: bundle, SWAP_NEW: staged, SWAP_VERSION: '1.1.0', SWAP_PID: String(process.pid), SWAP_TIMEOUT: String(SWAP.timeoutS), SWAP_OPEN: '/usr/bin/open -n' } });
			expect(JSON.parse(readFileSync(join(stageDirOf(bundle), 'plan.json'), 'utf8'))).toEqual({ fmt: 1, version: '1.1.0', from: '1.0.0' });
		} finally {
			await f.close();
		}
	});
	it('an Intel Mac downloads the x64 zip', async () => {
		const f = await feed();
		try {
			const { u, bundle } = engine(f, { arm64: false });
			await u.checkForUpdates();
			await u.downloadUpdate();
			expect(readFileSync(join(stageDirOf(bundle), 'new', 'ittracks.app', 'arch'), 'utf8')).toBe('x64');
		} finally {
			await f.close();
		}
	});
	it('a download that does not match the sha512 is refused: nothing is staged or offered', async () => {
		const f = await feed({ tamper: true });
		try {
			const { u, bundle } = engine(f);
			const downloaded = vi.fn();
			u.on('update-downloaded', downloaded);
			u.on('error', () => {});
			await u.checkForUpdates();
			await expect(u.downloadUpdate()).rejects.toMatchObject({ code: 'ERR_CHECKSUM_MISMATCH' });
			expect(downloaded).not.toHaveBeenCalled();
			expect(existsSync(join(stageDirOf(bundle), 'new', 'ittracks.app'))).toBe(false);
			u.quitAndInstall();
		} finally {
			await f.close();
		}
	});
	it('a place it can no longer write: the download is refused before it starts, and nothing installs', async () => {
		const f = await feed();
		try {
			const { u, spawnSwap } = engine(f, { place: () => ({ ok: false, why: 'not-writable' }) });
			u.on('error', () => {});
			await u.checkForUpdates();
			await expect(u.downloadUpdate()).rejects.toMatchObject({ code: 'ERR_SWAP_PLACE' });
			expect(f.served.filter((n) => n.endsWith('.zip'))).toEqual([]);
			u.quitAndInstall();
			expect(spawnSwap).not.toHaveBeenCalled();
			expect(readdirSync(f.dir)).not.toContain('.ittracks.app.update');
		} finally {
			await f.close();
		}
	});
});
