// A form enhancement that keeps working offline: with no connection the action waits in
// the outbox and the page carries on as if it went through.
import type { ActionResult, SubmitFunction } from '$app/forms';
import { enqueue, isOffline, onItsWay } from './outbox.svelte';
import { heard, isLoopback, online } from './reachability';
import { whileUp } from './patience';

/**
 * A form's action from the tap to its answer. It is kept on this device from the start (onItsWay), and given up on once
 * the server stops answering: a computer that fell asleep never says no. Without an answer it waits in the outbox and
 * `queued` carries on as if it went through. `answered` is to be called with the form's result: whether it was an
 * answer, false when the action waits instead.
 */
export function trip(q: { url: string; fields: [string, string][]; label: string }, controller: AbortController, queued: () => void) {
	const landed = onItsWay(q.url, q.fields, q.label);
	let waits = false;
	const wait = () => {
		waits = true;
		heard(false);
		enqueue(q.url, q.fields, q.label);
		landed();
		queued();
	};
	let done!: () => void;
	const answer = new Promise<void>((ok) => (done = ok));
	if (!isLoopback())
		whileUp(answer).catch(() => {
			// Aborted, the form calls nobody back.
			controller.abort();
			wait();
		});
	return {
		answered(result: ActionResult): boolean {
			done();
			if (waits) return false;
			if (result.type === 'error' && isOffline(result.error)) {
				wait();
				return false;
			}
			heard(true);
			landed();
			return true;
		}
	};
}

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
	return ({ action, formData, cancel, controller }) => {
		if (opts.adds) formData.set('op', crypto.randomUUID());
		const fields = [...formData.entries()].map(([k, v]) => [k, String(v)] as [string, string]);
		const url = action.pathname + action.search;
		if (!online()) {
			cancel();
			enqueue(url, fields, label);
			opts.onQueued?.();
			return;
		}
		const sent = trip({ url, fields, label }, controller, () => opts.onQueued?.());
		return async ({ result, update }) => {
			if (!sent.answered(result)) return;
			await update({ reset: opts.reset ?? false });
			opts.after?.(result);
		};
	};
}
