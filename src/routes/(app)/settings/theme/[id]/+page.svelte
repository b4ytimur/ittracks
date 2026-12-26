<script lang="ts">
	// A theme of your own, in the editor (Settings › Look › Theme › Edit). The preview shows it on Today, Stats or a sheet,
	// light, dark or both side by side (on a wide screen), and the page around it stays in the theme in use until this one
	// is. Each colour has a row: its swatch opens a picker under it (any colour, a hex, nine shades of it, the same colour
	// in the other themes), and Back to the first theme's puts it back. Each of the four has a lock: Suggest the rest picks
	// the ones that aren't locked to go with the ones that are. Lines under the four keys say what doesn't read, each with
	// its fix; nothing is blocked. Under the colours, the ground: its pattern, grain, corners, dust, shadows and rounding.
	// Colours, the ground and the name save as they are made, without the band; Use this theme, Suggest the rest,
	// Duplicate, Delete and Work out say so in it, with Undo. While it is in use, the page takes each change as it is made.
	import { goto } from '$app/navigation';
	import { onDestroy, onMount, untrack } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Segmented from '#lib/ui/Segmented.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import type { Way } from '#lib/ui/MenuButton.svelte';
	import { NO_ANSWER, saveSetting } from '#lib/settings/save.ts';
	import type { SettingsSet } from '#lib/server/settings-patch.ts';
	import { showError } from '#lib/toast.svelte.ts';
	import Preview, { type Screen } from '#lib/themes/Preview.svelte';
	import { checks, coloursOf, FOLLOWS, GROUPS, groundOf, harmonyOf, HEX, isKey, KEYS, mix, NAME, toneOf, type Check, type Colour, type Colours, type Ground, type Key, type Mode } from '#lib/themes/model.ts';
	import { PRESETS } from '#lib/themes/presets.ts';
	import { copyOf, defOf, inBase, isKept, isMine, keptOf, MAX_THEMES, NAME_MAX, otherMode, readableColour, shownName, themeById, unique, withBack, withColour, withGround, withLock, withSuggestion, withWorkedOut, type CustomTheme } from '#lib/themes/custom.ts';
	import { live, paintSaved, paintTheme } from '#lib/themes/live.svelte.ts';
	import { wideQuery } from '#lib/wide.ts';
	import { keepFocus } from '#lib/ui/focus.ts';

	let { data } = $props();

	const clone = <T,>(x: T): T => JSON.parse(JSON.stringify(x));
	const saved = $derived(data.themes.find((t) => t.id === data.id) ?? null);
	// What the editor shows: the saved theme, or ahead of it while a change waits to be saved or is being saved, so
	// the server's answer to an earlier change never takes a later one back.
	let draft = $state<CustomTheme | null>(untrack(() => saved && clone(saved)));
	let timer: ReturnType<typeof setTimeout> | undefined;
	let sending = 0;
	let leaving = false;
	// The look as the server last said it, for a save that ends after the page is gone (its data is the next page's then).
	let last: Required<Pick<SettingsSet, 'theme' | 'scheme' | 'themes'>> = untrack(() => ({ theme: data.theme, scheme: data.scheme, themes: data.themes }));
	let gone = false;
	const ahead = () => leaving || timer !== undefined || sending > 0;
	$effect.pre(() => {
		last = { theme: data.theme, scheme: data.scheme, themes: data.themes };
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
		sugN = null;
		if (v === 'both') both = true;
		else {
			both = false;
			edit = v;
		}
		pick = null;
	}
	function forMode(v: Mode) {
		if (v !== edit) sugN = null;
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
		gone = true;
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
		const why = await saveSetting(body, () => Object.fromEntries(Object.keys(body).map((k) => [k, last[k as keyof typeof last]])) as SettingsSet, said);
		if (!why && gone) last = { ...last, ...body } as typeof last;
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
		queued = save(() => ({ themes: (last.themes ?? []).map((t) => (t.id === d.id ? d : t)) }), '').finally(() => {
			sending--;
			if (!gone && !ahead()) draft = saved && clone(saved);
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
		// The button goes: focus goes to what says so in its place.
		void act(() => ({ theme: data.id }), `${name} is in use.`).then(() => keepFocus('.te-in-use'));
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
	const setColour = (c: Colour, hex: string) => {
		if (!draft) return;
		if (isKey(c)) sugN = null;
		change(withColour(draft, edit, c, hex));
	};
	const back = (c: Colour) => {
		if (!draft) return;
		if (isKey(c)) sugN = null;
		change(withBack(draft, edit, c));
	};

	// ----- Suggest the rest -----
	// Each of the four is kept or open: a colour you picked is kept, one the first theme had or one suggested is open,
	// until its lock says otherwise. Suggest picks the open ones, the next way round each time (model.ts' HARMONIES).
	let sugN = $state<number | null>(null);
	/** "Page", "Page and Accent", "Page, Card and Text". */
	const names = (ks: Key[]) => (ks.length < 2 ? ks.map((k) => NAME[k]).join('') : `${ks.slice(0, -1).map((k) => NAME[k]).join(', ')} and ${NAME[ks[ks.length - 1]]}`);
	const keptNow = $derived(draft ? keptOf(draft, edit) : null);
	const openKeys = $derived(keptNow ? KEYS.filter((k) => !keptNow[k]) : []);
	const keptKeys = $derived(keptNow ? KEYS.filter((k) => keptNow[k]) : []);
	const sugNote = $derived(
		!openKeys.length
			? 'All four are locked. Open a lock to have that colour suggested.'
			: sugN !== null
				? `This one: ${harmonyOf(sugN).name}, ${harmonyOf(sugN).say}.`
				: keptKeys.length
					? `Keeps your ${names(keptKeys)} and picks ${names(openKeys)} to go with ${keptKeys.length > 1 ? 'them' : 'it'}.`
					: 'Picks all four. Lock a colour to keep it.'
	);
	function suggestRest() {
		if (!draft || !openKeys.length) return;
		const n = sugN === null ? 0 : sugN + 1;
		const out = withSuggestion(draft, edit, n);
		sugN = n;
		pick = null;
		clearTimeout(timer);
		timer = undefined;
		draft = out.theme;
		void act(() => ({ themes: data.themes.map((t) => (t.id === out.theme.id ? out.theme : t)) }), `Suggested ${names(out.open)}${out.kept.length ? ` to go with your ${names(out.kept)}` : ''}: ${out.harmony.name}.`);
	}
	const lock = (k: Key) => draft && change(withLock(draft, edit, k, !isKept(draft, edit, k)));

	// ----- The ground -----
	const ground = $derived(draft ? groundOf(draft) : null);
	const setGround = <K extends keyof Ground>(part: K, value: Ground[K]) => draft && change(withGround(draft, part, value));
	const OFF_ON: { value: 'off' | 'on'; label: string }[] = [
		{ value: 'off', label: 'Off' },
		{ value: 'on', label: 'On' }
	];
	const MODES_BOTH: Mode[] = ['light', 'dark'];
	const depthOf = (m: Mode) => (colours && toneOf(colours[m].page) === 'light' ? 'soft' : 'deep');
	const shadowNote = $derived.by(() => {
		if (!ground) return '';
		if (ground.shadows === 'flat') return 'No shadows: each card has a line round its edge.';
		if (ground.shadows !== 'page') return `${ground.shadows === 'soft' ? 'Soft' : 'Deep'} in light and dark.`;
		const said = 'Soft on a light page, deep on a dark one.';
		const odd = MODES_BOTH.filter((m) => depthOf(m) !== (m === 'light' ? 'soft' : 'deep'));
		if (odd.length === 2) return `${said} Light’s page is dark and dark’s is light, so light’s are deep and dark’s soft.`;
		if (odd.length === 1) return `${said} ${odd[0] === 'light' ? 'Light’s page is dark, so its shadows are deep' : 'Dark’s page is light, so its shadows are soft'}.`;
		return said;
	});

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
		const all = checks(t, d.min, groundOf(d));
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

	// ----- The preview held at the top of a narrow page: what takes focus scrolls clear of it -----
	let previewHeight = $state(0);
	const held = new MediaQuery('(max-width: 63.999rem) and (min-height: 40rem)');
	$effect(() => {
		if (!held.current || !previewHeight) return;
		const page = document.documentElement;
		page.style.scrollPaddingTop = `calc(${previewHeight}px + var(--space-group))`;
		return () => void page.style.removeProperty('scroll-padding-top');
	});

	// ----- One colour's picker -----
	let pick = $state<{ c: Colour; at: 'keys' | 'every' } | null>(null);
	let hexText = $state('');
	/** Left with something in the Hex field that isn't a colour: it says so, and the colour stays as it was. */
	let hexWrong = $state(false);
	function open(c: Colour, at: 'keys' | 'every') {
		if (pick?.c === c && pick.at === at) pick = null;
		else {
			pick = { c, at };
			hexText = (te?.[c] ?? '').toUpperCase();
			hexWrong = false;
		}
	}
	/** Done with a colour: focus goes back to the swatch that opened it. */
	function donePicking(c: Colour) {
		pick = null;
		void keepFocus(`.te-swatch[data-colour="${c}"]`);
	}
	function choose(hex: string) {
		if (!pick) return;
		hexText = hex.toUpperCase();
		hexWrong = false;
		setColour(pick.c, hex);
	}
	const hexOf = (x: string) => (x.trim().startsWith('#') ? x.trim() : `#${x.trim()}`).toLowerCase();
	function typed(x: string) {
		hexText = x;
		const h = hexOf(x);
		if (!HEX.test(h)) return;
		hexWrong = false;
		if (pick) setColour(pick.c, h);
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
		if (isKey(c) && d[edit].sug?.[c]) return 'suggested';
		if (isMine(d, edit, c)) return 'yours';
		if (isKey(c)) return '';
		if (d[edit].inh[c] !== undefined) return `${d.fromName}’s`;
		return FOLLOWS[c] ? `follows ${FOLLOWS[c]}` : '';
	}
	const others = GROUPS.map(([g, rows]) => ({ name: g, rows: rows.map((r) => r[0]).filter((c) => !isKey(c)) })).filter((g) => g.rows.length);
	const otherCount = others.reduce((n, g) => n + g.rows.length, 0);
</script>

<!-- Closed or reloaded within the moment a change waits: it goes now. -->
<svelte:window onpagehide={() => timer !== undefined && void flush()} />

{#if !draft || !te || !fails || !colours}
	<TitleLine title="Not here" back={{ href: '/settings?g=look#theme', label: 'Settings' }} />
	<EmptyState text="This theme isn’t here any more: it was deleted, maybe on another device. Your themes are in Settings › Look › Theme." />
{:else}
	<TitleLine title={name} back={{ href: '/settings?g=look#theme', label: 'Settings' }} more={ways} {hint} />
	<div class="page-cols te-cols">
		<div class="page-main te-preview" bind:offsetHeight={previewHeight}>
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
					<p class="te-in-use" tabindex="-1"><span class="te-tick" aria-hidden="true">✓</span>In use</p>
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
				<div class="te-suggest">
					<button type="button" disabled={!openKeys.length} onclick={suggestRest}
						><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" aria-hidden="true"
							><path d="M8 1.75v2.5M8 11.75v2.5M1.75 8h2.5M11.75 8h2.5M3.6 3.6l1.75 1.75M10.65 10.65l1.75 1.75M3.6 12.4l1.75-1.75M10.65 5.35l1.75-1.75" /></svg
						>{sugN === null ? 'Suggest the rest' : 'Another suggestion'}</button
					>
					<p class="field-hint meta">{sugNote}</p>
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
			{#if ground}
				<section class="card te-card" aria-labelledby="te-ground">
					<div>
						<h2 id="te-ground" class="te-h">The ground and shadows</h2>
						<p class="field-hint meta">The same in light and dark. The preview shows each as you choose it.</p>
					</div>
					{@render groundRow('Pattern', [{ value: 'none', label: 'None' }, { value: 'dots', label: 'Dots' }, { value: 'grid', label: 'Grid' }], ground.pattern, (v) => setGround('pattern', v), 'Behind everything, in the Dots colour.')}
					{@render groundRow('Grain', OFF_ON, ground.grain ? 'on' : 'off', (v) => setGround('grain', v === 'on'), 'A fine texture over the page and the cards, like paper.')}
					{@render groundRow('Corners', OFF_ON, ground.corners ? 'on' : 'off', (v) => setGround('corners', v === 'on'), 'The page darkens a little toward the window’s corners.')}
					{@render groundRow('Dust', OFF_ON, ground.dust ? 'on' : 'off', (v) => setGround('dust', v === 'on'), 'Specks drifting slowly up behind the page. Any device can stop them for itself, in Look › Dust on the ground.')}
					{@render groundRow('Shadows', [{ value: 'page', label: 'As the page' }, { value: 'flat', label: 'Flat' }, { value: 'soft', label: 'Soft' }, { value: 'deep', label: 'Deep' }], ground.shadows, (v) => setGround('shadows', v), shadowNote)}
					{@render groundRow('Corners of cards', [{ value: 'square', label: 'Square' }, { value: 'round', label: 'Round' }, { value: 'rounder', label: 'Rounder' }], ground.round, (v) => setGround('round', v), 'Cards, sheets and controls: 4, 10 or 16 at the corner.')}
				</section>
			{/if}
		</aside>
	</div>
{/if}

{#snippet groundRow<V extends string>(label: string, options: { value: V; label: string }[], value: V, onchange: (v: V) => void, note: string)}
	<div class="field">
		<span class="label">{label}</span>
		<Segmented {options} {value} {label} {onchange} />
		<p class="field-hint meta">{note}</p>
	</div>
{/snippet}

{#snippet row(d: CustomTheme, c: Colour, at: 'keys' | 'every')}
	{@const hex = te![c]}
	{@const note = noteOf(d, c)}
	{@const picking = pick?.c === c && pick.at === at}
	<div class="te-row">
		<button type="button" class="te-swatch" data-colour={c} style:background={hex} aria-label="{NAME[c]}, {hex.toUpperCase()}. Change" aria-expanded={picking} onclick={() => open(c, at)}></button>
		<span class="te-what"><span class="te-name">{NAME[c]}</span><span class="te-hex meta"><span>{hex.toUpperCase()}</span>{#if note}<span>· {note}</span>{/if}</span></span>
		{#if isMine(d, edit, c)}<button type="button" class="quiet te-back" onclick={() => back(c)}>{inBase(d, edit, c) ? `Back to ${d.fromName}’s` : 'Put it back'}</button>{/if}
		{#if at === 'keys' && isKey(c)}
			{@const kept = isKept(d, edit, c)}
			<button type="button" class="quiet te-lock" aria-pressed={kept} aria-label="Keep {NAME[c]} when suggesting" title={kept ? `${NAME[c]} is kept when suggesting` : `${NAME[c]} can be suggested`} onclick={() => lock(c)}
				><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
					><rect x="3" y="7" width="10" height="7" rx="1.5" />{#if kept}<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" />{:else}<path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" transform="rotate(-28 5.5 7) translate(0 -1)" />{/if}</svg
				></button
			>
		{/if}
	</div>
	{#if picking}
		<div class="te-pick" role="group" aria-label={NAME[c]}>
			<div class="te-pick-top">
				<input type="color" class="te-any" value={hex} aria-label="{NAME[c]}: any colour" oninput={(e) => choose(e.currentTarget.value)} />
				<label class="te-hexf"><span class="meta">Hex</span><input type="text" value={hexText} spellcheck="false" autocomplete="off" maxlength="7" aria-invalid={hexWrong ? 'true' : undefined} aria-describedby={hexWrong ? 'te-hex-wrong' : undefined} oninput={(e) => typed(e.currentTarget.value)} onchange={() => (hexWrong = !HEX.test(hexOf(hexText)))} /></label>
				<button type="button" class="te-done" onclick={() => donePicking(c)}>Done</button>
			</div>
			{#if hexWrong}<p class="error meta" id="te-hex-wrong" role="alert">Not a colour: a hex has six digits, such as #2563EB. {NAME[c]} stays {hex.toUpperCase()}.</p>{/if}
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
			position: static;
			z-index: var(--z-sticky);
			margin-inline: calc(-1 * var(--space-group));
			padding: var(--space-inline) var(--space-group);
			border-block-end: 1px solid var(--line);
			background: var(--surface-page);
		}
		/* Held at the top only where it leaves room for the colours: not zoomed in, with large text or a phone on its side. */
		@media (min-height: 40rem) {
			.te-preview {
				position: sticky;
				inset-block-start: 0;
			}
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
	.te-hex > span {
		overflow: hidden;
		white-space: nowrap;
		text-overflow: ellipsis;
	}
	/* The hex, then its note: the note goes under the hex when the two don't fit on a line. */
	.te-hex {
		display: flex;
		flex-wrap: wrap;
		column-gap: 0.3em;
		color: var(--ink-muted);
		font-variant-numeric: tabular-nums;
	}
	.te-back {
		flex: none;
	}
	/* A key's lock for Suggest the rest: a padlock, shut while the colour is kept. */
	.te-lock {
		flex: none;
		min-inline-size: var(--target-min);
	}
	.te-suggest {
		display: grid;
		justify-items: start;
		gap: var(--space-tight);
	}
	.te-suggest > p,
	.te-h + p {
		margin: 0;
	}
	/* An h2 as every section's, without its margins: the card's gap sets the space. */
	.te-h {
		margin: 0;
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
	.te-pick > :is(.field-hint, .error) {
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
	.te-cols > .page-side {
		display: grid;
		align-content: start;
		gap: var(--space-group);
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
