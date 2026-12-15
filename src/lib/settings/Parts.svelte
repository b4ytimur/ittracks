<script lang="ts">
	// The parts of the day, changed where they stand. A row is saved as it is left; one that can't be
	// yet says why and waits. They are kept in the order of the day, from when it starts: a part whose start moves takes
	// its place as it is saved. Ready parts that still fit are a press away, and a part that habits are still set for
	// after it went can be put back under its name.
	import { ex } from '#lib/turn.svelte.ts';
	import { tick, untrack } from 'svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import AddSlot from './AddSlot.svelte';
	import { keepRowFocus } from './row-acts';
	import type { DayRange } from '#lib/engine/day.ts';
	import { overlappingRanges } from '#lib/rules/settings.ts';
	import { inDayOrder, partBack, partPresets, partRows, withPart, type PartRow } from './starts';

	let {
		ranges,
		dayStart = null,
		used,
		habits = [],
		problem = $bindable(''),
		onsave
	}: {
		ranges: DayRange[];
		/** When the day starts, so the parts go in its order; unset is midnight. */
		dayStart?: string | null;
		/** The part each habit that has one is set for. */
		used: string[];
		/** The habits that aren't archived, with the part each is set for. */
		habits?: { id: string; name: string; range: string | null }[];
		problem?: string;
		onsave: (ranges: DayRange[], said: string, renames: Record<string, string>) => void;
	} = $props();

	let made = 0;
	/**
	 * The rows in the order of the day, whatever order they were saved in. A part keeps its row's key, so its fields, and
	 * the one being typed in, move with it.
	 */
	const rowsOf = (rs: DayRange[], had: PartRow[] = []): PartRow[] => partRows(rs, dayStart, had, () => ++made);
	let rows = $state<PartRow[]>(untrack(() => rowsOf(ranges)));
	let seen = untrack(() => JSON.stringify(ranges));
	let seenStart = untrack(() => dayStart);
	$effect(() => {
		const now = JSON.stringify(ranges);
		const from = dayStart;
		if (now === seen && from === seenStart) return;
		const saved = now !== seen;
		seen = now;
		seenStart = from;
		untrack(() => {
			// A row being added stays; the rest is as the server has it. When only the day's start moved, what is typed
			// stays and each part takes its place in the new order.
			const adding = rows.filter((r) => !r.was && !r.name.trim());
			// What was typed in a row after its save was sent (the end time, typed fast after the start) stays, to save in turn.
			const typed = (r: PartRow) => {
				const now = rows.find((x) => x.key === r.key);
				const sent = sentRows.get(r.key);
				return now && sent && (now.name !== sent.name || now.start !== sent.start || now.end !== sent.end) ? { ...r, name: now.name, start: now.start, end: now.end } : r;
			};
			rows = [...(saved ? rowsOf(ranges, rows).map(typed) : inDayOrder(rows.filter((r) => !adding.includes(r)), from)), ...adding];
			if (saved) problem = '';
		});
	});

	const setFor = (n: string) => used.filter((u) => u === n).length;
	/** Each row as it was when the last save was sent. */
	let sentRows = new Map<number, { name: string; start: string; end: string }>();
	function leave(said: string) {
		const next = rows.filter((r) => r.name.trim() || r.was).map((r) => ({ name: r.name.trim(), start: r.start, end: r.end }));
		if (JSON.stringify(inDayOrder(next, dayStart)) === JSON.stringify(inDayOrder(ranges, dayStart))) return void (problem = '');
		const twice = next.find((r, i) => next.findIndex((x) => x.name.toLowerCase() === r.name.toLowerCase()) < i);
		const over = overlappingRanges(next);
		problem = next.some((r) => !r.name)
			? 'Not saved yet. Give each part a name, or remove it.'
			: next.some((r) => !r.start || !r.end || r.start === r.end)
				? 'Not saved yet. A part ends at a different time than it starts.'
				: twice
					? `Not saved yet. Two parts are called “${twice.name}”.`
					: over
						? `Not saved yet. ${over[0].name} and ${over[1].name} overlap.`
						: '';
		if (problem) return;
		const renames = Object.fromEntries(rows.filter((r) => r.was && r.name.trim() && r.was !== r.name.trim()).map((r) => [r.was, r.name.trim()]));
		const [from, to] = Object.entries(renames)[0] ?? [];
		// Saved in the order of the day; one that moved is said to have.
		const sorted = inDayOrder(next, dayStart);
		const moved = sorted.some((r, i) => r !== next[i]);
		sentRows = new Map(rows.map((r) => [r.key, { name: r.name, start: r.start, end: r.end }]));
		onsave(sorted, `${from ? `Renamed ${from} to ${to}.` : said}${moved ? ' The parts are in the order of the day now.' : ''}`, renames);
	}
	function remove(i: number) {
		const [r] = rows.splice(i, 1);
		const n = r.was ? setFor(r.was) : 0;
		leave(`Removed ${r.was || r.name || 'a part'}.${n ? ` ${n} ${n === 1 ? 'habit is' : 'habits are'} set for it, with no time until you pick another.` : ''}`);
	}
	/** Focus into a row's name box once it is drawn: a new one from the add slot, or a ready part as it comes back saved. */
	async function focusRow(find: (r: PartRow) => boolean) {
		await tick();
		const r = rows.find(find);
		if (r) document.querySelector<HTMLInputElement>(`input[data-part-key="${r.key}"]`)?.focus();
	}
	/** A ready part pressed: once it is saved and has its row, focus goes into its name (its chip is gone by then). */
	let addedReady = $state<string | null>(null);
	$effect(() => {
		const n = addedReady;
		if (!n || !rows.some((r) => r.was === n)) return;
		addedReady = null;
		void focusRow((r) => r.was === n);
	});
	function add() {
		const start = rows.at(-1)?.end || '12:00';
		const end = `${String((Number(start.slice(0, 2)) + 2) % 24).padStart(2, '0')}${start.slice(2)}`;
		const key = ++made;
		rows.push({ name: '', start, end, was: '', key });
		void focusRow((r) => r.key === key);
	}
	const missing = $derived([...new Set(used)].filter((n) => !ranges.some((r) => r.name === n)));
	const presets = $derived(partPresets(ranges));
	const hhmm = (r: DayRange) => `${r.start}–${r.end}`;
	function putBack(name: string) {
		const p = partBack(ranges, name);
		if (!p) return void (problem = `Not saved yet. The day has no two free hours for ${name}; shorten a part first.`);
		onsave(withPart(ranges, p, dayStart), `Put ${name} back, ${p.start} to ${p.end}. Its habits have their time again.`, {});
	}
