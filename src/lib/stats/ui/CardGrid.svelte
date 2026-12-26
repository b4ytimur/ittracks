<script lang="ts">
	// A grid of cards: add, change, move by the grip, resize, remove, and open the logs behind any
	// number. Used by Stats boards and by each habit's Stats tab. The grid is the shared EditableList
	// laid out as a grid, so moving cards works as everywhere else. On a phone a card is only its title and what it shows
	// (StatCardView's quiet), small ones two to a row, and the grips come with the page's Arrange.
	import { refreshAll } from '$app/navigation';
	import { dismiss, showError, showToast } from '#lib/toast.svelte.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import type { CardResult, DrillRow, ValueKind } from '../engine';
	import type { Catalog } from '../catalog';
	import { newId, type BoardFilter, type Chart, type CustomMeasure, type Size, type StatCard } from '../model';
	import { autoTitle, titleForRange } from '../catalog';
	import { chartsOf, fit, measureLabel, withChart, type Offer, type SlotKey } from '../sentence';
	import { statsOp, undoOp } from '../client';
	import { cardAdded } from '../habit-tab';
	import { filtersOn } from '../boards';
	import { keepFocus } from '#lib/ui/focus.ts';
	import { readPhone } from '#lib/wide.ts';
	import StatCardView from './StatCardView.svelte';
	import CardBuilder from './CardBuilder.svelte';
	import AddCard from './AddCard.svelte';
	import Drill from './Drill.svelte';
	import EditableList from '#lib/ui/EditableList.svelte';

	export interface Item {
		card: StatCard;
		result: CardResult | null;
		warnings: string[];
		rangeKey: string;
	}

	let {
		items,
		where,
		board,
		catalog,
		measures,
		hidden,
		suggested,
		gallery,
		readonly = false,
		adding = $bindable(false),
		arranging = false,
		hints = true,
		csv,
		headlines = [],
		onheadline,
		onclearfilter,
		today
	}: {
		items: Item[];
		where: { board: string } | { habit: string };
		board: { range: string; filter: BoardFilter };
		catalog: Catalog;
		measures: CustomMeasure[];
		hidden: string[];
		suggested: { group: string; cards: StatCard[] }[];
		gallery: { group: string; cards: StatCard[] }[];
		/** Charts only: no editing and no grips (a Task's history). Otherwise each card has a grip: drag it, use the arrow keys, or tap it for the Move menu. */
		readonly?: boolean;
		adding?: boolean;
		/** On a phone: the cards are being moved, so each has its grip. A wider screen's always have. */
		arranging?: boolean;
		/** Whether its own hints may show: not while a hint of the page's (its tour) stands. */
		hints?: boolean;
		/** Link to a card's CSV, by card id. */
		csv?: (cardId: string) => string;
		/** Cards shown on Today (habit tab only). */
		headlines?: string[];
		onheadline?: (card: StatCard, title: string) => void;
		/** The page's Filter cleared, offered on a card that is empty with it on (a board). */
		onclearfilter?: () => void;
		/** The account's today, for the builder's since date; the device's date when left out. */
		today?: string;
	} = $props();

	const phone = readPhone();
	let building = $state<StatCard | null>(null);
	/** The card being built as it stands, so one left unsaved can come back from the band. */
	let draft: StatCard | null = null;
	/** Where a new card goes: after the card whose ⋯ asked for it, else at the end. */
	let insertAt = $state<number | null>(null);
	/** The cards as shown: moved at once here, then refreshed from the server. */
	let shown = $derived(items);
	let saving = $state(false);
	/** The logs behind one mark, unfolded in its card; one card at a time. */
	let drill = $state<{ card: string; title: string; rows: DrillRow[] | null; unit: string; kind: ValueKind; all: boolean } | null>(null);
	const tab = $derived('habit' in where);
	const offer = $derived<Offer>({ catalog, measures, hidden, pageWord: tab ? 'this tab’s range' : undefined });
	const titleOf = (c: StatCard) => c.title || autoTitle(c, catalog, measures) || measureLabel(c.perLog, measures);
	const boardFiltered = $derived(filtersOn(board.filter) > 0 && !tab);

	async function op(body: Record<string, unknown>) {
		try {
			const r = await statsOp(body);
			await refreshAll();
			return r;
		} catch (e) {
			showToast((e as Error).message);
			return null;
		}
	}

	async function save(card: StatCard) {
		saving = true;
		const at = where;
		const r = await op({ op: 'card.save', where: at, card, ...(insertAt !== null ? { index: insertAt } : {}) });
		saving = false;
		if (r) {
			draft = null;
			building = null;
			retireHint('stats-builder');
			if (card.compare.goal !== null || card.compare.goalFromTargets) retireHint('stats-goal');
			added(card, at, r);
		}
	}
	/** The builder closes. A new card that was changed and not saved can come back with the band's Undo. */
	function leaveBuilder() {
		const was = building;
		const d = draft;
		building = null;
		draft = null;
		if (was && d && JSON.stringify(d) !== JSON.stringify(was))
			showToast('Left the new card without saving it.', () => {
				building = d;
				return true;
			});
	}
	/** The picker closes; focus that fell to the page goes back to the title line's New card, which opened it. */
	function closePicker() {
		adding = false;
		insertAt = null;
		void keepFocus('.titlebar [data-add]');
	}
	/** One band line for a new card; its Undo takes the card off again. */
	function added(card: StatCard, at: typeof where, r: { id?: string; warnings?: string[] }) {
		retireHint('stats-add-card');
		closePicker();
		const a = cardAdded(at, r.id ?? card.id, titleOf(card), r.warnings);
		showToast(a.said, undoOp(a.undo));
	}
	/** The card whose settings are open, as it was when they opened, with its one entry in the band. */
	let settings = $state.raw<{ card: StatCard; was: StatCard; entry: number | null } | null>(null);
	let problem = $state('');
	function openSettings(item: Item) {
		const was = $state.snapshot(item.card) as StatCard;
		problem = '';
		// A title it was given by itself goes with what it says.
		settings = { was, entry: null, card: { ...structuredClone(was), title: was.title === autoTitle(was, catalog, measures) ? '' : was.title } };
	}
	async function saveSettings(s: NonNullable<typeof settings>, card: StatCard) {
		const at = where; // The band outlives this board, so its Undo keeps where it was.
		try {
			await statsOp({ op: 'card.save', where: at, card });
		} catch (e) {
			problem = (e as Error).message;
			// Closed by now: said where it can be seen.
			if (settings !== s) showError(problem, () => void saveSettings(s, card));
			return false;
		}
		problem = '';
		if (card.compare.goal !== null || card.compare.goalFromTargets) retireHint('stats-goal');
		if (s.entry !== null) dismiss(s.entry);
		s.entry = showToast(`Changed “${titleOf(card)}”.`, async () => {
			settings = null;
			return !!(await op({ op: 'card.save', where: at, card: s.was }));
		});
		await refreshAll();
		return true;
	}
	async function addNow(card: StatCard) {
		const at = where;
		const r = await op({ op: 'card.save', where: at, card, ...(insertAt !== null ? { index: insertAt } : {}) });
		if (r) added(card, at, r);
	}
	/** Add a card after this one: the picker opens, and what it adds goes in here. */
	function addAfter(item: Item) {
		insertAt = items.indexOf(item) + 1;
		adding = true;
	}
	/** A copy right after it, with Undo that takes the copy off. */
	async function duplicate(item: Item, title: string) {
		const at = where;
		const card = { ...($state.snapshot(item.card) as StatCard), id: newId() };
		if (await op({ op: 'card.save', where: at, card, index: items.indexOf(item) + 1 })) showToast(`Copied “${title}”; the copy is right after it.`, undoOp({ op: 'card.delete', where: at, id: card.id }));
	}
	async function remove(item: Item, title: string) {
		const index = items.indexOf(item);
		const at = where; // The band outlives this board, so its Undo keeps where it was.
		const card = $state.snapshot(item.card) as StatCard;
		// The number Today showed from it goes with it, and comes back with the Undo.
		const onToday = 'habit' in at && headlines.includes(card.id);
		const r = await op({ op: 'card.delete', where: at, id: card.id });
		if (r)
			showToast(`Removed “${title}”${onToday ? ', and Today shows the usual number again' : ''}`, async () => {
				if (!(await op({ op: 'card.save', where: at, card, index }))) return false;
				return !onToday || 'board' in at || !!(await op({ op: 'headline', habit: at.habit, card }));
			});
	}
	async function reorder(order: string[], said: string) {
		const before = shown;
		const ids = before.map((x) => x.card.id);
		const at = where;
		shown = order.map((id) => shown.find((x) => x.card.id === id)!);
		if (await op({ op: 'card.order', where: at, ids: order })) showToast(said, async () => !!(await op({ op: 'card.order', where: at, ids })));
		else shown = before;
	}
	/** Change a card at once; the band has its Undo. */
	async function change(item: Item, card: StatCard, said: string) {
		const before = $state.snapshot(item.card) as StatCard;
		const at = where;
		const r = await op({ op: 'card.save', where: at, card });
		if (r) showToast(said, async () => !!(await op({ op: 'card.save', where: at, card: before })));
	}
	function pickWord(item: Item, key: SlotKey, v: string) {
		retireHint('stats-words');
		const r = fit($state.snapshot(item.card) as StatCard, key, v, offer);
		if (!r) return void showToast('Nothing on this card goes with that, so it stays as it was.');
		// A title it was given by itself goes with what it says now; one that names its range ("Minutes this week") follows it.
		const card = item.card.title === autoTitle(item.card, catalog, measures) ? { ...r.card, title: '' } : { ...r.card, title: titleForRange(r.card.title, item.card.range, r.card.range) };
		change(item, card, r.moved || `Changed “${titleOf(item.card)}”.`);
	}
	const setChart = (item: Item, chart: Chart) => change(item, withChart($state.snapshot(item.card) as StatCard, chart, offer), `Changed how “${titleOf(item.card)}” is drawn.`);
	const resize = (item: Item, size: Size) => change(item, { ...($state.snapshot(item.card) as StatCard), look: { ...item.card.look, size } }, `Resized “${titleOf(item.card)}”.`);
	const clearOwn = (item: Item) => change(item, { ...($state.snapshot(item.card) as StatCard), filter: { ...item.card.filter, tags: [], areas: [] } }, `Cleared the tags and Areas “${titleOf(item.card)}” was narrowed to.`);
	/** A card can stand on Today when it can be drawn as one number; one that is there can always stop. */
	const canToday = (c: StatCard) => headlines.includes(c.id) || c.look.chart === 'tile' || chartsOf(c, offer).includes('tile');

	async function openDrill(item: Item, from: string, to: string, series: string | null) {
		retireHint('stats-drill');
		const label = series ? (item.result?.series.find((x) => x.key === series)?.label ?? item.result?.breakdown?.find((b) => b.key === series)?.label ?? item.result?.rows?.find((x) => x.key === series)?.label ?? '') : '';
		drill = { card: item.card.id, title: [label, from === to ? from : `${from} to ${to}`].filter(Boolean).join(' · '), rows: null, unit: '', kind: 'number', all: phone.current };
		const mine = drill;
		try {
			const r = await statsOp<{ rows: DrillRow[]; unit: string; kind: ValueKind }>({ op: 'drill', card: item.card, ctx: board, from, to, series });
			if (drill && drill.title === mine.title && drill.card === mine.card) drill = { ...drill, rows: r.rows, unit: r.unit, kind: r.kind };
		} catch (e) {
			showToast((e as Error).message);
			drill = null;
		}
	}
