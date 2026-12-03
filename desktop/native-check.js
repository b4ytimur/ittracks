// Loads the two native modules the server needs and reports what loaded, so the shell can
// tell "a module failed to load" apart from any other start-up failure.
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);

/** @returns {Promise<Record<string, unknown>>} */
export async function nativeCheck() {
	const Database = require('better-sqlite3');
	const db = new Database(':memory:');
	const sqlite = /** @type {{ v: string }} */ (db.prepare('select sqlite_version() as v').get()).v;
	db.close();

	const argon2 = require('@node-rs/argon2');
	// Cheap parameters: this proves the binding runs, not that it is slow enough.
	const hash = await argon2.hash('probe', { memoryCost: 1024, timeCost: 1 });
	const verified = await argon2.verify(hash, 'probe');

	return {
		betterSqlite3: { version: require('better-sqlite3/package.json').version, sqlite },
		argon2: { version: require('@node-rs/argon2/package.json').version, verified },
		node: process.versions.node,
		modules: process.versions.modules,
		napi: process.versions.napi,
		platform: process.platform,
		arch: process.arch
	};
}
