// The server's one input: Docker reads its usual variables; the desktop shell passes a whole config.
import { describe, expect, it } from 'vitest';
import { ConfigError, loadServerConfig, parseAllowedHosts } from './config-schema';

const hash = 'a'.repeat(64);
const desktop = (over: Record<string, unknown> = {}) =>
	JSON.stringify({
		preset: 'desktop',
		dbPath: '/x/data/ittracks.db',
		migrationsDir: '/app/drizzle',
		backupsDir: '/x/data/backups',
		port: 28711,
		origin: 'http://127.0.0.1:28711',
		allowedHosts: ['127.0.0.1:28711', 'localhost:28711'],
		auth: { mode: 'local', sessionHash: hash },
		mcpDiscovery: { file: '/home/me/.ittracks/desktop.json', proof: 'p'.repeat(43) },
		...over
	});

describe('a server (Docker)', () => {
	it('works from no variables at all, as before', () => {
		const c = loadServerConfig({});
		expect(c).toMatchObject({
			preset: 'server',
			dbPath: './data/ittracks.db',
			migrationsDir: './drizzle',
			backupsDir: 'data/backups',
			port: 3000,
			origin: null,
			allowedHosts: 'any',
			fetchSite: 'unsafe',
			auth: { mode: 'password' },
			compress: true,
			notify: 'webpush',
			offlineCache: true,
			reachability: 'navigator',
			backupDefault: { every: 0, keep: 30 }
		});
	});
	it('reads the variables Docker sets', () => {
		const c = loadServerConfig({ DATABASE_PATH: '/data/ittracks.db', ORIGIN: 'https://habits.example.org/', PORT: '3000', BODY_SIZE_LIMIT: '50M' });
		expect(c).toMatchObject({ dbPath: '/data/ittracks.db', backupsDir: '/data/backups', origin: 'https://habits.example.org', bodySizeLimit: '50M' });
	});
	it('checks hosts only once ALLOWED_HOSTS is set, and then allows ORIGIN too', () => {
		expect(loadServerConfig({ ALLOWED_HOSTS: '' }).allowedHosts).toBe('any');
		expect(loadServerConfig({ ORIGIN: 'https://habits.example.org', ALLOWED_HOSTS: '192.168.1.20:3000, habits.example.org' }).allowedHosts).toEqual([
			'habits.example.org',
			'192.168.1.20:3000'
		]);
	});
	it('refuses a list with separators but no host, rather than reading it as any', () => {
		expect(() => parseAllowedHosts(',', null)).toThrow(ConfigError);
		expect(() => loadServerConfig({ ALLOWED_HOSTS: ' , ' })).toThrow(/no host/);
	});
	it('refuses a port that is not one', () => {
		expect(() => loadServerConfig({ PORT: 'abc' })).toThrow(/not a port/);
	});
});

describe('the desktop app', () => {
	it('takes the shell\'s config whole, with the desktop preset filled in', () => {
		const c = loadServerConfig({ ITTRACKS_CONFIG: desktop(), DATABASE_PATH: '/ignored.db' });
		expect(c).toMatchObject({
			preset: 'desktop',
			dbPath: '/x/data/ittracks.db',
			fetchSite: 'strict',
			compress: false,
			notify: 'host',
			offlineCache: false,
			reachability: 'loopback',
			onboarding: 'zeroQuestion',
			bodySizeLimit: '50M',
			backupDefault: { every: 24, keep: 30 }
		});
	});
	it('signs in only with the shell\'s session', () => {
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: desktop({ auth: { mode: 'password' } }) })).toThrow(/local/);
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: desktop({ auth: { mode: 'local', sessionHash: 'short' } }) })).toThrow(ConfigError);
	});
	it('needs an exact origin and a list of hosts', () => {
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: desktop({ allowedHosts: 'any' }) })).toThrow(/hosts/);
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: desktop({ allowedHosts: [] }) })).toThrow(ConfigError);
	});
	it('refuses unknown keys and other presets', () => {
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: desktop({ surprise: 1 }) })).toThrow(ConfigError);
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: JSON.stringify({ preset: 'server' }) })).toThrow(/desktop preset only/);
		expect(() => loadServerConfig({ ITTRACKS_CONFIG: '{' })).toThrow(/not JSON/);
	});
});
