// The desktop's reminders: the server sends a `notify` message (a PushMessage, the same a browser's
// push shows) and this shows it as the OS's own notification. A click opens the page it names; a
// button (Done, Minimum, Snooze) calls the same route the service worker calls, as a same-origin
// request from the window's session (its cookie, Origin: the app's origin), so it passes the
// server's guard like any page request. If that fails, the page opens instead.
//
// On Windows a toast can outlive the run that showed it, so the toast carries its own action as
// text (toastXml arguments) and every activation, including one that launches the app, comes
// through Notification.handleActivation.
import { Notification } from 'electron';

/** @typedef {import('../src/lib/host/protocol').PushMessage} PushMessage */

/** What a toast's activation asks for, as Windows hands it back. @typedef {{ url: string, occ: string | null, act: string | null }} Activation */

const xml = (/** @type {string} */ s) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&apos;' })[c] ?? c);

/** @param {Partial<Activation>} a */
export const activationArgs = ({ url = '/', occ = null, act = null }) => new URLSearchParams({ url, ...(occ ? { occ } : {}), ...(act ? { act } : {}) }).toString();

/** @param {string} raw @returns {Activation} */
export function readActivation(raw) {
	const q = new URLSearchParams(raw ?? '');
	const url = q.get('url') ?? '/';
	return { url: url.startsWith('/') && !url.startsWith('//') ? url : '/', occ: q.get('occ'), act: q.get('act') };
}

/**
 * The Windows toast for a message: the body opens its page, each button carries its action.
 * @param {PushMessage} msg
 */
export function toastXml(msg) {
	const base = { url: msg.url, occ: msg.occurrenceId ?? null };
	const actions = msg.occurrenceId && msg.actions?.length
		? `<actions>${msg.actions.map((a) => `<action content="${xml(a.title)}" arguments="${xml(activationArgs({ ...base, act: a.action }))}" activationType="foreground"/>`).join('')}</actions>`
		: '';
	return `<toast launch="${xml(activationArgs(base))}" activationType="foreground"><visual><binding template="ToastGeneric"><text>${xml(msg.title)}</text><text>${xml(msg.body)}</text></binding></visual>${actions}</toast>`;
}

/**
 * @param {object} o
 * @param {Promise<string>} o.origin     the server's origin, once it is ready
 * @param {() => Electron.Session} o.session  the window's session, holding its cookie
 * @param {(path: string) => void} o.open  shows the window on a page of the app
 * @param {Electron.NativeImage} [o.icon] Linux: the image beside the text (an image, not a path: the path may be inside the app's archive)
 * @param {(line: string) => void} o.log
 * @param {NodeJS.Platform} [o.os]
 */
export function hostNotifications({ origin, session, open, icon, log, os = process.platform }) {
	/** Shown notifications by tag, kept referenced so their events still fire, and replaced by a newer one with the same tag. */
	const shown = new Map();
	let n = 0;

	/** Runs a button's action; opens the app when it can't. @param {Activation} a */
	async function act(a) {
		if (!a.act || !a.occ) return open(a.url);
		const at = await origin;
		try {
			const res = await session().fetch(`${at}/api/occurrence/${encodeURIComponent(a.occ)}`, {
				method: 'POST',
				headers: { 'content-type': 'application/json', origin: at },
				body: JSON.stringify({ action: a.act })
			});
			if (res.ok) return;
			const body = /** @type {{ open?: string } | null} */ (await res.json().catch(() => null));
			log(`[notify] ${a.act} answered ${res.status}`);
			open(readActivation(activationArgs({ url: body?.open ?? a.url })).url);
		} catch (e) {
			log(`[notify] ${a.act} failed: ${String(e)}`);
			open(a.url);
		}
	}

	if (os === 'win32')
		Notification.handleActivation((d) => {
			const a = readActivation(d.arguments);
			void act(d.type === 'action' && a.act ? a : { ...a, act: null });
		});

	/** @param {PushMessage} msg */
	function show(msg) {
		if (!Notification.isSupported()) return log('[notify] notifications are not supported here');
		const key = msg.tag ?? `n${++n}`;
		shown.get(key)?.close();
		const note = new Notification({
			title: msg.title,
			body: msg.body,
			...(os === 'win32' ? { toastXml: toastXml(msg) } : {}),
			...(os === 'linux' && icon ? { icon } : {}),
			...(os !== 'win32' && msg.occurrenceId && msg.actions?.length ? { actions: msg.actions.map((a) => ({ type: /** @type {const} */ ('button'), text: a.title })) } : {})
		});
		const base = { url: msg.url, occ: msg.occurrenceId ?? null };
		// On Windows every activation comes through handleActivation above.
		if (os !== 'win32') {
			note.on('click', () => open(msg.url));
			note.on('action', (e) => void act({ ...base, act: msg.actions?.[e.actionIndex]?.action ?? null }));
		}
		// The tag, not the words: a log may be shared. Handed over is all the shell knows: on a Mac
		// without permission, `show` fires and the notification goes silently to Notification Center.
		note.on('show', () => log(`[notify] handed ${key} to the OS`));
		note.on('failed', (_e, error) => log(`[notify] the OS refused ${key}: ${error}`));
		note.on('close', () => shown.get(key) === note && shown.delete(key));
		shown.set(key, note);
		note.show();
	}

	return { show };
}