</script>

{#each rows as r, i (r.key)}
	{@const name = r.name.trim() || 'the new part'}
	<div class="se-part">
		<input bind:value={r.name} maxlength="40" placeholder={ex('part')} aria-label="Name of {r.was || 'the new part'}" data-part-key={r.key} onchange={() => leave(r.was ? `Changed ${name}.` : `Added ${name}.`)} />
		<span class="times">
			<input type="time" bind:value={r.start} aria-label="{name} starts" onblur={() => r.name.trim() && leave(`Changed ${name}.`)} />
			<input type="time" bind:value={r.end} aria-label="{name} ends" onblur={() => r.name.trim() && leave(`Changed ${name}.`)} />
		</span>
		<span class="se-more"><MenuButton class="quiet glyph" label="More for {name}" menuLabel={name} items={[{ label: 'Remove', onselect: () => void keepRowFocus(() => remove(i)) }]} /></span>
	</div>
{/each}
<AddSlot label="Add a part" onclick={add} />
{#if presets.length && ranges.length < 4}
	<div class="chips" role="group" aria-label="Ready parts of the day">
		{#each presets as p (p.name)}<button type="button" aria-label="Add {p.name}, {p.start} to {p.end}" onclick={() => ((addedReady = p.name), onsave(withPart(ranges, p, dayStart), `Added ${p.name}, ${p.start} to ${p.end}. Rename it or change its times here.`, {}))}>+ {p.name} <span class="num">{hhmm(p)}</span></button>{/each}
	</div>
{/if}
{#if ranges.length > 1}<p class="field-hint meta">The parts stay in the order of the day, from {dayStart ?? '00:00'}: change a start and it moves to its place.</p>{/if}
{#each missing as n (n)}
	{@const on = habits.filter((h) => h.range === n)}
	<div class="notice" data-tone="warn">
		<p class="notice-text">
			{n} is gone, and {setFor(n) === 1 ? '1 habit is' : `${setFor(n)} habits are`} still set for it, with no time or reminder{#if on.length}: {#each on as h, i (h.id)}{i ? ', ' : ''}<a href="/habits/{h.id}">{h.name}</a>{/each}{/if}.
		</p>
		<span class="notice-acts"><button type="button" class="quiet" onclick={() => putBack(n)}>Put {n} back</button></span>
	</div>
{/each}

<style>
	p {
		margin: 0;
	}
	.se-part {
		grid-template-columns: minmax(6rem, 1fr) auto auto;
	}
	.times {
		display: flex;
		gap: var(--space-tight);
	}
	.times input {
		width: var(--field-time);
	}
	/* The name, both times and ⋯ need about 26rem of row; below that the times take a line of their own. */
	@media (max-width: 30rem) {
		.se-part {
			grid-template-columns: minmax(0, 1fr) auto;
		}
		.times {
			order: 3;
			grid-column: 1 / -1;
		}
		.times input {
			flex: 1;
		}
	}
</style>
