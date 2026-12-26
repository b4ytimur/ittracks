// Saving one line of the settings: at once, with what it changed in the band, and an Undo that puts
// exactly that back.
import { refreshAll } from '$app/navigation';
import { keptAs, showToast } from '#lib/toast.svelte.ts';
import type { SettingsSet } from '#lib/server/settings-patch.ts';

type Renames = Record<string, string>;
type Answer = { was: SettingsSet; now: SettingsSet; renames: Renames; unitRenames: Renames; error?: string };
const back = (r: Renames = {}) => Object.fromEntries(Object.entries(r).map(([x, y]) => [y, x]));

async function send(body: object): Promise<{ status: number; r: Partial<Answer> } | null> {
	const res = await fetch('/api/settings', { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => null);
	return res && { status: res.status, r: await res.json().catch(() => ({})) };
}

/** What saveSetting answers when nothing answered. Nothing is reloaded then: that would show an error page. */
export const NO_ANSWER = 'Not saved: ittracks can’t be reached, so the setting is as it was. Try again.';

/** What an Undo after a reload says when the setting is no longer as this change left it. */
const CHANGED = 'This was changed since, so it stays as it is now.';

let queue: Promise<unknown> = Promise.resolve();

/**
 * Save it, and say so. Returns why it wasn't, or ''. One at a time: `was` is read when its turn
 * comes, so two quick changes don't look like two devices.
 */
export function saveSetting(set: SettingsSet, was: () => SettingsSet, said: string, renames: Renames = {}, unitRenames: Renames = {}): Promise<string> {
	const run = async () => {
		const a = await send({ set, was: was(), renames, unitRenames });
		if (!a) return NO_ANSWER;
		if (a.status !== 200) {
			if (a.status === 409) await refreshAll();
			return a.r.error ?? 'Not saved.';
		}
		const { was: before, now, renames: moved, unitRenames: units } = a.r as Answer;
		// No words: a change saved as it is made (a theme's colour), which the band doesn't follow.
		if (said && Object.keys(now).length) {
			const body = { set: before, was: now, renames: back(moved), unitRenames: back(units), undo: true };
			// The same as a step, so the Undo still works after a reload.
			const run = async () => {
				const r = await send(body);
				if (r) await refreshAll();
				return r?.status === 200 ? undefined : (r?.r.error ?? false);
			};
			showToast(said, keptAs(run, { api: '/api/settings', method: 'PATCH', body, says: { 409: CHANGED } }));
		}
		await refreshAll();
		return '';
	};
	const mine = queue.then(run, run);
	queue = mine;
	return mine;
}
