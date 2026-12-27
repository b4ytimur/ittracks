<script lang="ts">
	// A template as a sentence: its name, its days, and its questions as slots with their defaults, so
	// adding it takes one press. Under it, in lines: how it works (the rest of its description and its note),
	// what it adds, what it brings and what is yours already. Inside the page's own form; the fields are named
	// for the server's add action. A reminder it suggests is offered, never turned on by itself.
	// On a page that adds it, what matters changes before adding: the Area it goes in, and each Task's name (press it)
	// or Leave out; the sentence and the list follow, as the server will add it (changeTasks, src/lib/template.ts).
	// On a phone what it asks is a row each, with the answer it has now at its end: a value is changed in place, and one
	// with choices opens them under its row. What it adds is folded. What is folded is still in the form.
	import type { Snippet } from 'svelte';
	import { describeSchedule, weekdayNames } from '#lib/describe.ts';
	import { addDays, weekday } from '#lib/engine/dates.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import Markdown from '#lib/Markdown.svelte';
	import { dayWords } from '#lib/settings/day.ts';
	import { applyAnswers, changeTasks, fromTemplate, hasPlanStart, SUGGESTED_AREA, type TemplateAnswers, type TemplateFile } from '#lib/template.ts';
	import AreaChips from '#lib/ui/AreaChips.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { readPhone } from '#lib/wide.ts';

	let {
		tpl,
		today,
		libraryNames,
		habitNames = [],
		areaNames = [],
		areas,
		brings = '',
		hints = false,
		sentence = true
	}: {
		tpl: TemplateFile;
		today: string;
		/** Task names in your Library, lower case, to say which Tasks are reused. */
		libraryNames: string[];
		/** Your habit names, lower case, to say when one has the same name. */
		habitNames?: string[];
		/** Your Area names, lower case. */
		areaNames?: string[];
		/** Your Areas: given on a page that adds it, they offer which one it goes in. */
		areas?: { id: string; name: string }[];
		/** The packs that come with it, in words. */
		brings?: string;
		/** On a page that adds it, not in a preview: hints about its questions and Tasks, and its Tasks' names and Leave out. */
		hints?: boolean;
		/** Its name and days in a sentence; left out where they stand right above, as in the Gallery's sheet. */
		sentence?: boolean;
	} = $props();

	const uid = $props.id();
	const phone = readPhone();
	/** On a phone: the row whose choices are open. */
	let opened = $state('');

	/** Its Tasks as changed here: new names by key, and those left out. */
	let taskNames = $state<Record<string, string>>({});
	let skip = $state<string[]>([]);
	const changed = $derived(changeTasks(tpl, { names: taskNames, skip }));
	const keptTask = (key: string) => changed.tasks.find((t) => t.key === key);
	function rename(key: string, name: string) {
		const own = tpl.tasks.find((t) => t.key === key)?.name;
		if (name === own) delete taskNames[key];
		else taskNames[key] = name;
		retireHint('template-tasks');
	}
	function leaveOut(key: string) {
		skip = skip.includes(key) ? skip.filter((k) => k !== key) : [...skip, key];
		retireHint('template-tasks');
	}

	/** The Area it suggests, by name; picked at first when it is yours, or offered as new. */
	// svelte-ignore state_referenced_locally
	const suggested = tpl.meta?.area?.trim() || null;
	const ownSuggested = (list: { id: string; name: string }[]) => (suggested ? list.find((a) => a.name.toLowerCase() === suggested.toLowerCase()) : undefined);
	const picking = $derived(hints && !!areas);
	/** Your Areas, and the one it suggests when you don't have it yet, to add with it. */
	const areaChoices = $derived([...(areas ?? []), ...(suggested && !ownSuggested(areas ?? []) ? [{ id: SUGGESTED_AREA, name: suggested }] : [])]);
	// svelte-ignore state_referenced_locally
	let area = $state<string | null>(ownSuggested(areas ?? [])?.id ?? (suggested ? SUGGESTED_AREA : null));
	/** Made here, with + New Area. */
	let madeAreas = $state<{ id: string; name: string }[]>([]);
	const areaSaid = $derived([...areaChoices, ...madeAreas].find((a) => a.id === area)?.name ?? 'None');

	// svelte-ignore state_referenced_locally
	let name = $state(tpl.habit.name);
	let separate = $state(false);
	// svelte-ignore state_referenced_locally
	let answers = $state<TemplateAnswers>(Object.fromEntries(tpl.questions.map((q) => [q.key, structuredClone(q.default)])));
	/** Offered when the template suggests it; off until ticked. */
	let remind = $state(false);
	let addAreas = $state(true);
	/** When its plan starts, for one with days that count from a start (a rotation, phases). */
	// svelte-ignore state_referenced_locally
	let start = $state(today);
	const asks = $derived(hasPlanStart(tpl));
	/** Plans mostly start today, tomorrow or on a week's first day. */
	const starts = $derived([
		{ label: 'Today', day: today },
		{ label: 'Tomorrow', day: addDays(today, 1) },
		{ label: 'Next Monday', day: addDays(today, 7 - weekday(today)) }
	]);

	const startSaid = $derived(starts.find((d) => d.day === start)?.label ?? (start && dayWords(new Date(`${start}T12:00`))));

	const toggleDay = (key: string, d: number) => {
		const cur = (answers[key] as number[]) ?? [];
		answers[key] = cur.includes(d) ? cur.filter((x) => x !== d) : [...cur, d].sort();
	};
	/** N times a week keeps only how many days are picked, so it asks for a number of days, not which. */
	const perWeek = $derived.by(() => {
		const sch = tpl.habit.schedule as { kind?: string; period?: string } | null;
		return sch?.kind === 'frequency' && sch.period === 'week';
	});
	const setCount = (key: string, n: number) => (answers[key] = Array.from({ length: Math.min(7, Math.max(1, Math.round(n) || 1)) }, (_, i) => i));
	const daysOf = (key: string) => (answers[key] as number[]) ?? [];
	const daysSaid = (days: number[]) => days.map((d) => weekdayNames[d]).join(', ');
	/** The file's own days, said when none are picked: adding keeps those. */
	const fileDays = (key: string) => daysSaid((tpl.questions.find((q) => q.key === key)?.default as number[] | undefined) ?? []);
	/** The rest of its description after the line under the title, and the habit's own note: how it works. */
	const more = $derived(tpl.description.split('\n').slice(1).join('\n').trim());
	const how = $derived(!!(more || tpl.habit.notes.trim()));
	// The same steps the server runs, so what is said is what gets added.
	const made = $derived.by(() => {
		let n = 0;
		const filled = applyAnswers(changed, $state.snapshot(answers));
		const m = fromTemplate(filled, today, () => `id${n++}`, asks && start ? start : today);
		const byKey = new Map<string | null, { habit: typeof m.habit; depth: number }>([[null, { habit: m.habit, depth: 0 }]]);
		const inside = m.children.map((c) => {
			const parent = byKey.get(c.parent);
			byKey.set(c.key, { habit: c.habit, depth: (parent?.depth ?? 0) + 1 });
			return { key: c.key, name: c.habit.name, depth: (parent?.depth ?? 0) + 1, days: describeSchedule(c.habit.schedule, parent && { name: parent.habit.name, variants: parent.habit.variants }, c.habit.variants) };
		});
		return { filled, habit: m.habit, inside, days: describeSchedule(m.habit.schedule, undefined, m.habit.variants) };
	});
	const stop = $derived(made.habit.direction === 'break');
	const cue = $derived(made.filled.habit.cue?.time ?? made.filled.habit.cue?.range ?? '');
	const cueWords = $derived(/^\d/.test(cue) ? `at ${cue}` : `when ${cue.toLowerCase()} starts`);
	const mine = (n: string) => libraryNames.includes(n.trim().toLowerCase());
	const reused = $derived(changed.tasks.filter((t) => mine(t.name)));
	const sameName = $derived(habitNames.includes(name.trim().toLowerCase()));
	/** The Areas it brings by name. With a pick for the habit's, only its Tasks' own are left to ask about. */
	const tplAreas = $derived(
		[...new Set([picking ? null : tpl.meta?.area, ...changed.tasks.map((t) => t.area)].filter((a): a is string => !!a))]
	);
	const newAreas = $derived(tplAreas.filter((a) => !areaNames.includes(a.toLowerCase())));
	const lower = (s: string) => s.charAt(0).toLowerCase() + s.slice(1);
	/** What each Variant has in it: "Push: Bench press, Dips". One whose Tasks are all left out is still added and
	 * keeps its days, so it stays in the list, said as empty; one that came with no Tasks has nothing to list. */
	const allVariants = $derived(made.filled.habit.variants);
	const variants = $derived(
		allVariants
			.map((v) => ({
				name: v.name,
				emptied: !v.slots.length && !!tpl.habit.variants.find((o) => o.key === v.key)?.slots.length,
				tasks: v.slots.map((s) => (s.task ? (changed.tasks.find((t) => t.key === s.task)?.name ?? '') : 'one picked for you')).filter(Boolean)
			}))
			.filter((v) => v.tasks.length || v.emptied)
	);
	const fields = (t: TemplateFile['tasks'][number]) => t.metrics.map((m) => `${lower(m.name)}${m.unit ? ` in ${m.unit}` : ''}`).join(', ') || 'a tick';
