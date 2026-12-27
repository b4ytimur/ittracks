<script lang="ts">
	import { dayFormat } from '#lib/day-format.ts';
	import { tick, untrack } from 'svelte';
	import { goto } from '$app/navigation';
	import { weekdayNames } from '#lib/describe.ts';
	import { sinceStart } from '#lib/detail/chain-days.ts';
	import RecordTabs from '#lib/detail/RecordTabs.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { readPhone } from '#lib/wide.ts';

	let { data } = $props();
	/** On a phone it is a week a line, as on the habit's own page, so a day is wide enough for a thumb. */
	const phone = readPhone();

	/** The weeks drawn: a phone leaves out the ones before the habit began. */
	const days = $derived(phone.current ? sinceStart(data.days, data.startDate) : data.days);
	const weeks = $derived(days.length / 7);
	const lastWeeks = $derived(weeks === 1 ? 'this week' : `last ${weeks} weeks`);
	const columns = (n: number) => Array.from({ length: n }, (_, w) => w);
	const nice = dayFormat({ weekday: 'short', day: 'numeric', month: 'short' });
	const monthName = dayFormat({ month: 'short' });
	// The first date of each week column, to label where a month starts.
	const weekDates = $derived(columns(weeks).map((w) => tiles[w * 7]?.date ?? ''));
	/** Past days link to the day page, today to Today. */
	const hrefOf = (d: string) =>
		d > data.today || d < data.startDate || !data.canBackfill ? null : d === data.today ? '/' : `/?day=${d}`;
	const monthLabel = (w: number) => {
		const d = weekDates[w];
		if (!d || (w > 0 && weekDates[w - 1].slice(0, 7) === d.slice(0, 7))) return '';
		return monthName(d);
	};

	/** One day of the grid: its date, its mark, what it says and where it leads. */
	const tiles = $derived(days.map((x) => ({ ...x, href: hrefOf(x.date) })));
	/** The day being read. One press reads it, the next opens it. */
	let read = $state(untrack(() => data.today));
	const at = $derived(Math.max(0, tiles.findIndex((x) => x.date === read)));
	let reading = $state(false);
	let grid = $state<HTMLElement>();
	function press(i: number) {
		if (reading && at === i && tiles[i].href) return void goto(tiles[i].href!);
		read = tiles[i].date;
		reading = true;
	}
	function keys(e: KeyboardEvent) {
		const [day, week] = phone.current ? [1, 7] : [7, 1];
		const by = { ArrowUp: -week, ArrowDown: week, ArrowLeft: -day, ArrowRight: day }[e.key];
		if (!by) return;
		e.preventDefault();
		const to = at + by;
		if (to < 0 || to >= tiles.length) return;
		read = tiles[to].date;
		reading = true;
		tick().then(() => grid?.querySelector<HTMLElement>(`[data-i="${to}"]`)?.focus());
	}
</script>

<svelte:head><title>{data.name} chain · ittracks</title></svelte:head>

<TitleLine
	title={phone.current ? 'Whole chain' : data.name}
	back={phone.current ? { href: `/habits/${data.id}`, label: data.name } : { href: '/habits', label: 'Habits' }}
	hint={[...(phone.current ? [data.name, lastWeeks] : [`Last ${weeks} weeks`]), ...(data.summary ? [data.summary] : [])].join(' · ')}
/>
<RecordTabs habit={data.id} at="chain" />

<!-- svelte-ignore a11y_no_noninteractive_element_interactions -->
<div class="grid" class:by-week={phone.current} style="--weeks: {weeks}" role="group" aria-label="{weeks === 1 ? 'This week' : `The last ${weeks} weeks`}, a {phone.current ? 'line' : 'column'} a week" bind:this={grid} onkeydown={keys}>
	<span aria-hidden="true"></span>
	{#each columns(weeks) as w (w)}<span class="month note muted" aria-hidden="true">{monthLabel(w)}</span>{/each}
	{#each weekdayNames as day, d (day)}
		<span class="weekday note muted" aria-hidden="true">{phone.current || d % 2 === 0 ? day : ''}</span>
		{#each columns(weeks) as w (w)}
			{@const i = w * 7 + d}
			{@const x = tiles[i]}
			<button type="button" class="cell" data-i={i} tabindex={i === at ? 0 : -1} aria-pressed={reading && i === at} aria-label="{nice(x.date)}: {x.says}" onclick={() => press(i)}>
				<i data-day={x.mark} aria-current={x.date === data.today ? 'date' : undefined}></i>
			</button>
		{/each}
	{/each}
</div>

<p class="hi-read" role="status">
	{#if reading}
		{nice(tiles[at].date)}: {tiles[at].says}.
		{#if tiles[at].href}<a href={tiles[at].href}>{data.group ? 'Log the habits inside it' : tiles[at].date === data.today ? 'Open Today' : 'Log or change it'}</a>{/if}
	{:else}
		<span class="muted">Press a day to read it, again to open it.</span>
	{/if}
</p>

<div class="legend">
	{#each [...(data.direction === 'break' ? [['clean', 'Clean'], ...(data.limit ? [['within', 'Within limit']] : []), ['slip', 'Slip']] : [['done', data.tracker ? 'Logged' : 'Done'], ['minimum', 'Minimum'], ['stretch', 'Stretch'], ['forgiven', 'Missed, forgiven'], ['missed', 'Missed'], ['skipped', 'Skipped'], ['unlogged', 'Not logged'], ['due', 'Due']])].filter(([k]) => tiles.some((x) => x.mark === k)) as [k, word] (k)}
		<span><i data-day={k}></i> {word}</span>
	{/each}
</div>

<style>
	.grid {
		display: grid;
		grid-template-columns: 2.2rem repeat(var(--weeks), minmax(0, 1fr));
		gap: 2px;
		align-items: center;
		max-width: 30rem;
	}
	/* A week a line: the same children, laid down column by column. */
	.by-week {
		grid-auto-flow: column;
		grid-template-columns: 2.2rem repeat(7, minmax(0, 1fr));
		grid-template-rows: auto repeat(var(--weeks), var(--target-touch));
	}
	.by-week > .weekday {
		min-inline-size: 0;
		overflow: hidden; /* at 200% text a day has room for its first letters */
		text-align: center;
	}
	.by-week > .cell {
		block-size: 100%;
	}
	.by-week > .cell > i[data-day] {
		width: 24px;
		height: 24px;
	}
	.month {
		white-space: nowrap;
		overflow: visible;
	}
	.cell {
		display: grid;
		place-items: center;
		min-height: var(--target-min);
		padding: 0;
		border: 0;
		background: none;
	}
	/* Cells are 2px apart, so Button's grown touch area would take a neighbour's taps: each cell is its own target. */
	.cell::before {
		content: none;
	}
	.cell > i {
		width: 16px;
		height: 16px;
	}
	.cell > i:not([data-day]) {
		width: 4px;
		height: 4px;
		border-radius: var(--radius-pill);
		background: var(--line);
	}
	.cell[aria-pressed='true'] {
		border-radius: var(--radius-mark);
		box-shadow: var(--chosen-shadow);
	}
	.legend {
		display: flex;
		flex-wrap: wrap;
		gap: var(--space-inline) var(--space-group);
		font-size: var(--font-size-meta);
	}
	/* These marks stand on the page, not on a card, so a good mark takes line-good for its edge (DayTile's hook). */
	.grid,
	.legend {
		--day-edge: var(--line-good);
	}
</style>
