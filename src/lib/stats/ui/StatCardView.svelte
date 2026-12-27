<script lang="ts">
	// One card on a board: its title, its sentence, the chart with its point in words, and the logs
	// behind a mark. Moving belongs to the grid around it (CardGrid). On a phone (quiet) it is only its title and what it
	// shows: a tap on the title opens a sheet with the rest, its words and its choices.
	import { tick, type Snippet } from 'svelte';
	import type { CardResult, DrillRow, ValueKind } from '../engine';
	import { delta, longDate, value } from '../format';
	import { CHARTS, SIZES, rangeLabel, type Chart as ChartKind, type Size, type StatCard } from '../model';
	import { chartsOf, lowerFirst, pointOf, type Offer, type SlotKey } from '../sentence';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import Chart from './Chart.svelte';
	import DataTable from './DataTable.svelte';
	import Sentence from './Sentence.svelte';

	export interface Logs {
		title: string;
		rows: DrillRow[] | null;
		unit: string;
		kind: ValueKind;
	}

	let {
		card,
		r,
		title,
		rangeKey,
		boardRange,
		warnings = [],
		offer,
		csvHref,
		grip,
		logs = null,
		onpick,
		onchart,
		onsize,
		onedit,
		onremove,
		ondrill,
		onclose,
		onall,
		onheadline,
		headline = false,
		empty = 'range',
		quiet = false,
		onclear,
		onduplicate,
		onaddafter,
		onrename
	}: {
		card: StatCard;
		r: CardResult | null;
		title: string;
		rangeKey: string;
		boardRange: string;
		warnings?: string[];
		/** What its words can offer; without it the card is only looked at. */
		offer?: Offer;
		csvHref?: string;
		/** The grip, from the grid: drag, arrow keys, or a tap for the Move menu. */
		grip?: Snippet;
		/** The logs behind the mark that was pressed. */
		logs?: Logs | null;
		onpick?: (key: SlotKey, value: string) => void;
		onchart?: (chart: ChartKind) => void;
		onsize?: (size: Size) => void;
		onedit?: () => void;
		onremove?: () => void;
		ondrill?: (from: string, to: string, series: string | null) => void;
		onclose?: () => void;
		onall?: () => void;
		onheadline?: () => void;
		headline?: boolean;
		/** Why it may have nothing to show: its own tags or Areas, the page's Filter, or only its range. */
		empty?: 'own' | 'board' | 'range';
		/** A phone's card: its title and what it shows, the rest in its sheet. */
		quiet?: boolean;
		/** Clears what narrows it (its own filter, or the page's), offered when it shows nothing. */
		onclear?: () => void;
		onduplicate?: () => void;
		/** Opens Add a card, to put the new one right after this. */
		onaddafter?: () => void;
		/** A new name, typed where the title stands. */
		onrename?: (title: string) => void;
	} = $props();

	let table = $state(false);
	/** Rename: the title holds the box, then the box opens, so InlineText takes the name and the focus (as a board's tab
	 *  does). Once it closes, focus that fell to the page goes to the card's ⋯. */
	let naming = $state(false);
	let renaming = $state(false);
	let more = $state<HTMLElement>();
	let head = $state<HTMLElement>();
	let sheet = $state<Sheet>();
	async function rename() {
		naming = true;
		await tick();
		renaming = true;
	}
	async function named(open: boolean) {
		renaming = open;
		if (open) return;
		naming = false;
		await tick();
		if (!document.activeElement || document.activeElement === document.body) (more ?? head)?.querySelector<HTMLElement>('button')?.focus();
	}
	const listy = $derived(!!r && ['records', 'sessions', 'streak', 'table', 'goal'].includes(r.chart));
	const charts = $derived(offer ? chartsOf(card, offer) : []);
	const point = $derived(r ? pointOf(r) : '');
	const FEW = 5;
	const items = $derived<(Way | '-')[]>([
		...(r && !listy && (r.days || r.buckets.length) ? [{ label: table ? 'Show the chart' : 'Show as a table', onselect: () => (table = !table) }] : []),
		...(r && ondrill && !['streak', 'sessions', 'records'].includes(r.chart) ? [{ label: 'Show the logs', onselect: () => ondrill(r.range.from, r.range.to, null) }] : []),
		...(onheadline ? [{ label: headline ? 'Stop showing on Today' : card.look.chart === 'tile' ? 'Show on Today' : 'Show on Today, as one number', onselect: onheadline }] : []),
		...(csvHref ? [{ label: 'Download CSV', href: csvHref, download: true }] : []),
		// A sheet leaves how it is drawn and how wide it is to All settings.
		...(onchart && charts.length > 1 && !quiet ? ['-' as const, ...charts.map((c) => ({ label: CHARTS[c], checked: c === card.look.chart, onselect: () => onchart(c) }))] : []),
		...(onsize && !quiet ? ['-' as const, ...(Object.entries(SIZES) as [Size, string][]).map(([k, label]) => ({ label, checked: k === card.look.size, onselect: () => onsize(k) }))] : []),
		...(onedit || onremove ? [quiet ? { label: 'This card', heading: true } : ('-' as const)] : []),
		...(onrename ? [{ label: 'Rename', onselect: rename }] : []),
		...(onedit ? [{ label: 'All settings…', onselect: onedit }] : []),
		...(onaddafter ? [{ label: 'Add a card after this', onselect: onaddafter }] : []),
		...(onduplicate ? [{ label: 'Duplicate', onselect: onduplicate }] : []),
		...(onremove ? [{ label: 'Remove', onselect: onremove }] : [])
	]);
	const tile = $derived(quiet && !!r && !r.empty && r.chart === 'tile');
	/** What its number comes to, in words, for its sheet: the number and its change. */
	const comesTo = $derived.by(() => {
		if (!r || r.empty || r.chart !== 'tile') return point;
		const d = delta(r.total, r.previousTotal, r.unit, r.kind, card.what.source !== 'slips' && r.better !== 'less', rangeKey);
		return [value(r.total, r.unit, r.kind), d?.text].filter(Boolean).join(' · ');
	});
	/** On a phone a card says its range only where it isn't the board's and its title doesn't say it. */
	const ownRange = $derived(card.range !== 'page' && !title.toLowerCase().includes(rangeLabel(rangeKey).toLowerCase()) ? rangeLabel(rangeKey) : '');
	/** A grip in it: the cards are being moved, so a tap opens nothing. */
	const opens = $derived(quiet && !grip && !naming && (items.length > 0 || !!offer));
