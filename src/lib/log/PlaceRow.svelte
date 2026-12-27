<script lang="ts">
	// One place of a log on a phone that is one thing to answer (a step, minutes, a page): a row with its name, a line with
	// what it plans or holds, and a circle that logs it (LogCircle). A tap anywhere else on the row opens its sheet. A place
	// with sets is a table of them instead (SetTable).
	import type { ComponentProps, Snippet } from 'svelte';
	import LogCircle from '#lib/ui/LogCircle.svelte';

	let {
		id,
		name,
		line = '',
		depth = 0,
		circle,
		onopen,
		children
	}: {
		/** The place's key, on the row for whatever looks for it (a gap Finish found, focus after a swap). */
		id: string;
		name: string;
		line?: string;
		/** How far in it stands: a Task inside another. */
		depth?: number;
		/** What a tap on its circle does; none on a row that only holds others. */
		circle?: Omit<ComponentProps<typeof LogCircle>, 'name'>;
		onopen: () => void;
		/** Its sheet. */
		children: Snippet;
	} = $props();
</script>

<li data-place={id} class:done={!!circle?.done} style:--depth={depth + 1}>
	<div class="card">
		<div class="slot"></div>
		<div class="content">
			<button type="button" class="name" aria-haspopup="dialog" onclick={onopen}>{name}</button>
			{#if line}<p class="meta-line"><bdi dir="ltr">{line}</bdi></p>{/if}
		</div>
		{#if circle}<div class="verb"><LogCircle {name} {...circle} /></div>{/if}
	</div>
	{@render children()}
</li>
