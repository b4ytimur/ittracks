// A button that can be held: a press shorter than HOLD_MS stays the tap it always was, and its click goes to whoever
// listens for it; a longer one is a hold, and the click that ends it goes nowhere. It knows nothing of what a hold is for.
import type { Attachment } from 'svelte/attachments';

/** A press this long is a hold. */
export const HOLD_MS = 250;
/** The finger is off the button once it is this far from where it came down, and lets go of nothing there. */
export const AWAY_PX = 110;
/** A click that comes this long after a hold is one of its own. */
const CLICK_MS = 400;

export interface Held {
	/** Whether a press may be a hold now. No: it is a tap however long it takes. */
	ready?(): boolean;
	held(): void;
	/** The finger went off the button, or came back. */
	away?(off: boolean): void;
	/** It ended: let go on the button or off it, or `taken` by the phone itself (its own question, a call). */
	end(how: 'go' | 'away' | 'taken'): void;
}

export const hold =
	(on: Held): Attachment<HTMLElement> =>
	(el) => {
		let press: { id: number; x: number; y: number; off: boolean } | null = null;
		let isHold = false;
		let swallow = false;
		let timer: ReturnType<typeof setTimeout> | undefined;

		function down(e: PointerEvent) {
			swallow = false;
			if (press || e.button || !e.isPrimary || on.ready?.() === false) return;
			press = { id: e.pointerId, x: e.clientX, y: e.clientY, off: false };
			isHold = false;
			// The finger is this button's until it lifts, wherever it goes.
			el.setPointerCapture?.(e.pointerId);
			clearTimeout(timer);
			timer = setTimeout(() => {
				isHold = true;
				on.held();
			}, HOLD_MS);
		}
		function move(e: PointerEvent) {
			if (!press || e.pointerId !== press.id || !isHold) return;
			const off = Math.hypot(e.clientX - press.x, e.clientY - press.y) > AWAY_PX;
			if (off === press.off) return;
			press.off = off;
			on.away?.(off);
		}
		function over(e: PointerEvent) {
			if (!press || e.pointerId !== press.id) return;
			const { off } = press;
			press = null;
			clearTimeout(timer);
			if (!isHold) return;
			swallow = true;
			timer = setTimeout(() => (swallow = false), CLICK_MS);
			on.end(e.type === 'pointercancel' ? 'taken' : off ? 'away' : 'go');
		}
		function click(e: Event) {
			if (!swallow) return;
			swallow = false;
			e.preventDefault();
			e.stopImmediatePropagation();
		}
		/** A long press opens no menu of the phone's. */
		const menu = (e: Event) => e.preventDefault();

		const all = { pointerdown: down, pointermove: move, pointerup: over, pointercancel: over, contextmenu: menu } as Record<string, (e: never) => void>;
		for (const [k, f] of Object.entries(all)) el.addEventListener(k, f as EventListener);
		el.addEventListener('click', click, true);
		return () => {
			clearTimeout(timer);
			for (const [k, f] of Object.entries(all)) el.removeEventListener(k, f as EventListener);
			el.removeEventListener('click', click, true);
			if (press && isHold) on.end('taken');
			press = null;
		};
	};
