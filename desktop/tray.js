// The tray icon on Windows and Linux, shown only while the server asks to keep running with no window
// (reminders are on). It says why the app is still running and offers the two ways out of that.
import { Menu, Tray, nativeImage } from 'electron';

/**
 * The tray's menu as data.
 * @param {string} productName @param {string[]} reasons  the server's keepAlive reasons
 * @returns {Electron.MenuItemConstructorOptions[]}  with click handlers added by createTray
 */
export function trayRows(productName, reasons) {
	return [
		{ id: 'open', label: `Open ${productName}` },
		...(reasons.includes('reminders') ? [{ label: 'Reminders are on', enabled: false }] : []),
		{ type: 'separator' },
		{ id: 'quit', label: `Quit ${productName}` }
	];
}

/**
 * @param {{ icon: string, productName: string, onOpen: () => void, onQuit: () => void, os?: NodeJS.Platform }} o
 * @returns {{ update: (reasons: string[]) => void }}
 */
export function createTray({ icon, productName, onOpen, onQuit, os = process.platform }) {
	/** @type {Tray | null} */
	let tray = null;
	const size = os === 'win32' ? 16 : 22;
	return {
		update(reasons) {
			if (!reasons.length) {
				tray?.destroy();
				tray = null;
				return;
			}
			if (!tray) {
				tray = new Tray(nativeImage.createFromPath(icon).resize({ width: size, height: size }));
				tray.setToolTip(productName);
				tray.on('click', onOpen);
			}
			const run = { open: onOpen, quit: onQuit };
			tray.setContextMenu(Menu.buildFromTemplate(trayRows(productName, reasons).map((r) => (r.id && r.id in run ? { ...r, click: run[/** @type {'open' | 'quit'} */ (r.id)] } : r))));
		}
	};
}
