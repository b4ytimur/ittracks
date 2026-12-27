// "Raise the targets?" answered with Raise or Not yet, on Today or on the habit's page: at once, through Today's own
// actions (/?/raise and /?/notYet, as setup's progression change does), said in the band with the Undo that puts the
// targets, and the count toward the next suggestion, back as they were (/api/undo).
import { runAction, showError, showToast, undoApi, undoThen } from '#lib/toast.svelte.ts';

export type RaiseAnswer = 'raise' | 'notYet';

/** What the actions answer with. */
interface Answered {
	raised?: { habit: string; name: string; lines: string[]; left: number };
	kept?: { habit: string; name: string; after: number | null };
	undo: string;
}

/** What the band says once it is answered: what was raised, or that the targets stay and when it asks again (it counts
 *  times logged at Target or better, not days). */
export function raiseSaid(answer: RaiseAnswer, name: string, o: { lines?: string[]; left?: number; after?: number | null } = {}): string {
	if (answer === 'raise') return `Raised the targets of ${name}${o.lines?.length ? `: ${o.lines.join('; ')}` : ''}.${o.left ? ` ${o.left === 1 ? 'The other stays as it is' : `The other ${o.left} stay as they are`}.` : ''}`;
	return `Kept the targets of ${name}. It asks again after ${o.after ? `${o.after} more ${o.after === 1 ? 'time' : 'times'}` : 'more times'} in a row at Target or better.`;
}

/** Why it wasn't answered, and how it stands now. */
export function raiseFailed(answer: RaiseAnswer, name: string, why?: string): string {
	if (why) return why;
	return answer === 'raise' ? `The targets of ${name} aren’t raised: ittracks can’t be reached. Try again.` : `${name} still asks to raise its targets: ittracks can’t be reached. Try again.`;
}

/** The Undo's answer when the habit changed again since: it is left as it is. */
export const raiseUndoRefused = (name: string) => `${name} changed again since, so its targets are left as they are.`;

/**
 * Answer the suggestion for a habit; `only`: the Slots to raise, when it isn't all of them. `after` runs once it is answered and again once it is undone (a reload of the
 * page's data). Returns whether it was answered.
 */
export async function answerRaise(answer: RaiseAnswer, habit: { id: string; name: string }, after: () => unknown, only: string[] | null = null): Promise<boolean> {
	const r = await runAction<Answered>(answer === 'raise' ? '/?/raise' : '/?/notYet', [['habit', habit.id], ...(only ?? []).map((s): [string, string] => ['slot', s])]);
	if (!r.ok || !r.data?.undo) {
		showError(raiseFailed(answer, habit.name, r.error), () => void answerRaise(answer, habit, after, only));
		return false;
	}
	const { undo, raised, kept } = r.data;
	showToast(raiseSaid(answer, raised?.name ?? kept?.name ?? habit.name, { lines: raised?.lines, left: raised?.left, after: kept?.after }), undoThen(undoApi('/api/undo', { id: undo }, { says: { 409: raiseUndoRefused(habit.name) } }), after));
	await after();
	return true;
}
