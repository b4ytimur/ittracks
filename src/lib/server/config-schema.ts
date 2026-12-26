// The server's one input, as data: a schema, two presets and the function that builds a config from
// the environment. Pure: nothing here reads the environment, the file system or a clock, so every
// rule can be tested on its own. config.ts is the only module that hands it the real environment.
import { dirname, join } from 'node:path';
import { z } from 'zod';

const auth = z.discriminatedUnion('mode', [
	z.object({ mode: z.literal('password') }).strict(),
	/** The desktop: one implicit account and a session the shell seeds at every launch (sha256 hex of its token). */
	z.object({ mode: z.literal('local'), sessionHash: z.string().regex(/^[0-9a-f]{64}$/) }).strict()
]);

export const serverConfigSchema = z
	.object({
		preset: z.enum(['desktop', 'server']),
		dbPath: z.string().min(1),
		/** The Drizzle migrations folder (SQL files plus meta/_journal.json). */
		migrationsDir: z.string().min(1),
		backupsDir: z.string().min(1),
		/** The backup plan used until Settings saves one: hours between copies (0 = off) and copies kept. */
		backupDefault: z.object({ every: z.number().int().min(0), keep: z.number().int().min(1) }).strict(),
		/** Run PRAGMA integrity_check before anything else: the first boot after a restore. */
		checkIntegrity: z.boolean(),
		port: z.number().int().min(1).max(65535),
		/** The exact origin pages are served from; null on a server whose ORIGIN is unset (adapter-node then reads the Host). */
		origin: z.string().url().nullable(),
		/** Host headers the server answers to; 'any' skips the check. */
		allowedHosts: z.union([z.literal('any'), z.array(z.string().min(1)).min(1)]),
		/** strict: requests another site starts are refused, even GETs; unsafe: only writes are checked. */
		fetchSite: z.enum(['strict', 'unsafe']),
		bodySizeLimit: z.string().min(1),
		/** Whether pages and their data are sent compressed (compress.ts): worth it over a network, not on one computer. */
		compress: z.boolean(),
		auth,
		/** How reminders reach a person: the shell's own notifications, or Web Push to browsers. */
		notify: z.enum(['host', 'webpush']),
		/** Whether other computers may sign in here and sync through this server (routes/api/sync). Nothing sets it yet. */
		syncServer: z.boolean(),
		/** The ways to sync that Settings offers on this computer. Nothing sets any yet. */
		syncVia: z.array(z.enum(['server'])),
		/** Whether pages register the service worker that keeps them working offline. */
		offlineCache: z.boolean(),
		/** How a page knows whether the server can be reached: the browser's online flag, or always (a server on this computer). */
		reachability: z.enum(['navigator', 'loopback']),
		/** The first-run greeting; null shows none. */
		onboarding: z.enum(['zeroQuestion']).nullable(),
		/**
		 * The shell's discovery file for AI assistants, and the proof this server answers /api/v1/hello
		 * with (32 random bytes, base64url, minted by the shell for each launch and written into the
		 * file). When set, setup snippets leave the address out: the script finds the server itself.
		 */
		mcpDiscovery: z
			.object({ file: z.string().min(1), proof: z.string().regex(/^[A-Za-z0-9_-]{43}$/) })
			.strict()
			.nullable()
	})
	.strict();

export type ServerConfig = z.infer<typeof serverConfigSchema>;
export type Preset = ServerConfig['preset'];

/** What each preset sets; the rest comes from the environment (server) or the shell (desktop). */
export const PRESETS = {
	desktop: {
		backupDefault: { every: 24, keep: 30 },
		checkIntegrity: false,
		fetchSite: 'strict',
		bodySizeLimit: '50M',
		compress: false,
		notify: 'host',
		syncServer: false,
		syncVia: [],
		offlineCache: false,
		reachability: 'loopback',
		onboarding: 'zeroQuestion'
	},
	server: {
		backupDefault: { every: 0, keep: 30 },
		checkIntegrity: false,
		fetchSite: 'unsafe',
		compress: true,
		notify: 'webpush',
		syncServer: false,
		syncVia: [],
		offlineCache: true,
		reachability: 'navigator',
		onboarding: null,
		mcpDiscovery: null,
		auth: { mode: 'password' }
	}
} as const satisfies Record<Preset, Partial<ServerConfig>>;

