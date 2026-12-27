<script lang="ts">
	// Settings › Look › Theme: light or dark, then the themes as tiles, each showing itself light and dark, and under them
	// yours, each with Edit, ending in New theme. A pick paints the page at once and saves with the account, with Undo.
	// The thirteen never change; a theme of your own starts from the one in use and opens in the editor
	// (/settings/theme/[id]), not yet in use.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { goto } from '$app/navigation';
	import Segmented from '#lib/ui/Segmented.svelte';
	import { NO_ANSWER, saveSetting } from '#lib/settings/save.ts';
	import { SCHEME_WORDS } from '#lib/settings/lines.ts';
	import type { SettingsSet } from '#lib/server/settings-patch.ts';
	import { showError } from '#lib/toast.svelte.ts';
	import { coloursOf, type Scheme } from '#lib/themes/model.ts';
	import { PRESETS } from '#lib/themes/presets.ts';
	import { copyOf, defOf, MAX_THEMES, shownName, themeById, unique, type AnyTheme, type CustomTheme } from '#lib/themes/custom.ts';
	import { paintSaved, paintScheme, paintTheme } from '#lib/themes/live.svelte.ts';

	let { theme, scheme, themes, problem = $bindable('') }: { theme: string; scheme: Scheme; themes: CustomTheme[]; problem?: string } = $props();
	const phone = readPhone();

	const active = $derived(themeById(theme, themes));
	const full = $derived(themes.length >= MAX_THEMES);
	const SCHEMES: { value: Scheme; label: string }[] = [
		{ value: 'device', label: 'As this device' },
		{ value: 'light', label: 'Light' },
		{ value: 'dark', label: 'Dark' }
	];

	/** Save it, with the band's Undo. '' when saved; a missing answer goes to the band with Try again, the server's reason to the line. */
	async function save(set: SettingsSet, said: string): Promise<string> {
		problem = '';
		const now: SettingsSet = { theme, scheme, themes };
		const why = await saveSetting(set, () => Object.fromEntries(Object.keys(set).map((k) => [k, now[k as keyof SettingsSet]])) as SettingsSet, said);
		if (why === NO_ANSWER) showError(why, () => save(set, said));
		else problem = why;
		return why;
	}
	async function pick(t: AnyTheme) {
		if (t.id === theme) return;
		paintTheme(t.id, defOf(t));
		await save({ theme: t.id }, `${shownName(t)} is in use.`);
		paintSaved();
	}
	async function pickScheme(v: Scheme) {
		paintScheme(v);
		await save({ scheme: v }, `The app is ${SCHEME_WORDS[v]}`);
		paintSaved('scheme');
	}
	async function make() {
		if (full) return;
		const c = copyOf(active, unique(themes, 'My theme'));
		if (!(await save({ themes: [...themes, c] }, `${c.name} is made from ${shownName(active)}. It isn’t in use yet.`))) await goto(`/settings/theme/${c.id}`);
	}
	/** A tile's picture: the theme light on the left, dark on the right, each a page with a card on it. */
	const halves = (t: AnyTheme) => (['light', 'dark'] as const).map((m) => coloursOf(defOf(t), m));
</script>

