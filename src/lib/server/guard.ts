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
//   Kit checks Origin only for form posts; this covers JSON calls too.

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

export function guard(req: GuardRequest, cfg: GuardConfig): Verdict {
	if (cfg.allowedHosts !== 'any' && !cfg.allowedHosts.includes(req.header('host') ?? '')) return { ok: false, status: 403, reason: 'host' };
	if (/^Bearer /i.test(req.header('authorization') ?? '')) return { ok: true };
	const site = req.header('sec-fetch-site');
	if (cfg.fetchSite === 'strict' && cameFromElsewhere(site)) return { ok: false, status: 403, reason: 'site' };
	if (SAFE.has(req.method.toUpperCase())) return { ok: true };
	const origin = req.header('origin');
	const bad = origin !== null ? origin !== cfg.origin : site !== null && site !== 'same-origin';
	return bad ? { ok: false, status: 403, reason: 'origin' } : { ok: true };
}

/** Another site or port started this, by what the browser says. One that says nothing (an old one, or plain http) is taken at its word. */
export const cameFromElsewhere = (site: string | null) => site !== null && site !== 'same-origin' && site !== 'none';

/** What a refused request is told. */
export const REFUSED: Record<'host' | 'site' | 'origin', string> = {
	host: "This ittracks server doesn't answer to that address. The server log says how to allow it.",
	site: 'ittracks only answers its own pages.',
	origin: 'Cross-site requests are refused.'
};
