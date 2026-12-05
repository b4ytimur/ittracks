// A form enhancement that keeps working offline: with no connection the action waits in
// the outbox and the page carries on as if it went through.
import type { ActionResult, SubmitFunction } from '$app/forms';
import { enqueue, isOffline } from './outbox.svelte';
import { online } from './reachability';

export function queueable(
	label: string,
	opts: {
		onQueued?: () => void;
		after?: (result: ActionResult) => void;
		reset?: boolean;
		/** Its effect adds up (a +1): each tap gets an id, so it counts once however often it is sent, and two taps count twice. */
		adds?: boolean;
	} = {}
): SubmitFunction {
	return ({ action, formData, cancel }) => {
		if (opts.adds) formData.set('op', crypto.randomUUID());
		const fields = () => [...formData.entries()].map(([k, v]) => [k, String(v)] as [string, string]);
		const url = action.pathname + action.search;
		if (!online()) {
			cancel();
			enqueue(url, fields(), label);
			opts.onQueued?.();
			return;
		}
		return async ({ result, update }) => {
			if (result.type === 'error' && isOffline(result.error)) {
				enqueue(url, fields(), label);
				opts.onQueued?.();
				return;
			}
			await update({ reset: opts.reset ?? false });
			opts.after?.(result);
		};
	};
}
