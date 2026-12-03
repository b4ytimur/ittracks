// The app window: a plain Chromium window on the local server. It shows only pages from the
// server's own origin; any other link opens in the user's browser.
import { BrowserWindow, shell } from 'electron';

/** The window's session. Persistent, so the login cookie survives a relaunch. */
export const PARTITION = 'persist:ittracks';

/**
 * @param {object} opts
 * @param {string} opts.origin   e.g. http://127.0.0.1:28760
 * @param {string} opts.title
 * @param {boolean} [opts.show]
 */
export function openWindow({ origin, title, show = true }) {
	const win = new BrowserWindow({
		width: 1100,
		height: 800,
		title,
		show,
		webPreferences: {
			partition: PARTITION,
			contextIsolation: true,
			sandbox: true,
			nodeIntegration: false
		}
	});
	/** @param {string} url */
	const isOwn = (url) => {
		try {
			return new URL(url).origin === origin;
		} catch {
			return false;
		}
	};
	/** @param {string} url */
	const openOutside = (url) => {
		if (/^https?:/i.test(url)) shell.openExternal(url);
	};
	win.webContents.setWindowOpenHandler(({ url }) => {
		if (!isOwn(url)) openOutside(url);
		else win.loadURL(url);
		return { action: 'deny' };
	});
	win.webContents.on('will-navigate', (event, url) => {
		if (isOwn(url)) return;
		event.preventDefault();
		openOutside(url);
	});
	win.loadURL(`${origin}/`);
	return win;
}
