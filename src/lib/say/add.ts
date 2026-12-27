// Adding a template from a page: say what was added in the band, with its Undo, and go on.
import { goto, refreshAll } from '$app/navigation';
import { deserialize } from '$app/forms';
import { retireHint } from '#lib/hints-client.svelte.ts';
import { showToast } from '#lib/toast.svelte.ts';
import { addedLine, type AddedCounts } from './added';

export interface Added extends AddedCounts {
	habitId: string;
	path: string;
	made: unknown;
	pack: unknown;
}
export const undoAdd = (a: Added) => async () => {
	const r = await fetch('/api/templates', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ made: a.made, pack: a.pack }) }).catch(() => null);
	return r?.ok ?? false;
};
/** Returns why it wasn't added, or ''. `to`: where to go next, or how to find it from what was added (its own page); the
 * page it is on stays where it is and shows what is new. `onadded` runs first, so a sheet is closed by then. */
export async function addFrom(url: string, body: FormData, to?: string | ((a: Added) => string), onadded?: () => void): Promise<string> {
	try {
		const res = await fetch(url, { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } });
		const r = deserialize(await res.text());
		if (r.type !== 'success') return (r.type === 'failure' && (r.data as { error?: string })?.error) || 'Not added. Nothing was changed.';
		const a = (r.data as { added: Added }).added;
		onadded?.();
		showToast(addedLine(a), undoAdd(a));
		retireHint('start-tour');
		const next = typeof to === 'function' ? to(a) : (to ?? a.path);
		if (next === location.pathname + location.search) await refreshAll();
		else await goto(next, { refreshAll: true });
		return '';
	} catch {
		return 'Not added: the app couldn’t be reached. Nothing was changed; press Add again.';
	}
}

/** Added from its own page: the hints about its questions, and about using your own Tasks, have done their job. */
export function retireAddHints(tpl: { questions: unknown[] }, form: HTMLFormElement) {
	if (tpl.questions.length) retireHint('template-questions');
	if (form.querySelector('input[name="separate"]')) retireHint('template-reuse');
}
