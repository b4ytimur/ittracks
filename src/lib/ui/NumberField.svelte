<script lang="ts">
	// A number with − and + beside it, for one thumb: hold to repeat, arrow keys in the box step too.
	import { unitFor } from '#lib/stats/format.ts';
	let {
		value,
		step = 1,
		label,
		unit = '',
		large = false,
		placeholder = '',
		caption,
		disabled = false,
		min = 0,
		read,
		onchange,
		onenter
	}: {
		value: number | null | undefined;
		step?: number;
		/** The whole name, for screen readers: "Weight for Bench press, set 2". */
		label: string;
		unit?: string;
		large?: boolean;
		placeholder?: string;
		caption?: string;
		disabled?: boolean;
		/** The least it takes: 0 for counts and times; -Infinity for a number that can go below 0 (a balance, a temperature). */
		min?: number;
		/** How typed text is read when a field takes more than digits (a time as 36:45); null when it can't be read. */
		read?: (text: string) => number | null;
		onchange: (v: number | null) => void;
		onenter?: (e: KeyboardEvent) => void;
	} = $props();

	const id = $props.id();
	const round = (n: number) => Math.round(n * 1000) / 1000;
	const bump = (by: number) => onchange(Math.max(min, round((value ?? 0) + by)));
	/** What is being typed, while it isn't a number yet ("7,"). */
	let typed = $state<string | null>(null);
	const shown = $derived(typed ?? (value === null || value === undefined ? '' : String(value)));
	// A typed minus may be the keyboard's − or a dash.
	const plain = (t: string) => Number(t.trim().replace(',', '.').replace(/^[−–]/, '-'));
	const parse = (t: string) => (read ? read(t) : plain(t));
	const fits = (n: number | null): n is number => n !== null && Number.isFinite(n) && n >= min;
	const half = (t: string) => t.trim() === '-' || t.trim() === '−';
	const bad = $derived(typed !== null && typed.trim() !== '' && !half(typed) && !fits(parse(typed)));

	// Text that can't be read holds nothing, never the part of it that could ("1" of "1:02:30"), and stays in
	// the box with its warning until it is fixed, so nothing is logged that wasn't meant.
	function input(t: string) {
		typed = t;
		if (half(t)) return;
		const n = t.trim() === '' ? null : parse(t);
		mine = fits(n) ? n : null;
		onchange(mine);
	}
	// A number set from outside (a level chip, an Undo) replaces text still being typed or fixed.
	let mine: number | null | undefined;
	$effect(() => {
		if (value !== mine) typed = null;
		mine = value;
	});

	let hold: ReturnType<typeof setTimeout> | undefined;
	let held = false;
	function press(by: number) {
		held = false;
		clearTimeout(hold);
		const again = () => {
			held = true;
			bump(by);
			hold = setTimeout(again, 90);
		};
		hold = setTimeout(again, 450);
	}
	const lift = () => clearTimeout(hold);
	$effect(() => lift);
	function keydown(e: KeyboardEvent) {
		const by = { ArrowUp: step, ArrowDown: -step, PageUp: step * 5, PageDown: -step * 5 }[e.key];
		if (by) {
			e.preventDefault();
			typed = null;
			bump(by);
		} else if (e.key === 'Enter') {
			e.preventDefault();
			onenter?.(e);
		}
	}
</script>

{#snippet button(by: number, sign: string, word: string)}
	<button
		type="button"
		tabindex="-1"
		class:lg-step={large}
		{disabled}
		aria-label="{step}{unit ? ` ${unitFor(step, unit)}` : ''} {word}, {label}"
		onpointerdown={() => press(by)}
		onpointerup={lift}
		onpointerleave={lift}
		onpointercancel={lift}
		oncontextmenu={(e) => held && e.preventDefault()}
		onclick={() => {
			typed = null;
			if (!held) bump(by);
			held = false;
		}}>{sign}</button
	>
{/snippet}

<div class="stepper" class:lg-num={large}>
	{@render button(-step, '−', 'less')}
	<!-- A phone's decimal keypad has no minus or colon (iOS): a number that can go below 0, or a time, takes the full keyboard. -->
	<input
		type="text"
		inputmode={min < 0 || read ? 'text' : 'decimal'}
		enterkeyhint="next"
		autocomplete="off"
		class="num"
		class:lg-value={large}
		class:lg-long={large && shown.length > 4}
		value={shown}
		{placeholder}
		{disabled}
		aria-label="{label}{unit ? `, ${unit}` : ''}"
		aria-invalid={bad}
		aria-describedby={bad || caption !== undefined ? `${id}-c` : undefined}
		onfocus={(e) => e.currentTarget.select()}
		oninput={(e) => input(e.currentTarget.value)}
		onblur={() => {
			if (!bad) typed = null;
		}}
		onkeydown={keydown}
	/>
	{@render button(step, '+', 'more')}
</div>
{#if bad || caption !== undefined}<p class="value-caption meta" id="{id}-c">{bad ? (read ? 'Type a time, such as 36:45, 1:02:30 or 36.5.' : min < 0 ? 'Type a number, such as 62.5 or -3.' : 'Type a number of 0 or more, such as 62.5.') : caption}</p>{/if}

<style>
	p {
		margin: 0;
	}
</style>
