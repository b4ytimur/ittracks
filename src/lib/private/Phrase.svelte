<script lang="ts">
	// The recovery phrase, shown once when a passcode is made or set anew: the server keeps only its hash.
	import Copy from '#lib/settings/Copy.svelte';

	let { phrase }: { phrase: string } = $props();
</script>

<div class="l-stack private-phrase" role="status">
	<p class="label">Your recovery phrase</p>
	<Copy text={phrase} label="the recovery phrase" />
	<p class="field-hint meta">Write it down and keep it somewhere safe: it sets a new passcode if you forget this one. It isn’t shown again.</p>
</div>
