<script lang="ts">
	// The test of the held +, in the settings of "Say anything": on or off on this device, what to try, and what came of it.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import { holdTest, readHoldTest, setHoldTest } from './test.svelte.ts';
	import { seconds, sum, tryWords, type Waits } from './tries.ts';

	$effect(readHoldTest);
	const all = $derived(sum(holdTest.tries));
	const span = (w: Waits) => (w.n > 1 && w.low !== w.high ? `About ${seconds(w.mid)}, from ${seconds(w.low)} to ${seconds(w.high)}` : seconds(w.mid));
	const times = (n: number) => (n === 1 ? 'Once' : `${n} times`);
	const asks = $derived(
		(
			[
				[all.asked.first, 'on the first try after the app was opened'],
				[all.asked.moved, 'after going to another page'],
				[all.asked.else, 'on the same page as the try before']
			] as const
		).filter(([n]) => n)
	);
	const clock = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' });
	const SHOWN = 12;
</script>

<SheetPart name="Hold the + to talk, a test" note="It measures how fast this phone hears you and how often it asks. It understands no words yet: nothing you say is recorded, saved or sent." wide="group" blocks>
	<div class="act-row">
		<span class="status-text" role="status">{holdTest.on ? 'On for this phone.' : 'Off for this phone.'}</span>
		<button type="button" onclick={() => setHoldTest({ on: !holdTest.on })}>{holdTest.on ? 'Turn off' : 'Turn on'}</button>
	</div>
	{#if holdTest.on}<p class="meta">Hold the + on any page and talk once it is blue. A tap still opens the panel.</p>{/if}
</SheetPart>
{#if holdTest.on}
	<SheetPart name="Between two tries" wide="group">
		<SheetPick
			label="Between two tries"
			options={[
				{ value: false, label: 'The microphone closes', note: 'Each try waits for it to open again.' },
				{ value: true, label: 'The microphone stays open', note: 'No wait, but the phone shows that it is on until you leave the app.' }
			]}
			bind:value={() => holdTest.stays, () => {}}
			onpick={(stays) => setHoldTest({ stays })}
		/>
	</SheetPart>
{/if}
{#if all.n}
	<SheetPart name="What came of it" wide="group" blocks>
		<dl>
			<dt class="meta">Until it hears you</dt>
			<dd>{all.wait ? span(all.wait) : 'Nothing measured yet'}</dd>
			{#if all.echo && all.plain}
				<dt class="meta">With echo removal, and without</dt>
				<dd>{seconds(all.echo.mid)} and {seconds(all.plain.mid)}</dd>
			{/if}
			<dt class="meta">The phone asked for the microphone</dt>
			{#each asks as [n, when] (when)}<dd>{times(n)} {when}</dd>{:else}<dd>Never</dd>{/each}
		</dl>
		<ol class="meta">
			{#each holdTest.tries.slice(0, SHOWN) as t, i (`${t.at}-${i}`)}<li><span class="num">{clock(t.at)}</span> {tryWords(t)}</li>{/each}
		</ol>
		{#if all.n > SHOWN}<p class="meta">And {all.n - SHOWN} before that.</p>{/if}
		<div><button type="button" onclick={() => setHoldTest({ tries: [] })}>Clear the list</button></div>
	</SheetPart>
{/if}

<style>
	p,
	dl,
	dd,
	ol {
		margin: 0;
		padding: 0;
	}
	dt:not(:first-child) {
		margin-block-start: var(--space-inline);
	}
	ol {
		list-style: none;
	}
	li {
		padding-block: var(--space-tight);
		border-block-start: 1px solid var(--line);
	}
	.num {
		font-variant-numeric: tabular-nums;
		color: var(--ink);
	}
</style>
