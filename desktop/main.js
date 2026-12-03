// The desktop shell (Electron main process). It owns windows and the server's lifetime and
// nothing else: the unchanged server runs in a utility process (server-host.js, wrapper.js).
import { app, BrowserWindow, dialog } from 'electron';
import { accessSync, constants, mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { originOf, readConfig, serverEnv } from './config.js';
import { pickPort } from './ports.js';
import { KILLED, startServer } from './server-host.js';
import { openWindow } from './window.js';
import { runProbe } from './probe.js';

const here = dirname(fileURLToPath(import.meta.url));
const config = readConfig({
	env: process.env,
	platform: process.platform,
	appDataDir: app.getPath('appData'),
	appRoot: app.getAppPath(),
	resourcesDir: process.resourcesPath,
	packaged: app.isPackaged
});

if (config.probeOut && !process.env.ITTRACKS_DATA_DIR) {
	console.error('The probe creates an account and a habit: set ITTRACKS_DATA_DIR to an empty folder for it.');
	app.exit(2);
}

/** @type {import('./server-host.js').ServerHandle | null} */
let server = null;
/** @type {string | null} */
let origin = null;
let quitStarted = false;
let quitDone = false;

/** @param {string} line */
const log = (line) => console.log(line);

/**
 * Stops the app with a message a person can act on: in the probe's file when the probe
 * runs, otherwise in a dialog. Safe before the ready event, where app.exit is immediate.
 * @param {Error & { stage?: string, code?: string }} e
 */
function stop(e) {
	log(`[shell] stopped at ${e.stage ?? 'start'}: ${e.message}`);
	if (config.probeOut) writeFileSync(config.probeOut, JSON.stringify({ fatal: { stage: e.stage, code: e.code, message: e.message } }, null, 2));
	else dialog.showErrorBox('ittracks stopped', `${e.message}\n\nStage: ${e.stage ?? 'start'}`);
	app.exit(1);
}

/**
 * Creates the data folder and checks it can be written to.
 * @param {string} dir
 * @returns {(Error & { stage: string, code?: string }) | null}
 */
function prepareDataDir(dir) {
	try {
		mkdirSync(dir, { recursive: true });
		accessSync(dir, constants.W_OK);
		return null;
	} catch (e) {
		const code = /** @type {NodeJS.ErrnoException} */ (e).code;
		const message = `ittracks can't write to its data folder (${code ?? String(e)}):\n${dir}\n\nSet ITTRACKS_DATA_DIR to a folder you can write to.`;
		return Object.assign(new Error(message), { stage: 'data folder', code });
	}
}

const dataDirError = prepareDataDir(config.dataDir);
if (dataDirError) stop(dataDirError);
app.setPath('userData', config.dataDir);
app.setPath('sessionData', join(config.dataDir, 'chromium'));
app.setName(config.productName);
if (process.platform === 'win32') app.setAppUserModelId(config.appId);

app.whenReady().then(async () => {
	const port = await pickPort(config.host, config.port, config.portRange);
	origin = originOf(config.host, port);
	server = startServer({
		wrapperPath: join(here, 'wrapper.js'),
		env: serverEnv(config, port, process.env),
		cwd: config.serverCwd,
		start: { serverDir: config.serverDir, host: config.host, port },
		readyTimeoutMs: config.readyTimeoutMs,
		log
	});
	let ready;
	try {
		ready = await server.ready;
	} catch (e) {
		return stop(/** @type {Error} */ (e));
	}
	// performance.now() counts from the process start.
	const timing = { readyAt: performance.now(), firstLoadAt: /** @type {number | null} */ (null) };
	log(`[shell] ready at ${origin} in ${Math.round(timing.readyAt)} ms`);
	server.exited.then((code) => {
		if (quitStarted) return;
		stop(Object.assign(new Error(`The server stopped unexpectedly (exit ${code}).`), { stage: 'running' }));
	});
	const win = openWindow({ origin, title: config.productName });
	await new Promise((resolve) => win.webContents.once('did-finish-load', () => resolve(null)));
	timing.firstLoadAt = performance.now();
	if (config.probeOut) {
		const result = await runProbe({ config, origin, win, ready, timing, notifyTimeoutMs: config.probeNotifyMs });
		writeFileSync(config.probeOut, JSON.stringify(result, null, 2));
		log(`[shell] probe written to ${config.probeOut}`);
	}
});

app.on('window-all-closed', () => {
	if (process.platform !== 'darwin') app.quit();
});

app.on('activate', () => {
	if (origin && BrowserWindow.getAllWindows().length === 0) openWindow({ origin, title: config.productName });
});

// A graceful quit: the server stops taking requests, checkpoints the database (which empties
// the WAL) and exits; only if it takes longer than quitTimeoutMs is it killed, and the shell
// then exits with 3.
app.on('before-quit', (event) => {
	if (quitDone || !server) return;
	event.preventDefault();
	if (quitStarted) return;
	quitStarted = true;
	const t0 = performance.now();
	server.quit(config.quitTimeoutMs).then(({ exitCode, checkpoint }) => {
		quitDone = true;
		const ms = Math.round(performance.now() - t0);
		log(`[shell] server stopped with ${exitCode} in ${ms} ms`);
		if (config.probeOut) writeFileSync(config.probeOut.replace(/\.json$/, '') + '.quit.json', JSON.stringify({ serverExit: exitCode, ms, checkpoint }, null, 2));
		app.exit(exitCode === 0 ? 0 : KILLED);
	});
});

// Signals from a terminal or a service manager take the same graceful path.
for (const signal of /** @type {const} */ (['SIGTERM', 'SIGINT'])) process.on(signal, () => app.quit());
