// The Mac's update engine: electron-updater's own check and download (the GitHub feed,
// latest-mac.yml, the sha512 check), with the install replaced by the bundle swap (mac-swap.js),
// because Squirrel.Mac refuses an ad-hoc signed app. It is an AppUpdater like the other OSes'
// engines, so updater.js drives it the same way: downloadUpdate stages and checks the new bundle
// before it says the update is ready, and quitAndInstall starts the swap at the end of the quit.
import { createRequire } from 'node:module';
import { pickMacZip, stageUpdate, startSwap, SwapError } from './mac-swap.js';

const require = createRequire(import.meta.url);
const { AppUpdater } = /** @type {typeof import('electron-updater')} */ (require('electron-updater'));

/**
 * What the engine needs from the shell.
 * @typedef {object} MacSwapOptions
 * @property {string} bundle  this app's .app
 * @property {() => import('./mac-swap.js').SwapPlace} place  asked again before each download and install
 * @property {import('./mac-swap.js').SwapTools} tools
 * @property {string} logFile  where the helper writes
 * @property {string[]} [args]  the new app's launch arguments (test builds only)
 * @property {number} [timeoutS]
 * @property {readonly string[]} [opener]
 * @property {typeof import('node:child_process').spawn} [spawn]
 */

export class MacSwapUpdater extends AppUpdater {
	/**
	 * @param {MacSwapOptions} swap
	 * @param {ConstructorParameters<typeof AppUpdater>[0]} [feed]  another feed than app-update.yml's (tests)
	 * @param {ConstructorParameters<typeof AppUpdater>[1]} [app]  electron-updater's app adapter (tests)
	 */
	constructor(swap, feed, app) {
		super(feed, app);
		this.swap = swap;
		/** @type {{ version: string, app: string } | null} the bundle staged for the quit */
		this.staged = null;
	}

	/** @param {import('electron-updater').DownloadUpdateOptions} o @returns {Promise<string[]>} */
	async doDownloadUpdate(o) {
		const place = this.swap.place();
		if (!place.ok) throw new SwapError('ERR_SWAP_PLACE', `The app can't replace itself where it is (${place.why}).`);
		const { provider, info } = o.updateInfoAndProvider;
		const file = pickMacZip(provider.resolveFiles(info), await this.swap.tools.arm64Mac());
		if (!file) throw new SwapError('ERR_SWAP_NO_ZIP', `Release ${info.version} has no zip for this Mac.`);
		// Without a checksum nothing proves the download is the file the release lists.
		if (!file.info.sha512) throw new SwapError('ERR_SWAP_NO_SHA512', `Release ${info.version} lists no sha512 for ${file.info.url}.`);
		this.staged = null;
		return this.executeDownload({
			fileExtension: 'zip',
			fileInfo: file,
			downloadUpdateOptions: o,
			task: async (dest, opts) => void (await this.httpExecutor.download(file.url, dest, opts)),
			done: async (event) => {
				this._logger.info(`staging ${event.version} beside ${this.swap.bundle}`);
				const app = await stageUpdate({ zip: event.downloadedFile, bundle: this.swap.bundle, version: event.version, tools: this.swap.tools });
				this.staged = { version: event.version, app };
				this._logger.info(`${event.version} is staged and checked`);
				this.dispatchUpdateDownloaded(event);
			}
		});
	}

	/** Starts the swap; call last, as the app quits, with the server stopped. @returns {void} */
	quitAndInstall() {
		const staged = this.staged;
		if (!staged) return this._logger.warn('nothing is staged to install');
		const place = this.swap.place();
		if (!place.ok) return this._logger.warn(`not installing ${staged.version}: the app can't replace itself where it is now (${place.why})`);
		const s = this.swap;
		startSwap({ bundle: s.bundle, staged: staged.app, version: staged.version, from: this.app.version, logFile: s.logFile, args: s.args, timeoutS: s.timeoutS, opener: s.opener, spawn: s.spawn });
		this._logger.info(`the helper replaces the app with ${staged.version} once it has quit`);
	}
}
