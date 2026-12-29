// The test of the held +: off until it is turned on, on this device (Settings, Say anything), and what its tries showed.
// It is there to find out how a phone's browser behaves; nothing that is said is saved or sent.
import { KEPT, type Try } from './tries.ts';

const KEY = 'ittracks-hold-test';

export const holdTest = $state<{ read: boolean; on: boolean; /** The microphone stays open between two tries. */ stays: boolean; tries: Try[] }>({ read: false, on: false, stays: false, tries: [] });

/** What this browser keeps, once, after hydration. */
export function readHoldTest() {
	if (holdTest.read) return;
	holdTest.read = true;
	try {
		const { on, stays, tries } = JSON.parse(localStorage.getItem(KEY) ?? '{}');
		Object.assign(holdTest, { on: on === true, stays: stays === true, tries: Array.isArray(tries) ? tries : [] });
	} catch {
		/* storage blocked, or not ours: off */
	}
}
export function setHoldTest(to: Partial<Pick<typeof holdTest, 'on' | 'stays' | 'tries'>>) {
	Object.assign(holdTest, to);
	try {
		const { on, stays, tries } = holdTest;
		localStorage.setItem(KEY, JSON.stringify({ on, stays, tries }));
	} catch {
		/* it holds until the page goes */
	}
}
export const keepTry = (t: Try) => setHoldTest({ tries: [t, ...holdTest.tries].slice(0, KEPT) });
