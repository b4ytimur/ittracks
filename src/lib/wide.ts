// How wide the screen is, in the three steps the pages are laid out for. From 64rem a page takes its side column (TS.11):
// Today's days block, History's, the side of Habits and Library, the groups of Settings. Under 40rem it is a phone: four
// large tabs, one list, and what a page offers beyond that behind its ⋯ or a sheet. Between the two it is one column with
// everything in place. The server draws a page before it can see the screen, so it draws what this browser said last,
// kept in the `wide` cookie by the root layout and handed to every page as `data.wide` and `data.phone`. Without it the
// server drew one kind of page and the browser turned it into another a moment later, moving everything under it.
import { getContext, setContext } from 'svelte';
import { MediaQuery } from 'svelte/reactivity';

export const WIDE = 'min-width: 64rem';
export const PHONE = 'max-width: 39.99rem';

/** The cookie the root layout writes and its server load reads. */
export const WIDE_COOKIE = 'wide';

/** What the cookie says of a screen, and what a cookie said. Nothing said yet is neither wide nor a phone. */
export const screenSaid = (wide: boolean, phone: boolean) => (wide ? '1' : phone ? 'phone' : '0');
export const readScreen = (said: string | undefined) => ({ wide: said === '1', phone: said === 'phone' });

/** Whether the screen is 64rem wide or more: in the browser the screen's own answer, on the server `wasWide`. */
export const wideQuery = (wasWide: boolean | undefined) => new MediaQuery(WIDE, wasWide === true);

/** Where the root layout says it, for a test that draws a part as a phone does. */
export const PHONE_SCREEN = Symbol('phone');
/** Whether the screen is a phone's, for every part of the page under the caller: the root layout says it once. */
export const providePhone = (wasPhone: boolean | undefined) => setContext(PHONE_SCREEN, new MediaQuery(PHONE, wasPhone === true));
/** What the root layout said. A part drawn on its own is not on a phone. */
export const readPhone = () => getContext<{ readonly current: boolean } | undefined>(PHONE_SCREEN) ?? { current: false };
