<script lang="ts">
	// Insights: a question of your logs, answered in plain words. Every pick is part of the address and the answer
	// follows it at once (a GET form, so a link opens the same question, and Back leaves); nothing here changes anything. The numbers come
	// from the same statistics the assistant's tools use, and stay one fold away under The numbers behind it.
	import { onMount } from 'svelte';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { GROUP_LABEL, QUESTIONS, SPANS } from '#lib/stats/insights.ts';
	import { sinceReady } from '#lib/stats/builder-words.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();
	const uid = $props.id();

	const ask = $derived(data.ask);
	const groups = $derived(
		(['habits', 'breaking', 'fields', 'archived'] as const).map((g) => ({ g, label: GROUP_LABEL[g], items: data.measures.filter((m) => m.group === g) })).filter((x) => x.items.length)
	);
	/** Does it go with something else needs a second thing to ask about. */
	const pair = $derived(data.measures.length > 1);
	/** What the answer waits for, while it has none. */
	const waiting = $derived(
		ask.q === 'change' && !ask.at
			? 'Pick the first day after the change, and the answer shows here.'
			: pair
				? 'Pick two things to compare, and the answer shows here.'
				: 'There is one thing to ask about so far: log a field or a second habit to compare it with.'
	);
	/** The numbers behind it are there only under an answer with something in it. */
	const numbers = $derived(!data.problem && !!data.answer && !data.answer.empty);
	// Insights is open, so the hint on Stats that points here is done with.
	onMount(() => retireHint('stats-insights'));

	let form = $state<HTMLFormElement>();
	/** Any pick asks again at once; the first one retires the hint that says so. */
	function again() {
		retireHint('insights-ask');
		form?.requestSubmit();
	}
	// A date box gives a date after each part typed, so a typed date is asked on Enter or on leaving the box, and one
	// picked from its calendar at once; never part way through typing.
	let typed = false;
	function dateKey(e: KeyboardEvent) {
		if (e.key !== 'Enter') typed = true;
	}
	function dateDone(el: HTMLInputElement) {
		typed = false;
		if (el.value !== ask.at && sinceReady(el.value)) again();
	}
</script>

<svelte:head><title>Insights · ittracks</title></svelte:head>

