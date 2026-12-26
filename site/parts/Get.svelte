<script lang="ts">
	// The ways to get it. The visitor's own computer comes first among the downloads.
	import { LINKS, REPO } from '../links.ts';
	import { COMPUTERS, type Computer } from '../platform.ts';
	let { computer }: { computer: Computer | null } = $props();
	const first = $derived(computer ?? 'Mac');
</script>

<section class="wide" id="get">
	<h2>Still not yours? Change the code.</h2>
	<p class="lead">It is free software, so that is allowed too.</p>
	<div class="ways">
		<div class="pane pad">
			<h3 class="title">On this computer</h3>
			<p>No account and no server. Your habits stay in one file.</p>
			<div class="acts close">
				<a class="btn main" href={LINKS.releases}>Download for {first}</a>
				{#each COMPUTERS.filter((c) => c !== first) as c (c)}<a class="btn" href={LINKS.releases}>{c}</a>{/each}
			</div>
			<p class="meta">A preview for now, and not signed by Apple or Microsoft yet, so your computer warns you the first time. <a href={LINKS.install}>How to install it</a></p>
		</div>
		<div class="pane pad">
			<h3 class="title">On your own server</h3>
			<p>Then your phone and every other device can have the same Today.</p>
			<code class="code">git clone {REPO}<br />cd ittracks<br />docker compose up -d</code>
			<p class="meta">Needs Docker, and opens on that machine only. <a href={LINKS.server}>The guide</a> adds your other devices over HTTPS, with nothing open to the internet.</p>
		</div>
		<div class="pane pad">
			<h3 class="title">With your assistant</h3>
			<p>Make it a key in Settings, and choose what it may read and change.</p>
			<p class="meta">Claude Desktop, Claude Code, Cursor and other assistants that run on your computer. Not yet Claude or ChatGPT on the web or on a phone. What it reads goes to the company behind it. <a href={LINKS.assistant}>How to connect it</a></p>
		</div>
	</div>
</section>

<style>
	section { padding-block: 5.5rem 4.5rem; }
	h2 { font-size: clamp(2.625rem, 5.6vw, 4.5rem); line-height: 1.05; letter-spacing: -0.04em; text-wrap: balance; }
	.lead { max-width: 38.75rem; margin-top: 1.25rem; }
	.ways { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 1rem; margin-top: 2rem; }
	.ways .pad { gap: 0.75rem; }
	.ways .btn { flex: 1; }
	.ways .btn.main { flex-basis: 100%; }
	@media (max-width: 56.25rem) {
		section { padding-block: 3rem; }
		.ways { grid-template-columns: minmax(0, 1fr); }
	}
</style>
