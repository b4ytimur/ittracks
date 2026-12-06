// Talking to /api/stats from a page.
export async function statsOp<T = { ok: true; id?: string; warnings?: string[] }>(body: Record<string, unknown>): Promise<T> {
	const res = await fetch('/api/stats', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => {
		throw new Error('That didn’t reach ittracks, so nothing changed. Try it again in a moment.');
	});
	if (!res.ok) {
		const j = await res.json().catch(() => null);
		throw new Error(j?.message ?? 'Not saved: ittracks couldn’t save that change, so nothing changed. Try again.');
	}
	return res.json();
}

/** A band Undo that sends `body`: true when it went through, else what the server said (the band shows it, with Retry). */
export const undoOp = (body: Record<string, unknown>) => () => statsOp(body).then(() => true, (e: Error) => e.message);
