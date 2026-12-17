<script lang="ts">
	// A theme of your own, in the editor (Settings › Look › Theme › Edit). The preview shows it on Today, Stats or a sheet,
	// light, dark or both side by side (on a wide screen), and the page around it stays in the theme in use until this one
	// is. Each colour has a row: its swatch opens a picker under it (any colour, a hex, nine shades of it, the same colour
	// in the other themes), and Back to the first theme's puts it back. Lines under the four keys say what doesn't read,
	// each with its fix; nothing is blocked. Colours and the name save as they are made, without the band; Use this theme,
	// Duplicate, Delete and Work out say so in it, with Undo. While it is in use, the page takes each change as it is made.
	import { goto } from '$app/navigation';
	import { onDestroy, onMount, untrack } from 'svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import type { Way } from '#lib/ui/MenuButton.svelte';
	import { NO_ANSWER, saveSetting } from '#lib/settings/save.ts';
	import type { SettingsSet } from '#lib/server/settings-patch.ts';
	import { showError } from '#lib/toast.svelte.ts';
	import Preview, { type Screen } from '#lib/themes/Preview.svelte';
	import { checks, coloursOf, FOLLOWS, GROUPS, HEX, isKey, KEYS, mix, NAME, type Check, type Colour, type Colours, type Mode } from '#lib/themes/model.ts';
	import { PRESETS } from '#lib/themes/presets.ts';
	import { copyOf, defOf, inBase, isMine, MAX_THEMES, NAME_MAX, otherMode, readableColour, shownName, themeById, unique, withBack, withColour, withWorkedOut, type CustomTheme } from '#lib/themes/custom.ts';
	import { live, paintSaved, paintTheme } from '#lib/themes/live.svelte.ts';
	import { wideQuery } from '#lib/wide.ts';

	let { data } = $props();

	const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
	const saved = $derived(data.themes.find((t) => t.id === data.id) ?? null);
	// What the editor shows: the saved theme, or ahead of it while a change waits to be saved or is being saved, so
	// the server's answer to an earlier change never takes a later one back.
	let draft = $state<CustomTheme | null>(untrack(() => saved && clone(saved)));
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sending = 0;
	let leaving = false;
	const ahead = () => leaving || timer !== undefined || sending > 0;
	$effect.pre(() => {
		const s = saved;
		untrack(() => {
			if (!ahead()) draft = s && clone(s);
		});
	});

	const inUse = $derived(data.theme === data.id);
	const name = $derived(draft ? shownName(draft) : 'Not here');
	const min = $derived(draft?.min ?? 4.5);
	const full = $derived(data.themes.length >= MAX_THEMES);

	// ----- Which mode, which screen -----
	// The controls edit one mode; the preview shows it, or both side by side on a wide screen. The device's own mode
	// first, once the browser can say.
	let edit = $state<Mode>(untrack(() => (data.scheme === 'dark' ? 'dark' : 'light')));
	onMount(() => {
		if (data.scheme === 'device' && matchMedia('(prefers-color-scheme: dark)').matches) edit = 'dark';
	});
	const other = $derived(otherMode(edit));
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	let both = $state(true);
	const shown = $derived<Mode[]>(both && wide.current ? ['light', 'dark'] : [edit]);
	let screen = $state<Screen>('today');
	const MODE_WORD: Record<Mode, string> = { light: 'Light', dark: 'Dark' };
	const SCREENS: { value: Screen; label: string }[] = [
		{ value: 'today', label: 'Today' },
		{ value: 'stats', label: 'Stats' },
		{ value: 'sheet', label: 'A sheet' }
	];
	const FORS: { value: Mode; label: string }[] = [
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];
	const SHOWS: { value: Mode | 'both'; label: string }[] = [...FORS, { value: 'both', label: 'Both' }];
	function showMode(v: Mode | 'both') {
		if (v === 'both') both = true;
		else {
			both = false;
			edit = v;
		}
		pick = null;
	}
	function forMode(v: Mode) {
		edit = v;
		pick = null;
	}

	// ----- The page in it, while it is in use -----
	$effect(() => {
		const d = draft;
		if (d && inUse) paintTheme(d.id, defOf(d));
		else untrack(() => live.id === data.id && !leaving && paintSaved());
	});
	onDestroy(() => {
		// What is still to be saved goes now; the page keeps it painted until the server has it.
		if (timer !== undefined) void flush().then(() => paintSaved());
		else if (sending) void queued.then(() => paintSaved());
		else paintSaved();
	});

	// ----- Saving -----
	let problem = $state('');
	/** Save it, with the band's Undo when it says something. '' when saved; no answer goes to the band with Try again. */
	async function save(set: () => SettingsSet, said: string): Promise<string> {
		problem = '';
		const body = set();
		const now = (): SettingsSet => ({ theme: data.theme, scheme: data.scheme, themes: data.themes });
		const why = await saveSetting(body, () => Object.fromEntries(Object.keys(body).map((k) => [k, now()[k as keyof SettingsSet]])) as SettingsSet, said);
		if (why === NO_ANSWER) showError(why, () => save(set, said));
		else problem = why;
		return why;
	}
	let queued: Promise<unknown> = Promise.resolve();
	/** A change to the theme, saved a moment after the last one, without the band. */
	function change(next: CustomTheme) {
		draft = next;
		clearTimeout(timer);
		timer = setTimeout(() => void flush(), 400);
	}
	/** Save what is waiting now, and answer once every save of this page is done. */
	function flush(): Promise<unknown> {
		clearTimeout(timer);
		timer = undefined;
		const d = draft;
		if (!d) return queued;
		sending++;
		queued = save(() => ({ themes: data.themes.map((t) => (t.id === d.id ? d : t)) }), '').finally(() => {
			sending--;
			if (!ahead()) draft = saved && clone(saved);
		});
		return queued;
	}
	/** One of the acts the band says: what waits is saved first, so the act is made over it. */
	async function act(set: () => SettingsSet, said: string): Promise<string> {
		if (timer !== undefined || sending) await flush();
		return save(set, said);
	}

	function useIt() {
		if (!draft) return;
		paintTheme(draft.id, defOf(draft));
		void act(() => ({ theme: data.id }), `${name} is in use.`);
	}
	async function duplicate() {
		if (!draft) return;
		if (full) return void (problem = `${MAX_THEMES} is as many as there can be. Delete one of yours to make another.`);
		const was = name;
		const c = copyOf(draft, unique(data.themes, `${was} copy`.slice(0, NAME_MAX)));
		if (!(await act(() => ({ themes: [...data.themes, c] }), `This is ${c.name}. ${was} is as it was.`))) await goto(`/settings/theme/${c.id}`);
	}
	async function remove() {
		if (!draft) return;
		const was = name;
		const id = data.id;
		const to = themeById(draft.fromId);
		const using = inUse;
		leaving = true;
		if (using) paintTheme(to.id, defOf(to));
		const why = await act(() => ({ themes: data.themes.filter((t) => t.id !== id), ...(using ? { theme: to.id } : {}) }), `Deleted ${was}.${using ? ` ${shownName(to)} is in use.` : ''}`);
		if (why) {
			leaving = false;
			if (using) paintSaved();
			draft = saved && clone(saved);
			return;
		}
		await goto('/settings?g=look#theme');
	}
	function workOut() {
		if (!draft) return;
		const from = edit;
		const next = withWorkedOut(draft, from);
		clearTimeout(timer);
		timer = undefined;
		draft = next;
		if (!both || !wide.current) edit = otherMode(from);
		void act(() => ({ themes: data.themes.map((t) => (t.id === next.id ? next : t)) }), `${MODE_WORD[otherMode(from)]} worked out from ${from}.`);
	}
	const ways = $derived<Way[]>(draft ? [{ label: 'Duplicate', onselect: duplicate }, { label: 'Delete', onselect: remove }] : []);
	const hint = $derived(draft ? `Yours · started from ${draft.fromName} · ${inUse ? 'in use' : 'not in use'}${min > 4.5 ? ` · words need ${min} to 1` : ''}` : '');

	// ----- Colours -----
	const colours = $derived<Record<Mode, Colours> | null>(draft ? { light: coloursOf(defOf(draft), 'light'), dark: coloursOf(defOf(draft), 'dark') } : null);
	const te = $derived(colours?.[edit] ?? null);
	const setColour = (c: Colour, hex: string) => draft && change(withColour(draft, edit, c, hex));
	const back = (c: Colour) => draft && change(withBack(draft, edit, c));

	/** What a check names: "Quiet text on page", or the words on a fill alone. */
	const pair = (c: Check) => (c.fg === 'onAccent' || c.fg === 'onGood' ? NAME[c.fg] : `${NAME[c.fg]} on ${NAME[c.bg].toLowerCase()}`);
	const ratio = (r: number) => r.toFixed(1);
	interface Fail {
		fg: Colour;
		text: string;
		act: string;
		fix: (() => void) | null;
	}
	/** One line for each colour that doesn't read, at its worst, with the fix: a colour that reads on everything it sits on, or else the ground back. */
	function failsOf(d: CustomTheme, mode: Mode, t: Colours): { all: Check[]; list: Fail[] } {
		const all = checks(t, mode, d.min, d.plain);
		const worst = new Map<Colour, Check>();
		for (const c of all) {
			const w = worst.get(c.fg);
			if (c.ratio < c.min && (!w || c.ratio < w.ratio)) worst.set(c.fg, c);
		}
		const list = [...worst.values()].map((c): Fail => {
			const on = all.filter((x) => x.fg === c.fg);
			const to = readableColour(d, mode, c.fg);
			const can = to !== null;
			const mine = on.find((x) => isMine(d, mode, x.bg));
			const need = c.min === 3 ? 'an edge needs 3.' : `words need ${c.min}.`;
			return {
				fg: c.fg,
				text: `${pair(c)} reads ${ratio(c.ratio)} to 1; ${need}${can ? '' : ` No colour reads on both ${on.map((x) => NAME[x.bg].toLowerCase()).join(' and ')}: change one of them.`}`,
				act: can ? 'Make it readable' : mine ? `Back to ${d.fromName}’s ${NAME[mine.bg].toLowerCase()}` : '',
				fix: to ? () => setColour(c.fg, to) : mine ? () => back(mine.bg) : null
			};
		});
		return { all, list };
	}
	const fails = $derived(draft && te ? failsOf(draft, edit, te) : null);
	const otherFails = $derived(draft && colours ? failsOf(draft, other, colours[other]).list.length : 0);
	const lowest = $derived(fails?.all.filter((c) => ['text', 'quiet', 'accentText', 'onAccent'].includes(c.fg)).sort((a, b) => a.ratio - b.ratio)[0]);

	// ----- One colour's picker -----
	let pick = $state<{ c: Colour; at: 'keys' | 'every' } | null>(null);
	let hexText = $state('');
	function open(c: Colour, at: 'keys' | 'every') {
		if (pick?.c === c && pick.at === at) pick = null;
		else {
			pick = { c, at };
			hexText = (te?.[c] ?? '').toUpperCase();
		}
	}
	function choose(hex: string) {
		if (!pick) return;
		hexText = hex.toUpperCase();
		setColour(pick.c, hex);
	}
	function typed(x: string) {
		hexText = x;
		const h = (x.trim().startsWith('#') ? x.trim() : `#${x.trim()}`).toLowerCase();
		if (pick && HEX.test(h)) setColour(pick.c, h);
	}
	/** Nine of it, darker to lighter, itself in the middle. */
	const shades = (base: string) => [...[0.6, 0.45, 0.3, 0.15].map((x) => mix(base, '#000000', x)), base, ...[0.15, 0.3, 0.45, 0.6].map((x) => mix(base, '#ffffff', x))];
	/** The same colour in every other theme, in this mode. */
	const kin = (c: Colour) =>
		[...PRESETS, ...data.themes.filter((t) => t.id !== data.id)].map((t) => ({ name: shownName(t), hex: coloursOf(defOf(t), edit)[c] }));
	/** What this colour is read against, and how well. */
	function figures(c: Colour): string {
		const said = (fails?.all ?? [])
			.filter((x) => x.fg === c || x.bg === c)
			.map((x) => {
				const r = `${ratio(x.ratio)}${x.ratio < x.min ? ` (needs ${x.min})` : ''}`;
				return x.fg === c ? `on ${NAME[x.bg].toLowerCase()} ${r}` : `${(x.fg === 'onAccent' || x.fg === 'onGood' ? NAME[x.fg] : `${NAME[x.fg]} on it`).toLowerCase()} ${r}`;
			});
		return said.length ? `Reads ${said.join(' · ')}.` : 'Nothing is checked against this one.';
	}
	/** What a row says under its name: its hex, then whose it is. */
	function noteOf(d: CustomTheme, c: Colour): string {
		if (isMine(d, edit, c)) return 'yours';
		if (isKey(c)) return '';
		if (d[edit].inh[c] !== undefined) return `${d.fromName}’s`;
		return FOLLOWS[c] ? `follows ${FOLLOWS[c]}` : '';
	}
	const others = GROUPS.map(([g, rows]) => ({ name: g, rows: rows.map((r) => r[0]).filter((c) => !isKey(c)) })).filter((g) => g.rows.length);
	const otherCount = others.reduce((n, g) => n + g.rows.length, 0);
