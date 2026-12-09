import { goto } from '$app/navigation';
import { runAction, showError, showToast, undoApi } from './toast.svelte';

/** When a deleted habit or Task goes for good: "Thu 14:05". */
export const goneAt = (ms: number) => new Date(ms).toLocaleString(undefined, { weekday: 'short', hour: 'numeric', minute: '2-digit' });

/** Delete what this page is about, go to `to`, and leave an Undo in the band. */
export async function deleteHere(kind: 'habit' | 'task', id: string, name: string, to: string) {
	const r = await runAction<{ deleted: { archived: boolean } }>('?/delete', {});
	if (!r.ok || !r.data) return void showError(r.error ?? `Not deleted: ittracks can’t be reached, so ${name} is as it was. Try again.`);
	const { archived } = r.data.deleted;
	await goto(to, { refreshAll: true });
	showToast(`Deleted ${name} with its logs.`, undoApi('/api/undelete', { kind, id, archived }, { says: { 404: `${name} is gone for good.` } }));
}
