<script lang="ts">
	// Two pages that share a tab on a phone, side by side under the title of either: Habits and Library, Stats and History
	// (#lib/tabs.ts). Links in Chip's track, since each is a page of its own. On a wider screen each has its tab, so this
	// draws nothing.
	import { pairAt } from '#lib/tabs.ts';
	import { readPhone } from '#lib/wide.ts';

	let { at }: { /** The page it stands on: its address. */ at: string } = $props();

	const phone = readPhone();
	const pages = $derived(phone.current ? pairAt(at) : []);
</script>

{#if pages.length}
	<nav class="chips even page-pair" aria-label="Pages here">
		{#each pages as p (p.href)}<a class="toggle" href={p.href} aria-current={p.href === at ? 'page' : undefined}><span data-reserve={p.label}>{p.label}</span></a>{/each}
	</nav>
{/if}
