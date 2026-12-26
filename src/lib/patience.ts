// How long to wait for a server that may be gone. A computer that sleeps never says no: a request to it hangs for a
// minute or more, while the browser says it is online. So a request that takes long is checked against a small one the
// server answers at once. While that one is answered the request may take its time (a slow phone line, a big import);
// once it isn't, the request is given up on as if the connection had dropped. Used by pages and the service worker.

/** The small request (src/routes/api/up). */
export const UP = '/api/up';
/** How long the small one gets. */
export const PROBE_MS = 2500;
/** How long a request runs before it is checked, and between checks. */
export const CHECK_MS = 3000;

/** Answers given for a server that is down or starting by what stands in front of it (Tailscale Serve, another proxy). */
export const isDown = (status: number | undefined) => status === 502 || status === 503 || status === 504;

/** Whether the server answers. A proxy's error page, or any page of someone else's, is no answer. */
export async function isUp(ms = PROBE_MS): Promise<boolean> {
	try {
		const r = await fetch(UP, { cache: 'no-store', signal: AbortSignal.timeout(ms) });
		return r.ok && ((await r.json()) as { up?: unknown } | null)?.up === true;
	} catch {
		return false;
	}
}

/** The server stopped answering while a request to it ran. A TypeError, as fetch throws for a dropped connection. */
export class NoAnswer extends TypeError {
	override name = 'NoAnswer';
}

/**
 * Waits for `job` for as long as the server answers, else throws NoAnswer. `first`: how long before the first check,
 * less where the server was gone a moment ago.
 */
export async function whileUp<T>(job: Promise<T>, { first = CHECK_MS, up = isUp }: { first?: number; up?: () => Promise<boolean> } = {}): Promise<T> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	let over = false;
	const gone = new Promise<never>((_, no) => {
		const look = async () => {
			const still = await up();
			if (over) return;
			if (still) timer = setTimeout(look, CHECK_MS);
			else no(new NoAnswer('The server does not answer.'));
		};
		timer = setTimeout(look, first);
	});
	try {
		return await Promise.race([job, gone]);
	} finally {
		over = true;
		clearTimeout(timer);
	}
}
