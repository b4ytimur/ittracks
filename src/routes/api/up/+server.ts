// Whether this server answers: what a page or the service worker asks when another request takes long
// (#lib/patience.ts). It reads nothing and says nothing more, so it needs no sign-in.
import { json } from '@sveltejs/kit';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => json({ up: true }, { headers: { 'cache-control': 'no-store' } });
