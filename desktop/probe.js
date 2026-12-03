// The spike's probe: measures one run of the desktop app and returns the result as data.
// It runs only when ITTRACKS_PROBE names an output file, and only on a data folder the
// caller chose (ITTRACKS_DATA_DIR), because it creates an account and a habit there.
//
// First run on an empty folder: creates the account and a habit and logs it.
// Later runs: signs in and checks the logged habit is still there.
import { app, session } from 'electron';
import http from 'node:http';
import { readFileSync } from 'node:fs';
import os from 'node:os';
import { ensureStartMenuShortcut, tryNotification } from './notify.js';

export const PROBE_USER = 'probe';
export const PROBE_PASSWORD = 'probe-pass-1';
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

/** @param {Reply} r */
const cookieOf = (r) => (r.headers['set-cookie'] ?? []).map((c) => c.split(';')[0]).join('; ');

/**
 * Form posts as a browser sends them, with and without a same-origin Origin header, then
 * the habit check over the JSON actions API with the session cookie.
 * @param {string} origin
 */
async function forms(origin) {
	const form = (/** @type {string} */ path, /** @type {string} */ from) =>
		request(origin + path, {
			method: 'POST',
			headers: { origin: from, accept: 'text/html', 'content-type': 'application/x-www-form-urlencoded' },
			body: new URLSearchParams({ username: PROBE_USER, password: PROBE_PASSWORD }).toString()
		});
	const action = (/** @type {string} */ name, /** @type {unknown} */ input, /** @type {string} */ cookie) =>
		request(`${origin}/api/v1/actions/${name}`, {
			method: 'POST',
			headers: { cookie, 'content-type': 'application/json' },
			body: JSON.stringify(input)
		}).then((r) => ({ status: r.status, json: JSON.parse(r.body || '{}') }));

	const fresh = (await request(`${origin}/setup`)).status === 200;
	const path = fresh ? '/setup' : '/login';
	// The cross-site post first, so it can't be mistaken for one sent after signing in.
	const evil = await form(path, EVIL);
	const own = await form(path, origin);
	const cookie = cookieOf(own);
	const out = {
		phase: fresh ? 'first' : 'relaunch',
		path,
		ownStatus: own.status,
		evilStatus: evil.status,
		signedIn: own.status === 303 && cookie.length > 0,
		/** @type {Record<string, unknown>} */
		habit: {}
	};
	if (!out.signedIn) return { ...out, cookie };
	if (fresh) {
		const added = await action('setup', { changes: [{ op: 'add_habit', habit: { name: PROBE_HABIT, schedule: { kind: 'interval', every: 1 } } }], apply: true }, cookie);
		const logged = await action('log_done', { habit: PROBE_HABIT }, cookie);
		out.habit = { added: added.json.ok === true, logged: logged.json.result?.status === 'done' };
	}
	const logs = await action('logs', { habit: PROBE_HABIT }, cookie);
	out.habit.logsFound = logs.json.result?.total ?? 0;
	return { ...out, cookie };
}

/**
 * Runs a script in the page, retrying while a navigation replaces the page under it.
 * @param {Electron.WebContents} wc @param {string} code
 */
async function evalInPage(wc, code, tries = 3) {
	for (let i = 1; ; i++) {
		try {
			return await wc.executeJavaScript(code);
		} catch (e) {
			if (i >= tries) throw e;
			await new Promise((r) => setTimeout(r, 750));
		}
	}
}

/**
 * Signs in through the window's own login form, as a person would, and reports what the
 * browser side can do: the cookie and CSRF check in real Chromium, and Web Push.
 * @param {Electron.BrowserWindow} win
 * @param {string} origin
 */
