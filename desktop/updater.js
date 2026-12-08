// Updates from GitHub Releases. Windows (the NSIS installer) and a Mac app that can replace its own
// bundle download and install an update when the person says so; a Mac app it can't replace (run
// from a disk image, Downloads or a folder this user can't write) and a deb (no signed apt
// repository yet) are told an update exists and get the download page. Nothing downloads, installs
// or goes back a version by itself. The install itself waits for the shell's own quit, so the
// server has stopped and a copy of the data is kept first (main.js). Each OS brings its own engine
// (electron-updater's, or the Mac's bundle swap in mac-updater.js); this file only decides what is
// asked and when.

/** @typedef {'install' | 'notify'} UpdatePolicy */

/**
 * How each OS takes an update. A Mac installs only where the app can replace its own bundle (swapPlace).
 * @param {NodeJS.Platform} os @param {{ canSwap?: boolean }} [o] @returns {UpdatePolicy | null}
 */
export const updatePolicy = (os, { canSwap = false } = {}) => (os === 'win32' ? 'install' : os === 'darwin' ? (canSwap ? 'install' : 'notify') : os === 'linux' ? 'notify' : null);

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
 * What a launch says after an update that didn't work was undone (the Mac's swap puts the version
 * that ran before back). That version is then only offered as a download (main.js).
 * @param {{ productName: string, version: string, current: string }} o  version: the one that didn't work
 */
export const rolledBackNotice = ({ productName, version, current }) => ({
	message: `${productName} ${version} didn't install`,
	detail: `${productName} went back to ${current}, the version that ran before. You can download ${version} from its release page and install it yourself.`,
	buttons: ['Open download page', 'OK'],
	defaultId: 0,
	cancelId: 1
});

/**
 * @param {object} o
 * @param {import('electron-updater').AppUpdater} o.autoUpdater  this OS's engine
 * @param {UpdatePolicy | ((version: string) => UpdatePolicy)} o.policy  a function decides per version offered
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
	const policyOf = typeof policy === 'function' ? policy : () => policy;

	// The logger and the call that failed already log it; without a listener the event would throw.
	autoUpdater.on('error', () => {});
	autoUpdater.on('update-available', async (info) => {
		if (busy || asked.has(info.version) || ready) return;
		asked.add(info.version);
		busy = true;
		const how = policyOf(info.version);
		try {
			if ((await ask(updateQuestion('available', how, { productName, version: info.version }))) !== 0) return;
			if (how === 'notify') return openDownload(info.version);
			await autoUpdater.downloadUpdate();
		} catch (e) {
			log(`[update] ${String(/** @type {Error} */ (e)?.message ?? e)}`);
		} finally {
			busy = false;
		}
	});
	autoUpdater.on('update-downloaded', async (info) => {
		ready = info.version;
		if ((await ask(updateQuestion('downloaded', policyOf(info.version), { productName, version: info.version }))) === 0) restart();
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
