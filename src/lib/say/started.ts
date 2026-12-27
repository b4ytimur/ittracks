// Starting a habit from what was said or picked: the server makes it whole (src/lib/server/start.ts), the band says where
// it is, and Undo takes all of it back, the Task and the part of the day made for it too.
import { runAction, undoWith } from '#lib/toast.svelte.ts';
import type { SaidHere } from './choices';
import type { Kind } from './read';

export interface Started {
	habit: string;
	task: string | null;
	name: string;
	part: { name: string; start: string; end: string } | null;
	undo: string;
}

/** What it started; or why not, '' when the app couldn't be reached. */
export async function startSaid(said: SaidHere): Promise<Started | { error: string }> {
	const r = await runAction<{ started: Started }>('/?/start', { said: JSON.stringify(said) });
	return r.ok && r.data ? r.data.started : { error: r.error ?? '' };
}

/** Where it shows on Today, for the band. */
const WHERE: Record<Kind, string> = { do: 'is on Today', stop: 'is on Today, under Breaking', track: 'is on Today, under Tracking' };
export const startedLine = ({ name, part }: Started, kind: Kind) => `${name} ${WHERE[kind]}.${part ? ` ${part.name} (${part.start}–${part.end}) is a new part of the day, in Settings.` : ''}`;
export const undoStart = (s: Started) => undoWith('/?/unstart', { undo: s.undo });
