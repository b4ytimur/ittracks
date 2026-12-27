<script lang="ts">
	// New habit on a phone: the box to say it in a line, and while nothing is written, the other ways to start, a row each.
	// A way with more to pick (which habit to copy, a group or a routine) opens a sheet. Inside a group or a routine there is
	// no box and no Gallery and no journal: what those start stands on its own.
	import Box from '#lib/say/Box.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import Ways, { type Way } from '#lib/ui/Ways.svelte';

	let {
		areas,
		copies,
		inside = null,
		carried = '',
		journal = false
	}: {
		areas: { id: string; name: string }[];
		/** The habits that can be copied to here. */
		copies: { id: string; name: string }[];
		/** What the new habit goes inside. */
		inside?: { id: string; name: string; routine: boolean } | null;
		/** What the address already says of it ("&area=…&parent=…"), for each way that goes on with it. */
		carried?: string;
		/** The journal is switched on: a daily one can start here. */
		journal?: boolean;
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
		{ label: 'By hand', value: inside ? 'Its name; its page opens for the rest' : 'Its name and its kind; its page opens for the rest', href: `?mode=full${carried}` },
		...(journal && !inside ? [{ label: 'A daily journal', value: 'A few lines each evening with a prompt, a mood to chart, and an optional day note on Today', href: '/journal?setup' }] : [])
	]);
</script>

{#if !inside}<Box question="What do you want to track?" bind:text {areas} />{/if}
{#if !text.trim()}<nav class="card ways ways-told" aria-label="Other ways to start"><Ways items={ways} /></nav>{/if}

<Sheet title="Copy one of my habits" bind:this={copying}>
	<WayGroups items={copies.map((x) => ({ label: x.name, href: `?from=${x.id}${inside ? `&parent=${inside.id}` : ''}` }))} onpick={() => copying?.close()} />
</Sheet>
{#if !inside?.routine}
	<Sheet title="A group or routine" bind:this={holding}>
		<WayGroups told items={[{ label: 'A group', value: 'Done when enough of the habits inside are', href: `?make=group${carried}` }, routine]} onpick={() => holding?.close()} />
	</Sheet>
{/if}