async function windowChecks(win, origin) {
	const wc = win.webContents;
	const landed = new Promise((resolve) => {
		const onNav = (/** @type {unknown} */ _e, /** @type {string} */ url) => {
			if (new URL(url).pathname === '/') {
				wc.off('did-navigate', onNav);
				resolve(url);
			}
		};
		wc.on('did-navigate', onNav);
		setTimeout(() => resolve(null), 15_000);
	});
	// Reload: the window opened before the form checks created the account.
	/** @type {string | null} */
	let loadError = null;
	try {
		await wc.loadURL(`${origin}/`);
	} catch (e) {
		// Recorded rather than thrown: an aborted load can still end on a usable page.
		loadError = String(e);
		await new Promise((r) => setTimeout(r, 1000));
	}
	const startUrl = wc.getURL() || `${origin}/`;
	// After a relaunch the window's own session cookie may still be valid: then it opens on
	// Today and there is no form to fill.
	const needsLogin = new URL(startUrl).pathname === '/login';
	if (needsLogin)
		await wc.executeJavaScript(`(() => {
			const f = document.querySelector('form');
			f.querySelector('[name=username]').value = ${JSON.stringify(PROBE_USER)};
			f.querySelector('[name=password]').value = ${JSON.stringify(PROBE_PASSWORD)};
			f.requestSubmit();
		})()`);
	const landedAt = needsLogin ? await landed : startUrl;
	// Today renders after the navigation; give it a moment to hydrate.
	await new Promise((r) => setTimeout(r, 1500));
	const seesHabit = await evalInPage(wc, `document.body.innerText.includes(${JSON.stringify(PROBE_HABIT)})`);
	const push = await evalInPage(wc, `(async () => {
		const out = {
			serviceWorker: 'serviceWorker' in navigator,
			pushManager: 'PushManager' in window,
			notificationPermission: typeof Notification === 'undefined' ? 'none' : Notification.permission
		};
		try {
			const reg = await Promise.race([navigator.serviceWorker.ready, new Promise((_, no) => setTimeout(() => no(new Error('no service worker within 5 s')), 5000))]);
			out.registered = true;
			const key = await crypto.subtle.generateKey({ name: 'ECDH', namedCurve: 'P-256' }, true, ['deriveBits']);
			const raw = new Uint8Array(await crypto.subtle.exportKey('raw', key.publicKey));
			const sub = await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: raw });
			out.subscribe = 'ok';
			out.endpointHost = new URL(sub.endpoint).host;
			await sub.unsubscribe();
		} catch (e) {
			out.subscribe = 'failed';
			out.error = String(e && (e.name + ': ' + e.message));
		}
		return out;
	})()`);
	return { startUrl, loadError, signedInBy: needsLogin ? 'login form' : 'saved session', landedAt, seesHabit, push };
}

/** PSS in MB from /proc on Linux; other OSes report only the working set. */
function pssMB(/** @type {number} */ pid) {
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
		privateMB: p.memory.privateBytes ? Math.round(p.memory.privateBytes / 102.4) / 10 : null,
		pssMB: pssMB(p.pid)
	}));
	const sum = (/** @type {'workingSetMB' | 'pssMB'} */ k) =>
		procs.every((p) => p[k] != null) ? Math.round(procs.reduce((a, p) => a + /** @type {number} */ (p[k]), 0)) : null;
	return { totalWorkingSetMB: sum('workingSetMB'), totalPssMB: sum('pssMB'), procs };
}

/**
 * @param {object} ctx
 * @param {import('./config.js').ShellConfig} ctx.config
 * @param {string} ctx.origin
 * @param {Electron.BrowserWindow} ctx.win
 * @param {{ port: number, ms: number, native: Record<string, unknown> }} ctx.ready
 * @param {{ readyAt: number, firstLoadAt: number | null }} ctx.timing  ms since the process started
 * @param {number} ctx.notifyTimeoutMs
 */
export async function runProbe({ config, origin, win, ready, timing, notifyTimeoutMs }) {
	/** @type {Record<string, unknown>} */
	const result = {
		at: new Date().toISOString(),
		target: `${process.platform}-${process.arch}`,
		os: `${os.type()} ${os.release()}`,
		versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node },
		packaged: app.isPackaged,
		appPath: app.getAppPath(),
		asar: app.getAppPath().endsWith('.asar'),
		origin,
		server: { readyInUtilityMs: ready.ms, native: ready.native },
		coldStart: { serverReadyMs: Math.round(timing.readyAt), firstPageMs: timing.firstLoadAt && Math.round(timing.firstLoadAt) }
	};
	const step = async (/** @type {string} */ name, /** @type {() => Promise<unknown>} */ run) => {
		try {
			result[name] = await run();
		} catch (e) {
			result[name] = { error: String(/** @type {Error} */ (e)?.stack ?? e) };
		}
	};
	await step('forms', async () => {
		const { cookie: _cookie, ...rest } = await forms(origin);
		return rest;
	});
	await step('window', () => windowChecks(win, origin));
	await step('notification', async () => ({
		shortcut: ensureStartMenuShortcut(config.appId, config.productName),
		...(await tryNotification({ title: 'ittracks', body: 'A test notification from the desktop spike.', timeoutMs: notifyTimeoutMs }))
	}));
	// Memory once the page has settled.
	await new Promise((r) => setTimeout(r, 2000));
	await step('memory', async () => memory());
	await step('cookies', async () => (await session.fromPartition('persist:ittracks').cookies.get({})).map((c) => ({ name: c.name, secure: c.secure, httpOnly: c.httpOnly })));
	return result;
}
