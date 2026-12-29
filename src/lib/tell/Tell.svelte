<script lang="ts">
	// "Say anything" in a phone's sheet: a box to type or dictate in, and under each sentence what came of it. What was
	// saved, with Undo, and what waits for a Yes are the app's words; the answer is the assistant's. The latest sentence
	// stands last, with the box for the next one under it.
	import { tick, untrack } from 'svelte';
	import { showToast } from '#lib/toast.svelte.ts';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { toldWords, type Talk, type Turn } from './talk.svelte.ts';
	import { SAY_MAX, type Card, type Line } from './tell.ts';

	let {
		open,
		aside = false,
		begun = $bindable(false),
		answered = $bindable(false),
		talk
	}: {
		/** The sheet it is in is open. */
		open: boolean;
		/** Something else in the sheet is being written: it steps aside, and keeps what it has. */
		aside?: boolean;
		/** Whether it is in use, to read: the rest of the sheet steps aside. */
		begun?: boolean;
		/** Whether there is a sentence on it, to read. */
		answered?: boolean;
		talk: Talk;
	} = $props();
	const id = $props.id();

	$effect(() => {
		begun = talk.used || !!talk.text.trim();
	});
	$effect(() => {
		answered = !!talk.turns.length;
	});
	$effect(() => {
		if (!open) untrack(() => talk.rest());
	});

	let box = $state<HTMLTextAreaElement>();
	let turns = $state<HTMLElement>();
	/** Said to a screen reader. */
	let spoken = $state('');

	async function say(e?: Event) {
		e?.preventDefault();
		if (!talk.text.trim() || talk.busy) return;
		// The keyboard goes, so what comes back has the room.
		box?.blur();
		spoken = 'Reading what you said…';
		const answer = talk.say();
		await tick();
		turns?.lastElementChild?.scrollIntoView({ block: 'start' });
		const turn = await answer;
		if (!turn) return void (spoken = '');
		spoken = toldWords(turn.told!);
		if (!open) return showToast(spoken, turn.told!.saved ? () => talk.undo(turn, turn.told!.saved!) : undefined);
		await tick();
		const at = turns?.lastElementChild as HTMLElement | null | undefined;
		at?.focus({ preventScroll: true });
		at?.scrollIntoView({ block: 'start' });
	}
	/** The cursor goes to the end of what is written. */
	export function write() {
		box?.focus();
		box?.setSelectionRange(talk.text.length, talk.text.length);
	}
	const HEAD: Record<Exclude<Card['state'], 'open'>, string> = { yes: 'Saved', no: 'Nothing changed', undone: 'Taken back' };
</script>

