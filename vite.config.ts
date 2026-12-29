import adapter from '@sveltejs/adapter-node';
import { sveltekit } from '@sveltejs/kit/vite';
import { vitePreprocess } from '@sveltejs/vite-plugin-svelte';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		sveltekit({
			preprocess: vitePreprocess(),
			// server-build/: electron-builder keeps build/ for its own resources.
			// Its files compressed as they are built; pages are as they are made (#lib/server/compress.ts).
			adapter: adapter({ out: 'server-build', precompress: true }),
			// Registered by the root layout only when the server's config keeps pages offline.
			serviceWorker: { register: false },
			// Which page may save is checked for every request by the guard (src/lib/server/guard.ts), which knows each address
			// this server is opened at. Kit's own check knows one, set when the server starts.
			csrf: { trustedOrigins: ['*'] },
			// A new version is picked up when the server restarts, not polled for.
			version: { pollInterval: 0 },
			// A backstop behind the Markdown renderer: no third-party script, style, font or image loads.
			csp: {
				mode: 'auto',
				directives: {
					'default-src': ['none'],
					'script-src': ['self'],
					'style-src': ['self', 'unsafe-inline'],
					'img-src': ['self', 'data:', 'blob:'],
					'font-src': ['self'],
					'connect-src': ['self'],
					'manifest-src': ['self'],
					'worker-src': ['self'],
					'form-action': ['self'],
					'frame-ancestors': ['none'],
					'base-uri': ['none'],
					'object-src': ['none']
				}
			}
		})
	],
	test: {
		include: ['src/**/*.test.ts', 'desktop/**/*.test.js', 'site/**/*.test.ts'],
		// npm run test:sync: the server's tests again, with a second database that follows by sync.
		setupFiles: process.env.SYNC_REPLAY ? ['src/lib/server/sync/replay.ts'] : []
	}
});