<div class="page-wide insights">
	<TitleLine title="Insights" back={data.habit ? { href: `/habits/${data.habit.id}/stats`, label: data.habit.name } : { href: '/stats', label: 'Stats' }} hint="Questions about your logs, answered in plain words" />

	{#if !data.measures.length}
		<p class="muted">Nothing to ask about yet. Log a habit for a few days, then come back to ask how it is going. <a href="/">Go to Today</a></p>
	{:else}
		<Hint id={numbers ? ['insights-ask', 'insights-numbers'] : ['insights-ask']} />

		<form method="GET" class="l-stack" data-sveltekit-keepfocus data-sveltekit-noscroll data-sveltekit-replacestate bind:this={form} onsubmit={() => retireHint('insights-ask')}>
			{#if data.habit}<input type="hidden" name="habit" value={data.habit.id} />{/if}
			<fieldset class="field-group">
				<legend class="label">Question</legend>
				<div class="chips">
					{#each Object.entries(QUESTIONS) as [k, label] (k)}
						<label class="toggle"><input type="radio" class="vh" name="q" value={k} checked={ask.q === k} onchange={again} /><span data-reserve={label}>{label}</span></label>
					{/each}
				</div>
			</fieldset>

			<div class="l-cluster picks">
				<div class="field">
					<label class="label" for="{uid}-a">{ask.q === 'link' ? 'Does this' : 'About'}</label>
					<select id="{uid}-a" name="a" onchange={again}>
						{#each groups as grp (grp.g)}
							<optgroup label={grp.label}>
								{#each grp.items as m (m.key)}<option value={m.key} selected={m.key === ask.a}>{m.label}</option>{/each}
							</optgroup>
						{/each}
					</select>
				</div>
				{#if ask.q === 'link' && pair}
					<div class="field">
						<label class="label" for="{uid}-b">Go with this</label>
						<select id="{uid}-b" name="b" onchange={again}>
							{#each groups as grp (grp.g)}
								{@const rest = grp.items.filter((m) => m.key !== ask.a)}
								{#if rest.length}
									<optgroup label={grp.label}>
										{#each rest as m (m.key)}<option value={m.key} selected={m.key === ask.b}>{m.label}</option>{/each}
									</optgroup>
								{/if}
							{/each}
						</select>
					</div>
				{/if}
				{#if ask.q === 'change'}
					<div class="field">
						<label class="label" for="{uid}-at">First day after the change</label>
						<input
							id="{uid}-at"
							type="date"
							class="w-text"
							name="at"
							value={ask.at}
							max={data.today}
							onkeydown={dateKey}
							onpointerdown={() => (typed = false)}
							onchange={(e) => !typed && dateDone(e.currentTarget)}
							onblur={(e) => dateDone(e.currentTarget)}
						/>
					</div>
				{/if}
			</div>

			{#if ask.q === 'link' && pair}
				<label class="check"><input type="checkbox" class="pick" name="lag" value="1" checked={ask.lag === 1} onchange={again} /> Pair each day with the day after</label>
			{/if}
			{#if ask.q === 'days'}
				<fieldset class="field-group">
					<legend class="label">Compare</legend>
					<div class="chips">
						<label class="toggle"><input type="radio" class="vh" name="by" value="weekday" checked={ask.by === 'weekday'} onchange={again} /><span data-reserve="Each day of the week">Each day of the week</span></label>
						<label class="toggle"><input type="radio" class="vh" name="by" value="weekend" checked={ask.by === 'weekend'} onchange={again} /><span data-reserve="Weekdays and the weekend">Weekdays and the weekend</span></label>
					</div>
				</fieldset>
			{/if}
			{#if ask.q !== 'change'}
				<fieldset class="field-group">
					<legend class="label">Over</legend>
					<div class="chips">
						{#each Object.entries(SPANS) as [k, label] (k)}
							<label class="toggle"><input type="radio" class="vh" name="days" value={k} checked={ask.days === Number(k)} onchange={again} /><span data-reserve={label}>{label}</span></label>
						{/each}
					</div>
				</fieldset>
			{/if}
			<noscript><div><button>Answer</button></div></noscript>
		</form>

		<section class="card float answer" aria-labelledby="{uid}-title" aria-live="polite">
			<h2 id="{uid}-title" class="section-title">{QUESTIONS[ask.q]}</h2>
			{#if data.problem}
				<p class="error">{data.problem}</p>
			{:else if !data.answer}
				<p class="muted">{waiting}</p>
			{:else}
				{@const a = data.answer}
				<p class="said">{a.said}</p>
				<p>{a.sure}</p>
				<p class="meta muted">{a.base}</p>
				{#if a.mind.length}
					<ul class="meta mind">
						{#each a.mind as line (line)}<li>{line}</li>{/each}
					</ul>
				{/if}
				{#if numbers}
					<details class="disclosure" ontoggle={(e) => (e.currentTarget as HTMLDetailsElement).open && retireHint('insights-numbers')}>
						<summary class="meta"><span class="chev" aria-hidden="true">›</span>The numbers behind it</summary>
						<div class="l-stack numbers">
							<p class="meta">{a.numbers}</p>
							<p class="meta muted">Worked out with {a.methods.join('; ')}.</p>
						</div>
					</details>
				{/if}
			{/if}
		</section>
	{/if}
</div>

<style>
	.insights > form {
		margin-bottom: var(--space-section);
	}
	/* The pick and what goes with it stand side by side while there is room, each as wide as its words. */
	.picks {
		align-items: flex-start;
	}
	.picks select {
		width: auto;
		max-width: 100%;
	}
	.answer > * {
		margin: 0;
	}
	.answer > * + * {
		margin-top: var(--space-inline);
	}
	.answer h2 {
		margin-bottom: var(--space-inline);
	}
	.said {
		font-weight: 600;
	}
	.mind {
		padding-inline-start: var(--space-group);
	}
	.numbers {
		--gap: var(--space-tight);
		margin-top: var(--space-inline);
	}
	.numbers p {
		margin: 0;
	}
</style>