</script>

{#snippet dayChips(key: string)}
	<div class="chips">
		{#each weekdayNames as w, d (w)}<button type="button" class="toggle" aria-pressed={daysOf(key).includes(d)} onclick={() => toggleDay(key, d)}>{w}</button>{/each}
	</div>
{/snippet}
{#snippet startDay()}
	<div class="l-cluster">
		<input id="tpl-start" type="date" class="w-text" name="start" bind:value={start} required />
		<div class="chips" role="group" aria-label="Start on">
			{#each starts as d (d.label)}<button type="button" class="toggle" aria-pressed={start === d.day} onclick={() => (start = d.day)}>{d.label}</button>{/each}
		</div>
	</div>
	<p class="meta">{start < today ? 'A day before today puts you where the plan is now. Nothing before today counts.' : start > today ? 'Nothing is due before then.' : 'Today, unless you pick another day.'}</p>
{/snippet}
{#snippet areaPick()}<AreaChips areas={areaChoices} bind:value={area} label="Goes in" onadd={(a) => (madeAreas = [...madeAreas, a])} />{/snippet}
<!-- On a phone, a question with choices: a row that says its answer and opens them under it. -->
{#snippet row(id: string, label: string, now: string, body: Snippet<[string]>, arg = '')}
	{@const open = opened === id || !now}
	<button type="button" class="ob-row" aria-expanded={open} aria-controls="{uid}-{id}" onclick={() => (opened = open ? '' : id)}><span class="label">{label}</span><span class="ob-now">{now}</span></button>
	<div class="ob-choices" id="{uid}-{id}" role="group" aria-label={label} hidden={!open}>{@render body(arg)}</div>
{/snippet}

<Hint id="template-questions" when={hints && !phone.current && changed.questions.length > 0} />
<div class="card ob-sent" class:ob-rows={phone.current}>
	{#if sentence}<p class="ob-said"><strong>{name.trim() || tpl.name}</strong>{stop ? ' · to stop. A slip is logged when it happens.' : ` · ${lower(made.days)}${cue ? ` · ${/^\d/.test(cue) ? `at ${cue}` : `in the ${cue.toLowerCase()}`}` : ''}`}</p>{/if}
	<!-- A starting number for Tasks that are all left out is no longer asked. -->
	{#each changed.questions as q (q.key)}
		{#if q.kind === 'days' && perWeek}
			<div class="field">
				<label class="label" for="q-{q.key}">How many days a week</label>
				<input id="q-{q.key}" type="number" class="w-num" min="1" max="7" step="1" value={daysOf(q.key).length || 1} oninput={(e) => setCount(q.key, Number(e.currentTarget.value))} />
				{#each daysOf(q.key) as d (d)}<input type="hidden" name="q_{q.key}" value={d} />{/each}
			</div>
		{:else if q.kind === 'days'}
			<div class="field" role={phone.current ? undefined : 'group'} aria-label={phone.current ? undefined : q.label} aria-describedby={daysOf(q.key).length || phone.current ? undefined : `q-${q.key}-none`}>
				{#if phone.current}{@render row(q.key, q.label, daysSaid(daysOf(q.key)), dayChips, q.key)}
				{:else}
					<span class="label">{q.label}</span>
					{@render dayChips(q.key)}
				{/if}
				{#each daysOf(q.key) as d (d)}<input type="hidden" name="q_{q.key}" value={d} />{/each}
				{#if !daysOf(q.key).length}<p class="meta" id="q-{q.key}-none">Pick at least one day; with none it keeps {fileDays(q.key)}.</p>{/if}
			</div>
		{:else if q.kind === 'number'}
			<div class="field"><label class="label" for="q-{q.key}">{q.label}{q.unit ? ` (${q.unit})` : ''}</label><input id="q-{q.key}" type="number" step="any" class="w-num" name="q_{q.key}" bind:value={answers[q.key]} /></div>
		{:else}
			<div class="field"><label class="label" for="q-{q.key}">{q.label}</label><input id="q-{q.key}" type="time" class="w-time" name="q_{q.key}" bind:value={answers[q.key]} /></div>
		{/if}
	{/each}
	{#if asks}
		<div class="field">
			{#if phone.current}{@render row('start', 'Its plan starts on', startSaid, startDay)}
			{:else}
				<label class="label" for="tpl-start">Its plan starts on</label>
				{@render startDay()}
			{/if}
		</div>
	{/if}
	<div class="field">
		<label class="label" for="tpl-name">Called</label>
		<input id="tpl-name" name="name" bind:value={name} required maxlength="120" />
		{#if sameName}<p class="meta">You already have a habit called “{name.trim()}”. This adds a second one.</p>{/if}
	</div>
	{#if picking}
		<div class="field">
			{#if phone.current}{@render row('area', 'Goes in', areaSaid, areaPick)}
			{:else}
				<span class="label">Goes in</span>
				{@render areaPick()}
			{/if}
			<input type="hidden" name="area" value={area ?? ''} />
			{#if area === SUGGESTED_AREA}<p class="meta">{suggested} is a new Area: adding this makes it.</p>{/if}
		</div>
	{/if}
</div>

{#if how}
	<details class="disclosure {phone.current ? 'card ob-fold' : 'how'}">
		<summary class:meta={!phone.current}><span class="chev" aria-hidden="true">›</span>How it works</summary>
		<div class="l-stack">
			{#if more}<Markdown text={more} />{/if}
			{#if tpl.habit.notes.trim()}<Markdown text={tpl.habit.notes} />{/if}
		</div>
	</details>
{/if}

{#snippet adds()}
	<ul class="adds">
		{#each made.inside as c (c.key)}<li style:margin-inline-start="calc({c.depth - 1} * var(--space-indent))">{c.name} <span class="meta muted">· {lower(c.days)}</span></li>{/each}
		{#each variants as v, i (i)}
			{@const named = allVariants.length > 1}
			<li>{named ? v.name : 'Each time'} <span class="meta muted">· {v.tasks.length ? v.tasks.join(', ') : named ? 'no Tasks left: it keeps its days, and you just tick it off' : 'no Tasks left: you just tick it off'}</span></li>
		{/each}
		{#each tpl.tasks as t (t.key)}
			{@const kept = keptTask(t.key)}
			{@const out = skip.includes(t.key)}
			{@const shown = kept?.name ?? taskNames[t.key] ?? t.name}
			{#if hints}
				<!-- Press its name to rename it; Leave out takes it (and the Tasks only it holds) out of what is added. -->
				<li class="task">
					<span class:muted={!kept}><InlineText value={shown} editing={!!kept} label="Rename {shown}" onsave={(v) => rename(t.key, v)} /></span>
					<span class="meta muted">{phone.current ? '' : '· '}{!kept ? (out ? 'left out' : 'left out with the Task it is in') : mine(shown) && !separate ? 'your Task, used as it is' : `logs ${fields(t)}`}</span>
					{#if kept || out}<button type="button" class="quiet" aria-label="{out ? 'Put back' : 'Leave out'} {shown}" onclick={() => leaveOut(t.key)}>{out ? 'Put back' : 'Leave out'}</button>{/if}
					{#if taskNames[t.key]}<input type="hidden" name="task_{t.key}" value={taskNames[t.key]} />{/if}
					{#if out}<input type="hidden" name="skip" value={t.key} />{/if}
				</li>
			{:else}
				<li>{t.name} <span class="meta muted">· {mine(t.name) && !separate ? 'your Task, used as it is' : `logs ${fields(t)}`}</span></li>
			{/if}
		{/each}
		{#if brings}<li>{brings}</li>{/if}
		{#if tpl.habit.ifThen && stop}<li>A plan <span class="meta muted">· if I {tpl.habit.ifThen.when}, then I will {tpl.habit.ifThen.then}</span></li>{/if}
		{#if tplAreas.length && !newAreas.length}<li class="meta muted">{picking ? 'Its Tasks go' : 'It goes'} in your {tplAreas.length === 1 ? 'Area' : 'Areas'} {tplAreas.join(', ')}.</li>{/if}
	</ul>
	{#if reused.length}
		<label class="check"
			><input type="checkbox" class="pick" name="separate" bind:checked={separate} onchange={() => retireHint('template-reuse')} /> Make separate Tasks instead of using {reused.length === 1 ? `your ${reused[0].name}` : `your ${reused.length}`}</label
		>
	{/if}
	<!-- One hint place for the list: using your own Tasks first, when it does, then changing them. -->
	<Hint id={reused.length ? ['template-reuse', 'template-tasks'] : ['template-tasks']} when={hints && !phone.current && tpl.tasks.length > 0} />
	{#if newAreas.length}
		<label class="check"><input type="checkbox" class="pick" name="addAreas" bind:checked={addAreas} /> Add the {newAreas.length === 1 ? 'Area' : 'Areas'} {newAreas.join(', ')}{picking ? ' for its Tasks' : ''}</label>
	{:else}<input type="hidden" name="addAreas" value="on" />{/if}
{/snippet}
<!-- The reminder it suggests: on a phone it stands outside the fold, as it is off until it is ticked. -->
{#snippet reminder()}
	{#if tpl.habit.remind && !stop && cue}
		<label class="check"><input type="checkbox" class="pick" name="remind" bind:checked={remind} /> Remind me {cueWords}; the template suggests it</label>
	{/if}
{/snippet}
{#if phone.current}
	<details class="disclosure card ob-fold">
		<summary><span class="chev" aria-hidden="true">›</span>What it adds</summary>
		<div class="ob-sec">{@render adds()}</div>
	</details>
	{@render reminder()}
{:else}
	<section class="ob-sec" aria-label="What it adds">
		<h2 class="section-title">What it adds</h2>
		{@render adds()}
		{@render reminder()}
	</section>
{/if}

<style>
	p {
		margin: 0;
	}
	.how {
		margin-block-start: var(--space-group);
	}
	.adds {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		gap: var(--space-tight);
		overflow-wrap: anywhere;
	}
	/* A Task that can be changed: its name, what it logs and Leave out on one line, wrapping as words do. */
	.task {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-tight);
	}
	/* On a phone what it logs stands under the name, and Leave out is a thumb's size at the end. */
	@media (max-width: 39.99rem) {
		.task {
			display: grid;
			grid-template-columns: minmax(0, 1fr) auto;
			gap: 0 var(--space-inline);
			padding-block: var(--space-tight);
		}
		.task > .meta {
			grid-row: 2;
		}
		.task > button {
			grid-area: 1 / 2 / span 2;
			min-block-size: var(--target-touch);
		}
	}
</style>
