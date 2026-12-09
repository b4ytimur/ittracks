// The Claude extension download (the route was once left out of the repository by a too wide .gitignore line).
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { afterEach, describe, expect, it } from 'vitest';
import { getConfig, setConfigForTests } from '#lib/server/config.ts';
import { GET } from './+server';

afterEach(() => setConfigForTests(null));

const get = (locals: object, origin = 'http://localhost:3000') => GET({ locals, url: new URL(`${origin}/settings/ittracks.mcpb`) } as unknown as Parameters<typeof GET>[0]);
/** manifest.json: the zip's first entry, stored as it is. */
const manifest = async (r: Response) => {
	const z = new Uint8Array(await r.arrayBuffer());
	const v = new DataView(z.buffer);
	const at = 30 + v.getUint16(26, true) + v.getUint16(28, true);
	return JSON.parse(new TextDecoder().decode(z.slice(at, at + v.getUint32(18, true))));
};

describe('Download the Claude extension', () => {
	it('is a file named ittracks.mcpb that offers this server as its address', async () => {
		const r = await get({ account: { id: 'a' } }, 'https://habits.example.org');
		expect(r.status).toBe(200);
		expect(r.headers.get('content-disposition')).toBe('attachment; filename="ittracks.mcpb"');
		expect((await manifest(r)).user_config.url.default).toBe('https://habits.example.org');
	});

	it('from the desktop app names no address: the script finds the app itself', async () => {
		setConfigForTests({ ...getConfig(), mcpDiscovery: { file: '/tmp/desktop.json', proof: 'p'.repeat(43) } });
		expect((await manifest(await get({ account: { id: 'a' } }))).user_config.url).toBeUndefined();
	});

	it('is for the person signed in, never a quick-log link', () => {
		expect(() => get({})).toThrow();
		expect(() => get({ account: { id: 'a' }, actor: { source: 'link' } })).toThrow();
	});

	it('is in the repository, not left out by .gitignore', () => {
		expect(readFileSync('.gitignore', 'utf8')).toContain('!src/routes/**/*.mcpb/');
		let ignored = true;
		try {
			execFileSync('git', ['check-ignore', '-q', 'src/routes/(app)/settings/ittracks.mcpb/+server.ts']);
		} catch {
			ignored = false;
		}
		expect(ignored).toBe(false);
	});
});
