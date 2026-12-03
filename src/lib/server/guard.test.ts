// Host, fetch metadata and Origin, checked before anything is served.
import { describe, expect, it } from 'vitest';
import { guard, type GuardConfig } from './guard';

const origin = 'http://127.0.0.1:28711';
const desktop: GuardConfig = { origin, allowedHosts: ['127.0.0.1:28711', 'localhost:28711'], fetchSite: 'strict' };
const server: GuardConfig = { origin: 'https://habits.example.org', allowedHosts: 'any', fetchSite: 'unsafe' };
const req = (method: string, headers: Record<string, string>) => ({ method, header: (n: string) => headers[n] ?? null });
const own = { host: '127.0.0.1:28711' };

describe('the desktop app', () => {
	it('serves its own window', () => {
		expect(guard(req('GET', { ...own, 'sec-fetch-site': 'none' }), desktop)).toEqual({ ok: true });
		expect(guard(req('POST', { ...own, origin, 'sec-fetch-site': 'same-origin' }), desktop)).toEqual({ ok: true });
		expect(guard(req('GET', { host: 'localhost:28711' }), desktop)).toEqual({ ok: true });
	});
	it('refuses a host it does not answer to (DNS rebinding)', () => {
		expect(guard(req('GET', { host: 'evil.example:28711' }), desktop)).toMatchObject({ ok: false, reason: 'host' });
		expect(guard(req('GET', {}), desktop)).toMatchObject({ ok: false, reason: 'host' });
	});
	it('refuses anything another site or port starts, even a GET or an icon', () => {
		expect(guard(req('GET', { ...own, 'sec-fetch-site': 'cross-site' }), desktop)).toMatchObject({ ok: false, reason: 'site' });
		expect(guard(req('GET', { ...own, 'sec-fetch-site': 'same-site' }), desktop)).toMatchObject({ ok: false, reason: 'site' });
	});
	it('refuses a write from another origin, a form post or a no-cors fetch alike', () => {
		expect(guard(req('POST', { ...own, origin: 'http://127.0.0.1:28712' }), desktop)).toMatchObject({ ok: false, reason: 'origin' });
		expect(guard(req('POST', { ...own, origin: 'null' }), desktop)).toMatchObject({ ok: false, reason: 'origin' });
	});
	it('accepts a reminder button exactly as the shell sends it', () => {
		const shell = req('POST', { ...own, origin, 'content-type': 'application/json', 'sec-fetch-site': 'same-origin' });
		expect(guard(shell, desktop)).toEqual({ ok: true });
	});
	it('lets a key stand on its own: scripts and AI assistants', () => {
		expect(guard(req('POST', { ...own, authorization: 'Bearer itk_x' }), desktop)).toEqual({ ok: true });
		expect(guard(req('POST', { host: 'evil.example', authorization: 'Bearer itk_x' }), desktop)).toMatchObject({ reason: 'host' });
	});
});

describe('a server (Docker)', () => {
	it('answers any host until ALLOWED_HOSTS is set', () => {
		expect(guard(req('GET', { host: 'anything:3000' }), server)).toEqual({ ok: true });
		expect(guard(req('GET', { host: 'anything:3000' }), { ...server, allowedHosts: ['habits.example.org'] })).toMatchObject({ reason: 'host' });
	});
	it('still opens from links on other sites, and refuses writes from them', () => {
		expect(guard(req('GET', { 'sec-fetch-site': 'cross-site' }), server)).toEqual({ ok: true });
		expect(guard(req('POST', { origin: 'https://evil.example', 'sec-fetch-site': 'cross-site' }), server)).toMatchObject({ reason: 'origin' });
		expect(guard(req('PATCH', { 'sec-fetch-site': 'cross-site' }), server)).toMatchObject({ reason: 'origin' });
		expect(guard(req('POST', { origin: 'https://habits.example.org' }), server)).toEqual({ ok: true });
	});
	it('lets old clients that send no metadata write, as before', () => {
		expect(guard(req('POST', {}), server)).toEqual({ ok: true });
	});
});