export class ConfigError extends Error {}

/**
 * ALLOWED_HOSTS: a comma-separated list of hosts (with a port where it isn't 80 or 443). Unset or
 * empty means any host, because compose passes an unset variable as ''. Separators with no host
 * are refused rather than read as "any".
 */
export function parseAllowedHosts(raw: string | undefined, origin: string | null): string[] | 'any' {
	if (raw === undefined || raw.trim() === '') return 'any';
	const hosts = raw.split(',').map((h) => h.trim()).filter(Boolean);
	if (!hosts.length) throw new ConfigError('ALLOWED_HOSTS lists no host. Name at least one, such as habits.example.org, or leave it unset.');
	const own = origin ? new URL(origin).host : null;
	return [...new Set(own ? [own, ...hosts] : hosts)];
}

function parsePort(raw: string | undefined): number {
	if (raw === undefined || raw === '') return 3000;
	const n = Number(raw);
	if (!Number.isInteger(n) || n < 1 || n > 65535) throw new ConfigError(`PORT is not a port: ${raw}`);
	return n;
}

function validate(raw: unknown): ServerConfig {
	const r = serverConfigSchema.safeParse(raw);
	if (!r.success) throw new ConfigError(`The server's config is not valid: ${r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`).join('; ')}`);
	const c = r.data;
	if (c.preset === 'desktop' && c.auth.mode !== 'local') throw new ConfigError('The desktop preset signs in with the shell\'s session only (auth.mode local).');
	if (c.preset === 'desktop' && (c.origin === null || c.allowedHosts === 'any')) throw new ConfigError('The desktop preset needs an exact origin and a list of hosts.');
	return c;
}

/**
 * The config from the environment. The desktop shell passes a whole desktop config as
 * ITTRACKS_CONFIG (JSON); a server (Docker) reads its usual variables. Only these variables are
 * read: DATABASE_PATH, ORIGIN, PORT, ALLOWED_HOSTS, BODY_SIZE_LIMIT, ITTRACKS_CONFIG.
 * `fallbackDb` is where the database goes when DATABASE_PATH is unset.
 */
export function loadServerConfig(env: Record<string, string | undefined>, fallbackDb = './data/ittracks.db'): ServerConfig {
	if (env.ITTRACKS_CONFIG) {
		let json: unknown;
		try {
			json = JSON.parse(env.ITTRACKS_CONFIG);
		} catch {
			throw new ConfigError('ITTRACKS_CONFIG is not JSON.');
		}
		const preset = (json as { preset?: unknown })?.preset;
		if (preset !== 'desktop') throw new ConfigError('ITTRACKS_CONFIG is for the desktop preset only.');
		return validate({ ...PRESETS.desktop, ...(json as object) });
	}
	const origin = env.ORIGIN ? env.ORIGIN.replace(/\/$/, '') : null;
	const dbPath = env.DATABASE_PATH || fallbackDb;
	return validate({
		...PRESETS.server,
		preset: 'server',
		dbPath,
		migrationsDir: './drizzle',
		backupsDir: dbPath === ':memory:' ? join('data', 'backups') : join(dirname(dbPath), 'backups'),
		port: parsePort(env.PORT),
		origin,
		allowedHosts: parseAllowedHosts(env.ALLOWED_HOSTS, origin),
		bodySizeLimit: env.BODY_SIZE_LIMIT || '512K'
	});
}

/** What pages need to know about the server they run on. */
export const clientConfig = (c: ServerConfig) => ({
	reachability: c.reachability,
	offlineCache: c.offlineCache,
	notify: c.notify,
	auth: c.auth.mode,
	onboarding: c.onboarding,
	mcpDiscovery: c.mcpDiscovery !== null
});
export type ClientConfig = ReturnType<typeof clientConfig>;
