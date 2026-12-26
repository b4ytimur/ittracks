// Nothing puts a database in a group yet, unless the config makes a server one that others sync through, which nothing
// does. And the engine stays a box of its own.
import { readFileSync, readdirSync } from 'node:fs';
import { join, relative } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PRESETS } from '../config-schema';

const SRC = 'src';
const files = (readdirSync(SRC, { recursive: true }) as string[]).map((f) => join(SRC, f)).filter((f) => /\.(ts|js|svelte)$/.test(f));
const inside = (f: string) => /^src\/lib\/(server\/)?sync\//.test(f.replaceAll('\\', '/'));
/** What a file imports, statically or not. */
const imports = (f: string) => [...readFileSync(f, 'utf8').matchAll(/\b(?:from\s+|import\s+|import\s*\(\s*)['"]([^'"\n]+)['"]/g)].map((m) => m[1]);

describe('the sync engine', () => {
	it('is started by boot, for a database in a group, and nothing but such a server puts one in a group', () => {
		const used = files.filter((f) => !inside(f)).flatMap((f) => imports(f).filter((i) => /(^|\/)sync\//.test(i)).map((i) => `${relative(SRC, f).replaceAll('\\', '/')}: ${i}`));
		// The routes only say no without one.
		const routes = ['blobs/[...name]', 'enroll'].map((r) => `routes/api/sync/v1/${r}/+server.ts: #lib/sync/serve.ts`);
		expect(used.sort()).toEqual(['lib/server/boot.ts: ./sync/copy', 'lib/server/boot.ts: ./sync/hub', 'lib/server/boot.ts: ./sync/member', 'lib/server/boot.ts: ./sync/service', ...routes]);
		const makes = files.filter((f) => !f.endsWith('.test.ts') && /\b(createGroup|joinGroup|joinServer)\(/.test(readFileSync(f, 'utf8'))).map((f) => relative(SRC, f).replaceAll('\\', '/'));
		expect(makes.sort()).toEqual(['lib/server/sync/groups.ts', 'lib/server/sync/hub.ts', 'lib/server/sync/member.ts']);
	});
	it('makes no server one that others sync through and is offered on no computer, whatever the environment says', () => {
		const setters = files.filter((f) => !f.endsWith('.test.ts') && /syncServer: true|syncVia: \['/.test(readFileSync(f, 'utf8')));
		expect([setters, Object.values(PRESETS).map((p) => [p.syncServer, p.syncVia])]).toEqual([[], [[false, []], [false, []]]]);
	});
	it('knows neither Node, the database library nor the app', () => {
		const engine = files.filter((f) => inside(f) && !f.includes('server') && !f.endsWith('.test.ts'));
		expect(engine.length).toBeGreaterThan(5);
		expect(engine.flatMap((f) => imports(f).filter((i) => !/^\.\/[a-z0-9-]+$/.test(i)).map((i) => `${f}: ${i}`))).toEqual([]);
	});
});
