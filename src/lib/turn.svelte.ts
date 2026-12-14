// Which example and which wording of a hint shows now. The turn moves once per page opened, so a field's example
// changes between visits but never while you look at it: the server counts full page loads in a cookie (hooks), the
// browser adds one for each page it moves to. A save that reloads the page's data keeps the turn, and so does a reload of
// the page (#lib/turn-cookie.ts), so nothing changes under the pointer. The server and the browser read the same turn,
// so a page never changes as it starts.
import { untrack } from 'svelte';
import { page } from '$app/state';
import { example, examples, fill, LEVEL_EXAMPLES, pick, type ExampleKind } from './examples';

/** Pages moved to in this browser tab; only the browser counts them. */
let moves = $state(0);

/** One more page opened in the browser (the app frame calls it after each move). */
export function nextTurn() {
	moves++;
}

/** Pages moved to in this tab, read with tracking: what changes when another page opens. */
export const pagesMoved = (): number => moves;

/** The turn now. Read without tracking: a field's example is chosen as the page draws, and stays. */
export const turnNow = (): number => untrack(() => ((pageData().turn ?? 0) + moves) >>> 0);

/** The app frame's data, or nothing where a part is drawn outside the app (a test rendering one page). */
export function pageData(): { turn?: number; hints?: string[]; quiet?: boolean } {
	try {
		return (page.data as { turn?: number; hints?: string[]; quiet?: boolean } | undefined) ?? {};
	} catch {
		return {};
	}
}

/** This visit's example of a kind, for a placeholder or a hint. A salt gives two fields of one kind different ones. */
export const ex = (kind: ExampleKind, salt = ''): string => example(kind, turnNow(), salt);

/** This visit's few different examples of a kind, joined as a list: "Read, Walk, Stretch". */
export const exList = (kind: ExampleKind, count = 3, salt = ''): string => examples(kind, turnNow(), count, salt).join(', ');

/** Words with {kind} holes filled with this visit's examples. */
export const exFill = (text: string, salt = ''): string => fill(text, turnNow(), salt);


/** This visit's Minimum, Target and Stretch, of one habit. */
export const exLevels = (): readonly [string, string, string] => pick(LEVEL_EXAMPLES, turnNow(), 'levels');
