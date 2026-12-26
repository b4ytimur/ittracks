<script lang="ts">
	import '../app.css';
	import favicon from '#lib/assets/favicon.svg';
	import { setReachability } from '#lib/reachability.ts';
	import { provideNotices } from '#lib/hints-client.svelte.ts';
	import { MediaQuery } from 'svelte/reactivity';
	import { page } from '$app/state';
	import { providePhone, screenSaid, WIDE, WIDE_COOKIE } from '#lib/wide.ts';
	import { barsOf, themeCss } from '#lib/themes/css.ts';
	import { live } from '#lib/themes/live.svelte.ts';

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

	// Tell the server whether the screen is wide or a phone's, now and whenever that changes, so it draws the next page as
	// it will stay (#lib/wide.ts). Before the time zone's reload, so that one has it too.
	const wide = new MediaQuery(WIDE);
	// svelte-ignore state_referenced_locally
	const phone = providePhone(data.phone);
	$effect(() => {
		document.cookie = `${WIDE_COOKIE}=${screenSaid(wide.current, phone.current)}; path=/; max-age=31536000; samesite=lax`;
	});

	// The account's theme, painted from the first frame: the server writes it into the head with the page. A theme or a
	// light or dark just picked, or the theme being edited while in use, paints at once, before the server has it.
	const look = $derived({ id: live.id ?? data.look.id, def: live.def ?? data.look.def, scheme: live.scheme ?? data.look.scheme });
	const themeStyle = $derived(themeCss(look));
	const bars = $derived(barsOf(look));

	// Tell the server the browser's time zone, so "today" matches the user's calendar. Signing in and setting up draw no
	// day: the page after them has the cookie, and a reload would empty what is being typed.
	$effect(() => {
		const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;
		if (!document.cookie.includes(`tz=${encodeURIComponent(tz)}`)) {
			document.cookie = `tz=${encodeURIComponent(tz)}; path=/; max-age=31536000; samesite=lax`;
			if (!page.route.id?.startsWith('/(app)')) return;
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
	{#each bars as b (b.media)}<meta name="theme-color" content={b.colour} media={b.media} />{/each}
	<!-- Colours only: #rrggbb from a checked theme, never words (themeCss). -->
	{@html themeStyle ? `<style id="theme">${themeStyle}</style>` : ''}
</svelte:head>

{@render children()}
