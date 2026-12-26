// Every route is closed to someone who isn't signed in unless open.ts names it, and the ones it leaves to answer for
// themselves do: a page, an action or an endpoint added later is held to it by being there.
import { readdirSync } from 'node:fs';
import { beforeAll, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { createAccount } from './auth';
import { db } from './db';
import { needsSignIn } from './open';

const FILES = readdirSync('src/routes', { recursive: true, encoding: 'utf8' }).map((f) => f.replaceAll('\\', '/'));
const routes = [...new Set(FILES.filter((f) => /(^|\/)\+(page|server)(\.server)?\.(ts|svelte)$/.test(f)).map((f) => `/${f}`.replace(/\/\+[^/]+$/, '') || '/'))];

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	await createAccount('someone', 'correct horse battery');
});

it('leaves open only signing in, the manifest, quick-log links and the API', () => {
	expect(routes.length).toBeGreaterThan(50);
	expect(routes.filter((r) => !needsSignIn(r) && !r.startsWith('/api/')).sort()).toEqual(['/(app)/q/[habit]', '/login', '/logout', '/manifest.webmanifest', '/setup']);
	expect(needsSignIn('/(app)')).toBe(true);
	expect(needsSignIn('/apiary')).toBe(true);
	expect(needsSignIn(null)).toBe(false);
});

/** Endpoints that answer anyone, and what with. */
const ANYONE: Record<string, string> = {
	'../../routes/api/up/+server.ts': 'only that the server is up'
};
/** Not there on a server that is only that: what the desktop app is asked who it is with, and sync through a server, which is off. */
const ABSENT = /\/api\/(sync|v1\/hello)\//;
const ENDPOINTS = import.meta.glob('../../routes/api/**/+server.ts');

it('has every API endpoint refuse who has neither a sign-in nor a key', async () => {
	const open: string[] = [];
	for (const [file, load] of Object.entries(ENDPOINTS)) {
		for (const [method, handler] of Object.entries((await load()) as Record<string, (e: unknown) => unknown>)) {
			if (!/^(GET|POST|PUT|PATCH|DELETE)$/.test(method) || file in ANYONE) continue;
			const url = new URL('http://x/api');
			const request = new Request(url, { method, ...(method === 'GET' ? {} : { body: '{}', headers: { 'content-type': 'application/json' } }) });
			const params = new Proxy({}, { get: () => 'x' });
			let status: number;
			try {
				status = ((await handler({ request, url, params, locals: { account: null }, cookies: { get: () => undefined, set() {}, delete() {} }, setHeaders() {}, getClientAddress: () => '' })) as Response).status;
			} catch (e) {
				status = (e as { status?: number }).status ?? 0;
			}
			if (status !== (ABSENT.test(file) ? 404 : 401)) open.push(`${method} ${file}: ${status}`);
		}
	}
	expect(Object.keys(ENDPOINTS).length).toBeGreaterThan(15);
	expect(open).toEqual([]);
});
