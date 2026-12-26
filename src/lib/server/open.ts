// Which routes answer someone who isn't signed in. Every other one asks for a sign-in before it runs (hooks.server.ts),
// so a page, a form action or a download added later is closed unless it is named here.

/** By route id; `below`: so is everything under it. */
const OPEN: { id: string; below?: true; why: string }[] = [
	{ id: '/login', why: 'signing in' },
	{ id: '/setup', why: 'making the first account' },
	{ id: '/logout', why: 'signing out twice does no harm' },
	{ id: '/manifest.webmanifest', why: 'the app’s name and icons; pinned habits only for who is signed in' },
	{ id: '/(app)/q/[habit]', why: 'a quick-log link: its key can stand in for a sign-in, and a program without one gets its answer as JSON' },
	{ id: '/api', below: true, why: 'each answers for itself: a key, a sign-in or a 401 as JSON' }
];

/** `route`: its id; null where the address is none of the app's, which is a 404 for everyone. */
export const needsSignIn = (route: string | null) => route !== null && !OPEN.some((o) => o.id === route || (o.below && route.startsWith(`${o.id}/`)));
