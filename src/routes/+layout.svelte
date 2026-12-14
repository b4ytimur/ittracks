<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { setReachability } from '#lib/reachability.ts';
	import { provideNotices } from '#lib/hints-client.svelte.ts';
	import { MediaQuery } from 'svelte/reactivity';
	import { WIDE, WIDE_COOKIE } from '#lib/wide.ts';

	let { data, children } = $props();

	// Set before any child page runs, so the first save already knows where the server is.
	// svelte-ignore state_referenced_locally
	setReachability(data.client.reachability);
	// Each page's hints and tours take turns: one notice at a time, the same on the server and in the browser.
	provideNotices();

	// The service worker keeps pages working offline. A server on this computer needs none, and one
	// left over from an earlier run is removed, so it never serves stale pages.
	$effect(() => {
		if (!('serviceWorker' in navigator)) return;
		if (data.client.offlineCache) navigator.serviceWorker.register('/service-worker.js', { type: 'module' });
		else navigator.serviceWorker.getRegistrations().then((regs) => regs.forEach((r) => r.unregister()));
	});

	// Tell the server whether the screen is wide, now and whenever that changes, so it draws the next page with its side
	// column from the start (#lib/wide.ts). Before the time zone's reload, so that one has it too.
	const wide = new MediaQuery(WIDE);
	$effect(() => {
		document.cookie = `${WIDE_COOKIE}=${wide.current ? 1 : 0}; path=/; max-age=31536000; samesite=lax`;
	});

	// Tell the server the browser's time zone, so "today" matches the user's calendar.
	$effect(() => {
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (!document.cookie.includes(`tz=${encodeURIComponent(tz)}`)) {
			document.cookie = `tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
			// Reload once so the page is computed for the right day; never loop if cookies are blocked.
			try {
				if (document.cookie.includes('tz=') && !sessionStorage.getItem('tz-set')) {
					sessionStorage.setItem('tz-set', '1');
					location.reload();
				}
			} catch {
				// Storage blocked: skip the reload; the next visit picks up the cookie.
			}
		}
	});
</script>

<svelte:head>
	<link rel="icon" href={favicon} />
</svelte:head>

{@render children()}
