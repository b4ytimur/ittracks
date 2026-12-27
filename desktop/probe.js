// The CI probe: measures one run of a desktop build and returns the result as data. Only dev and e2e
// builds run it, with --probe=<file> and --data-root=<dir> (a folder the caller chose, because it
// adds a habit there). First run on an empty folder: adds a habit and logs it. Later runs: checks
// the logged habit is still there.
import { app, Notification, session, shell } from 'electron';
import { createHmac, randomBytes } from 'node:crypto';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { join } from 'node:path';
import { PARTITION, SESSION_COOKIE } from './session.js';

export const PROBE_HABIT = 'Spike check';
const EVIL = 'http://evil.example';

/**
 * @typedef {{ status: number, headers: http.IncomingHttpHeaders, body: string }} Reply
 * @param {string} url
 * @param {{ method?: string, headers?: Record<string, string>, body?: string }} [opts]
 * @returns {Promise<Reply>}
 */
function request(url, { method = 'GET', headers = {}, body } = {}) {
	return new Promise((resolve, reject) => {
		const req = http.request(url, { method, headers }, (res) => {
			let text = '';
			res.setEncoding('utf8');
			res.on('data', (c) => (text += c));
			res.on('end', () => resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text }));
		});
		req.on('error', reject);
		req.end(body);
	});
}

/**
 * The guard and the sign-in from outside the window: what another program on this computer, or a
 * page on another site, gets.
 * @param {string} origin @param {string} token
 */