</script>

{#if adding}
	<AddCard {suggested} {gallery} hint={hints} after={insertAt !== null && items[insertAt - 1] ? titleOf(items[insertAt - 1].card) : null} onadd={addNow} onbuild={(c) => (building = c)} oncancel={closePicker} />
{/if}

<EditableList
	class="cards{phone.current ? ' cards-quiet' : ''}"
	axis="grid"
	layout="bare"
	items={shown}
	key={(item) => item.card.id}
	label={(item) => titleOf(item.card)}
	itemClass={(item) => `size-${item.card.look.size}`}
	ariaLabel="Cards"
	onmove={!readonly && (!phone.current || arranging) ? (_, order, text) => (void reorder(order, text), true) : undefined}
>
	{#snippet row(item, ctx)}
		{@const title = titleOf(item.card)}
		{@const own = item.card.filter.tags.length + item.card.filter.areas.length}
		<StatCardView
			card={item.card}
			r={item.result}
			{title}
			rangeKey={item.rangeKey}
			boardRange={board.range}
			warnings={item.warnings}
			offer={readonly ? undefined : offer}
			csvHref={csv?.(item.card.id)}
			grip={ctx.grip}
			logs={drill?.card === item.card.id && !phone.current ? drill : null}
			quiet={phone.current}
			empty={own ? 'own' : boardFiltered ? 'board' : 'range'}
			onpick={readonly ? undefined : (k, v) => pickWord(item, k, v)}
			onchart={readonly ? undefined : (c) => setChart(item, c)}
			onsize={readonly ? undefined : (x) => resize(item, x)}
			onedit={readonly ? undefined : () => openSettings(item)}
			onremove={readonly ? undefined : () => remove(item, title)}
			onduplicate={readonly ? undefined : () => duplicate(item, title)}
			onrename={readonly ? undefined : (v) => change(item, { ...($state.snapshot(item.card) as StatCard), title: v }, `Renamed “${title}” to “${v}”.`)}
			onaddafter={readonly ? undefined : () => addAfter(item)}
			onclear={readonly ? undefined : own ? () => clearOwn(item) : boardFiltered ? onclearfilter : undefined}
			ondrill={item.result ? (from, to, series) => openDrill(item, from, to, series) : undefined}
			onclose={() => (drill = null)}
			onall={() => drill && (drill = { ...drill, all: true })}
			onheadline={onheadline && canToday(item.card) ? () => onheadline(item.card, title) : undefined}
			headline={headlines.includes(item.card.id)}
		/>
	{/snippet}
</EditableList>

{#if building}
	<dialog class="card-settings" aria-label="A new card" onclose={leaveBuilder} {@attach (d) => (d as HTMLDialogElement).showModal()}>
		<CardBuilder initial={building} {catalog} {measures} {hidden} {board} {saving} {today} filtered={boardFiltered} pageWord={tab ? 'Same as this tab' : 'Same as the board'} onsave={save} oncancel={leaveBuilder} ondraft={(d) => (draft = d)} />
	</dialog>
{/if}

{#if settings}
	{@const s = settings}
	<dialog class="card-settings" aria-label="All settings of {titleOf(s.was)}" onclose={() => (settings = null)} {@attach (d) => (d as HTMLDialogElement).showModal()}>
		<CardBuilder live initial={s.card} {catalog} {measures} {hidden} {board} {problem} {today} filtered={boardFiltered} pageWord={tab ? 'Same as this tab' : 'Same as the board'} onsave={(card) => saveSettings(s, card)} oncancel={() => (settings = null)} />
	</dialog>
{/if}

{#if drill?.all}
	<Drill title={drill.title} rows={drill.rows} loading={!drill.rows} unit={drill.unit} kind={drill.kind} onclose={() => (drill = !drill || phone.current ? null : { ...drill, all: false })} />
{/if}

<style>
	.card-settings {
		inline-size: min(60rem, calc(100vw - 2 * var(--space-group)));
		max-block-size: 90dvh;
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
		background: var(--surface-page);
		color: var(--ink);
		padding: var(--space-group);
	}
	.card-settings::backdrop {
		background: var(--scrim);
	}
	/* The grid: six columns, each card spanning by its size. */
	:global(ul.cards) {
		container: cards / inline-size;
		display: grid;
		grid-template-columns: repeat(6, minmax(0, 1fr));
		gap: var(--space-group);
		align-items: stretch;
	}
	:global(ul.cards > li) {
		grid-column: span 3;
		min-width: 0;
		display: flex;
		flex-direction: column;
	}
	:global(ul.cards > li + li) {
		margin-top: 0;
	}
	/* stretch: the cards are an .elist, whose rows start their content at the left (flex-start); a card's header, numbers
	   and charts take its whole width instead. */
	:global(ul.cards > li > .card) {
		flex: 1;
		align-items: stretch;
		/* One column of parts: a list row's wrap would size it by its widest part (a calendar at 200% text) and spill. */
		flex-wrap: nowrap;
	}
	:global(ul.cards > li.size-wide),
	:global(ul.cards > li.size-full) {
		grid-column: span 6;
	}
	@container cards (min-width: 52em) {
		:global(ul.cards > li.size-small) {
			grid-column: span 2;
		}
		:global(ul.cards > li.size-wide) {
			grid-column: span 4;
		}
	}
	/* Small cards go one to a row when two would be too narrow for their words: measured in the grid's own text size,
	   so larger text (200%) gets one column on a phone as a narrow screen does. */
	@container cards (max-width: 22em) {
		:global(ul.cards:not(.cards-quiet) > li.size-small) {
			grid-column: span 6;
		}
	}
	/* A phone's say only their name and number, so two fit a narrower grid. */
	@container cards (max-width: 16em) {
		:global(ul.cards-quiet > li.size-small) {
			grid-column: span 6;
		}
	}
</style>
