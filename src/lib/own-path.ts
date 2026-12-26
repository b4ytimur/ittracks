// An address to come back to, as someone sent it: a page of this app, never another site.

/** Any origin does: an address that leaves it leaves the app. */
const HERE = 'http://here.invalid';

/** The address when it is one of this app's, read as a browser reads it ("//x" and "/\x" lead to another site); else null. */
export function ownPath(to: unknown): string | null {
	// A browser drops a tab or a line break in an address, and a redirect can't hold one.
	if (typeof to !== 'string' || !to.startsWith('/') || /[\x00-\x1f\x7f]/.test(to)) return null;
	return URL.canParse(to, HERE) && new URL(to, HERE).origin === HERE ? to : null;
}
