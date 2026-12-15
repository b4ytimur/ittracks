<script lang="ts">
	// The end of a list in Settings (G.5, TS.10): a dashed slot shaped like the field rows it ends, + and what it adds.
	// Pressed, it does what that list's add does: adds a row or opens a form in its place (onclick), or, with onadd, opens
	// into a name box inside the dashes, as a list's ghost slot does: Enter adds and leaves the box open for the next one,
	// Esc closes it back to the slot, and leaving it adds what was typed; a name that wasn't added (onadd answers false)
	// comes back into the box while it is still open. A list that opens a form hides the slot while the form is shown, and
	// gives the focus back to it by its id.
	import { tick } from 'svelte';

	let {
		label,
		id,
		onclick,
		onadd,
		placeholder,
		maxlength
	}: {
		/** What pressing it does, as words on the slot: Add a part. */
		label: string;
		id?: string;
		onclick?: () => void;
		/** Named in place: called with the name typed; false when it wasn't added. */
		onadd?: (name: string) => unknown;
		placeholder?: string;
		maxlength?: number;
	} = $props();

	let naming = $state<string | null>(null);
	let slot = $state<HTMLButtonElement>();
	async function addNamed(again: boolean) {
		const name = naming?.trim();
		naming = again && name ? '' : null;
		if (name && (await onadd?.(name)) === false && naming === '') naming = name;
	}
</script>

{#if naming === null}
	<button type="button" class="ghost-slot se-add" class:names={!!onadd} {id} bind:this={slot} onclick={() => (onadd ? (naming = '') : onclick?.())}><span aria-hidden="true">+</span><span>{label}</span></button>
{:else}
	<div class="ghost-slot se-add">
		<span aria-hidden="true">+</span>
		<!-- svelte-ignore a11y_autofocus -->
		<input
			class="inline-text name"
			aria-label={label}
			{placeholder}
			{maxlength}
			autofocus
			bind:value={naming}
			onkeydown={(e) => {
				if (e.key === 'Enter') {
					e.preventDefault();
					void addNamed(true);
				} else if (e.key === 'Escape') {
					e.preventDefault();
					naming = null;
					void tick().then(() => slot?.focus()); // back on the slot, never on the page
				}
			}}
			onblur={() => void addNamed(false)}
		/>
	</div>
{/if}
