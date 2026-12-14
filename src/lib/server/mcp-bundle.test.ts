import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { bundle, bundleManifest, scriptPath, scriptVersion } from './mcp-bundle';

const script = readFileSync('static/ittracks-mcp.mjs', 'utf8');

/** The entries of a stored (uncompressed) zip, by name. */
function unzip(z: Uint8Array): Map<string, Uint8Array> {
	const v = new DataView(z.buffer, z.byteOffset, z.byteLength);
	const end = z.length - 22;
	expect(v.getUint32(end, true)).toBe(0x06054b50);
	const out = new Map<string, Uint8Array>();
	let p = v.getUint32(end + 16, true);
	for (let i = 0; i < v.getUint16(end + 10, true); i++) {
		const nameLen = v.getUint16(p + 28, true);
		const size = v.getUint32(p + 24, true);
		const at = v.getUint32(p + 42, true);
		const name = new TextDecoder().decode(z.slice(p + 46, p + 46 + nameLen));
		out.set(name, z.slice(at + 30 + v.getUint16(at + 26, true), at + 30 + v.getUint16(at + 26, true) + size));
		p += 46 + nameLen;
	}
	return out;
}

/** What Claude Desktop runs once installed: the bundle's variables put in. */
function installed(m: ReturnType<typeof bundleManifest>, dir: string, answers: Record<string, string>) {
	const put = (s: string) => s.replace(/\$\{__dirname\}/g, dir).replace(/\$\{user_config\.(\w+)\}/g, (_, k) => answers[k] ?? m.user_config[k]?.default ?? `\${user_config.${k}}`);
	return { args: m.server.mcp_config.args.map(put), env: Object.fromEntries(Object.entries(m.server.mcp_config.env).map(([k, v]) => [k, put(v)])) };
}

describe('the Claude Desktop extension', () => {
	it('is the script in a bundle Claude Desktop installs, with its version', () => {
		const files = unzip(bundle({ origin: 'http://localhost:3000' }));
		expect([...files.keys()]).toEqual(['manifest.json', 'server/ittracks-mcp.mjs', 'icon.png']);
		expect(new TextDecoder().decode(files.get('server/ittracks-mcp.mjs'))).toBe(script);
		expect([...files.get('icon.png')!.slice(0, 8)]).toEqual([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
		const m = JSON.parse(new TextDecoder().decode(files.get('manifest.json')));
		expect(m).toMatchObject({ manifest_version: '0.3', name: 'ittracks', version: scriptVersion(script), icon: 'icon.png', server: { type: 'node', entry_point: 'server/ittracks-mcp.mjs' } });
		expect(m.version).toMatch(/^\d+\.\d+\.\d+$/);
		// What the MCP Bundle schema asks of every manifest.
		for (const k of ['name', 'version', 'description', 'author', 'server']) expect(m[k]).toBeTruthy();
		for (const c of Object.values(m.user_config) as Record<string, unknown>[]) for (const k of ['type', 'title', 'description']) expect(c[k]).toBeTruthy();
	});

	it('asks for the key in Claude, never holds one, and keeps it in the keychain', () => {
		const m = bundleManifest({ origin: 'https://habits.example.org' });
		expect(m.user_config.key).toMatchObject({ type: 'string', sensitive: true, required: true });
		expect(new TextDecoder().decode(bundle({ origin: 'https://habits.example.org' }))).not.toMatch(/itk_[A-Za-z0-9_-]{20,}/);
	});

	it('from a server: runs the script against that server, an address that can be changed in Claude', () => {
		const m = bundleManifest({ origin: 'https://habits.example.org' });
		expect(m.user_config.url).toMatchObject({ default: 'https://habits.example.org', required: false, type: 'string' });
		expect(installed(m, '/ext/ittracks', { key: 'itk_abc' })).toEqual({
			args: ['/ext/ittracks/server/ittracks-mcp.mjs'],
			env: { ITTRACKS_KEY: 'itk_abc', ITTRACKS_URL: 'https://habits.example.org' }
		});
	});

	it('from the desktop app: no address, so the script finds the app on this computer wherever its port is', () => {
		const m = bundleManifest({ origin: null });
		expect(Object.keys(m.user_config)).toEqual(['key']);
		expect(installed(m, '/ext/ittracks', { key: 'itk_abc' }).env).toEqual({ ITTRACKS_KEY: 'itk_abc' });
	});
});

describe('the by-hand config’s script path', () => {
	it('names the real file when the browser is on the server’s computer', () => {
		for (const host of ['localhost', '127.0.0.1', '[::1]']) expect(scriptPath(host, false, '/Users/me')).toBe('/Users/me/.ittracks/ittracks-mcp.mjs');
	});

	it('leaves it to the user from another computer or a container', () => {
		expect(scriptPath('habits.example.org', false, '/Users/me')).toBeNull();
		expect(scriptPath('192.168.1.20', false, '/Users/me')).toBeNull();
		expect(scriptPath('localhost', true, '/root')).toBeNull();
	});
});
