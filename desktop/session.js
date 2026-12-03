// The window's session: the one cookie, what pages may ask for, and what may be downloaded. Pages
// come only from the app's own origin; this keeps them from reaching anything else on the computer.
import { join } from 'node:path';

/** The window's session. Persistent, so pages' unsent changes survive a relaunch (they are stored per origin). */
export const PARTITION = 'persist:ittracks';
/** The cookie the server's boot-seeded session answers to (src/lib/server/auth.ts). */
export const SESSION_COOKIE = 'ittracks_session';

/** Permissions a page of the app may have: writing to the clipboard (the Copy buttons). */
const ALLOWED = new Set(['clipboard-sanitized-write']);

/**
 * Whether a download comes from the app: its own pages, or a blob: URL one of them made.
 * @param {string} url @param {string | null} origin
 */
export const isOwnDownload = (url, origin) => !!origin && (url.startsWith(`${origin}/`) || url.startsWith(`blob:${origin}/`));

/**
 * @param {Electron.Session} ses
 * @param {{ origin: () => string | null, downloads: string, log: (line: string) => void }} o
 */
export function secureSession(ses, { origin, downloads, log }) {
	const own = (/** @type {string | undefined} */ url) => {
		try {
			return !!url && new URL(url).origin === origin();
		} catch {
			return false;
		}
	};
	// Spell checking is off in the window; off here too, so Chromium never downloads dictionaries
	// from Google (it does on Linux).
	ses.setSpellCheckerEnabled(false);
	ses.setPermissionRequestHandler((_wc, permission, done, details) => done(ALLOWED.has(permission) && own(details.requestingUrl)));
	ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => ALLOWED.has(permission) && requestingOrigin === origin());
	// Exports and backups save through the native dialog, starting in Downloads; anything else is cancelled.
	ses.on('will-download', (_e, item) => {
		const url = item.getURL();
		if (!isOwnDownload(url, origin())) {
			log(`[download] refused ${url.slice(0, 80)}`);
			return item.cancel();
		}
		item.setSaveDialogOptions({ defaultPath: join(downloads, item.getFilename()) });
	});
}

/**
 * Sets the launch's session cookie before the first page loads: httpOnly, same-site only, gone when
 * the app quits (no expiry), and never in a browser tab, which has no way to get it.
 * @param {Electron.Session} ses @param {string} origin @param {string} token
 */
export function setSessionCookie(ses, origin, token) {
	return ses.cookies.set({ url: origin, name: SESSION_COOKIE, value: token, httpOnly: true, sameSite: 'strict', path: '/' });
}
