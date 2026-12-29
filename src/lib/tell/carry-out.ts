// A sentence said away from the panel: it is done, and one line in the band says what, with one Undo for all of it. Where
// something has to be read or answered (a question's answer, a Yes or No, what went wrong), the panel opens on it.
import { keptAs, showToast } from '#lib/toast.svelte.ts';
import type { Heard } from '#lib/talk/talk.svelte.ts';
import { send, type Talk, type Undone } from './talk.svelte.ts';
import type { Row, Saved, Told } from './tell.ts';

/** More things than this, and the line names them only: what became of each is one press away. */
const IN_FULL = 2;

const thing = (r: Row) => `${r.name}, ${r.what}${r.was ? `, was ${r.was}` : ''}`;
/** What a sentence saved, in one line, and each thing of it. */
export function savedWords(s: Saved): { text: string; parts: string[] } {
	const parts = s.rows.map(thing);
	return { text: parts.length > IN_FULL ? `Saved ${parts.length} things: ${[...new Set(s.rows.map((r) => r.name))].join(', ')}.` : `Saved: ${parts.join('; ')}.`, parts };
}
/** Whether all there is to say of it fits the band. */
export const fits = (t: Told): boolean => !!t.saved && !t.trouble && !t.cards.some((c) => c.state === 'open');

const GONE = 'Not taken back: that was too long ago to do from here.';
/** Takes back what a sentence saved, as long as the band keeps its line. True, or why not. */
const undoOf = (talk: string, s: Saved) => {
	const body = { op: 'undo', talk, what: s.id };
	return keptAs(
		async () => {
			const r = await send<Undone>(body);
			if (!r.ok) return r.lost ? 'Not taken back: ittracks can’t be reached. Try again.' : r.why;
			if (r.body.saved?.kept?.length) showToast(r.body.saved.kept.join(' '));
			return true;
		},
		{ api: '/api/tell', body, says: { 404: GONE } }
	);
};

export async function carryOut(talk: Talk, words: string, panel: () => void): Promise<void> {
	// What was being written there stays.
	const draft = talk.text;
	talk.text = words;
	const turn = await talk.say();
	const told = turn?.told;
	if (!told) return stays(talk, draft, panel);
	talk.text = draft;
	if (!fits(told)) return panel();
	const { text, parts } = savedWords(told.saved!);
	showToast([text, told.answer].filter(Boolean).join(' '), undoOf(told.talk, told.saved!), undefined, undefined, { said: turn.said, parts });
	talk.rest();
}
const after = (draft: string, words: string) => [draft.trim(), words].filter(Boolean).join('\n');
/** Words that came to nothing: they stand in the panel's box, after what was in it, with the reason under them. */
export function stays(talk: Talk, draft: string, panel: () => void, words = talk.text, why = talk.problem) {
	talk.text = after(draft, words);
	talk.problem = why;
	panel();
}
/** Words to be put right before anything is done: they stand in the panel's box, after what was in it, to be typed in at
    once (`panel` has to put the cursor there). The last of them come a moment later. */
export async function toEdit(talk: Talk, words: string, all: Promise<Heard>, panel: () => void) {
	talk.text = after(talk.text, words);
	talk.problem = '';
	panel();
	const heard = await all;
	const at = talk.text.lastIndexOf(words);
	if (!words) talk.text = after(talk.text, heard.words);
	// Changed already: they stay as they are now.
	else if (at >= 0) talk.text = talk.text.slice(0, at) + heard.words + talk.text.slice(at + words.length);
	if (heard.why || !heard.words) talk.problem = heard.why || 'No words came through. Type them, or hold the + and say it again.';
}
