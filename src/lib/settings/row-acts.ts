// A row's acts in Settings: one quiet ⋯ at the row's end (G.5), its menu hanging from span.se-more. After an act from it
// takes its row away, the focus goes on in the same open line: to the ⋯ of the row that took its place, else the one
// before it, else to the line's add slot.
import { tick } from 'svelte';
import { nextHere } from '#lib/ui/row-more.ts';

export async function keepRowFocus<T>(change: () => T | Promise<T>): Promise<T> {
	const more = document.activeElement as HTMLElement | null;
	const line = more?.closest('.su-body') ?? null;
	const mores = line ? [...line.querySelectorAll<HTMLElement>('.se-more > button[aria-haspopup="menu"]')] : [];
	const at = more ? mores.indexOf(more) : -1;
	const done = await change();
	await tick();
	const now = document.activeElement;
	if (at >= 0 && (!now || now === document.body || !now.isConnected)) (nextHere(mores, at, (b) => b.isConnected) ?? line?.querySelector<HTMLElement>('.se-add'))?.focus();
	return done;
}
