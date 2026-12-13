<script lang="ts">
	import { ex, exList } from '#lib/turn.svelte.ts';
	import { CATEGORY_ORDER, WANTS } from '#lib/gallery/wants.ts';
	import { MAX_NUMBERS } from './start';
	import { untrack } from 'svelte';
	import TemplateSentence from '#lib/say/TemplateSentence.svelte';
	import { checkTemplate } from '#lib/template.ts';
	import { runAction } from '#lib/toast.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { weekdayNames } from '#lib/describe.ts';
	import type { ShareForm } from '#lib/share.ts';
	import { blocked, normalize } from '#lib/rules/core.ts';
	import { checkShare, shareRules } from '#lib/rules/share.ts';

	let { data, form } = $props();
	const ctx = untrack(() => data.ctx);

	// What was sent last (its name, description and questions), else the habit's own start.
	let f = $state<ShareForm>(untrack(() => structuredClone(data.start)));
	let equipment = $state(untrack(() => data.start.equipment.join(', ')));

	/** The form as it goes out: options that can't apply are cleared, as on the server. */
	const clean = $derived(normalize(shareRules, { ...$state.snapshot(f), equipment: equipment.split(',').map((x) => x.trim()).filter(Boolean) }, ctx).form);
	const issues = $derived(checkShare(clean, ctx));
	const blocking = $derived(issues.filter((i) => i.severity === 'block'));
	const why = (path: Parameters<typeof blocked<ShareForm, typeof ctx>>[2]) => blocked(shareRules, clean, path, ctx)?.reason ?? null;

	const metricLabel = (m: (typeof data.metrics)[number]) =>
		`${m.task}: ${m.name}${m.target !== null ? ` (target ${m.target}${m.unit ? ' ' + m.unit : ''})` : ''}`;

	/** What a starting number reads as for the field it scales first: its label, unit and starting value. */
	function suggested(id: string | undefined) {
		const m = data.metrics.find((x) => x.id === id);
		return { label: m ? `Your starting ${m.name.toLowerCase()}` : 'Your starting number', unit: m?.unit ?? '', default: m?.target ?? 0 };
	}
	function addNumber() {
		const first = data.metrics.find((m) => !f.numbers.some((n) => n.metrics.includes(m.id)));
		f.numbers.push({ ...suggested(first?.id), metrics: first ? [first.id] : [], scale: true, leave: [] });
	}
	function toggleMetric(i: number, id: string) {
		const n = f.numbers[i];
		const was = suggested(n.metrics[0]);
		n.metrics = n.metrics.includes(id) ? n.metrics.filter((x) => x !== id) : [...n.metrics, id];
		// What still reads as the first field's suggestion follows the field that is first now; what you typed stays.
		const now = suggested(n.metrics[0]);
		if (n.label === was.label) n.label = now.label;
		if (n.unit === was.unit) n.unit = now.unit;
		if (n.default === was.default) n.default = now.default;
	}
	// The file as it would go out, read the way the other person's page reads it.
	let previewText = $state('');
	const preview = $derived.by(() => {
		const c = previewText ? checkTemplate(previewText) : null;
		return c?.ok ? c.tpl : null;
	});
	$effect(() => {
		const share = JSON.stringify(clean);
		if (blocking.length) return;
		const t = setTimeout(async () => {
			const r = await runAction<{ file: string }>('?/preview', { share });
			if (r.ok && r.data) previewText = r.data.file;
		}, 400);
		return () => clearTimeout(t);
	});
	const dayList = (days: number[]) => days.map((d) => weekdayNames[d]).join(', ');
	/** Three of the Gallery's groups and what each is shown under, for the Category line. */
	const categoryWords = CATEGORY_ORDER.slice(0, 3)
		.map((c) => `${c} under “${WANTS[c]}”`)
		.join(', ');
</script>

<svelte:head><title>Share {data.name} · ittracks</title></svelte:head>

<TitleLine
	title="Share as a template"
	back={{ href: `/habits/${data.id}`, label: data.name }}
	hint="A file someone else can add, with the questions you ask here, or a template kept in your Gallery to add again. Your logs stay here, and a file you have sent stays sent."
/>

