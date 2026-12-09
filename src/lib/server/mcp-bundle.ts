// The Claude Desktop extension: the AI assistant script in an MCP Bundle (.mcpb), a zip with a
// manifest that Claude Desktop installs when the file is opened. Claude Desktop brings its own
// Node.js and asks for the key in its install dialog, keeping it in the system's keychain, so
// nothing has to be installed, typed in a terminal or edited by hand.
//
// The bundle never holds a key. It holds where to reach ittracks: this server's address as a
// default the user can change in Claude, or, from the desktop app, nothing at all, because the
// script finds the app on this computer itself (its port can change).
import script from '../../../static/ittracks-mcp.mjs?raw';
import icon from '../../../static/icon-512.png?inline';
import { join } from 'node:path';
import { zip } from '#lib/zip.js';

const SCRIPT = 'server/ittracks-mcp.mjs';
const SITE = 'https://github.com/b4ytimur/ittracks';

/**
 * Where the download command (and `make mcp`) puts the script, when this server can know it: the
 * browser opened a loopback address, so it runs on this computer, and the server isn't in a
 * container, whose home folder isn't the user's. Null: the page shows a path to replace.
 * ponytail: a server run as another user on the same computer would name that user's folder.
 */
export const scriptPath = (hostname: string, container: boolean, home: string) =>
	!container && ['localhost', '127.0.0.1', '[::1]'].includes(hostname) ? join(home, '.ittracks', 'ittracks-mcp.mjs') : null;

/** The script's own version, so a new script is a new extension version Claude Desktop updates to. */
export const scriptVersion = (text: string) => text.match(/^const VERSION = '([^']+)'/m)?.[1] ?? '0.0.0';

export interface BundleWhere {
	/** This server's address, offered as the default. Null: the desktop app, found on this computer. */
	origin: string | null;
}

/** manifest.json, as MCP Bundles 0.3 describe it (the newest version that has nothing this needs left out). */
export function bundleManifest(where: BundleWhere, version = scriptVersion(script)) {
	const env: Record<string, string> = { ITTRACKS_KEY: '${user_config.key}' };
	const config: Record<string, { type: 'string'; title: string; description: string; required: boolean; sensitive?: boolean; default?: string }> = {
		key: {
			type: 'string',
			title: 'Key',
			description: 'A key from ittracks: Settings → Other apps → AI assistants makes one and shows it once.',
			sensitive: true,
			required: true
		}
	};
	if (where.origin) {
		env.ITTRACKS_URL = '${user_config.url}';
		config.url = {
			type: 'string',
			title: 'ittracks address',
			description: 'Where your ittracks runs, as you open it in a browser.',
			default: where.origin,
			// Not required: a required setting counts as missing until the user saves one, even with a default.
			required: false
		};
	}
	return {
		manifest_version: '0.3',
		name: 'ittracks',
		display_name: 'ittracks',
		version,
		description: 'Your habits and logs: ask about them, analyse them, log, and set up habits with Claude.',
		long_description:
			'Claude reads your habits and logs in ittracks, works out statistics on your own server (trends, before and after, weekday patterns, correlations) and points to the logs an answer rests on. It logs and sets up habits only when you ask, and shows a preview before anything changes. It can do only what its key allows.',
		author: { name: 'ittracks', url: SITE },
		homepage: SITE,
		documentation: `${SITE}/blob/main/docs/integrations.md#ai-assistants-mcp`,
		support: `${SITE}/issues`,
		repository: { type: 'git', url: `${SITE}.git` },
		license: 'AGPL-3.0-only',
		icon: 'icon.png',
		keywords: ['habits', 'habit tracker', 'statistics', 'journal', 'workouts'],
		server: {
			type: 'node',
			entry_point: SCRIPT,
			mcp_config: { command: 'node', args: [`\${__dirname}/${SCRIPT}`], env }
		},
		// The tools and prompts come from the server, and depend on what the key may do.
		tools_generated: true,
		prompts_generated: true,
		user_config: config,
		compatibility: { platforms: ['darwin', 'win32', 'linux'], runtimes: { node: '>=18.0.0' } }
	};
}

/** The .mcpb file itself. */
export function bundle(where: BundleWhere): Uint8Array {
	return zip([
		{ name: 'manifest.json', text: JSON.stringify(bundleManifest(where), null, 2) + '\n' },
		{ name: SCRIPT, text: script },
		{ name: 'icon.png', data: Uint8Array.from(Buffer.from(icon.slice(icon.indexOf(',') + 1), 'base64')) }
	]);
}
