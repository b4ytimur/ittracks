// Errors on this device. A request that got no answer (the network dropped it, or dropped its answer, while the
// device still says it is online) is marked, so what was sent waits in the outbox instead of showing an error page.
import type { HandleClientError } from '@sveltejs/kit/hooks';

export const handleError: HandleClientError = ({ kind, error }) => (kind === 'unknown' && error instanceof TypeError ? { unanswered: true } : undefined);
