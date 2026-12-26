// The log's own timers (Timer.svelte) that run now, one for each time field of a day's log. Each is kept in this browser
// under the day's id (day-keys.ts), so it goes on through a reload or another page, and Finish finds one that no page shows.
import { SvelteMap } from 'svelte/reactivity';
import { minutesRun, type Running } from './timer.ts';

const running = new SvelteMap<string, Running>();

export const clockKey = (occurrence: string, metric: string) => `timer:${occurrence}:${metric}`;

/** The timer that runs under a key, or null. */
export const clockAt = (key: string): Running | null => running.get(key) ?? null;

/** Take up a timer this browser kept. */
export function wakeClock(key: string) {
	if (running.has(key)) return;
	try {
		const kept = JSON.parse(localStorage.getItem(key) ?? 'null') as Running | null;
		if (kept) running.set(key, kept);
	} catch {
		// Nothing kept that can be read.
	}
}

export function startClock(key: string, r: Running) {
	running.set(key, r);
	try {
		localStorage.setItem(key, JSON.stringify(r));
	} catch {
		// Storage blocked: the timer still works until the page is closed.
	}
}

export function dropClock(key: string) {
	running.delete(key);
	try {
		localStorage.removeItem(key);
	} catch {
		// Nothing was kept.
	}
}

/** Stop a timer: the minutes it ran for, or null when none runs there. `target`: what a countdown counts down from, in minutes. */
export function stopClock(key: string, target: number | null): number | null {
	wakeClock(key);
	const r = running.get(key);
	if (!r) return null;
	dropClock(key);
	return minutesRun(r, target, Date.now());
}

/** A day's log was cleared: none of its timers goes on. */
export function dropClocksOf(occurrence: string) {
	const head = clockKey(occurrence, '');
	const kept = (() => {
		try {
			return Object.keys(localStorage);
		} catch {
			return [];
		}
	})();
	for (const key of new Set([...running.keys(), ...kept])) if (key.startsWith(head)) dropClock(key);
}
