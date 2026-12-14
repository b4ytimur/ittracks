// The still line (EL.13): whether the dust is stilled on this device. It is kept in a cookie, so it is this browser's
// alone, holds through a reload, and the server reads it too: the server's page draws the dust, or doesn't, as the
// browser will (Ground, Settings). An older browser kept it in localStorage; the first read here moves it to the cookie.
export const STILL_COOKIE = 'still';
const OLD_KEY = 'ittracks-still';
const YEAR = 60 * 60 * 24 * 365;

/** The browser's own answer, once read. Until then (and on the server) a page goes by what the cookie said at load. */
export const still = $state({ on: false, read: false });

/** Whether the dust is still: the browser's answer once read, else `atLoad`, the cookie as the server read it. */
export const isStill = (atLoad: boolean): boolean => (still.read ? still.on : atLoad);

function keep(on: boolean) {
	document.cookie = `${STILL_COOKIE}=${on ? 1 : 0}; path=/; max-age=${YEAR}; samesite=lax`;
}

/** What this browser keeps, once, after hydration. */
export function readStill() {
	if (still.read) return;
	let on = document.cookie.split(/;\s*/).includes(`${STILL_COOKIE}=1`);
	try {
		if (localStorage.getItem(OLD_KEY) === '1') {
			on = true;
			keep(true);
		}
		localStorage.removeItem(OLD_KEY);
	} catch {
		/* storage blocked: the cookie is the answer */
	}
	still.on = on;
	still.read = true;
}

/** Still or drifting, from now on and after a reload. */
export function setStill(on: boolean) {
	still.on = on;
	still.read = true;
	keep(on);
}
