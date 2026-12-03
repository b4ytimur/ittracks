// Start at login, on Windows and Linux only: a Mac's login items need a signed and notarized app,
// which this preview is not. The app then starts hidden (--hidden), so reminders run from the tray.
import { mkdirSync, rmSync, writeFileSync, existsSync } from 'node:fs';
import path from 'node:path';

export const HIDDEN_ARG = '--hidden';

/**
 * The autostart entry on Linux (freedesktop Desktop Entry): Exec quoted as the spec asks.
 * @param {{ name: string, exec: string }} o
 */
export function autostartEntry({ name, exec }) {
	const quoted = `"${exec.replace(/(["`$\\])/g, '\\$1')}"`;
	return ['[Desktop Entry]', 'Type=Application', `Name=${name}`, `Exec=${quoted} ${HIDDEN_ARG}`, 'Terminal=false', 'X-GNOME-Autostart-enabled=true', ''].join('\n');
}

/**
 * @typedef {{ supported: boolean, isOn: () => boolean, set: (on: boolean) => void }} LoginItem
 */

/**
 * @param {object} o
 * @param {NodeJS.Platform} o.os
 * @param {Electron.App} o.app
 * @param {Record<string, string | undefined>} o.env
 * @param {string} o.home
 * @param {string} o.dir          the identity's folder name, e.g. ittracks
 * @param {string} o.productName
 * @returns {LoginItem}
 */
export function loginItem({ os, app, env, home, dir, productName }) {
	if (os === 'win32')
		return {
			supported: true,
			isOn: () => app.getLoginItemSettings({ args: [HIDDEN_ARG] }).openAtLogin,
			set: (on) => app.setLoginItemSettings({ openAtLogin: on, args: [HIDDEN_ARG] })
		};
	if (os === 'linux') {
		const file = path.posix.join(env.XDG_CONFIG_HOME || path.posix.join(home, '.config'), 'autostart', `${dir}.desktop`);
		return {
			supported: true,
			isOn: () => existsSync(file),
			set: (on) => {
				if (!on) return rmSync(file, { force: true });
				mkdirSync(path.posix.dirname(file), { recursive: true });
				// An AppImage runs from a temporary mount: its own path is in APPIMAGE.
				writeFileSync(file, autostartEntry({ name: productName, exec: env.APPIMAGE || process.execPath }));
			}
		};
	}
	return { supported: false, isOn: () => false, set: () => {} };
}
