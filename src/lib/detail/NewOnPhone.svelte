<script lang="ts">
	// New habit on a phone: the box to say it in a line, and while nothing is written, the other ways to start, a row each.
	// A way with more to pick (which habit to copy, a group or a routine) opens a sheet. Inside a group or a routine there is
	// no box and no Gallery: what those start stands on its own.
	import Box from '#lib/say/Box.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import Ways, { type Way } from '#lib/ui/Ways.svelte';

	let {
		areas,
		copies,
		inside = null,
		carried = ''
	}: {
		areas: { id: string; name: string }[];
		/** The habits that can be copied to here. */
		copies: { id: string; name: string }[];
		/** What the new habit goes inside. */
		inside?: { id: string; name: string; routine: boolean } | null;
		/** What the address already says of it ("&area=…&parent=…"), for each way that goes on with it. */
		carried?: string;
	} = $props();

	let text = $state('');
	let copying = $state<Sheet>();
	let holding = $state<Sheet>();
	const routine = $derived<Way>({ label: 'A routine', value: 'Has days of its own; Done marks the habits inside', href: `?make=routine${carried}` });
	const ways = $derived<Way[]>([
		...(inside ? [] : [{ label: 'A ready-made habit', value: 'With its Tasks and days set', href: '/gallery' }]),
		...(copies.length ? [{ label: 'A copy of one of mine', value: 'Its plan, without its log', onselect: () => copying?.show() }] : []),
		// A group can't go in a routine, which leaves one of the two.
		inside?.routine ? routine : { label: 'A group or routine', value: 'A habit that holds other habits', onselect: () => holding?.show() },
		{ label: 'Step by step', value: 'What, which days, when and where, and a check', href: `?mode=guided${carried}` },
		{ label: 'Every option at once', value: 'The full page, empty', href: `?mode=full${carried}` }
	]);
</script>

{#if !inside}<Box question="What do you want to track?" bind:text {areas} />{/if}
{#if !text.trim()}<nav class="card ways ways-told" aria-label="Other ways to start"><Ways items={ways} /></nav>{/if}

<Sheet title="Copy one of my habits" bind:this={copying}>
	<div class="ways"><Ways items={copies.map((x) => ({ label: x.name, href: `?from=${x.id}${inside ? `&parent=${inside.id}` : ''}` }))} onpick={() => copying?.close()} /></div>
</Sheet>
{#if !inside?.routine}
	<Sheet title="A group or routine" bind:this={holding}>
		<div class="ways ways-told"><Ways items={[{ label: 'A group', value: 'Done when enough of the habits inside are', href: `?make=group${carried}` }, routine]} onpick={() => holding?.close()} /></div>
	</Sheet>
{/if}
