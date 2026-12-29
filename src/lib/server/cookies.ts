// Every cookie goes out as its request came in: for https only where the page is on https, and without that where this
// computer opens its own server at http://localhost, since Safari keeps no Secure cookie there. Decided here once, for
// all that set or delete one.
import type { Cookies } from '@sveltejs/kit';

/** `address`: the one the request came to (cameTo, guard.ts). */
export function cookiesFor(cookies: Cookies, address: string) {
	const secure = address.startsWith('https:');
	const { set, delete: forget } = cookies;
	cookies.set = (name, value, opts) => set(name, value, { ...opts, secure });
	cookies.delete = (name, opts) => forget(name, { ...opts, secure });
}
