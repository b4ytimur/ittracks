<script lang="ts">
	// The landing page: a page that can be changed the way the app can. Every dashed word is one to press. The look at the
	// top is the app's own (src/lib/themes), worn by the whole page; the sections below each say one thing the app does.
	import './site.css';
	import { MediaQuery } from 'svelte/reactivity';
	import { barsOf, themeCss } from '../src/lib/themes/css.ts';
	import { groundOf, type Ground, type Scheme, type ThemeDef } from '../src/lib/themes/model.ts';
	import { PRESETS, STONE } from '../src/lib/themes/presets.ts';
	import { inWords, OTHER_COLOURS, PICKED_COLOURS, THEMES } from './facts.ts';
	import { LINKS } from './links.ts';
	import { computerOf, type Computer } from './platform.ts';
	import Asks from './parts/Asks.svelte';
	import Get from './parts/Get.svelte';
	import LeavesOut from './parts/LeavesOut.svelte';
	import Shows from './parts/Shows.svelte';
	import Themes from './parts/Themes.svelte';
	import Tracks from './parts/Tracks.svelte';
	import Word from './parts/Word.svelte';
	import WorksOut from './parts/WorksOut.svelte';

	const GROUNDS: { said: string; pattern: Ground['pattern'] }[] = [{ said: 'dots', pattern: 'dots' }, { said: 'a grid', pattern: 'grid' }, { said: 'nothing', pattern: 'none' }];
	const ROUNDS: Ground['round'][] = ['round', 'rounder', 'square'];
	const after = <T,>(all: readonly T[], now: T) => all[(all.indexOf(now) + 1) % all.length];

	let id = $state(STONE);
	let scheme = $state<Scheme>('device');
	/** What was picked over the theme's own ground; a theme change keeps it. */
	let picked = $state<Partial<Pick<Ground, 'pattern' | 'round'>>>({});

	const theme = $derived(PRESETS.find((p) => p.id === id) ?? PRESETS[0]);
	const def = $derived<ThemeDef>({ ...theme, ground: { ...theme.ground, ...picked } });
	const ground = $derived(groundOf(def));
	const own = $derived(!Object.keys(picked).length);
	const css = $derived(themeCss({ id: own ? id : '', scheme, def }));
	const dark = new MediaQuery('prefers-color-scheme: dark', false);
	const mode = $derived(scheme === 'device' ? (dark.current ? 'dark' : 'light') : scheme);

	let computer = $state<Computer | null>(null);
	$effect(() => {
		computer = computerOf(navigator.userAgent, navigator.maxTouchPoints);
	});
</script>

