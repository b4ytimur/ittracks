// Nothing in the app puts a database in a group yet, and the engine stays a box of its own.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = 'src';
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => join(SRC, f)).filter((f) => /\.(ts|js|svelte)$/.test(f));
const inside = (f: string) => /^src\/lib\/(server\/)?sync\//.test(f.replaceAll('\\', '/'));
/** What a file imports, statically or not. */
const imports = (f: string) => [...readFileSync(f, 'utf8').matchAll(/\b(?:from\s+|import\s+|import\s*\(\s*)['"]([^'"\n]+)['"]/g)].map((m) => m[1]);

describe('the sync engine', () => {
	it('is started by boot, for a database in a group, and nothing puts one in a group', () => {
		const used = files.filter((f) => !inside(f)).flatMap((f) => imports(f).filter((i) => /(^|\/)sync\//.test(i)).map((i) => `${relative(SRC, f).replaceAll('\\', '/')}: ${i}`));
		expect(used).toEqual(['lib/server/boot.ts: ./sync/service']);
		expect(readFileSync('src/lib/server/boot.ts', 'utf8')).not.toContain('createGroup');
	});
	it('knows neither Node, the database library nor the app', () => {
		const engine = files.filter((f) => inside(f) && !f.includes('server') && !f.endsWith('.test.ts'));
		expect(engine.length).toBeGreaterThan(5);
		expect(engine.flatMap((f) => imports(f).filter((i) => !/^\.\/[a-z-]+$/.test(i)).map((i) => `${f}: ${i}`))).toEqual([]);
	});
});
