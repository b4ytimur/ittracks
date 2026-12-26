// The server draws pages with the browser's own modules. One that opens something as it loads (a channel to other tabs, a
// clock, a socket) would open it in the server too, which then never ends when it is told to stop.
import { expect, it, vi } from 'vitest';

it('nothing the pages load opens anything on the server', async () => {
	const opened: string[] = [];
	const open = (what: string) =>
		class {
			constructor(name?: unknown) {
				opened.push(`${what} ${String(name ?? '')}`.trim());
			}
		};
	for (const what of ['BroadcastChannel', 'MessageChannel', 'EventSource', 'WebSocket', 'Worker']) vi.stubGlobal(what, open(what));
	const every = vi.spyOn(globalThis, 'setInterval');
	const modules = import.meta.glob(['/src/lib/**/*.svelte.ts', '/src/lib/*.ts', '!/src/lib/**/*.test.ts']);
	for (const [path, load] of Object.entries(modules)) {
		const [n, clocks] = [opened.length, every.mock.calls.length];
		await load();
		if (opened.length > n || every.mock.calls.length > clocks) opened.push(`by ${path}`);
	}
	expect(Object.keys(modules)).toContain('/src/lib/private/client.svelte.ts');
	expect(opened).toEqual([]);
	vi.unstubAllGlobals();
});