</script>

{#if !draft || !te || !fails || !colours}
	<TitleLine title="Not here" back={{ href: '/settings?g=look#theme', label: 'Settings' }} />
	<EmptyState text="This theme isn’t here any more: it was deleted, maybe on another device. Your themes are in Settings › Look › Theme." />
{:else}
	<TitleLine title={name} back={{ href: '/settings?g=look#theme', label: 'Settings' }} more={ways} {hint} />
	<div class="page-cols te-cols">
		<div class="page-main te-preview">
			<div class="te-bar">
				<Segmented options={SCREENS} value={screen} label="Screen" onchange={(v) => (screen = v)} />
				<span class="te-wide"><Segmented options={SHOWS} value={both ? 'both' : edit} label="Show" onchange={showMode} /></span>
				<span class="te-narrow"><Segmented options={FORS} value={edit} label="Show" onchange={forMode} /></span>
			</div>
			<div class="te-panes" class:te-two={shown.length > 1}>
				{#each shown as m (m)}
					<div class="te-pane">
						{#if shown.length > 1}<p class="te-pane-label meta">{MODE_WORD[m]}{#if m === edit}<span class="te-editing">Editing</span>{/if}</p>{/if}
						<Preview def={defOf(draft)} mode={m} {screen} {name} />
					</div>
				{/each}
			</div>
		</div>
		<aside class="page-side" aria-label="Colours">
			<div class="card te-card">
				<div class="field">
					<label class="label" for="te-name">Name</label>
					<input id="te-name" type="text" value={draft.name} maxlength={NAME_MAX} spellcheck="false" autocomplete="off" oninput={(e) => draft && change({ ...draft, name: e.currentTarget.value.slice(0, NAME_MAX) })} />
				</div>
				{#if inUse}
					<p class="te-in-use"><span class="te-tick" aria-hidden="true">✓</span>In use</p>
				{:else}
					<button type="button" class="primary te-use" onclick={useIt}>Use this theme</button>
				{/if}
				{#if problem}<p class="error meta" role="alert">{problem}</p>{/if}
				<div class="field">
					<span class="label">Colours for</span>
					<Segmented options={FORS} value={edit} label="Colours for" onchange={forMode} />
				</div>
				<div class="te-rows">
					{#each KEYS as c (c)}{@render row(draft, c, 'keys')}{/each}
				</div>
				{#if fails.list.length}
					{#each fails.list as f (f.fg)}
						<div class="notice" data-tone="warn" role="status">
							<div class="notice-text"><p class="label">{f.text}</p></div>
							{#if f.fix}<div class="notice-acts"><button type="button" class="quiet" onclick={f.fix}>{f.act}</button></div>{/if}
						</div>
					{/each}
				{:else if lowest}
					<p class="te-ok meta"><span class="te-tick" aria-hidden="true">✓</span>Every word reads in {edit}. Lowest: {pair(lowest).toLowerCase()}, {ratio(lowest.ratio)} to 1.</p>
				{/if}
				{#if otherFails}
					<p class="field-hint meta">{MODE_WORD[other]} has {otherFails === 1 ? 'a colour that doesn’t' : `${otherFails} colours that don’t`} read. <button type="button" class="link" onclick={() => forMode(other)}>Show {other}</button></p>
				{/if}
				<div class="te-work">
					<button type="button" onclick={workOut}>Work out {other} from {edit}</button>
					<p class="field-hint meta">Replaces {other}’s colours with ones made from {edit}’s four: the same hues, the lightness turned over.</p>
				</div>
				<details class="disclosure te-every">
					<summary class="meta"><span class="chev" aria-hidden="true">›</span><span>The other colours <span class="te-count">{otherCount}</span></span></summary>
					<p class="field-hint meta">Each follows the four above until you set it.</p>
					{#each others as g (g.name)}
						<p class="label te-group">{g.name}</p>
						<div class="te-rows">
							{#each g.rows as c (c)}{@render row(draft, c, 'every')}{/each}
						</div>
					{/each}
				</details>
			</div>
		</aside>
	</div>
{/if}

{#snippet row(d: CustomTheme, c: Colour, at: 'keys' | 'every')}
	{@const hex = te![c]}
	{@const note = noteOf(d, c)}
	{@const picking = pick?.c === c && pick.at === at}
	<div class="te-row">
		<button type="button" class="te-swatch" style:background={hex} aria-label="{NAME[c]}, {hex.toUpperCase()}. Change" aria-expanded={picking} onclick={() => open(c, at)}></button>
		<span class="te-what"><span class="te-name">{NAME[c]}</span><span class="te-hex meta">{hex.toUpperCase()}{note ? ` · ${note}` : ''}</span></span>
		{#if isMine(d, edit, c)}<button type="button" class="quiet te-back" onclick={() => back(c)}>{inBase(d, edit, c) ? `Back to ${d.fromName}’s` : 'Put it back'}</button>{/if}
	</div>
	{#if picking}
		<div class="te-pick" role="group" aria-label={NAME[c]}>
			<div class="te-pick-top">
				<input type="color" class="te-any" value={hex} aria-label="{NAME[c]}: any colour" oninput={(e) => choose(e.currentTarget.value)} />
				<label class="te-hexf"><span class="meta">Hex</span><input type="text" value={hexText} spellcheck="false" autocomplete="off" maxlength="7" oninput={(e) => typed(e.currentTarget.value)} /></label>
				<button type="button" class="te-done" onclick={() => (pick = null)}>Done</button>
			</div>
			<p class="te-pick-label meta">Lighter and darker</p>
			<div class="te-shades">
				{#each shades(hex) as s, i (i)}<button type="button" class="te-shade" style:background={s} aria-pressed={s === hex} aria-label={s.toUpperCase()} title={s.toUpperCase()} onclick={() => choose(s)}></button>{/each}
			</div>
			<p class="te-pick-label meta">In other themes</p>
			<div class="te-shades">
				{#each kin(c) as k, i (i)}<button type="button" class="te-shade" style:background={k.hex} aria-pressed={k.hex === hex} aria-label="{k.name}, {k.hex.toUpperCase()}" title="{k.name}, {k.hex.toUpperCase()}" onclick={() => choose(k.hex)}></button>{/each}
			</div>
			<p class="field-hint meta">{figures(c)}</p>
		</div>
	{/if}
{/snippet}

<style>
	/* The preview, held in view as the colours scroll beside it; on a phone, over them at the top. */
	.te-preview {
		position: sticky;
		inset-block-start: var(--space-group);
		display: grid;
		gap: var(--space-inline);
	}
	.te-bar {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-inline);
	}
	.te-narrow {
		display: none;
	}
	.te-panes {
		display: grid;
		gap: var(--space-group);
	}
	.te-two {
		grid-template-columns: repeat(2, minmax(0, 1fr));
	}
	.te-pane {
		display: grid;
		gap: var(--space-tight);
		min-inline-size: 0;
	}
	.te-pane-label {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		margin: 0;
		color: var(--ink-muted);
		font-weight: 600;
	}
	.te-editing {
		padding-inline: var(--space-inline);
		border-radius: var(--radius-pill);
		box-shadow: var(--chosen-shadow);
		color: var(--ink);
		font-size: var(--font-size-note);
	}
	@media (max-width: 63.999rem) {
		.te-preview {
			inset-block-start: 0;
			z-index: var(--z-sticky);
			margin-inline: calc(-1 * var(--space-group));
			padding: var(--space-inline) var(--space-group);
			border-block-end: 1px solid var(--line);
			background: var(--surface-page);
		}
		.te-wide {
			display: none;
		}
		.te-narrow {
			display: contents;
		}
		.te-cols > .page-side {
			margin-block-start: var(--space-group);
		}
	}
	@media (min-width: 64rem) {
		.te-wide {
			display: contents;
		}
	}

	/* The controls: one card, in the order you'd go. */
	.te-card {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-group);
	}
	.te-card > * {
		margin: 0;
	}
	.te-use {
		justify-self: stretch;
	}
	.te-in-use,
	.te-ok {
		display: flex;
		align-items: baseline;
		gap: var(--space-inline);
	}
	.te-in-use {
		min-block-size: var(--control-md);
		align-items: center;
		font-weight: 600;
	}
	.te-ok {
		color: var(--ink-muted);
	}
	.te-tick {
		color: var(--line-good);
		font-weight: 700;
	}
	.te-rows {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
	}
	.te-row {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		min-block-size: var(--target-touch);
	}
	.te-swatch {
		flex: none;
		inline-size: var(--control-md);
		min-block-size: var(--control-md);
		block-size: var(--control-md);
		padding: 0;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-control);
	}
	.te-swatch[aria-expanded='true'] {
		outline: var(--chosen-width) solid var(--ink);
		outline-offset: var(--chosen-width);
	}
	.te-what {
		flex: 1;
		display: grid;
		min-inline-size: 0;
	}
	.te-name,
	.te-hex {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	.te-hex {
		color: var(--ink-muted);
		font-variant-numeric: tabular-nums;
	}
	.te-back {
		flex: none;
	}

	/* A colour's picker, under its row: a well, as a sheet's wells are. */
	.te-pick {
		display: grid;
		gap: var(--space-inline);
		margin-block-end: var(--space-inline);
		padding: var(--space-group);
		border-radius: var(--radius-control);
		background: var(--surface-sunken);
	}
	.te-pick-top {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: var(--space-inline);
	}
	.te-any {
		inline-size: 3.25rem;
		padding: var(--space-tight);
		cursor: pointer;
	}
	.te-hexf {
		display: inline-flex;
		align-items: center;
		gap: var(--space-inline);
		color: var(--ink-muted);
	}
	.te-hexf > input {
		inline-size: 6.75rem;
		font-variant-numeric: tabular-nums;
	}
	.te-done {
		margin-inline-start: auto;
	}
	.te-pick-label {
		margin: 0;
		color: var(--ink-muted);
		font-weight: 600;
	}
	.te-shades {
		display: grid;
		grid-template-columns: repeat(9, minmax(0, 1fr));
		gap: var(--space-tight);
	}
	.te-shade {
		aspect-ratio: 1;
		min-block-size: 0;
		padding: 0;
		border: 1px solid var(--line-control);
		border-radius: var(--radius-inset);
	}
	.te-shade[aria-pressed='true'] {
		outline: var(--chosen-width) solid var(--ink);
		outline-offset: var(--chosen-width);
	}
	.te-pick > .field-hint {
		margin: 0;
	}

	.te-work {
		display: grid;
		justify-items: start;
		gap: var(--space-tight);
	}
	.te-work > p {
		margin: 0;
	}
	.te-count {
		margin-inline-start: var(--space-inline);
		color: var(--ink-muted);
		font-variant-numeric: tabular-nums;
	}
	.te-group {
		margin-block: var(--space-group) 0;
	}
	@media (forced-colors: active) {
		.te-swatch,
		.te-shade {
			forced-color-adjust: none;
		}
		.te-swatch[aria-expanded='true'],
		.te-shade[aria-pressed='true'] {
			outline-color: Highlight;
		}
	}
</style>
