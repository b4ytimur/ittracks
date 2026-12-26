// What must not be in a copy of the database: keys this server uses elsewhere, by name. They are in a file beside the
// database that only its own user can read, so no backup, export or problem report holds one.
import { readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';

const FILE = 'secrets.json';

/** The secrets kept beside the database at `dbPath`. */
export function secretsBeside(dbPath: string) {
	const file = join(dirname(dbPath), FILE);
	const all = (): Record<string, string> => {
		try {
			return JSON.parse(readFileSync(file, 'utf8'));
		} catch (e) {
			if ((e as NodeJS.ErrnoException).code === 'ENOENT') return {};
			throw e;
		}
	};
	return {
		read: (name: string): string | null => all()[name] ?? null,
		/** Null takes it away. */
		write(name: string, secret: string | null) {
			const { [name]: _, ...rest } = all();
			const part = `${file}.partial`;
			writeFileSync(part, JSON.stringify(secret === null ? rest : { ...rest, [name]: secret }, null, 2), { mode: 0o600 });
			renameSync(part, file);
		}
	};
}
