// The only module that reads the environment (src/env.ts names the variables). The config is built
// on first use, never at import time, so `vite build` (whose analysis imports server modules) needs no environment.
import * as env from '$app/env/private';
import { loadServerConfig, type ServerConfig } from './config-schema';

let config: ServerConfig | null = null;

/** The server's config, read once. Tests run on a database in memory unless DATABASE_PATH says otherwise. */
export function getConfig(): ServerConfig {
	return (config ??= loadServerConfig(env, process.env.VITEST ? ':memory:' : undefined));
}

/** Tests only: run with another config. */
export function setConfigForTests(next: ServerConfig | null) {
	config = next;
}
