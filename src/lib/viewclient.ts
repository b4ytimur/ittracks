// Browser side of views: send changes to /api/views.
import { showError } from './toast.svelte';
import type { Page, ViewSettings, ViewState } from './views';

/** What a view change gives back: the views as saved, a view `save` made, the views before a template switch, and
 * what the rules warn about that the change brought (src/lib/rules/views.ts). */
export type ViewsBack = { views: ViewSettings; id?: string; previous?: ViewSettings; warnings?: string[] };

/** A view change, and why it didn't happen when it didn't: the server's reason, or '' when it couldn't be reached. */
export async function viewTry(body: Record<string, unknown>): Promise<ViewsBack | { error: string }> {
	try {
		const res = await fetch('/api/views', {
			method: 'POST',
			headers: { 'content-type': 'application/json', accept: 'application/json' },
			body: JSON.stringify(body)
		});
		if (res.ok) return await res.json();
		const text = await res.text().catch(() => '');
		let why = '';
		try {
			why = String(JSON.parse(text)?.message ?? '');
		} catch {
			why = text.length < 200 ? text : '';
		}
		return { error: why };
	} catch {
		// Offline: the view still works on this screen; it just isn't remembered.
		return { error: '' };
	}
}

/** A view change: what it gives back, or null when it didn't happen. */
export async function viewOp(body: Record<string, unknown>): Promise<ViewsBack | null> {
	const r = await viewTry(body);
	return 'error' in r ? null : r;
}

/** The server's reason as the end of a sentence: ": A page can only be on one of its own views", or nothing. */
export const because = (why: string) => (why ? `: ${why.replace(/\.$/, '')}` : '');

/** Save a layout change. When that fails, what it did is put back and the band says so. */
export async function saveLayout(body: Record<string, unknown>, rollback: () => void, again?: () => void) {
	const r = await viewOp(body);
	if (!r) {
		rollback();
		showError('Not saved. It is back as it was.', again);
	}
	return r;
}

/** What a delayed save reports: it failed (and how to send it again), or the rules warn about something not said yet. */
export interface SaveWatch {
	failed?: (why: string, again: () => void) => void;
	warned?: (warnings: string[]) => void;
}

/** Warnings said in this tab: each is said once, not after every change. */
const warned = new Set<string>();
const unsaid = (ws: string[]) => ws.filter((w) => !warned.has(w) && !!warned.add(w));

const timers = new Map<string, { at: ReturnType<typeof setTimeout>; send: () => Promise<unknown> }>();

/**
 * Save a change to a view's filter, sort and grouping, a moment after the last change: the view named,
 * else the one the page is on. Each view waits on its own, so switching views never drops a change.
 */
export function saveView(page: Page, state: ViewState, view?: string, watch: SaveWatch = {}) {
	const key = `${page}:${view ?? ''}`;
	clearTimeout(timers.get(key)?.at);
	const snapshot = JSON.parse(JSON.stringify(state));
	const send = async () => {
		timers.delete(key);
		const r = await viewTry({ op: 'update', page, view, state: snapshot });
		if ('error' in r) watch.failed?.(r.error, () => saveView(page, snapshot, view, watch));
		else if (r.warnings?.length) {
			const ws = unsaid(r.warnings);
			if (ws.length) watch.warned?.(ws);
		}
		return r;
	};
	timers.set(key, { at: setTimeout(send, 600), send });
}

/** Send the changes still waiting now, before something that replaces the views. */
export function flushViews() {
	const waiting = [...timers.values()];
	for (const t of waiting) clearTimeout(t.at);
	return Promise.all(waiting.map((t) => t.send()));
}
