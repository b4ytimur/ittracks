// The landing page: one static page, built on its own (npm run site:build) and never part of the app.
import { fileURLToPath } from 'node:url';
import { svelte } from '@sveltejs/vite-plugin-svelte';
import { createServer, defineConfig, type InlineConfig, type Plugin, type ViteDevServer } from 'vite';

const root = fileURLToPath(new URL('.', import.meta.url));
/** The page reads the app's themes and tokens from ../src, and its address from ../package.json. */
const server = { fs: { allow: ['..'] } };

/** Nothing loads from anywhere but the page's own address, and nothing it holds is sent. */
const CSP = "default-src 'none'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; base-uri 'none'; form-action 'none'";

/** Page.svelte as HTML, written into index.html, so the page reads whole before (or without) its script. */
function written(): Plugin {
	const html = async (from: ViteDevServer): Promise<{ head: string; body: string }> => {
		const { render } = await from.ssrLoadModule('svelte/server');
		const { default: Page } = await from.ssrLoadModule('/Page.svelte');
		return render(Page);
	};
	return {
		name: 'ittracks-site-written',
		async transformIndexHtml(page, { server: dev }) {
			let out: { head: string; body: string };
			if (dev) out = await html(dev);
			else {
				const own: InlineConfig = { configFile: false, root, logLevel: 'warn', plugins: [svelte({ configFile: false })], appType: 'custom', server: { ...server, middlewareMode: true, hmr: false, ws: false } };
				const once = await createServer(own);
				out = await html(once).finally(() => once.close());
			}
			// A function, so a "$" in the page is never read as a pattern.
			const csp = dev ? '' : `<meta http-equiv="Content-Security-Policy" content="${CSP}" />`;
			return page.replace('<!--head-->', () => csp + out.head).replace('<!--page-->', () => out.body);
		}
	};
}

export default defineConfig({
	root,
	// Relative, so the build works at any address: a project's page, a domain of its own, a folder.
	base: './',
	publicDir: false,
	plugins: [svelte({ configFile: false }), written()],
	server,
	build: { outDir: 'dist', emptyOutDir: true }
});