async function http_(origin, token) {
	const cookie = `${SESSION_COOKIE}=${token}`;
	const form = (/** @type {string} */ from) =>
		request(`${origin}/?/firstRunDone`, { method: 'POST', headers: { cookie, origin: from, accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' }, body: '' });
	return {
		withCookie: (await request(`${origin}/`, { headers: { cookie } })).status,
		withoutCookie: (await request(`${origin}/`)).status,
		setup: (await request(`${origin}/setup`, { headers: { cookie } })).status,
		evilHost: (await request(`${origin}/`, { headers: { cookie, host: 'evil.test' } })).status,
		evilForm: (await form(EVIL)).status,
		otherPortForm: (await form(`http://127.0.0.1:${Number(new URL(origin).port) + 1}`)).status,
		ownForm: (await form(origin)).status
	};
}

/** The habit check over the JSON actions API, with the cookie and the app's Origin. @param {string} origin @param {string} token */
async function habit(origin, token) {
	const action = (/** @type {string} */ name, /** @type {unknown} */ input) =>
		request(`${origin}/api/v1/actions/${name}`, {
			method: 'POST',
			headers: { cookie: `${SESSION_COOKIE}=${token}`, origin, 'content-type': 'application/json' },
			body: JSON.stringify(input)
		}).then((r) => ({ status: r.status, json: JSON.parse(r.body || '{}') }));
	const before = await action('logs', { habits: [PROBE_HABIT] });
	const fresh = !(before.json.result?.total >= 1);
	/** @type {Record<string, unknown>} */
	const out = { phase: fresh ? 'first' : 'relaunch' };
	if (fresh) {
		const changes = [{ op: 'add_habit', habit: { name: PROBE_HABIT, schedule: { kind: 'interval', every: 1 } } }];
		const preview = await action('setup', { changes });
		const added = await action('setup', { changes, apply: true, check: preview.json.result?.check });
		const logged = await action('log_done', { habit: PROBE_HABIT });
		Object.assign(out, { added: added.json.ok === true, logged: logged.json.result?.status === 'done', addStatus: added.status });
	}
	out.logsFound = (await action('logs', { habits: [PROBE_HABIT] })).json.result?.total ?? 0;
	return out;
}

/** The discovery file, and whether the server answers its proof. @param {string} file @param {string} origin */
async function discovery(file, origin) {
	const d = JSON.parse(readFileSync(file, 'utf8'));
	const nonce = randomBytes(16).toString('base64url');
	const hello = JSON.parse((await request(`${origin}/api/v1/hello?nonce=${nonce}`)).body || '{}');
	return { urlMatches: d.url === origin, proofAnswered: hello.result?.mac === createHmac('sha256', d.proof).update(nonce).digest('base64url') };
}

const pause = (/** @type {number} */ ms) => new Promise((r) => setTimeout(r, ms));

/**
 * What the window shows once the habit exists: Today, signed in by the launch's cookie. On a fresh
 * profile the page reloads itself once for the time zone cookie (routes/+layout.svelte). When that
 * meets the loadURL here, Electron can report the finished page as loading for good, and
 * webContents.executeJavaScript waits for the end of loading. So this asks the page's frame, which
 * answers either way, until the habit is there or the tries run out.
 * @param {Electron.BrowserWindow} win @param {string} origin
 */
async function windowChecks(win, origin) {
	const wc = win.webContents;
	// Async, so that a frame replaced at this moment is a "no" too; the next try asks the new one.
	const habitShown = async () => wc.mainFrame.executeJavaScript(`document.body.innerText.includes(${JSON.stringify(PROBE_HABIT)})`);
	await Promise.race([wc.loadURL(`${origin}/`).catch(() => null), pause(10_000)]);
	let seesHabit = false;
	for (let i = 0; i < 10 && !seesHabit; i++) {
		await pause(i ? 750 : 1500);
		seesHabit = (await Promise.race([habitShown().catch(() => false), pause(2000)])) === true;
	}
	return { url: wc.getURL(), seesHabit, stillLoading: wc.isLoading() };
}

/**
 * Windows shows a toast only for an app with a Start Menu shortcut carrying its AppUserModelID; an
 * unpacked build has no installer, so the probe writes one.
 * @param {import('./identity.js').Identity} id
 */
function startMenuShortcut(id) {
	if (process.platform !== 'win32') return null;
	const path = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${id.productName}.lnk`);
	const written = shell.writeShortcutLink(path, 'create', { target: process.execPath, appUserModelId: id.appId, toastActivatorClsid: id.toastClsid });
	return { path, written };
}

/** Shows one notification and reports what the OS did with it. @param {number} timeoutMs */
function tryNotification(timeoutMs) {
	const supported = Notification.isSupported();
	if (!supported) return Promise.resolve({ supported, outcome: 'unsupported', ms: 0 });
	return new Promise((resolve) => {
		const n = new Notification({ title: 'ittracks', body: 'A test notification from the desktop probe.' });
		const t0 = performance.now();
		const finish = (/** @type {string} */ outcome, /** @type {string} */ error = '') => {
			clearTimeout(timer);
			resolve({ supported, outcome, ...(error ? { error } : {}), ms: Math.round(performance.now() - t0) });
		};
		const timer = setTimeout(() => finish('timeout'), timeoutMs);
		n.once('show', () => finish('show'));
		n.once('failed', (_e, error) => finish('failed', String(error)));
		n.show();
	});
}

/** PSS in MB from /proc on Linux; other OSes report only the working set. @param {number} pid */
function pssMB(pid) {
	if (process.platform !== 'linux') return null;
	try {
		const m = /^Pss:\s+(\d+) kB/m.exec(readFileSync(`/proc/${pid}/smaps_rollup`, 'utf8'));
		return m ? Math.round(Number(m[1]) / 102.4) / 10 : null;
	} catch {
		return null;
	}
}

function memory() {
	const procs = app.getAppMetrics().map((p) => ({
		type: p.type,
		name: p.name ?? p.serviceName ?? null,
		pid: p.pid,
		workingSetMB: Math.round(p.memory.workingSetSize / 102.4) / 10,
		pssMB: pssMB(p.pid)
	}));
	const sum = (/** @type {'workingSetMB' | 'pssMB'} */ k) => (procs.every((p) => p[k] != null) ? Math.round(procs.reduce((a, p) => a + /** @type {number} */ (p[k]), 0)) : null);
	return { totalWorkingSetMB: sum('workingSetMB'), totalPssMB: sum('pssMB'), procs };
}

/**
 * @param {object} ctx
 * @param {import('./identity.js').Identity} ctx.id
 * @param {string} ctx.origin
 * @param {Electron.BrowserWindow} ctx.win
 * @param {string} ctx.token  the launch's session token
 * @param {import('./paths.js').ShellPaths} ctx.paths
 * @param {number} [ctx.notifyTimeoutMs]
 * @param {(line: string) => void} [ctx.log]  each step as it starts, so a run that hangs shows where
 */
export async function runProbe({ id, origin, win, token, paths, notifyTimeoutMs = Number(process.env.ITTRACKS_PROBE_NOTIFY_MS) || 10_000, log = () => {} }) {
	/** @type {Record<string, unknown>} */
	const result = {
		at: new Date().toISOString(),
		target: `${process.platform}-${process.arch}`,
		os: `${os.type()} ${os.release()}`,
		versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
		packaged: app.isPackaged,
		asar: app.getAppPath().endsWith('.asar'),
		origin,
		// performance.now() counts from the process start.
		coldStart: { firstPageMs: Math.round(performance.now()) }
	};
	const step = async (/** @type {string} */ name, /** @type {() => Promise<unknown>} */ run) => {
		log(`[probe] ${name}`);
		try {
			result[name] = await run();
		} catch (e) {
			result[name] = { error: String(/** @type {Error} */ (e)?.stack ?? e) };
		}
	};
	await step('http', () => http_(origin, token));
	await step('habit', () => habit(origin, token));
	await step('discovery', () => discovery(paths.discovery, origin));
	await step('window', () => windowChecks(win, origin));
	await step('notification', async () => ({ shortcut: startMenuShortcut(id), ...(await tryNotification(notifyTimeoutMs)) }));
	await pause(2000);
	await step('memory', async () => memory());
	await step('cookies', async () => (await session.fromPartition(PARTITION).cookies.get({})).map((c) => ({ name: c.name, httpOnly: c.httpOnly, sameSite: c.sameSite, session: c.session })));
	return result;
}
