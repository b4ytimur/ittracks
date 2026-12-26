// The desktop shell (Electron's main process) and its composition root: it reads who this build is,
// works out the paths, starts the unchanged server in a utility process (server-host.js, wrapper.js)
// and wires the window, menu, tray, notifications and dialogs to it. Every part it composes is a
// module with its own inputs; this file only decides the order and passes values between them.
import { app, BrowserWindow, dialog, Menu, nativeImage, Notification, powerMonitor, session, shell } from 'electron';
import { execFile } from 'node:child_process';
import { createHash, randomBytes } from 'node:crypto';
import { accessSync, constants, existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { homedir } from 'node:os';
import { basename, dirname, isAbsolute, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { channelOf, IDENTITY } from './identity.js';
import { checkLocation, resolvePaths } from './paths.js';
import { locationProbe } from './location-probe.js';
import { loadShellConfig, samePath, saveShellConfig } from './shell-config.js';
import { choosePort, isFree } from './ports.js';
import { desktopServerConfig, HOST, originOf, serverEnv } from './server-config.js';
import { EXIT, QUIT, startServer } from './server-host.js';
import { erasedNotice, eraseConfirm, fatalDialog, newestCopy, restoreConfirm } from './dialogs.js';
import { restoreFiles } from './restore.js';
import { eraseFiles } from './erase.js';
import { closedUnexpectedly, issueUrl, reportAsk, reportName, reportZip } from './report.js';
import { createUpdater, rolledBackNotice, UPDATE_TIMING, updatePolicy } from './updater.js';
import { bundleOf, macTools, settleSwap, swapPlace } from './mac-swap.js';
import { menuRows, toTemplate } from './menu.js';
import { openLog } from './log.js';
import { removeDiscovery, writeDiscovery } from './discovery.js';
import { noSpellCheck, PARTITION, secureSession, setSessionCookie } from './session.js';
import { createWindow } from './window.js';
import { hostNotifications } from './notify.js';
import { createTray } from './tray.js';
import { HIDDEN_ARG, loginItem, moveLoginItem } from './login-item.js';

const here = dirname(fileURLToPath(import.meta.url));
const os = process.platform;
const home = homedir();
const pkg = JSON.parse(readFileSync(join(app.getAppPath(), 'package.json'), 'utf8'));
const id = IDENTITY[channelOf(pkg)];
const SITE = String(pkg.homepage ?? 'https://github.com/ittracks/ittracks').replace(/\/$/, '');
const LINKS = { docs: `${SITE}/blob/main/docs/README.md`, download: `${SITE}/releases` };

/** --name=value, honoured only by builds whose identity allows it (dev and e2e). @param {string} name */
const testArg = (name) => (id.dataRoot ? (process.argv.find((a) => a.startsWith(`--${name}=`))?.slice(name.length + 3) ?? null) : null);
const dataRoot = testArg('data-root');
const probeOut = dataRoot ? testArg('probe') : null;
const hidden = process.argv.includes(HIDDEN_ARG);
const version = app.getVersion();
// Updates. A test build (dev, e2e) takes these only to test them: --update-feed=<url> turns its
// updater on against a generic feed, --update-auto=1 answers every update question with its first
// button without a dialog, --swap-timeout=<s> shortens the Mac helper's wait.
const updateFeed = testArg('update-feed');
const updateAuto = testArg('update-auto') === '1';
/** The .app this Mac build runs from; it installs an update by replacing it (mac-swap.js). */
const bundle = os === 'darwin' && app.isPackaged ? bundleOf(process.execPath) : null;
const place = bundle ? swapPlace(bundle) : null;
/** Only an installed release build updates itself (and a test build given a feed). */
const policy = app.isPackaged && (channelOf(pkg) === 'release' || updateFeed) ? updatePolicy(os, { canSwap: place?.ok === true }) : null;
/** What a test build's swap passes on to the new version, so it opens on the same test folder. */
const relaunchArgs = id.dataRoot ? process.argv.filter((a) => /^--(data-root|update-feed|update-auto|swap-timeout)=/.test(a)) : [];

// Paths: shell.json first (its place never depends on the data folder), then the data folder it names.
const firstPaths = resolvePaths(os, process.env, home, { channel: channelOf(pkg), dataRoot });
const cfg = loadShellConfig(firstPaths.config);
const paths = resolvePaths(os, process.env, home, { channel: channelOf(pkg), dataRoot, dataDir: cfg.dataDir });
const dbPath = join(paths.data, 'ittracks.db');
const backupsDir = join(paths.data, 'backups');
const saveCfg = () => {
	try {
		saveShellConfig(paths.config, cfg);
	} catch (e) {
		log(`[shell] shell.json not saved: ${String(e)}`);
	}
};

app.setName(id.productName);
app.setPath('userData', paths.profile);
app.setAppLogsPath(paths.logs);
if (os === 'win32') {
	app.setAppUserModelId(id.appId);
	app.setToastActivatorCLSID(id.toastClsid);
}
const log = openLog(join(paths.logs, 'main.log'), { home, echo: !app.isPackaged });
const serverLog = openLog(join(paths.logs, 'server.log'), { home, echo: !app.isPackaged });

if (!app.requestSingleInstanceLock()) app.exit(0);
else run();

function run() {
	// This launch's secrets, kept in memory only: the session cookie's token (the server gets its
	// hash) and the proof assistants check before they send a key.
	const token = randomBytes(32).toString('base64url');
	const sessionHash = createHash('sha256').update(token).digest('hex');
	const proof = randomBytes(32).toString('base64url');
	const migrationsDir = app.isPackaged ? join(process.resourcesPath, 'drizzle') : join(app.getAppPath(), 'drizzle');
	// Written at every ready and removed at every quit: still here, the last run ended without quitting.
	const closedBefore = existsSync(paths.discovery);
	// A Mac update in progress: this launch may be the new version the helper opened (it says when
	// it is ready), or the old one put back after the new one failed.
	const swap = bundle ? settleSwap({ bundle, version, log }) : null;
	if (swap?.rolledBack) {
		cfg.updateFailed = swap.rolledBack;
		saveCfg();
	}

	/** @type {import('./server-host.js').ServerHandle | null} */
	let server = null;
	/** The handle that reached ready; a server that stops after that is a crash. */
	let running = /** @type {import('./server-host.js').ServerHandle | null} */ (null);
	/** @type {string | null} */
	let origin = null;
	/** @type {(o: string) => void} */
	let gotOrigin = () => {};
	const firstOrigin = /** @type {Promise<string>} */ (new Promise((r) => (gotOrigin = r)));
	/** @type {BrowserWindow | null} */
	let win = null;
	/** @type {string[]} */
	let keepAlive = [];
	/** 'quitting': on the way out; 'restarting': the shell stopped the server on purpose. */
	let phase = /** @type {'starting' | 'running' | 'restarting' | 'quitting'} */ ('starting');
	/** @type {number[]} */
	let crashes = [];
	/** @type {ReturnType<typeof createUpdater> | null} */
	let updater = null;
	/** Settings › This app: the server says at every start and on every change. */
	let checkUpdates = true;

	const ses = () => session.fromPartition(PARTITION);
	const icon = join(app.getAppPath(), 'server-build', 'client', 'icon-192.png');
	const notes = hostNotifications({ origin: firstOrigin, session: ses, open: (p) => showWindow(p), icon: nativeImage.createFromPath(icon), log });
	const tray = os === 'darwin' ? null : createTray({ icon, productName: id.productName, onOpen: () => showWindow(), onQuit: () => app.quit() });
	if (os === 'win32') moveLoginItem(app);
	const login = loginItem({ os, app, env: process.env, home, dir: id.dir, productName: id.productName });

	/** Shows the window, on `path` if given, making it first if a hidden launch never did. @param {string} [path] */
	function showWindow(path) {
		if (!win || win.isDestroyed()) {
			win = createWindow({
				title: id.productName,
				state: cfg.window,
				devTools: id.devTools,
				show: true,
				origin: () => origin,
				onState: (s) => {
					cfg.window = s;
					saveCfg();
				},
				log
			});
			const remember = (/** @type {unknown} */ _e, /** @type {string} */ url) => {
				const u = new URL(url);
				if (u.origin === origin) cfg.lastPath = samePath(u.pathname + u.search);
			};
			win.webContents.on('did-navigate', remember);
			win.webContents.on('did-navigate-in-page', remember);
			win.on('closed', () => (win = null));
			// Windows is logging off or shutting down: stop the server cleanly while there is time.
			win.on('session-end', () => void quit());
			if (origin && phase === 'running') void win.loadURL(origin + samePath(path ?? cfg.lastPath));
			return;
		}
		if (path && origin) void win.loadURL(origin + samePath(path));
		if (win.isMinimized()) win.restore();
		win.show();
		win.focus();
	}

	/** The server's messages the shell handles: reminders, whether to keep running windowless, and what Settings sets for the shell. @param {import('./server-host.js').ServerMsg} msg */
	function onServerMsg(msg) {
		if (msg.type === 'notify') notes.show(msg.msg);
		else if (msg.type === 'prefs') checkUpdates = msg.checkUpdates;
		else if (msg.type === 'keepAlive') {
			keepAlive = msg.reasons;
			tray?.update(keepAlive);
			if (keepAlive.length && !cfg.remindersAsked) void askOnce();
		}
	}

	/**
	 * The one question switching on reminders brings. On a Mac it is macOS's own: it asks whether the
	 * app may notify with the app's first notification, and shows that one silently. So a "Reminders
	 * are on" notification asks now, and the first real reminder finds the answer given. Elsewhere:
	 * Start at login.
	 */
	async function askOnce() {
		cfg.remindersAsked = true;
		saveCfg();
		if (os === 'darwin') {
			notes.show({ title: 'Reminders are on', body: `${id.productName} reminds you here.`, url: '/settings', tag: 'reminders-on' });
		} else if (login.supported && !login.isOn()) {
			const { response } = await dialog.showMessageBox({
				type: 'question',
				message: `Start ${id.productName} when you log in?`,
				detail: `Reminders show while ${id.productName} runs. It can start hidden when you log in, so they keep coming after a restart. You can turn this off in your system's startup apps.`,
				buttons: ['Start at login', 'Not now'],
				defaultId: 0,
				cancelId: 1
			});
			if (response === 0) login.set(true);
		}
	}

	/** Work the server asks of the shell. @param {import('./server-host.js').HostCall} call */
	async function onCall(call) {
		if (call.name === 'revealPath') {
			const err = await shell.openPath(call.path);
			if (err) throw new Error(err);
			return null;
		}
		if (call.name === 'restoreBackup') return restoreBackup(call.file);
		if (call.name === 'deleteAllData') return deleteAll(call.copies);
		throw new Error('This call is not handled here.');
	}

	/** Asks, then deletes everything ittracks keeps on this computer and closes. @param {string[]} copies other folders automatic copies go to */
	async function deleteAll(copies) {
		const elsewhere = [...new Set(copies.filter((d) => typeof d === 'string' && isAbsolute(d)).map((d) => resolve(d)))].filter((d) => d !== resolve(backupsDir));
		const ask = eraseConfirm(elsewhere);
		const { response } = await dialog.showMessageBox({ type: 'warning', ...ask });
		if (response !== 0) return 'cancelled';
		// After the reply has gone back, so the page that asked gets its answer before the server stops.
		setImmediate(() => void erase(elsewhere));
		return 'applied';
	}

	/**
	 * The window's storage and cache, then the server, then the files, Start at login and the
	 * discovery file. It exits without quit(), which would write shell.json and the log again.
	 * @param {string[]} elsewhere
	 */
	async function erase(elsewhere) {
		phase = 'quitting';
		log('[erase] deleting all data');
		try {
			await ses().clearStorageData();
			await ses().clearCache();
		} catch (e) {
			log(`[erase] the window's storage was not cleared: ${String(e)}`);
		}
		for (const w of BrowserWindow.getAllWindows()) w.destroy();
		if (server) await server.stop(QUIT.serverMs, QUIT.killAfterMs);
		removeDiscovery(paths.discovery);
		if (login.isOn()) login.set(false);
		const { left } = eraseFiles({ data: paths.data, copies: [backupsDir, ...elsewhere], logs: paths.logs, files: [paths.config] });
		await dialog.showMessageBox({ type: 'info', ...erasedNotice(left) });
		app.exit(0);
	}

	/** What a problem report and its issue say about this app and this computer. @returns {import('./report.js').About} */
	function about() {
		return { app: version, channel: channelOf(pkg), versions: { electron: process.versions.electron, chrome: process.versions.chrome, node: process.versions.node }, platform: os, system: process.getSystemVersion(), arch: process.arch, schema: cfg.lastGood?.schema ?? null };
	}

	/** Asks, saves the report where the person picks and shows it, then opens a new issue on GitHub. */
	async function reportProblem() {
		const { response } = await dialog.showMessageBox({ type: 'info', ...reportAsk });
		if (response !== 0) return;
		log('[report] saving a problem report');
		const a = about();
		const readLog = (/** @type {string} */ name) => {
			try {
				return readFileSync(join(paths.logs, name), 'utf8');
			} catch {
				return null;
			}
		};
		const saved = await saveFile(reportName(), () => reportZip({ about: a, readLog, home }), [{ name: 'Zip files', extensions: ['zip'] }]);
		if (saved) void shell.openExternal(issueUrl(SITE, a));
	}

	/**
	 * The Save dialog, then the file written and shown in the file manager. The bytes are made only
	 * once a place is picked.
	 * @param {string} name  the suggested file name, in the Downloads folder
	 * @param {() => Uint8Array} bytes
	 * @param {Electron.FileFilter[]} filters
	 * @returns {Promise<string | null>} where it was saved, or null
	 */
	async function saveFile(name, bytes, filters) {
		const { canceled, filePath } = await dialog.showSaveDialog({ defaultPath: join(downloadsDir(), name), filters });
		if (canceled || !filePath) return null;
		try {
			writeFileSync(filePath, bytes());
		} catch (e) {
			log(`[save] ${String(e)}`);
			dialog.showErrorBox('The file was not saved', String(/** @type {Error} */ (e)?.message ?? e));
			return null;
		}
		shell.showItemInFolder(filePath);
		return filePath;
	}

	/** Asks, then puts a copy back: from Settings › Backups (a file it listed), the menu or a dialog (a file picked here). @param {string | null} file */
	async function restoreBackup(file) {
		let source = file;
		if (!source) {
			const picked = await dialog.showOpenDialog({ title: 'Restore a backup', defaultPath: backupsDir, properties: ['openFile'], filters: [{ name: 'ittracks backups', extensions: ['db'] }] });
			if (picked.canceled || !picked.filePaths[0]) return 'cancelled';
			source = picked.filePaths[0];
		}
		const ask = restoreConfirm(/(\d{4}-\d{2}-\d{2})T/.exec(basename(source))?.[1] ?? null);
		const { response } = await dialog.showMessageBox({ type: 'question', ...ask });
		if (response !== ask.defaultId) return 'cancelled';
		const from = source;
		// After the reply has gone back, so the page that asked gets its answer before the server stops.
		setImmediate(() => void putBack(from));
		return 'applied';
	}

	/** @param {string} source */
	async function putBack(source) {
		phase = 'restarting';
		if (server) {
			const how = await server.stop(QUIT.serverMs, QUIT.killAfterMs);
			if (how !== 'clean') {
				dialog.showErrorBox('The copy was not put back', `${id.productName} couldn't stop cleanly, so nothing was changed.`);
				return start();
			}
		}
		try {
			const { kept } = restoreFiles({ dbPath, backupsDir, source });
			log(`[restore] put back ${basename(source)}; the data before is ${kept ? basename(kept) : 'none'}`);
		} catch (e) {
			dialog.showErrorBox('The copy was not put back', `${String(/** @type {Error} */ (e)?.message ?? e)}\n\nNothing was changed.`);
			return start();
		}
		return start({ checkIntegrity: true });
	}

	/**
	 * Says why the app stopped and offers what can be done; loops until a choice ends the dialog.
	 * @param {{ stage?: string, code?: string, message?: string }} err
	 * @returns {Promise<void>}
	 */
	async function fatal(err) {
		phase = 'starting';
		log(`[shell] stopped at ${err.stage ?? 'boot'}/${err.code ?? ''}: ${err.message ?? ''}`);
		if (probeOut) {
			writeFileSync(probeOut, JSON.stringify({ fatal: { stage: err.stage, code: err.code, message: err.message } }, null, 2));
			return quit(1);
		}
		const names = [backupsDir, join(backupsDir, 'pre-update')].flatMap((d) => {
			try {
				return readdirSync(d);
			} catch {
				return [];
			}
		});
		// A version that never started on this data, after one that did: probably an update.
		const lastGood = cfg.lastGood && cfg.lastGood.version !== version ? cfg.lastGood.version : null;
		const d = fatalDialog(err, { newest: newestCopy(names)?.day ?? null, lastGood });
		for (;;) {
			const { response } = await dialog.showMessageBox({ type: 'error', title: id.productName, message: d.message, detail: d.detail, buttons: d.buttons, defaultId: 0, cancelId: d.buttons.length - 1, noLink: true });
			const action = d.actions[response] ?? 'quit';
			if (action === 'quit') return quit(1);
			if (action === 'retry') return start();
			if (action === 'restore') {
				if ((await restoreBackup(null)) === 'applied') return;
				continue;
			}
			if (action === 'showData') void shell.openPath(paths.data);
			if (action === 'showLogs') void shell.openPath(paths.logs);
			if (action === 'report') await reportProblem();
			if (action === 'download') void shell.openExternal(LINKS.download);
			if (action === 'previous') void shell.openExternal(`${SITE}/releases/tag/v${lastGood}`);
		}
	}

	/** Starts the server on a free port and opens the app on it, or explains why it can't. @param {{ checkIntegrity?: boolean }} [o] @returns {Promise<void>} */
	async function start({ checkIntegrity = false } = {}) {
		phase = 'starting';
		try {
			mkdirSync(paths.data, { recursive: true });
			accessSync(paths.data, constants.W_OK);
		} catch (e) {
			return fatal({ stage: 'data', code: /** @type {NodeJS.ErrnoException} */ (e).code, message: `${String(e)}\n${paths.data}` });
		}
		const where = await checkLocation(os, paths.data, { home, env: process.env, probe: locationProbe });
		if (!where.ok) return fatal({ stage: 'location', code: where.why, message: `The data folder is in ${where.name}:\n${paths.data}` });
		/** @type {number[]} */
		const skip = [];
		for (;;) {
			const choice = await choosePort({ saved: cfg.port, range: id.ports, installId: cfg.installId, isFree: (p) => isFree(HOST, p), skip });
			if (!choice) return fatal({ stage: 'port', message: `Ports ${id.ports[0]} to ${id.ports[1]} are all taken.` });
			if (choice.save) {
				cfg.port = choice.port;
				saveCfg();
			}
			try {
				await launch(choice.port, checkIntegrity);
			} catch (e) {
				const err = /** @type {{ stage?: string, code?: string, message?: string }} */ (e);
				// Taken between the check and the listen: another port, a few times.
				if (err.stage === 'listen' && skip.length < 3) {
					skip.push(choice.port);
					continue;
				}
				return fatal(err);
			}
			if (choice.fallbackFrom)
				void dialog.showMessageBox({
					type: 'info',
					message: `${id.productName} is using another port this time`,
					detail: `Port ${choice.fallbackFrom} is taken by another program, so ${id.productName} uses ${choice.port} until it is free again. Changes you typed but hadn't saved last time show again once ${id.productName} is back on its usual port.`
				});
			return;
		}
	}

	/** One server process: started, ready, cookie set, page open. Throws { stage, code } if it can't start. @param {number} port @param {boolean} checkIntegrity */
	async function launch(port, checkIntegrity) {
		const at = originOf(port);
		const t0 = performance.now();
		const config = desktopServerConfig({ paths, port, migrationsDir, sessionHash, proof, checkIntegrity, os });
		const handle = startServer({
			wrapperPath: join(here, 'wrapper.js'),
			serverDir: join(app.getAppPath(), 'server-build'),
			env: serverEnv(config, process.env),
			cwd: paths.data,
			readyTimeoutMs: 120_000,
			log: serverLog
		});
		server = handle;
		handle.onMessage(onServerMsg);
		handle.onCall(onCall);
		handle.exited.then((code) => onServerExit(handle, code));
		/** @type {{ origin: string, schema: number }} */
		let ready;
		try {
			ready = await handle.ready;
		} catch (e) {
			// Gone before anyone retries, so it can't still hold the lock.
			await handle.stop(1_000, 2_000);
			throw e;
		}
		origin = at;
		running = handle;
		phase = 'running';
		await setSessionCookie(ses(), at, token);
		try {
			writeDiscovery(paths.discovery, { origin: at, app: id.productName, pid: process.pid, proof });
		} catch (e) {
			log(`[shell] discovery file not written: ${String(e)}`);
		}
		gotOrigin(at);
		cfg.lastGood = { version, schema: ready.schema };
		saveCfg();
		swap?.ready();
		log(`[shell] ready at ${at} (data version ${ready.schema}) in ${Math.round(performance.now() - t0)} ms, ${Math.round(performance.now())} ms after launch`);
		if (hidden && !keepAlive.length && !win) {
			log('[shell] started at login with nothing to do; quitting');
			return quit(0);
		}
		if (win && !win.isDestroyed()) await win.loadURL(at + samePath(cfg.lastPath)).catch((e) => log(`[window] ${String(e)}`));
		else if (!hidden) showWindow();
	}

	/** A server that stops by itself after it was ready: start it again, a few times, then say so. @param {import('./server-host.js').ServerHandle} handle @param {number} code */
	function onServerExit(handle, code) {
		if (handle !== running || phase !== 'running') return;
		running = null;
		log(`[shell] the server stopped (exit ${code})`);
		const now = Date.now();
		crashes = [...crashes.filter((t) => now - t < 10 * 60_000), now];
		const delay = [1_000, 5_000, 15_000][crashes.length - 1];
		if (delay === undefined) return void fatal({ stage: 'crashed', message: `The server stopped ${crashes.length} times in 10 minutes (last exit ${code}).` });
		phase = 'restarting';
		setTimeout(() => void start(), delay);
	}

	/** Windows, then the server, then the discovery file; the exit code says how the server stopped. @param {number} [code] */
	async function quit(code) {
		if (phase === 'quitting') return;
		phase = 'quitting';
		const t0 = performance.now();
		try {
			await ses().flushStorageData();
		} catch {
			// Nothing to flush.
		}
		saveCfg();
		await Promise.race([
			Promise.all(BrowserWindow.getAllWindows().map((w) => new Promise((r) => (w.once('closed', () => r(null)), w.close())))),
			new Promise((r) => setTimeout(r, QUIT.windowsMs))
		]);
		for (const w of BrowserWindow.getAllWindows()) w.destroy();
		const how = server ? await server.stop(QUIT.serverMs, QUIT.killAfterMs) : 'clean';
		removeDiscovery(paths.discovery);
		// An update waiting for this quit installs only after the server stopped cleanly. The new
		// version's server copies the data before it changes it (pre-update).
		const next = updater?.pending();
		if (next && how === 'clean') {
			log(`[update] installing ${next}`);
			updater?.install();
		} else if (next) log(`[update] ${next} waits for the next quit: the server did not stop cleanly`);
		const ms = Math.round(performance.now() - t0);
		log(`[shell] quit: server ${how} in ${ms} ms`);
		if (probeOut) writeFileSync(probeOut.replace(/\.json$/, '') + '.quit.json', JSON.stringify({ serverExit: how === 'clean' ? 0 : EXIT.killed, ms }, null, 2));
		app.exit(code ?? (how === 'clean' ? EXIT.clean : EXIT.killed));
	}

	app.on('second-instance', () => app.isReady() && showWindow());
	app.on('activate', () => app.isReady() && showWindow());
	app.on('window-all-closed', () => {
		if (phase === 'quitting') return;
		// A Mac app stays in the Dock with no window; elsewhere it stays only for reminders.
		if (os === 'darwin') return;
		if (!keepAlive.length) return void app.quit();
		if (!cfg.closeHintShown && Notification.isSupported()) {
			cfg.closeHintShown = true;
			saveCfg();
			new Notification({ title: `${id.productName} is still running`, body: 'It keeps running in the tray so reminders can show. To quit, use the tray icon.' }).show();
		}
	});
	app.on('before-quit', (e) => {
		e.preventDefault();
		void quit();
	});
	// A terminal's or service manager's stop takes the same way out.
	for (const signal of /** @type {const} */ (['SIGTERM', 'SIGINT'])) process.on(signal, () => void quit());

	app.on('session-created', noSpellCheck);
	app.whenReady().then(async () => {
		secureSession(ses(), { origin: () => origin, downloads: downloadsDir(), log });
		Menu.setApplicationMenu(
			Menu.buildFromTemplate(
				toTemplate(menuRows({ os, productName: id.productName, devTools: id.devTools }), (action) => {
					if (action === 'showData') void shell.openPath(paths.data);
					else if (action === 'showLogs') void shell.openPath(paths.logs);
					else if (action === 'restore') void restoreBackup(null);
					else if (action === 'report') void reportProblem();
					else void shell.openExternal(LINKS[action]);
				})
			)
		);
		// The system is shutting down or the user is logging out: stop the server cleanly first.
		powerMonitor.on('shutdown', function () {
			// Electron passes an event (its types leave it out): preventDefault holds the shutdown until the quit ends.
			/** @type {Electron.Event | undefined} */ (arguments[0])?.preventDefault();
			void quit();
		});
		if (!hidden) showWindow();
		await start();
		if (closedBefore && phase === 'running' && !hidden && !probeOut) void dialog.showMessageBox({ type: 'info', ...closedUnexpectedly }).then(({ response }) => response === 0 && reportProblem());
		if (swap?.rolledBack) {
			const failed = swap.rolledBack;
			void askUpdate(rolledBackNotice({ productName: id.productName, version: failed, current: version })).then((r) => r === 0 && openDownload(failed));
		}
		if (place && !place.ok && policy) log(`[update] this app can't replace itself where it is (${place.why}); updates open the download page`);
		if (policy) {
			try {
				const autoUpdater = os === 'darwin' ? await macEngine() : createRequire(import.meta.url)('electron-updater').autoUpdater;
				if (updateFeed) autoUpdater.setFeedURL({ provider: 'generic', url: updateFeed });
				const how = policy;
				updater = createUpdater({
					autoUpdater,
					// A version whose install was undone is only offered as a download.
					policy: (v) => (v === cfg.updateFailed ? 'notify' : how),
					version,
					productName: id.productName,
					ask: askUpdate,
					openDownload,
					restart: () => app.quit(),
					log,
					isOn: () => checkUpdates,
					timing: updateFeed ? { firstMs: 1_000, everyMs: UPDATE_TIMING.everyMs } : UPDATE_TIMING
				});
				updater.start();
			} catch (e) {
				log(`[update] not started: ${String(e)}`);
			}
		}
		if (probeOut && win) {
			const w = win;
			const { runProbe } = await import('./probe.js');
			log('[probe] waiting for the first page');
			if (w.webContents.isLoading()) await Promise.race([new Promise((r) => w.webContents.once('did-stop-loading', () => r(null))), new Promise((r) => setTimeout(r, 10_000))]);
			const result = await runProbe({ id, origin: /** @type {string} */ (origin), win: w, token, paths, log });
			writeFileSync(probeOut, JSON.stringify(result, null, 2));
			log(`[shell] probe written to ${probeOut}`);
		}
	}).catch((e) => {
		// A fault in the shell itself before the server started: say so rather than run with no window.
		log(`[shell] ${String(/** @type {Error} */ (e)?.stack ?? e)}`);
		return fatal({ stage: 'shell', message: String(/** @type {Error} */ (e)?.message ?? e) });
	});

	/** Shows an update question and resolves the button pressed (the first one, unasked, with --update-auto). @param {{ message: string, detail: string, buttons: string[], defaultId: number, cancelId: number }} q */
	async function askUpdate(q) {
		if (updateAuto) {
			log(`[update] asked "${q.message}": ${q.buttons[0]} (--update-auto)`);
			return 0;
		}
		return (await dialog.showMessageBox({ type: 'info', ...q })).response;
	}

	/** A version's release page. @param {string} v */
	function openDownload(v) {
		if (updateAuto) return log(`[update] the download page of ${v} would open (--update-auto)`);
		void shell.openExternal(`${SITE}/releases/tag/v${v}`);
	}

	/** The Mac's engine: electron-updater's check and download, with the bundle swap as the install. */
	async function macEngine() {
		const { MacSwapUpdater } = await import('./mac-updater.js');
		/** @type {(cmd: string, args: string[]) => Promise<string>} */
		const command = (cmd, args) =>
			new Promise((ok, fail) => execFile(cmd, args, { encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 }, (e, out, err) => (e ? fail(new Error(`${basename(cmd)}: ${String(err || e.message).trim()}`)) : ok(out))));
		return new MacSwapUpdater({
			bundle: /** @type {string} */ (bundle),
			place: () => swapPlace(/** @type {string} */ (bundle)),
			tools: macTools(command),
			logFile: join(paths.logs, 'main.log'),
			args: relaunchArgs,
			timeoutS: Number(testArg('swap-timeout')) || undefined
		});
	}

	/** Where downloads are saved first. Windows can fail to name the Downloads folder (a redirected or missing profile folder): then the home folder. */
	function downloadsDir() {
		try {
			return app.getPath('downloads');
		} catch (e) {
			log(`[shell] no Downloads folder (${String(e)}); saving to ${home} first`);
			return home;
		}
	}
}
