<script lang="ts">
	import { page } from '$app/state';
	import { onNavigate, refreshAll } from '$app/navigation';
	import { nextTurn, turnNow } from '#lib/turn.svelte.ts';
	import { quietNow } from '#lib/hints-client.svelte.ts';
	import { LEFT_COOKIE, leftValue } from '#lib/turn-cookie.ts';
	import Band, { sendFloor } from '#lib/ui/Band.svelte';
	import Ground from '#lib/ui/Ground.svelte';
	import { keepBand, showToast } from '#lib/toast.svelte.ts';
	import { discard, outbox, retry, startOutbox } from '#lib/outbox.svelte.ts';
	import { bandFollows, sayHidden, setPrivacy, watchIdle } from '#lib/private/client.svelte.ts';
	import { online as reachable, subscribe } from '#lib/reachability.ts';
	import FocusPin from '#lib/focus/FocusPin.svelte';
	import FocusScreen from '#lib/focus/FocusScreen.svelte';
	import FocusAsk from '#lib/focus/FocusAsk.svelte';
	import { closeFocus, focus, keepFocus, offerFocus, setTimer } from '#lib/focus/focus.svelte.ts';
	import { followTrail } from '#lib/trail.svelte.ts';
	import { untrack } from 'svelte';

	let { data, children } = $props();

	// The trail: each page reached is a step the title line's ‹ and › move along (#lib/trail).
	followTrail();

	// Each page moved to shows the next examples and hint wordings (src/lib/turn.svelte.ts).
	onNavigate((n) => {
		if (n.from?.url.pathname !== n.to?.url.pathname) nextTurn();
		// The focus timer's full screen is a view over the page: going to another one (Back) closes it; the timer runs on.
		if (focus.open) closeFocus();
	});
	// As the page is left, say where it was, its turn and whether its hints were quiet: a reload of it is the same visit,
	// with the same words and no hint that wasn't there (#lib/turn-cookie.ts). Before a reload's request goes out.
	$effect(() => {
		const left = () => {
			document.cookie = `${LEFT_COOKIE}=${leftValue({ at: location.pathname + location.search, turn: turnNow(), quiet: quietNow() })}; path=/; max-age=60; samesite=lax`;
		};
		addEventListener('beforeunload', left);
		return () => removeEventListener('beforeunload', left);
	});

	const tabs = [
		{ href: '/', label: 'Today' },
		{ href: '/habits', label: 'Habits' },
		{ href: '/library', label: 'Library' },
		{ href: '/history', label: 'History' },
		{ href: '/stats', label: 'Stats' },
		{ href: '/settings', label: 'Settings' }
	];
	const active = (href: string) =>
		href === '/'
			? page.url.pathname === '/'
			: page.url.pathname.startsWith(href) || (href === '/history' && page.url.pathname.startsWith('/journal'));

	const waiting = $derived(outbox.items.filter((q) => !q.refused));
	const refused = $derived(outbox.items.filter((q) => q.refused));
	async function tryAgain(id: string) {
		const n = await retry(id);
		if (n) {
			showToast(`Synced ${n} saved ${n === 1 ? 'change' : 'changes'}.`);
			await refreshAll();
		}
	}

	// Private habits shown: the band keeps nothing said meanwhile, and ten minutes with nothing done hide them again.
	setPrivacy(() => data.privacy);
	setTimer(() => (page.data.linkOnly ? null : { initial: data.focus, shown: data.privacy.shown }));
	const shown = $derived(data.privacy.shown);
	$effect(() => {
		bandFollows(shown);
		if (shown) return watchIdle();
	});
	$effect(sayHidden);

	const account = $derived(data.account!.id);
	// The band's Undos that are steps survive a reload, for this account.
	$effect(() => keepBand(account));
	// The focus timer: one clock for this account, in step across its tabs and devices, logging each round as it ends on
	// any page. It starts from the one the layout read on the server, and takes it again when the layout loads again.
	$effect(() => (data.linkOnly ? undefined : keepFocus(account, untrack(() => data.focus?.held ?? null))));
	$effect(() => {
		const held = data.focus?.held ?? null;
		untrack(() => offerFocus(held));
	});
	let online = $state(true);
	$effect(() => {
		online = reachable();
		const unsubscribe = subscribe((up) => (online = up));
		const stop = startOutbox(account, (n) => {
			showToast(`Synced ${n} saved ${n === 1 ? 'change' : 'changes'}.`);
			refreshAll();
		});
		return () => {
			unsubscribe();
			stop();
		};
	});

	// The dock is one column, band pill over tab pill, so one observer measures it, and the page's end stays clear of it
	// whatever the band holds (a wrapped line, the selection bar): echo-shelf.css takes --tabbar-height into the reserve.
	// The tab pill alone is --tabs-height: a hidden band's tab stands on it, and the reserve then counts only those two.
	// Each time it resizes (the band mounts, grows or goes), open menus re-place on the new floor (echo:floor).
	let dock = $state<HTMLElement>();
	$effect(() => {
		const box = dock;
		if (!box) return;
		const root = document.documentElement.style;
		const measure = new ResizeObserver(() => {
			root.setProperty('--tabbar-height', `${box.offsetHeight}px`);
			root.setProperty('--tabs-height', `${box.querySelector<HTMLElement>(':scope > .tabbar')?.offsetHeight ?? 0}px`);
			sendFloor();
		});
		measure.observe(box, { box: 'border-box' });
		return () => {
			measure.disconnect();
			root.removeProperty('--tabbar-height');
			root.removeProperty('--tabs-height');
		};
	});

	const status = $derived(
		[
			online ? '' : 'Offline. Changes are saved on this device.',
			waiting.length ? `${waiting.length} waiting to sync${outbox.syncing ? '…' : '.'}` : ''
		]
			.filter(Boolean)
			.join(' ')
	);
