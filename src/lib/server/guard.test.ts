// Host, fetch metadata and Origin, checked before anything is served.
import { describe, expect, it } from 'vitest';
import { cameTo, guard, type GuardConfig } from './guard';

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
	it('lets old clients that send no metadata write what a page elsewhere could not send unasked', () => {
		expect(guard(req('POST', { 'content-type': 'application/json' }), server)).toEqual({ ok: true });
		for (const type of ['application/x-www-form-urlencoded', 'multipart/form-data; boundary=x', 'Text/Plain;charset=UTF-8', 'text/ping']) expect(guard(req('POST', { 'content-type': type }), server), type).toMatchObject({ reason: 'origin' });
		expect(guard(req('DELETE', {}), server)).toMatchObject({ reason: 'origin' });
	});
});

describe('a server opened on its own computer, beside the address it is set up for', () => {
	const at = (host: string, more: Record<string, string> = {}) => req('POST', { host, 'content-type': 'application/x-www-form-urlencoded', ...more });
	it('takes what its own pages save there, on any port', () => {
		for (const host of ['localhost:3000', '127.0.0.1:3002', '[::1]:3000', 'localhost']) expect(guard(at(host, { origin: `http://${host}`, 'sec-fetch-site': 'same-origin' }), server), host).toEqual({ ok: true });
	});
	it('refuses what another page on this computer, or anywhere, sends there', () => {
		for (const from of ['http://localhost:5173', 'http://127.0.0.1:3000', 'https://localhost:3000', 'https://evil.example', 'null'])
			expect(guard(at('localhost:3000', { origin: from }), server), from).toMatchObject({ reason: 'origin' });
	});
	it('refuses a name that is not its own, though page and host agree (DNS rebinding)', () => {
		for (const host of ['evil.example:3000', 'localhost.evil.example:3000', '127.0.0.1.evil.example', '192.168.1.5:3000'])
			expect(guard(at(host, { origin: `http://${host}` }), server), host).toMatchObject({ reason: 'origin' });
	});
	it('answers there only while the list of hosts allows it', () => {
		expect(guard(at('localhost:3000', { origin: 'http://localhost:3000' }), { ...server, allowedHosts: ['habits.example.org'] })).toMatchObject({ reason: 'host' });
	});
	it('knows which address a request came to: a proxy that passes its own Host on changes nothing', () => {
		expect(cameTo(at('localhost:3000', { origin: 'http://localhost:3000' }), server.origin)).toBe('http://localhost:3000');
		expect(cameTo(req('GET', { host: 'localhost:3000' }), server.origin)).toBe('http://localhost:3000');
		expect(cameTo(at('habits.example.org', { origin: server.origin }), server.origin)).toBe(server.origin);
		expect(cameTo(at('127.0.0.1:3000', { origin: server.origin }), server.origin)).toBe(server.origin);
		expect(guard(at('127.0.0.1:3000', { origin: server.origin }), server)).toEqual({ ok: true });
	});
});
