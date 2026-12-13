<script lang="ts">
	import { page } from '$app/state';
	import { onNavigate, refreshAll } from '$app/navigation';
	import { nextTurn } from '#lib/turn.svelte.ts';
	import Band from '#lib/ui/Band.svelte';
	import Ground from '#lib/ui/Ground.svelte';
	import { keepBand, showToast } from '#lib/toast.svelte.ts';
	import { discard, outbox, retry, startOutbox } from '#lib/outbox.svelte.ts';
	import { online as reachable, subscribe } from '#lib/reachability.ts';

	let { data, children } = $props();

	// Each page moved to shows the next examples and hint wordings (src/lib/turn.svelte.ts).
	onNavigate((n) => {
		if (n.from?.url.pathname !== n.to?.url.pathname) nextTurn();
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

	const account = $derived(data.account!.id);
	// The band's Undos that are steps survive a reload, for this account.
	$effect(() => keepBand(account));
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

	// The band stands out of the bar's flow, so one observer measures both, and the page's end stays clear of them
	// whatever the band holds (a wrapped line, the selection bar): echo-shelf.css takes --tabbar-height into the reserve.
	let bar = $state<HTMLElement>();
	$effect(() => {
		const tabs = bar;
		const shelf = tabs?.querySelector<HTMLElement>(':scope > .band');
		if (!tabs || !shelf) return;
		const root = document.documentElement.style;
		const measure = new ResizeObserver(() => root.setProperty('--tabbar-height', `${tabs.offsetHeight + shelf.offsetHeight}px`));
		measure.observe(tabs, { box: 'border-box' });
		measure.observe(shelf, { box: 'border-box' });
		return () => {
			measure.disconnect();
			root.removeProperty('--tabbar-height');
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

<div class="app">
	<Ground />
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
	<nav class="tabbar" aria-label="Main" bind:this={bar}>
		<Band {status} />
		{#if !page.data.linkOnly}
			{#each tabs as tab (tab.href)}
				<a class="tab" href={tab.href} data-reserve={tab.label} aria-current={active(tab.href) ? 'page' : undefined}>{tab.label}</a>
			{/each}
		{/if}
	</nav>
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
