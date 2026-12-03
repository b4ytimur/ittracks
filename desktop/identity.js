// Who this build is. Every name, folder, id and port range follows from one channel, set when the
// app is packaged (electron-builder's extraMetadata writes `ittracksChannel` into the packaged
// package.json), so a development build can never open, migrate or hand off to the installed app.
// Pure data: another channel is another row, not another branch.

/** @typedef {'release' | 'dev' | 'e2e'} Channel */

/**
 * @typedef {object} Identity
 * @property {string} productName  the window title and the name in dialogs
 * @property {string} dir          the folder name in every path (never productName, so a rename strands nothing)
 * @property {string} appId        macOS bundle id and Windows AppUserModelID; frozen at 1.0
 * @property {string} toastClsid   Windows toast activator, matching the Start Menu shortcut
 * @property {string} discovery    the MCP discovery file's name, in ITTRACKS_HOME
 * @property {[number, number]} ports  the port range, below every OS's ephemeral range
 * @property {boolean} devTools
 * @property {boolean} dataRoot    whether --data-root=<dir> is honoured (tests only)
 */

const dev = {
	productName: 'ittracks dev',
	dir: 'ittracks-dev',
	appId: 'io.github.b4ytimur.ittracks.dev',
	toastClsid: '{54D05D5F-A101-4C38-82DD-0F9D7DFEC68B}',
	discovery: 'desktop-dev.json',
	ports: /** @type {[number, number]} */ ([28760, 28809]),
	devTools: true,
	dataRoot: true
};

/** @type {Readonly<Record<Channel, Readonly<Identity>>>} */
export const IDENTITY = Object.freeze({
	release: Object.freeze({
		productName: 'ittracks',
		dir: 'ittracks',
		appId: 'io.github.b4ytimur.ittracks',
		toastClsid: '{06CB61DC-D6E4-4396-B452-F6C5A9592102}',
		discovery: 'desktop.json',
		ports: /** @type {[number, number]} */ ([28710, 28759]),
		devTools: false,
		dataRoot: false
	}),
	dev: Object.freeze(dev),
	e2e: Object.freeze({ ...dev })
});

/**
 * The channel a package.json names; anything else is dev, so an unmarked build never touches the
 * installed app's data.
 * @param {{ ittracksChannel?: unknown } | null | undefined} pkg
 * @returns {Channel}
 */
export function channelOf(pkg) {
	const c = pkg?.ittracksChannel;
	return c === 'release' || c === 'e2e' ? c : 'dev';
}
