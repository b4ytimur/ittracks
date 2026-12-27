<script lang="ts">
	// Look ahead: the next two weeks, a card for each day with what is due on it. What every day has alike stands once at
	// the top, and what is due "three times a week" apart, as it has no days of its own. A day opens alone (?day=), with
	// everything due on it and the ways to the days beside it, as a past day on Today has. Nothing can be logged here.
	import AheadRows from '#lib/ahead/AheadRows.svelte';
	import { anyDaySays, beside, everyDay, ownRows } from '#lib/ahead/ahead.ts';
	import { dayFormat } from '#lib/day-format.ts';
	import { addDays, daysBetween } from '#lib/engine/dates.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();

	const weekday = dayFormat({ weekday: 'long' });
	const short = dayFormat({ weekday: 'short' });
	const date = dayFormat({ day: 'numeric', month: 'short' });
	const whole = dayFormat({ weekday: 'long', day: 'numeric', month: 'long' });
	const nameOf = (d: string) => (d === addDays(data.today, 1) ? 'Tomorrow' : weekday(d));

	const daily = $derived(everyDay(data.days));
	const near = $derived(data.day ? beside(data.day, data.today) : null);
	const title = $derived(data.day ? nameOf(data.day) : 'Look ahead');
	const hint = $derived(
		data.day ? [whole(data.day), ...(data.day === addDays(data.today, 1) ? [] : [`in ${daysBetween(data.today, data.day)} days`])].join(' · ') : `To ${whole(data.days[data.days.length - 1].date)}, if each is done on its day`
	);
	const due = (n: number) => (n ? `${n} due` : 'nothing due');
	const empty = $derived(!data.anyDay.length && data.days.every((d) => !d.rows.length && !d.todos.length));
</script>

<svelte:head><title>{data.day ? whole(data.day) : title} · ittracks</title></svelte:head>

<TitleLine {title} back={{ href: '/', label: 'Today' }} {hint} />

{#if near}
	<div class="notice day-band" role="note" data-tone="day">
		<span class="notice-text">What is due, if each thing before it is done on its day. It can be logged once the day is here.</span>
		<span class="notice-acts">
			<a class="quiet" href={near.before.href} aria-label="Go to {near.before.href === '/' ? 'today' : whole(near.before.date)}">‹ {near.before.href === '/' ? 'Today' : short(near.before.date)}</a>
			{#if near.after}<a class="quiet" href={near.after.href} aria-label="Go to {whole(near.after.date)}">{short(near.after.date)} ›</a>{/if}
			<a class="quiet" href="/ahead">Two weeks</a>
		</span>
	</div>
{/if}

{#snippet anyDay()}
	{#if data.anyDay.length}
		<section class="card" aria-labelledby="any-day">
			<h2 class="card-title" id="any-day">On days you choose</h2>
			<ul class="any">
				{#each data.anyDay as a (a.habitId)}<li><a href="/habits/{a.habitId}">{a.name}<span class="meta">{anyDaySays(a)}</span></a></li>{/each}
			</ul>
		</section>
	{/if}
{/snippet}

{#if empty}
	<p class="empty-range">Nothing is due {data.day ? 'that day' : 'in the next two weeks'}.</p>
{:else if data.day}
	{@const d = data.days[0]}
	<div class="ahead one">
		<section class="card" aria-labelledby="due-then">
			<h2 class="card-title" id="due-then">{d.count ? `${d.count} due` : 'Nothing due'}</h2>
			{#if d.rows.length || d.todos.length}<AheadRows rows={d.rows} todos={d.todos} label="Due {whole(d.date)}" />{/if}
		</section>
		{@render anyDay()}
	</div>
{:else}
	<div class="ahead">
		{#if daily.length}
			<section class="card" aria-labelledby="every-day">
				<h2 class="card-title" id="every-day">Every day</h2>
				<AheadRows rows={daily} label="Due every day" />
			</section>
		{/if}
		{@render anyDay()}
	</div>
	<ol class="ahead days">
		{#each data.days as d (d.date)}
			{@const own = ownRows(d, daily)}
			<li class="card" id="d-{d.date}">
				<h2 class="card-title"><a href="/ahead?day={d.date}" aria-label="{nameOf(d.date)}, {whole(d.date)}: {due(d.count)}">{nameOf(d.date)} <span class="meta">{date(d.date)}{d.count ? ` · ${due(d.count)}` : ''}</span> <span class="chev" aria-hidden="true">›</span></a></h2>
				{#if own.length || d.todos.length}<AheadRows rows={own} todos={d.todos} label="Due {whole(d.date)}{daily.length ? ', besides what every day has' : ''}" />
				{:else}<p class="meta">{daily.length ? 'Only what every day has' : 'Nothing due'}</p>{/if}
			</li>
		{/each}
	</ol>
{/if}
{#if data.waits && !empty}<p class="meta foot">A rotation that waits stays where it is when a day is missed, so the days after it move.</p>{/if}

<style>
	/* As many columns as fit; the days run across, so two weeks are seen at once on a wide screen. */
	.ahead {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(min(17rem, 100%), 1fr));
		gap: var(--space-group);
		align-items: start;
		margin: var(--space-group) 0 0;
		padding: 0;
		list-style: none;
	}
	.days {
		align-items: stretch;
	}
	.one {
		grid-template-columns: minmax(0, 1fr);
		max-inline-size: 40rem;
	}
	.card {
		margin: 0;
	}
	h2 {
		margin: 0 0 var(--space-inline);
	}
	h2 .meta {
		margin-inline-start: var(--space-tight);
		font-weight: 400;
	}
	.meta {
		color: var(--ink-muted);
	}
	h2 a {
		display: flex;
		align-items: baseline;
		color: inherit;
		text-decoration: none;
	}
	.any {
		display: grid;
		gap: var(--space-tight);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.any a {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		column-gap: var(--space-inline);
		color: var(--ink);
		text-decoration: none;
	}
	p.meta {
		margin: 0;
	}
	p.foot {
		margin-block-start: var(--space-group);
	}
	.chev {
		margin-inline-start: auto;
		color: var(--ink-muted);
	}
	@media (hover: hover) {
		h2 a:hover,
		.any a:hover {
			text-decoration: underline;
		}
	}
	@media (max-width: 39.99rem) {
		.ahead {
			gap: var(--space-inline);
		}
		h2 a,
		.any a {
			align-content: center;
			align-items: baseline;
			display: flex;
			flex-wrap: wrap;
			min-block-size: var(--target-touch);
		}
		.any {
			gap: 0;
		}
		/* A day's name is as high as a thumb needs, so it takes that out of the card's own space. */
		h2:has(a) {
			margin-block: calc(-1 * var(--space-inline)) calc(-1 * var(--space-tight));
		}
	}
</style>