</script>

<article class="card stat {card.look.size}" class:quiet class:tiled={tile} aria-label={title}>
	<header>
		{#if grip}<span class="slot">{@render grip()}</span>{/if}
		<div class="titles">
			<h3 class="card-title" bind:this={head}>{#if onrename && naming}<InlineText value={title} bind:open={() => renaming, named} label="Name of this card" maxlength={60} onsave={onrename} />{:else if opens}<button type="button" class="opens" aria-haspopup="dialog" onclick={() => (retireHint('phone-card'), sheet?.show())}>{title}</button>{:else}{title}{/if}</h3>
			{#if quiet}{#if ownRange}<div class="muted meta">{ownRange}</div>{/if}
			{:else if offer && onpick}<Sentence {card} {offer} named={!!card.title} rangeWords={lowerFirst(rangeLabel(boardRange))} {onpick} />
			{:else}<div class="muted meta">{r?.chart === 'streak' ? 'Now and best' : rangeLabel(rangeKey)}</div>{/if}
		</div>
		{#if items.length && !quiet}<span class="more" bind:this={more}><MenuButton class="quiet glyph lg-more" label="More for {title}" {items} /></span>{/if}
	</header>

	{#if !r}
		<p class="error meta">This card could not be worked out. {warnings[0] ?? 'Change it or remove it.'}</p>
	{:else if r.empty}
		<p class="muted empty">
			{empty === 'own' ? 'Nothing logged here with the tags or Areas this card is narrowed to.' : empty === 'board' ? 'Nothing logged here with the Filter on.' : card.what.source === 'slips' ? (rangeKey === 'all' ? 'No slips logged yet.' : 'No slips in this range: clean all the way.') : rangeKey === 'all' ? 'Nothing logged yet. It fills in as you log.' : 'Nothing logged in this range yet.'}
			{#if empty !== 'range' && onclear}<button type="button" class="link" onclick={onclear}>{empty === 'own' ? 'Clear what it is narrowed to' : 'Clear the Filter'}</button>
			{:else if empty === 'range' && rangeKey !== 'all' && r.chart !== 'streak' && onpick}<button type="button" class="link" onclick={() => onpick('range', 'all')}>Show all time</button>{/if}
		</p>
	{:else}
		{#if point}<p class="point meta">{point}</p>{/if}
		{#if table}<DataTable {r} />{:else}<Chart {card} {r} {rangeKey} {quiet} onpick={ondrill} />{/if}
	{/if}

	{#if logs}
		<section class="logs" aria-label="The logs: {logs.title}">
			<div class="logs-head"><strong class="meta">{logs.title}</strong><button type="button" class="quiet" onclick={onclose}>Close</button></div>
			{#if !logs.rows}<p class="meta muted" role="status">Finding the logs…</p>
			{:else if !logs.rows.length}<p class="meta muted">No logs here.</p>
			{:else}
				<ul>
					{#each logs.rows.slice(0, FEW) as x, i (i)}
						<li class="meta">
							{#if x.occId}<a href="/log/{x.occId}">{value(x.value, logs.unit, logs.kind)}</a>{:else}{value(x.value, logs.unit, logs.kind)}{/if}
							<span class="muted">· {longDate(x.date)} · {x.habit}{x.task && x.task !== x.habit ? ` · ${x.task}` : ''}</span>
						</li>
					{/each}
				</ul>
				{#if logs.rows.length > FEW}<button type="button" class="quiet" onclick={onall}>All {logs.rows.length}{logs.rows.length === 200 ? '+' : ''} logs</button>{/if}
			{/if}
		</section>
	{/if}

	{#each [...(r?.notes ?? []), ...(r ? warnings : [])] as n (n)}
		<p class="muted note">{n}</p>
	{/each}
</article>
{#if quiet}
	<Sheet {title} line={comesTo} bind:this={sheet}>
		{#if offer && onpick}<SheetPart name="What it shows"><Sentence {card} {offer} named={!!card.title} rangeWords={lowerFirst(rangeLabel(boardRange))} {onpick} /></SheetPart>{/if}
		<WayGroups {items} onpick={() => sheet?.close()} />
	</Sheet>
{/if}

<style>
	p,
	h3 {
		margin: 0;
	}
	.stat {
		position: relative;
		display: flex;
		flex-flow: column nowrap;
		align-items: stretch;
		min-width: 0;
		margin: 0;
	}
	header {
		display: flex;
		align-items: flex-start;
		gap: var(--space-inline);
		margin-bottom: var(--space-inline);
	}
	/* ListRow's slot: in the flow, so the grip overhangs 8px into the padding (card + 9) and the title starts on the
	   rows' name column (card + 33); the header's gap is the grip's own 8px, so the slot gives it back. */
	header > .slot {
		flex: none;
		width: var(--handle-slot);
		display: flex;
		margin-inline-end: calc(-1 * var(--space-inline));
	}
	.titles {
		flex: 1;
		min-width: 0;
	}
	h3 {
		overflow-wrap: anywhere;
	}
	.more {
		position: relative;
		flex: none;
	}
	/* A phone's card: its title is the way into its sheet, and its box is the title's line, or a number's whole card. */
	.quiet > header {
		position: relative;
		margin-bottom: var(--space-tight);
	}
	/* Not Button's own box: the area below is measured from the header, or from a number's card. */
	.opens {
		position: static;
		min-height: 0;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		text-align: start;
	}
	.opens::before {
		content: none;
	}
	.opens::after {
		content: '';
		position: absolute;
		inset: calc(-1 * var(--space-group)) calc(-1 * var(--space-group)) calc(-1 * var(--space-inline));
	}
	.opens:focus-visible {
		outline: none;
	}
	.opens:focus-visible::after {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: calc(-1 * var(--focus-width));
		border-radius: var(--radius-card);
	}
	.tiled {
		min-height: calc(33 * var(--pitch));
	}
	.tiled > header {
		position: static;
	}
	.tiled .opens::after {
		inset: 0;
	}
	/* The number is what a tile says first: its name is quiet over it. */
	.tiled .card-title {
		color: var(--ink-muted);
		font-size: var(--font-size-meta);
		font-weight: 400;
		line-height: 1.43;
	}
	.point {
		margin-bottom: var(--space-inline);
	}
	.empty {
		padding: var(--space-group) 0;
	}
	.note {
		margin-top: var(--space-inline);
	}
	.logs {
		margin-top: var(--space-group);
		padding-top: var(--space-inline);
		border-top: 1px solid var(--line);
	}
	.logs-head {
		display: flex;
		justify-content: space-between;
		align-items: center;
		gap: var(--space-inline);
	}
	.logs ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.logs li {
		padding-block: var(--space-tight);
		overflow-wrap: anywhere;
	}
</style>