{#snippet lines(ls: Line[], struck: boolean)}
	<ul class:struck>
		{#each ls as l, i (i)}
			<li>
				<span>{l.name}</span>
				{#if l.now !== undefined || l.was !== undefined}<span class="what">{l.now ?? 'Taken out'}{#if l.was !== undefined}<span class="was meta">was {l.was}</span>{/if}</span>{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet came(t: Turn)}
	{@const told = t.told!}
	{#if told.saved}
		{@const s = told.saved}
		<SheetPart name={s.undone ? 'Taken back' : 'Saved'}>
			{@render lines(s.rows.map(({ name, what: now, was }) => ({ name, now, was })), s.undone)}
			{#each s.kept ?? [] as why (why)}<p class="meta">{why}</p>{/each}
			{#if !s.undone}<button type="button" onclick={() => talk.undo(t, s)}>Undo</button>{/if}
		</SheetPart>
	{/if}
	{#each told.cards as c (c.id)}
		<div class="asks" class:asking={c.state === 'open'}>
			<SheetPart name={c.state === 'open' ? c.title : HEAD[c.state]}>
				{@render lines(c.lines, c.state === 'no' || c.state === 'undone')}
				{#if c.note}<p class="meta" role="status">{c.note}</p>{/if}
				{#if c.state === 'open'}
					<div class="answers"><button type="button" class="primary" onclick={() => talk.decide(t, c, true)}>{c.yes}</button><button type="button" onclick={() => talk.decide(t, c, false)}>No</button></div>
				{:else if c.state === 'yes'}<button type="button" onclick={() => talk.undo(t, c)}>Undo</button>{/if}
			</SheetPart>
		</div>
	{/each}
	<!-- The answer to a question is what was asked for; beside what was saved it is a remark, and wrong once that is taken back. -->
	{#if told.answer && !told.saved?.undone}<p class={told.saved || told.cards.length ? 'remark' : 'answer'}>{told.answer}</p>{/if}
	{#if told.trouble}<p class="notice">{told.trouble}</p>{/if}
{/snippet}

{#if !aside}
	{#if talk.turns.length}
		<div class="turns" bind:this={turns}>
			{#each talk.turns as t (t.id)}
				<section class="turn" tabindex="-1" aria-label="You said: {t.said}">
					<p class="said meta">“{t.said}”</p>
					{#if t.told}{@render came(t)}{:else}<p class="meta reading">Reading it…</p>{/if}
				</section>
			{/each}
		</div>
	{/if}
	{#if !talk.busy}
		<SheetPart name={talk.turns.length ? 'Say something else' : 'Say anything'}>
			<form onsubmit={say}>
				<textarea
					rows="2"
					maxlength={SAY_MAX}
					enterkeyhint="send"
					aria-label={talk.turns.length ? 'Say something else' : 'Say anything'}
					aria-describedby={talk.text.trim() ? undefined : `${id}-h`}
					placeholder="What did you do, what do you want to know, what should change?"
					bind:this={box}
					bind:value={talk.text}
					onkeydown={(e) => e.key === 'Enter' && !e.shiftKey && !e.isComposing && void say(e)}
				></textarea>
				{#if talk.problem}<p class="notice" role="alert">{talk.problem}</p>{/if}
				{#if talk.text.trim()}<button class="primary">Send</button>
				{:else if talk.turns.length}<p class="meta" id="{id}-h">Or put the last one right: “No, ninety, not eighty”.</p>
				{:else}<p class="meta" id="{id}-h">Type it, or tap the microphone on your keyboard: “Two glasses of water and my vitamins”.</p>{/if}
			</form>
		</SheetPart>
	{/if}
{/if}
<p class="vh" role="status">{spoken}</p>

<style>
	p {
		margin: 0;
	}
	.turns,
	.turn {
		display: grid;
		grid-template-columns: minmax(0, 1fr);
		gap: calc(3 * var(--pitch));
	}
	.turns {
		gap: var(--space-section);
	}
	.turn {
		outline: none;
		scroll-margin-block-start: var(--space-group);
	}
	.said {
		color: var(--ink-muted);
		overflow-wrap: anywhere;
	}
	.reading {
		color: var(--ink);
	}
	form {
		display: grid;
		gap: var(--space-inline);
	}
	textarea {
		inline-size: 100%;
		max-block-size: 8lh;
		field-sizing: content;
		min-block-size: calc(2lh + 2 * var(--space-tight));
		resize: none;
	}
	ul {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	li {
		display: flex;
		flex-wrap: wrap;
		justify-content: space-between;
		gap: 0 var(--space-group);
		padding-block: var(--space-inline);
		border-block-start: 1px solid var(--line);
		overflow-wrap: anywhere;
	}
	li:first-child {
		border-block-start: 0;
	}
	.what {
		margin-inline-start: auto;
		text-align: end;
	}
	.was {
		display: block;
		color: var(--ink-muted);
	}
	.struck {
		color: var(--ink-muted);
		text-decoration: line-through;
	}
	/* What waits for an answer is the one thing here with an edge of its own. */
	.asks.asking > :global(.card) {
		border: 2px solid var(--accent);
	}
	.answers {
		display: flex;
		gap: var(--space-inline);
	}
	.answers > button {
		flex: 1;
	}
	button {
		min-block-size: var(--target-touch);
		font-weight: 600;
	}
	.answer {
		font-weight: 600;
	}
	.answer,
	.remark {
		font-size: var(--font-size-body);
		line-height: 1.5;
		white-space: pre-line;
		overflow-wrap: anywhere;
	}
</style>