<svelte:head>
	{#each barsOf({ scheme, def }) as b (b.media)}<meta name="theme-color" content={b.colour} media={b.media} />{/each}
	<!-- Colours only, from the app's own themes (themeCss). -->
	{@html css ? `<style>${css}</style>` : ''}
</svelte:head>

<header class="wide">
	<a class="brand" href="#top" aria-label="ittracks">it<span>tracks</span></a>
	<nav aria-label="Site">
		<a class="more" href={LINKS.server}>Your own server</a>
		<a class="more" href={LINKS.guide}>Guide</a>
		<a href={LINKS.source}>GitHub</a>
		<a class="btn small" href="#get">Get it</a>
	</nav>
</header>

<main id="top">
	<section class="wide first">
		<h1>Change anything.<br />Start with <span class="hold"><button type="button" onclick={() => (id = after(PRESETS, theme).id)} aria-label="this page, change how it looks">this page</button>.</span></h1>
		<div class="under">
			<div class="stack">
				<p class="lead">ittracks is a free habit tracker for your own computer or server. What it tracks, what it shows, what it works out, how it looks: each is a word you press.</p>
				<div class="acts on-computer">
					<a class="btn main" href={LINKS.releases}>Download{computer ? ` for ${computer}` : ''}</a>
					<a class="btn" href={LINKS.server}>Run it on a server</a>
				</div>
				<div class="acts on-phone">
					<a class="btn main" href="#get">How to get it</a>
					<a class="btn" href={LINKS.source}>See the source</a>
				</div>
			</div>
			<div class="pane pad">
				<p class="look">
					This page is <Word word={theme.name} press={() => (id = after(PRESETS, theme).id)} after="," />
					<Word word={mode} press={() => (scheme = mode === 'dark' ? 'light' : 'dark')} after="," />
					on <Word word={GROUNDS.find((g) => g.pattern === ground.pattern)!.said} press={() => (picked.pattern = after(GROUNDS, GROUNDS.find((g) => g.pattern === ground.pattern)!).pattern)} after="," />
					with <Word word={ground.round} press={() => (picked.round = after(ROUNDS, ground.round))} /> cards.
				</p>
				<Themes bind:id />
				<p class="meta">{theme.line} One of {inWords(THEMES)} themes. Or pick {inWords(PICKED_COLOURS)} colours, and the other {OTHER_COLOURS} follow.</p>
			</div>
		</div>
	</section>
	<Tracks />
	<Shows />
	<WorksOut />
	<LeavesOut />
	<Asks />
	<Get {computer} />
</main>

<footer class="wide">
	<span>Free software, AGPL-3.0</span>
	<a href={LINKS.guide}>Guide</a>
	<a href={LINKS.privacy}>Privacy</a>
	<a href={LINKS.source}>Source on GitHub</a>
	<a href={LINKS.releases}>Releases</a>
</footer>

<style>
	header { display: flex; align-items: center; justify-content: space-between; gap: 1.75rem; padding-block: 1.375rem; font-size: 0.95rem; }
	nav { display: flex; align-items: center; gap: 1.75rem; }
	nav a:not(.btn) { color: var(--ink); text-decoration: none; padding-block: 0.625rem; }
	nav a:not(.btn):hover { text-decoration: underline; text-underline-offset: 3px; }
	.brand { color: var(--ink); font-size: 1.25rem; font-weight: 700; text-decoration: none; padding-block: 0.625rem; }
	.brand span { color: var(--accent-ink); }

	.first { padding-block: 4.5rem 6rem; }
	h1 { font-size: clamp(3rem, 7.2vw, 5.75rem); line-height: 1.06; letter-spacing: -0.045em; font-weight: 700; }
	.hold { white-space: nowrap; }
	h1 button { display: inline; padding: 0 0.04em; border: 0; background: none; font: inherit; letter-spacing: inherit; cursor: pointer; color: var(--accent-ink); text-decoration: underline dashed 4px; text-decoration-color: var(--line-control); text-underline-offset: 0.2em; }
	h1 button:hover { text-decoration-color: var(--ink); }
	.under { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 32.5rem); gap: 4.5rem; align-items: start; margin-top: 3.5rem; }
	/* Two lines' room, so a longer theme's name moves nothing under it. */
	.look { font-size: 1.25rem; line-height: 2rem; font-weight: 600; min-height: 4rem; }
	.on-phone { display: none; }

	footer { display: flex; flex-wrap: wrap; gap: 0.5rem 1.75rem; padding-block: 2.25rem 3rem; border-top: 1px solid var(--line); font-size: 0.9rem; color: var(--ink-muted); }
	footer a { color: var(--ink-muted); }
	footer a:hover { color: var(--ink); }

	@media (max-width: 56.25rem) {
		.first { padding-block: 2rem 3rem; }
		.under { grid-template-columns: minmax(0, 1fr); gap: 1.75rem; margin-top: 1.75rem; }
		.look { font-size: 1.125rem; line-height: 1.8125rem; min-height: 3.625rem; }
	}
	@media (max-width: 43.75rem) {
		header { padding-block: 1rem; }
		nav { gap: 1.125rem; }
		.more, .on-computer { display: none; }
		.on-phone { display: flex; }
	}
</style>
