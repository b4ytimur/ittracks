// Proves this is the ittracks the desktop app started, before an AI assistant's script sends it a
// key: the script reads the proof from the discovery file and checks the answer. Another program
// on the port (the app closed, something else started) can't answer, so it never gets a key.
// The answer is HMAC-SHA256(proof, nonce) in base64url. Unauthenticated, and only on the desktop.
import { createHmac } from 'node:crypto';
import { json } from '@sveltejs/kit';
import { getConfig } from '#lib/server/config.ts';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ url }) => {
	const discovery = getConfig().mcpDiscovery;
	if (!discovery) return json({ ok: false, error: { code: 'not_found', message: 'Not found.' } }, { status: 404 });
	const nonce = url.searchParams.get('nonce') ?? '';
	if (!/^[A-Za-z0-9_-]{16,128}$/.test(nonce)) return json({ ok: false, error: { code: 'bad_request', message: 'Send a nonce: 16 to 128 base64url characters.' } }, { status: 400 });
	return json({ ok: true, result: { app: 'ittracks', mac: createHmac('sha256', discovery.proof).update(nonce).digest('base64url') } }, { headers: { 'cache-control': 'no-store' } });
};