</script>

<!-- A page with a hidden private habit draws its scramble in pixel type (app.css): fetched with the page, not after it. -->
<svelte:head>{#if data.privacy.hidden}<link rel="preload" href="/fonts/ittracks-pixels.woff2" as="font" type="font/woff2" crossorigin="anonymous" />{/if}</svelte:head>

<div class="app">
	<Ground stillAtLoad={data.still} clock={data.dust} />
	{#each refused as q (q.id)}
		<div class="refused" role="alert">
			Not saved: {q.label}. {q.refused}
			<button class="small" onclick={() => tryAgain(q.id)}>{q.stale ? 'Keep mine' : 'Try again'}</button>
			<button class="small" onclick={() => showToast(`Discarded a change to ${q.label}.`, discard(q.id))}>{q.stale ? 'Use the other one' : 'Discard'}</button>
		</div>
	{/each}
	<main class="main">
		{@render children()}
	</main>
	<!-- The dock: the band, then the tabs. The band is no part of the navigation; it comes first, so focus reaches it before the tabs. -->
	<div class="dock" bind:this={dock}>
		<Band {status} face={data.band} />
		{#if !page.data.linkOnly}
			<nav class="tabbar" aria-label="Main">
				{#each tabs as tab (tab.href)}
					<a class="tab" href={tab.href} data-reserve={tab.label} aria-current={active(tab.href) ? 'page' : undefined}>{tab.label}</a>
				{/each}
			</nav>
		{/if}
	</div>
	<!-- The focus timer lives in each page's title line; while it runs and the line has scrolled away, its pin stays. -->
	{#if !page.data.linkOnly}<FocusPin initial={data.focus} shown={data.privacy.shown} /><FocusScreen shown={data.privacy.shown} privateIds={data.privacy.ids} /><FocusAsk shown={data.privacy.shown} privateIds={data.privacy.ids} />{/if}
</div>

<style>
	.refused {
		padding: var(--space-tight) var(--space-group);
		border-bottom: 1px solid var(--line);
		background: var(--surface-raised);
		color: var(--danger);
		text-align: center;
		font-size: var(--font-size-meta);
	}
</style>
