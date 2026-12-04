// Updates from GitHub Releases. Windows (the NSIS installer) downloads and installs an update when
// the person says so; a Mac (ad-hoc signed, which Squirrel.Mac refuses) and a deb (no signed apt
// repository yet) are told an update exists and get the download page. Nothing downloads, installs
// or goes back a version by itself. The install itself waits for the shell's own quit, so the
// server has stopped and a copy of the data is kept first (main.js).

/** @typedef {'install' | 'notify'} UpdatePolicy */

/** How each OS takes an update. @param {NodeJS.Platform} os @returns {UpdatePolicy | null} */
export const updatePolicy = (os) => (os === 'win32' ? 'install' : os === 'darwin' || os === 'linux' ? 'notify' : null);

/** First check a little after start (not in the way of a cold start), then once a day. */
export const UPDATE_TIMING = Object.freeze({ firstMs: 30_000, everyMs: 24 * 3_600_000 });

/** Whether a version is a prerelease (1.0.0-beta.3): those builds also see prereleases. @param {string} v */
export const isPrerelease = (v) => /-/.test(v);

/**
 * The questions an update brings, as data.
 * @param {'available' | 'downloaded'} step @param {UpdatePolicy} policy @param {{ productName: string, version: string }} o
 */
export function updateQuestion(step, policy, { productName, version }) {
	if (step === 'downloaded')
		return { message: `${productName} ${version} is ready to install`, detail: `${productName} restarts to install it. Your data is copied first.`, buttons: ['Restart now', 'When I quit'], defaultId: 0, cancelId: 1 };
	return policy === 'install'
		? { message: `${productName} ${version} is available`, detail: 'Download it now? You choose when to restart.', buttons: ['Download', 'Later'], defaultId: 0, cancelId: 1 }
		: { message: `${productName} ${version} is available`, detail: 'Download it from the releases page and install it over this one. Your data stays where it is.', buttons: ['Open download page', 'Later'], defaultId: 0, cancelId: 1 };
}

/**
 * @param {object} o
 * @param {import('electron-updater').AppUpdater} o.autoUpdater
 * @param {UpdatePolicy} o.policy
 * @param {string} o.version          this build's
 * @param {string} o.productName
 * @param {(q: ReturnType<typeof updateQuestion>) => Promise<number>} o.ask  shows a question, resolves the button pressed
 * @param {(version: string) => void} o.openDownload
 * @param {() => void} o.restart      quits the app the normal way; main.js installs at the end of it
 * @param {(line: string) => void} o.log
 * @param {() => boolean} [o.isOn]  whether checks run now (Settings can switch them off); asked before each one
 * @param {typeof UPDATE_TIMING} [o.timing]
 */
export function createUpdater({ autoUpdater, policy, version, productName, ask, openDownload, restart, log, isOn = () => true, timing = UPDATE_TIMING }) {
	autoUpdater.autoDownload = false;
	autoUpdater.autoInstallOnAppQuit = false;
	autoUpdater.allowDowngrade = false;
	autoUpdater.allowPrerelease = isPrerelease(version);
	autoUpdater.logger = { info: (m) => log(`[update] ${m}`), warn: (m) => log(`[update] ${m}`), error: (m) => log(`[update] ${m}`), debug: () => {} };

	/** The version downloaded and waiting for the quit, or null. */
	let ready = /** @type {string | null} */ (null);
	/** Asked about already this run, so a daily check doesn't ask twice. */
	const asked = new Set();
	let busy = false;

	// The logger and the call that failed already log it; without a listener the event would throw.
	autoUpdater.on('error', () => {});
	autoUpdater.on('update-available', async (info) => {
		if (busy || asked.has(info.version) || ready) return;
		asked.add(info.version);
		busy = true;
		try {
			if ((await ask(updateQuestion('available', policy, { productName, version: info.version }))) !== 0) return;
			if (policy === 'notify') return openDownload(info.version);
			await autoUpdater.downloadUpdate();
		} catch (e) {
			log(`[update] ${String(/** @type {Error} */ (e)?.message ?? e)}`);
		} finally {
			busy = false;
		}
	});
	autoUpdater.on('update-downloaded', async (info) => {
		ready = info.version;
		if ((await ask(updateQuestion('downloaded', policy, { productName, version: info.version }))) === 0) restart();
	});

	const check = () => {
		if (!isOn()) return log('[update] check skipped: switched off in Settings');
		void autoUpdater.checkForUpdates().catch((e) => log(`[update] check failed: ${String(e?.message ?? e)}`));
	};
	return {
		start() {
			setTimeout(check, timing.firstMs);
			setInterval(check, timing.everyMs).unref?.();
		},
		/** The version waiting to be installed at quit, if any. */
		pending: () => ready,
		/** Starts the installer; call last, with the server stopped and the data copied. */
		install: () => autoUpdater.quitAndInstall(true, true)
	};
}
