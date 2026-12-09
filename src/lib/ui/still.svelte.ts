// The still line (EL.13): whether the dust is stilled on this device. It is kept in localStorage, like the rest clock, so
// it is this device's alone and holds through a reload. It is read once the page has hydrated (Ground does), so the
// server's page and the first client render agree and nothing is drawn twice.
const KEY = 'ittracks-still';

export const still = $state({ on: false, read: false });

/** What this device keeps, once, after hydration. Storage that is blocked reads as drifting. */
export function readStill() {
	if (still.read) return;
	try {
		still.on = localStorage.getItem(KEY) === '1';
	} catch {
		still.on = false;
	}
	still.read = true;
}

/** Still or drifting, from now on and after a reload. Blocked storage keeps it until the page closes. */
export function setStill(on: boolean) {
	still.on = on;
	try {
		if (on) localStorage.setItem(KEY, '1');
		else localStorage.removeItem(KEY);
	} catch {
		/* storage blocked: it holds until the page closes */
	}
}
