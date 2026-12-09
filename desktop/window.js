// The app window: a sandboxed Chromium window on the local server. It shows only pages from the
// server's own origin (other links open in the browser), keeps its size and place, and shows a
// plain "Starting" page until the server is ready. It opens on the page's own fill, so a dark
// system never sees a white or grey frame first.
import { app, BrowserWindow, Menu, nativeTheme, screen, shell } from 'electron';
import { PARTITION } from './session.js';
import { WINDOW_MIN } from './shell-config.js';

/** @typedef {import('./shell-config.js').WindowState} WindowState */

/** The page's fill in each theme: tokens.css's --surface-page, kept equal by tokens.test.ts. */
export const PAGE_FILL = { light: '#fafaf9', dark: '#000000' };
const fill = () => (nativeTheme.shouldUseDarkColors ? PAGE_FILL.dark : PAGE_FILL.light);

/** The page shown while the server starts: no script, nothing loaded from anywhere. @param {string} name */
export const startingPage = (name) =>
	'data:text/html;charset=utf-8,' +
	encodeURIComponent(
		`<!doctype html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'"><title>${name}</title>` +
			`<style>:root{color-scheme:light dark}body{margin:0;height:100vh;display:grid;place-items:center;font:15px system-ui,sans-serif;background:${PAGE_FILL.light};color:GrayText}@media (prefers-color-scheme:dark){body{background:${PAGE_FILL.dark}}}</style>` +
			`<p>Starting ${name}…</p>`
	);

/**
 * Bounds that land on a screen now: a saved place on a display that is gone is dropped, so the
 * window opens centred instead of off-screen.
 * @param {WindowState} s @param {Electron.Rectangle[]} workAreas
 */
export function visibleBounds(s, workAreas) {
	const size = { width: Math.max(WINDOW_MIN.width, s.width), height: Math.max(WINDOW_MIN.height, s.height) };
	if (s.x === undefined || s.y === undefined) return size;
	const { x, y } = s;
	// At least a 100 × 50 corner of the title bar on some screen.
	const seen = workAreas.some((a) => x + size.width - 100 >= a.x && x + 100 <= a.x + a.width && y >= a.y && y + 50 <= a.y + a.height);
	return seen ? { ...size, x, y } : size;
}

/**
 * @param {object} o
 * @param {string} o.title
 * @param {WindowState} o.state
 * @param {boolean} o.devTools
 * @param {boolean} o.show            false: a launch at login, hidden until asked
 * @param {() => string | null} o.origin  the server's origin, once known
 * @param {(state: WindowState) => void} o.onState  the window's size and place, as it changes
 * @param {(line: string) => void} o.log
 */
export function createWindow({ title, state, devTools, show, origin, onState, log }) {
	const win = new BrowserWindow({
		...visibleBounds(state, screen.getAllDisplays().map((d) => d.workArea)),
		minWidth: WINDOW_MIN.width,
		minHeight: WINDOW_MIN.height,
		title,
		show: false,
		backgroundColor: fill(),
		autoHideMenuBar: true,
		webPreferences: { partition: PARTITION, contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, devTools, spellcheck: false }
	});
	// Before the first paint and between pages the window shows its own colour: the page's, in the system's theme.
	const repaint = () => {
		if (!win.isDestroyed()) win.setBackgroundColor(fill());
	};
	nativeTheme.on('updated', repaint);
	win.once('closed', () => nativeTheme.off('updated', repaint));
	if (state.maximized) win.maximize();
	if (state.fullScreen) win.setFullScreen(true);
	if (show) win.once('ready-to-show', () => win.show());

	const own = (/** @type {string} */ url) => {
		try {
			return new URL(url).origin === origin();
		} catch {
			return false;
		}
	};
	const outside = (/** @type {string} */ url) => {
		if (/^(https?|mailto):/i.test(url)) void shell.openExternal(url);
	};
	const wc = win.webContents;
	wc.setWindowOpenHandler(({ url }) => {
		if (own(url)) void win.loadURL(url);
		else outside(url);
		return { action: 'deny' };
	});
	wc.on('will-navigate', (e, url) => {
		if (own(url)) return;
		e.preventDefault();
		outside(url);
	});
	wc.on('will-redirect', (e, url) => {
		if (!own(url)) e.preventDefault();
	});
	// Text fields and selections get the menu every other app has. (Spell checking stays off: on
	// Linux it downloads dictionaries from Google.)
	wc.on('context-menu', (_e, p) => {
		/** @type {Electron.MenuItemConstructorOptions[]} */
		const items = p.isEditable
			? [{ role: 'cut' }, { role: 'copy' }, { role: 'paste' }, { type: 'separator' }, { role: 'selectAll' }]
			: p.selectionText
				? [{ role: 'copy' }]
				: [];
		if (items.length) Menu.buildFromTemplate(items).popup({ window: win });
	});
	// Without hardware compositing (a virtual machine, a remote desktop, an old driver) every speck of the ground's dust
	// is drawn by the processor, so the window turns the dust off. An inserted sheet comes before the page's own, so the
	// rule is important to win over ground.css.
	wc.on('dom-ready', () => {
		if (!app.getGPUFeatureStatus().gpu_compositing.startsWith('enabled')) void wc.insertCSS('.dust { display: none !important; }');
	});
	wc.on('render-process-gone', (_e, d) => {
		log(`[window] page stopped: ${d.reason}`);
		if (d.reason !== 'clean-exit' && !win.isDestroyed()) wc.reload();
	});

	// The window's size and place, saved as it settles.
	/** @type {NodeJS.Timeout | undefined} */
	let timer;
	const save = () => {
		if (win.isDestroyed()) return;
		const b = win.getNormalBounds();
		onState({ x: b.x, y: b.y, width: b.width, height: b.height, maximized: win.isMaximized(), fullScreen: win.isFullScreen() });
	};
	const later = () => {
		clearTimeout(timer);
		timer = setTimeout(save, 500);
	};
	for (const ev of /** @type {const} */ (['resize', 'move', 'maximize', 'unmaximize', 'enter-full-screen', 'leave-full-screen'])) win.on(/** @type {any} */ (ev), later);
	win.on('close', () => {
		clearTimeout(timer);
		save();
	});

	void win.loadURL(startingPage(title));
	return win;
}