<form method="POST" action="/habits/{data.id}/template.json" class="stack" onsubmit={(e) => blocking.length && e.preventDefault()}>
	<section class="card float stack">
		<h2>About it</h2>
		<label>Template name <input bind:value={f.name} maxlength="120" required /></label>
		<label>Description <textarea bind:value={f.description} rows="3" maxlength="2000" placeholder={ex('templateAbout')}></textarea></label>
		<details>
			<summary class="meta">Gallery details (optional)</summary>
			<div class="stack" style="margin-top: var(--space-inline)">
				<label
					>Category <input bind:value={f.category} maxlength="40" placeholder="{exList('templateCategory')}…" list="share-categories" aria-describedby="share-category-h" /></label
				>
				<datalist id="share-categories">{#each CATEGORY_ORDER as c (c)}<option value={c}>{WANTS[c]}</option>{/each}</datalist>
				<p class="muted meta" id="share-category-h" style="margin: 0">The Gallery groups templates by it, under what someone wants: {categoryWords}.</p>
				<div class="row">
					<label class="grow"
						>Days a week
						<input type="number" min="0" max="7" value={f.daysPerWeek ?? ''} oninput={(e) => (f.daysPerWeek = e.currentTarget.value === '' ? null : Number(e.currentTarget.value))} /></label
					>
					<label class="grow"
						>Minutes a day
						<input type="number" min="0" max="600" value={f.minutesPerDay ?? ''} oninput={(e) => (f.minutesPerDay = e.currentTarget.value === '' ? null : Math.round(Number(e.currentTarget.value)))} /></label
					>
				</div>
				<label>Equipment, separated by commas <input bind:value={equipment} placeholder={ex('equipment')} /></label>
			</div>
		</details>
	</section>

	<section class="card float stack">
		<h2>What travels with it</h2>
		{#if data.inside.length}
			<div>
				<span>{data.inside.length === 1 ? 'The habit inside it' : `The ${data.inside.length} habits inside it`}, with their schedules and Tasks</span>
				<ul class="inside muted meta">
					{#each data.inside as h, i (i)}<li style:margin-left="calc({h.depth - 1} * var(--space-indent))">{h.name}</li>{/each}
				</ul>
			</div>
		{/if}
		<label class="opt check"
			><input type="checkbox" class="pick" bind:checked={f.includeArea} disabled={!!why('includeArea')} />
			<span>Area{ctx.area ? ` "${ctx.area}"` : ''}, and the Areas of its Tasks{#if why('includeArea')}<br /><span class="muted meta">{why('includeArea')}</span>{/if}</span></label
		>
		<label class="opt check"
			><input type="checkbox" class="pick" bind:checked={f.includePool} disabled={!!why('includePool')} />
			<span
				>{ctx.pool === 1 ? 'The Task' : ctx.pool ? `The ${ctx.pool} Tasks` : 'Tasks'} the auto-filled slots pick from{#if data.poolNames.length}<br /><span class="muted meta"
						>{data.poolNames.slice(0, 6).join(', ')}{data.poolNames.length > 6 ? ` and ${data.poolNames.length - 6} more` : ''}</span
					>{:else if why('includePool')}<br /><span class="muted meta">{why('includePool')}</span>{/if}</span
			></label
		>
		<label class="opt check"
			><input type="checkbox" class="pick" bind:checked={f.includeNote} disabled={!!why('includeNote')} />
			<span
				>The habit's own note<br /><span class="muted meta"
					>{why('includeNote') ?? 'Off unless you tick it: notes are private, and yours may say why the habit matters to you.'}</span
				></span
			></label
		>
		<label class="opt check"
			><input type="checkbox" class="pick" bind:checked={f.includeHowTo} disabled={!!why('includeHowTo')} />
			<span
				>How to notes of its Tasks<br /><span class="muted meta"
					>{why('includeHowTo') ??
						`${ctx.howTo === 1 ? '1 Task has' : `${ctx.howTo} Tasks have`} notes on how to do it. They help whoever adds the template.`}</span
				></span
			></label
		>
		<label class="opt check"
			><input type="checkbox" class="pick" bind:checked={f.suggestReminder} disabled={!!why('suggestReminder')} />
			<span
				>Suggest turning the reminder on<br /><span class="muted meta"
					>{why('suggestReminder') ?? 'The person adding it is asked; reminders are never turned on by themselves.'}</span
				></span
			></label
		>
	</section>

	<section class="card float stack">
		<h2>Questions</h2>
		<p class="muted meta" style="margin: 0">Asked when someone adds the template, so it fits them. Each has your setting as its answer to start with.</p>

		{#if data.direction === 'build'}
			<label class="opt check"
				><input type="checkbox" class="pick" bind:checked={f.askDays} disabled={!!why('askDays')} />
				<span
					>Ask which days{#if why('askDays')}<br /><span class="muted meta">{why('askDays')}</span>{:else}<br /><span class="muted meta"
							>{data.schedule}. Starts as {dayList(ctx.days)}.</span
						>{/if}</span
				></label
			>
			{#if clean.askDays}<label class="indent">Question <input bind:value={f.daysLabel} maxlength="200" /></label>{/if}

			<label class="opt check"
				><input type="checkbox" class="pick" bind:checked={f.askTime} />
				<span>Ask what time<br /><span class="muted meta">Sets the time of day. Starts as {ctx.time ?? '07:00'}.</span></span></label
			>
			{#if clean.askTime}<label class="indent">Question <input bind:value={f.timeLabel} maxlength="200" /></label>{/if}

			{#each f.numbers as n, i (i)}
				<fieldset class="card stack number">
					<legend>Starting number {f.numbers.length > 1 ? i + 1 : ''}</legend>
					<label>Question <input bind:value={n.label} maxlength="200" placeholder={ex('question')} /></label>
					<div class="row">
						<label class="grow">Starts as <input type="number" step="any" bind:value={n.default} /></label>
						<label class="grow">Unit <input bind:value={n.unit} maxlength="20" /></label>
					</div>
					<div>
						<span class="muted meta">Sets the target of</span>
						{#each data.metrics as m (m.id)}
							<label class="opt check"><input type="checkbox" class="pick" checked={n.metrics.includes(m.id)} onchange={() => toggleMetric(i, m.id)} /> <span>{metricLabel(m)}</span></label>
						{/each}
					</div>
					<label class="opt check"
						><input type="checkbox" class="pick" bind:checked={n.scale} />
						<span
							>In proportion<br /><span class="muted meta"
								>{n.scale
									? 'Every target moves by the same share as the answer, so a lighter day stays lighter. Minimum and Stretch move with it.'
									: 'The answer becomes the target everywhere. Minimum and Stretch still move with it.'}</span
							></span
						></label
					>
					{#if data.variants.length > 1}
						<div>
							<span class="muted meta">Sets the targets of these Variants; one left unticked keeps its own (a race day)</span>
							{#each data.variants as v (v.id)}
								<label class="opt check"
									><input type="checkbox" class="pick" checked={!n.leave.includes(v.id)} onchange={() => (n.leave = n.leave.includes(v.id) ? n.leave.filter((x) => x !== v.id) : [...n.leave, v.id])} />
									<span>{v.name}</span></label
								>
							{/each}
						</div>
					{/if}
					<button type="button" class="quiet" onclick={() => f.numbers.splice(i, 1)}>Remove this question</button>
				</fieldset>
			{/each}
			{#if data.metrics.length && f.numbers.length < MAX_NUMBERS}
				<button type="button" onclick={addNumber}>+ Ask for a starting number</button>
			{:else if data.metrics.length}
				<p class="muted meta" style="margin: 0">Up to {MAX_NUMBERS} starting numbers, and with the days and the time 10 questions in all. Remove one to ask another.</p>
			{:else}
				<p class="muted meta" style="margin: 0">No fixed Task has a number to ask about.</p>
			{/if}
		{:else}
			<p class="muted meta" style="margin: 0">A habit to break has no schedule or targets to ask about.</p>
		{/if}
	</section>

	{#if issues.length}
		<ul class="issues" role="status">
			{#each issues as i (i.reason)}<li class={i.severity === 'block' ? 'error' : 'muted'}>{i.reason}</li>{/each}
		</ul>
	{/if}
	{#if form?.error}<p class="error">{form.error}</p>{/if}
	<div class="l-cluster">
		<button class="primary" aria-disabled={blocking.length > 0}>Download the template</button>
		<button formaction="?/save" aria-disabled={blocking.length > 0}>Keep in your templates</button>
	</div>
	<!-- Last: first, it would make the first card a "* + *" of .stack, and its 16px would win over the hint line's 8. -->
	<input type="hidden" name="share" value={JSON.stringify(clean)} />
</form>

{#if preview}
	<section class="ob-sec" aria-label="What the other person sees">
		<h2 class="section-title">What the other person sees</h2>
		<div inert>{#key previewText}<TemplateSentence tpl={preview} today={data.today} libraryNames={[]} />{/key}</div>
	</section>
{/if}

<style>
	h2 {
		margin: 0;
	}
	.opt {
		display: flex;
		gap: var(--space-inline);
		align-items: flex-start;
		color: var(--ink);
	}
	.opt input {
		margin-top: var(--space-tight);
	}
	.indent {
		margin-left: var(--space-section);
	}
	.number {
		border: 1px solid var(--line);
	}
	/* Under the floating questions card the issues keep the stack's 16, so its shadow has room. */
	.issues {
		margin: var(--space-group) 0 0;
		padding-left: var(--space-indent);
	}
	.inside {
		margin: var(--space-tight) 0 0;
		padding-left: var(--space-indent);
	}
</style>
