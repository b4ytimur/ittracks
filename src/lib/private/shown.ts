// Said on every answer drawn with private habits shown, so the service worker keeps no offline copy of it
// (src/service-worker/index.ts) and the page knows to hide them again after ten idle minutes.
export const SHOWN_HEADER = 'x-ittracks-private';
// Said on every answer to a sign-in: a mark of which habits are private, never which. When it changes, the offline copies
// drawn before go, as one may show a habit that is private now (src/service-worker/index.ts).
export const PRIVATE_SET_HEADER = 'x-ittracks-private-set';
/** What the app's layout reads anew when which habits are private changes (SvelteKit's depends and invalidate). */
export const PRIVACY = 'ittracks:privacy';
