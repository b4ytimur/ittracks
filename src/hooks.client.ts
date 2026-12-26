// Errors on this device. A request that got no answer (the network dropped it, or dropped its answer, while the
// device still says it is online; or a proxy answered for a server that is down) is marked, so what was sent waits in
// the outbox instead of showing an error page.
import { isDown } from '#lib/patience.ts';
import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ kind, error }) =>
	(kind === 'unknown' && error instanceof TypeError) || (kind === 'framework' && isDown(error.status)) ? { unanswered: true } : undefined;
