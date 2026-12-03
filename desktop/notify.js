// Shows one notification and reports what the OS did with it. The spike uses this to record
// whether notifications work per OS (on macOS: whether an ad-hoc signed build gets them).
import { app, Notification, shell } from 'electron';
import { join } from 'node:path';

/**
 * Windows shows a toast only for an app with a Start Menu shortcut carrying its
 * AppUserModelID. The spike has no installer, so it writes that shortcut itself.
 * @param {string} appId
 * @param {string} name
 * @returns {{ path: string, written: boolean } | null}  null off Windows
 */
export function ensureStartMenuShortcut(appId, name) {
	if (process.platform !== 'win32') return null;
	const path = join(app.getPath('appData'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', `${name}.lnk`);
	const written = shell.writeShortcutLink(path, 'replace', { target: process.execPath, appUserModelId: appId });
	return { path, written };
}

/**
 * @typedef {object} NotifyResult
 * @property {boolean} supported   Notification.isSupported()
 * @property {'show' | 'failed' | 'timeout' | 'unsupported'} outcome
 * @property {string} [error]       the failed event's error text
 * @property {number} ms            from show() to the outcome
 */

/**
 * @param {{ title: string, body: string, timeoutMs?: number }} opts
 * @returns {Promise<NotifyResult>}
 */
export function tryNotification({ title, body, timeoutMs = 10_000 }) {
	const supported = Notification.isSupported();
	if (!supported) return Promise.resolve({ supported, outcome: 'unsupported', ms: 0 });
	return new Promise((resolve) => {
		const n = new Notification({ title, body });
		const t0 = performance.now();
		/** @param {NotifyResult['outcome']} outcome @param {string} [error] */
		const finish = (outcome, error) => {
			clearTimeout(timer);
			resolve({ supported, outcome, ...(error ? { error } : {}), ms: Math.round(performance.now() - t0) });
		};
		const timer = setTimeout(() => finish('timeout'), timeoutMs);
		n.once('show', () => finish('show'));
		n.once('failed', (_e, error) => finish('failed', String(error)));
		n.show();
		// Kept referenced until it settles, so it is not garbage-collected mid-way.
		keep.add(n);
		setTimeout(() => keep.delete(n), timeoutMs + 60_000).unref?.();
	});
}

/** @type {Set<Notification>} */
const keep = new Set();
