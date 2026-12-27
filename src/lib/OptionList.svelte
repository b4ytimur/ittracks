<script lang="ts">
	// A list of named options with stable ids (src/lib/options.ts): a Choice field's options or a
	// break habit's feelings. Renaming edits the name in place and keeps the id, so past logs
	// follow the rename. An option a log used is archived when removed, and says so. Enter in an option goes on to the
	// next one, adding it at the end, so a list is typed without the mouse.
	import { tick, type Snippet } from 'svelte';
	import EditableList from './ui/EditableList.svelte';

	type Item = { id: string; name: string };
	let {
		options = $bindable(),
		used = () => false,
		label,
		addLabel,
		usedTitle,
		placeholder = '',
		placeholderAt,
		after
	}: {
		options: Item[];
		/** Has a log used this option? Then removing it archives it. */
		used?: (id: string) => boolean;
		/** Names one input, for screen readers: "Option", "Feeling". */
		label: string;
		addLabel: string;
		/** Why removing a used option archives it. */
		usedTitle: string;
		placeholder?: string;
		/** A placeholder by place in the list, so each row suggests its own: the first, the second... */
		placeholderAt?: (i: number) => string;
		/** Anything more on an option's row, such as its number. */
		after?: Snippet<[Item]>;
	} = $props();

	let box = $state<HTMLDivElement>();
	/** The options' name boxes, in order: never a box `after` adds beside one, such as its number. */
	const inputs = () => [...(box?.querySelectorAll<HTMLInputElement>('.option > input.option-name') ?? [])];
	async function addOne() {
		options.push({ id: crypto.randomUUID(), name: '' });
		await tick();
		inputs().at(-1)?.focus();
	}
	/** Enter: on to the next option, or a new one after the last that has a name. */
	function next(e: KeyboardEvent, o: Item) {
		if (e.key !== 'Enter') return;
		e.preventDefault();
		const i = options.indexOf(o);
		if (i < options.length - 1) inputs()[i + 1]?.focus();
		else if (o.name.trim()) void addOne();
	}
</script>

<div class="options" bind:this={box}>
	<EditableList
		items={options}
		key={(o) => o.id}
		label={(o) => o.name || label}
		layout="bare"
		ariaLabel={label}
		onmove={(_, order) => (options = order.map((id) => options.find((o) => o.id === id)!))}
	>
		{#snippet row(o, ctx)}
			<div class="option">
				{#if ctx.grip}{@render ctx.grip()}{/if}
				<input class="option-name" bind:value={o.name} maxlength="40" required aria-label="{label} {options.indexOf(o) + 1}" placeholder={placeholderAt?.(options.indexOf(o)) ?? placeholder} onkeydown={(e) => next(e, o)} />
				{@render after?.(o)}
				<button type="button" class="quiet" aria-label="{used(o.id) ? 'Archive' : 'Remove'} {o.name || label}" onclick={() => (options = options.filter((x) => x.id !== o.id))}>{used(o.id) ? 'Archive' : 'Remove'}</button>
			</div>
		{/snippet}
	</EditableList>
	{#if options.some((o) => used(o.id))}<p class="meta muted">{usedTitle}</p>{/if}
	<button type="button" onclick={addOne}>{addLabel}</button>
</div>

<style>
	p {
		margin: 0;
	}
	.options {
		display: grid;
		gap: var(--space-inline);
	}
	.options > button {
		justify-self: start;
	}
	.option {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-inline);
		align-items: center;
	}
	.option > .option-name {
		flex: 1 1 8rem;
		min-width: 0;
	}
</style>
