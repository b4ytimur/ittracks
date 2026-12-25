// Sync is not switched on anywhere yet, and the engine stays a box of its own.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';

const SRC = 'src';
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => join(SRC, f)).filter((f) => /\.(ts|js|svelte)$/.test(f));
const inside = (f: string) => /^src\/lib\/(server\/)?sync\//.test(f.replaceAll('\\', '/'));
/** What a file imports, statically or not. */
const imports = (f: string) => [...readFileSync(f, 'utf8').matchAll(/\b(?:from\s+|import\s+|import\s*\(\s*)['"]([^'"\n]+)['"]/g)].map((m) => m[1]);

describe('the sync engine', () => {
	it('is used by nothing in the app yet', () => {
		const users = files.filter((f) => !inside(f) && imports(f).some((i) => /(^|\/)sync\//.test(i)));
		expect(users.map((f) => relative(SRC, f))).toEqual([]);
	});
	it('knows neither Node, the database library nor the app', () => {
		const engine = files.filter((f) => inside(f) && !f.includes('server') && !f.endsWith('.test.ts'));
		expect(engine.length).toBeGreaterThan(5);
		expect(engine.flatMap((f) => imports(f).filter((i) => !/^\.\/[a-z-]+$/.test(i)).map((i) => `${f}: ${i}`))).toEqual([]);
	});
});
