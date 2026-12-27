<script lang="ts">
	// Said once after an update that corrected old logs (server/old-levels.ts): how many, which ones, and the way back.
	import type { SubmitFunction } from '$app/forms';
	import { enhance } from '#lib/enhance.ts';
	import { dayTitle } from '#lib/history/day.ts';
	import { showToast } from '#lib/toast.svelte.ts';
	import type { OldLevels } from '#lib/server/old-levels.ts';

	let { habits, today }: { habits: OldLevels[]; today: string } = $props();
	const uid = $props.id();
	const n = $derived(habits.reduce((a, h) => a + h.logs.length, 0));
	const one = $derived(n === 1);
	let open = $state(false);

	const said: SubmitFunction = ({ formData }) => {
		const text = formData.get('back') ? `${n} old ${one ? 'log says' : 'logs say'} Target again.` : '';
		return async ({ result, update }) => {
			await update();
			if (text && result.type === 'success') showToast(text);
		};
	};
</script>

<div class="notice" role="note">
	<div class="notice-text">
		<p>{n} old {one ? 'log' : 'logs'} said Target but reached only the Minimum. {one ? 'It now says' : 'They now say'} Minimum, so Stats by level {one ? 'counts it' : 'count them'} right. Nothing else in {one ? 'it' : 'them'} changed, and a copy from before is in Settings › Backups.</p>
		{#if open}
			<ul class="old-levels" id={uid}>
				{#each habits as h (h.habitId)}
					<li><strong>{h.name}</strong>: {#each h.logs as l, i (l.id)}{i ? ', ' : ''}<a href="/log/{l.id}">{dayTitle(l.date, today)}</a>{/each}</li>
				{/each}
			</ul>
		{/if}
	</div>
	<span class="notice-acts">
		<button type="button" class="quiet" aria-expanded={open} aria-controls={open ? uid : undefined} onclick={() => (open = !open)}>{open ? 'Hide them' : 'Which ones'}</button>
		<form method="POST" action="?/oldLevels" use:enhance={said}><button class="quiet" name="back" value="1">Put {one ? 'it' : 'them'} back</button></form>
		<form method="POST" action="?/oldLevels" use:enhance={said}><button class="quiet">OK</button></form>
	</span>
</div>

<style>
	p {
		margin: 0;
	}
	.old-levels {
		margin: var(--space-inline) 0 0;
		padding: 0;
		list-style: none;
		max-block-size: 16rem;
		overflow-y: auto;
	}
</style>
