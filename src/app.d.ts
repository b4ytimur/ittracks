// See https://svelte.dev/docs/kit/types#app.d.ts
import type { Actor } from '#lib/server/core/actor.ts';
import type { Privacy } from '#lib/server/private-lock.ts';

declare global {
	namespace App {
		interface Error {
			/** A request from this device that got no answer: the network dropped it or its answer (src/hooks.client.ts). */
			unanswered?: boolean;
		}
		interface Locals {
			account: { id: string; username: string } | null;
			/** Set for a quick-log link opened with a key (?key=itk_…) instead of a login. */
			actor?: Actor;
			/** Which example and hint wording shows on this page (src/lib/turn.svelte.ts). */
			turn?: number;
			/** Whether this page's hints are quiet: a Got it was pressed on it, and this is a reload of it (#lib/turn-cookie.ts). */
			quiet?: boolean;
			/** What this page may show of private habits: none of them while they are locked (#lib/server/withhold.ts). */
			privacy?: Privacy;
			/** When this save was made (ms), for one that waited on a device without a connection (#lib/waited.ts). */
			madeAt?: number;
			/** The page is drawn as it will be on a day to come, for a device to keep (#lib/server/rehearse.ts). */
			ahead?: { today: string; date: string };
		}
	}
}

export {};
