// One check before anything is served: is this request for this server, and did this server's own
// pages start it? Pure, so the desktop wrapper can run it before the adapter serves static files
// and the hooks run it again for everything else.
//
// - Host: a DNS-rebinding page reaches the server under its own name, so a Host that isn't listed
//   is refused (unless the list is 'any').
// - A Bearer key stands on its own: another site can't add one without a CORS preflight that fails.
// - Fetch metadata (strict): a request another site or port started is refused, even a GET, so no
//   page elsewhere can tell this server is running.
// - Writes need same-origin proof: an Origin equal to the server's, or same-origin fetch metadata.
//   This is the only such check: Kit's own knows one address and is off (vite.config.ts), and it
//   covers form posts only, while this covers JSON calls too.
// - The computer a server runs on may also open it at its own address, http://localhost:3000, beside
//   the one it is set up for (cameTo).

export interface GuardRequest {
	method: string;
	header(name: string): string | null;
}

export interface GuardConfig {
	/** The exact origin pages come from, such as http://127.0.0.1:28711. */
	origin: string;
	allowedHosts: string[] | 'any';
	fetchSite: 'strict' | 'unsafe';
}

export type Verdict = { ok: true } | { ok: false; status: 403; reason: 'host' | 'site' | 'origin' };

const SAFE = new Set(['GET', 'HEAD', 'OPTIONS']);

/** Names a computer has for itself. No other site can be reached under one, so none can pose as it (DNS rebinding). */
const OWN_NAMES = new Set(['localhost', '127.0.0.1', '[::1]']);

/**
 * The address a request came to: the one the server is set up for, or this computer's own, when that is what it asked for
 * and the page that asked, if it says, is there too. So a proxy that passes its own Host on (127.0.0.1) changes nothing.
 */
export function cameTo(req: GuardRequest, configured: string): string {
	const host = req.header('host') ?? '';
	const own = `http://${host}`;
	return OWN_NAMES.has(host.replace(/:\d+$/, '')) && [null, own].includes(req.header('origin')) ? own : configured;
}

/** What a page elsewhere can send without the browser asking this server first: a form's types, a ping's, or none said. */
const UNASKED = new Set(['', 'application/x-www-form-urlencoded', 'multipart/form-data', 'text/plain', 'text/ping']);
const canGoUnasked = (type: string | null) => UNASKED.has((type ?? '').split(';')[0].trim().toLowerCase());

export function guard(req: GuardRequest, cfg: GuardConfig): Verdict {
	if (cfg.allowedHosts !== 'any' && !cfg.allowedHosts.includes(req.header('host') ?? '')) return { ok: false, status: 403, reason: 'host' };
	if (/^Bearer /i.test(req.header('authorization') ?? '')) return { ok: true };
	const site = req.header('sec-fetch-site');
	if (cfg.fetchSite === 'strict' && cameFromElsewhere(site)) return { ok: false, status: 403, reason: 'site' };
	if (SAFE.has(req.method.toUpperCase())) return { ok: true };
	const origin = req.header('origin');
	const bad = origin !== null ? origin !== cameTo(req, cfg.origin) : site !== null ? site !== 'same-origin' : canGoUnasked(req.header('content-type'));
	return bad ? { ok: false, status: 403, reason: 'origin' } : { ok: true };
}

/** Another site or port started this, by what the browser says. One that says nothing (an old one, or plain http) is taken at its word. */
export const cameFromElsewhere = (site: string | null) => site !== null && site !== 'same-origin' && site !== 'none';

/** What a refused request is told. */
export const REFUSED: Record<'host' | 'site' | 'origin', string> = {
	host: "This ittracks server doesn't answer to that address. The server log says how to allow it.",
	site: 'ittracks only answers its own pages.',
	origin: "Nothing was saved: this page isn't at the address this ittracks server is set up for (ORIGIN in its settings)."
};
