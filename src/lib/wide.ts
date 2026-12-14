// From 64rem a page takes its side column (TS.11): Today's days block, History's, the side of Habits and Library, the
// groups of Settings. The server draws a page before it can see the screen, so it draws what this browser said last,
// kept in the `wide` cookie by the root layout and handed to every page as `data.wide`. Without it the server drew a
// phone's page, and a wide screen gained its side column a moment later, moving everything under it.
import { MediaQuery } from 'svelte/reactivity';

export const WIDE = 'min-width: 64rem';

/** The cookie the root layout writes and its server load reads. */
export const WIDE_COOKIE = 'wide';

/** Whether the screen is 64rem wide or more: in the browser the screen's own answer, on the server `wasWide`. */
export const wideQuery = (wasWide: boolean | undefined) => new MediaQuery(WIDE, wasWide === true);