{#snippet presets()}
	<div class="th-tiles">
		{#each PRESETS as t (t.id)}{@render tile(t)}{/each}
	</div>
{/snippet}
{#snippet own()}
	<div class="th-tiles" role="group" aria-labelledby="th-yours">
		{#each themes as t (t.id)}
			<div class="th-mine">
				{@render tile(t)}
				<a class="th-edit quiet" href="/settings/theme/{t.id}">Edit<span class="vh"> {shownName(t)}</span></a>
			</div>
		{/each}
		<button type="button" class="th-tile th-new" aria-disabled={full} aria-describedby={full ? 'th-full' : undefined} onclick={make}>
			<span class="th-sw th-plus" aria-hidden="true">+</span>
			<span class="th-name">New theme</span>
			<span class="th-from">from {shownName(active)}</span>
		</button>
	</div>
	{#if full}<p class="field-hint meta" id="th-full">{MAX_THEMES} is as many as there can be. Delete one of yours to make another.</p>{/if}
	<p class="field-hint meta">The thirteen stay as they are. A theme of your own starts from the one in use: change any of its colours, rename it, and see it on Today, Stats and a sheet as you go.</p>
{/snippet}

{#if phone.current}
	<SheetPart name="Light or dark"><Segmented options={SCHEMES} value={scheme} label="Light or dark" onchange={pickScheme} /></SheetPart>
	<SheetPart name="Theme">{@render presets()}</SheetPart>
	<SheetPart name="Yours" blocks><p class="vh" id="th-yours">Yours</p>{@render own()}</SheetPart>
{:else}
<div class="field">
	<span class="label" id="th-scheme">Light or dark</span>
	<Segmented options={SCHEMES} value={scheme} label="Light or dark" onchange={pickScheme} />
</div>
<fieldset class="field th-set">
	<legend class="label">Theme</legend>
	{@render presets()}
	<p class="label th-yours" id="th-yours">Yours</p>
	{@render own()}
</fieldset>
{/if}

{#snippet tile(t: AnyTheme)}
	<label class="th-tile" title={'line' in t ? t.line : undefined}>
		<input class="vh" type="radio" name="theme" value={t.id} checked={t.id === theme} onchange={() => pick(t)} />
		<span class="th-sw" aria-hidden="true">
			{#each halves(t) as c, i (i)}
				<span class="th-half" style:background={c.page}><span class="th-card" style:background={c.card} style:border-color={c.line}><span class="th-text" style:background={c.text}></span><span class="th-dot" style:background={c.accent}></span></span></span>
			{/each}
		</span>
		<span class="th-name">{shownName(t)}</span>
		{#if 'base' in t}<span class="th-from">from {t.fromName}</span>{/if}
	</label>
{/snippet}

<style>
	.th-set {
		border: 0;
		margin: 0;
		padding: 0;
		min-inline-size: 0;
	}
	.th-set > legend {
		padding: 0;
	}
	.th-tiles {
		display: grid;
		grid-template-columns: repeat(auto-fill, minmax(6.5rem, 1fr));
		gap: var(--space-inline);
		margin-block-start: var(--space-tight);
	}
	.th-yours {
		margin-block-start: var(--space-group);
	}
	/* A tile: the theme's picture, its name and, for yours, what it started from. Chosen, the one chosen look. */
	.th-tile {
		display: grid;
		align-content: start;
		gap: var(--space-tight);
		margin: 0;
		padding: var(--space-tight);
		border: 1px solid var(--line);
		border-radius: var(--radius-control);
		background: var(--surface-raised);
		color: var(--ink);
		font: inherit;
		text-align: start;
		cursor: pointer;
	}
	/* In a phone's sheet too the name stands under the picture, not beside it as a circle's words do. */
	:global(.sheet-body) .th-tile.th-tile {
		display: grid;
		gap: var(--space-tight);
		padding: var(--space-tight);
	}
	:global(.sheet-body) .th-edit {
		min-block-size: var(--target-touch);
		align-content: center;
	}
	.th-tile:has(> input:checked) {
		box-shadow: var(--chosen-shadow);
	}
	.th-tile:has(> input:checked) > .th-name {
		font-weight: 600;
	}
	.th-tile:has(> input:focus-visible),
	.th-new:focus-visible {
		outline: var(--focus-width) solid var(--focus-ring);
		outline-offset: var(--focus-width);
	}
	@media (hover: hover) {
		.th-tile:hover {
			border-color: var(--line-control);
		}
	}
	.th-sw {
		display: flex;
		block-size: 2.75rem;
		border: 1px solid var(--line);
		border-radius: var(--radius-inset);
		overflow: hidden;
	}
	.th-half {
		flex: 1;
		display: grid;
		place-items: center;
	}
	.th-card {
		display: flex;
		align-items: center;
		gap: var(--space-tight);
		inline-size: 70%;
		block-size: 55%;
		padding-inline: var(--space-tight);
		border: 1px solid;
		border-radius: var(--radius-mark);
	}
	.th-text {
		flex: 1;
		block-size: 3px;
		border-radius: var(--radius-indicator);
	}
	.th-dot {
		inline-size: 6px;
		block-size: 6px;
		border-radius: 50%;
	}
	.th-name {
		font-size: var(--font-size-label);
		overflow-wrap: anywhere;
	}
	.th-from {
		margin-block-start: calc(-1 * var(--space-tight));
		font-size: var(--font-size-note);
		color: var(--ink-muted);
	}
	.th-mine {
		display: grid;
		align-content: start;
		gap: var(--space-tight);
	}
	.th-edit {
		justify-self: start;
		font-size: var(--font-size-meta);
	}
	/* New theme: the add slot's dashes (AddSlot), shaped like the tiles it ends. */
	.th-new {
		border-style: dashed;
		background: none;
	}
	.th-new[aria-disabled='true'] {
		cursor: not-allowed;
	}
	.th-plus {
		place-items: center;
		display: grid;
		border-style: dashed;
		color: var(--ink-muted);
		font-size: var(--font-size-section-title);
	}
	@media (forced-colors: active) {
		.th-tile:has(> input:checked) {
			outline: var(--chosen-width) solid Highlight;
			outline-offset: calc(-1 * var(--chosen-width));
		}
	}
</style>
