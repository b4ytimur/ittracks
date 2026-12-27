<script lang="ts">
	// Build your own card: pick what it reads, how each log becomes a number, how numbers combine, and how it is drawn,
	// with a live preview. Each choice has a line under it that says, in this card's words, what it does. A choice the
	// stats rules would block is left out of its list and the line under it says why, so a card can't be saved in a
	// state that lies; card types that don't fit are listed with what they need. The same form holds a card that is
	// there (All settings…), where each change saves itself.
	import { onDestroy, tick, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { showToast } from '#lib/toast.svelte.ts';
	import { blocked, set } from '#lib/rules/core.ts';
	import { cardRules, checkCard } from '#lib/rules/stats.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import type { CardResult } from '../engine';
	import { autoTitle, breakdownSplit, cardFields, perLogChoices, statCtx, type Catalog } from '../catalog';
	import { BUCKETS, CHARTS, OVER_TIME, RANGES, SHARE_MEASURES, SIZES, SOURCES, SPLITS, measureOf, newId, perLogLabel, type BoardFilter, type CustomMeasure, type StatCard } from '../model';
	import { formulaProblem } from '../formula';
	import { statsOp, undoOp } from '../client';
	import { CHART_ABOUT, bucketLabel, clampInt, goalOf, notOffered, overSaid, perLogSaid, rangeBeforeSince, sinceReady, splitLabel, topLabel } from '../builder-words';
	import { value as said } from '../format';
	import { habitPick, liveFirst } from '../boards';
	import Chart from './Chart.svelte';

	type ChartKey = StatCard['look']['chart'];

	let {
		initial,
		catalog,
		measures,
		hidden,
		board,
		saving = false,
		live = false,
		problem = '',
		pageWord = 'Same as the board',
		filtered = false,
		onsave,
		oncancel,
		ondraft,
		today: accountToday
	}: {
		initial: StatCard;
		catalog: Catalog;
		measures: CustomMeasure[];
		hidden: string[];
		board: { range: string; filter: BoardFilter };
		saving?: boolean;
		/** The settings of a card that is there: each change saves itself. */
		live?: boolean;
		/** Why the last one wasn't saved. */
		problem?: string;
		/** What the range calls the page's own: the board's, or a habit tab's. */
		pageWord?: string;
		/** The page's Filter narrows the card: a board with its Filter on. A habit tab has no Filter, so never there. */
		filtered?: boolean;
		onsave: (card: StatCard) => unknown;
		oncancel: () => void;
		/** The card as it stands after each change, so a new one left unsaved can come back (CardGrid). */
		ondraft?: (card: StatCard) => void;
		/** The account's today (its time zone), for the since date and the latest day it can be. */
		today?: string;
	} = $props();
	const uid = $props.id();
	/** A control's aria-describedby: its hint line, when it has one, then each line on what it leaves out. */
	const describedBy = (key: string, hint: boolean, off: string[] = []) =>
		[hint ? `${uid}-${key}-h` : '', ...off.map((_, i) => `${uid}-${key}-o${i}`)].filter(Boolean).join(' ') || undefined;

	let c = $state<StatCard>(structuredClone(untrack(() => $state.snapshot(initial))) as StatCard);
	const snap = () => $state.snapshot(c) as StatCard;
	const ctx = $derived(statCtx(c, catalog, { hidden, measures }));
	const issues = $derived(checkCard(c, ctx));
	const blocks = $derived(issues.filter((i) => i.severity === 'block'));
	const title = $derived(autoTitle(c, catalog, measures));
	$effect(() => {
		const d = snap();
		untrack(() => ondraft?.(d));
	});

	/** Why picking `v` for `path` would be blocked (by a rule on `at`, not already broken), or null. */
	function optionIssue(path: string, v: unknown, at: string[] = [path]): string | null {
		const next = set(snap(), path, v);
		const now = new Set(blocks.map((b) => b.path + b.reason));
		const i = checkCard(next, statCtx(next, catalog, { hidden, measures })).find(
			(x) => x.severity === 'block' && at.includes(x.path) && !now.has(x.path + x.reason)
		);
		return i?.reason ?? null;
	}
	const why = (path: Parameters<typeof blocked<StatCard, typeof ctx>>[2]) => blocked(cardRules, c, path, ctx)?.reason ?? null;

	/** A select's options: those that can be picked, and the lines that say why each other one can't. The one chosen stays. */
	function sorted(all: { value: string; label: string }[], reason: (v: string) => string | null, now: string) {
		const rows = all.map((o) => ({ ...o, reason: o.value === now ? null : reason(o.value) }));
		return { offered: rows.filter((r) => !r.reason), off: notOffered(rows) };
	}

	const choices = $derived(perLogChoices(c, catalog, measures));
	const SPLITS_BY_SOURCE: Record<string, string[]> = {
		outcomes: ['none', 'habit', 'area', 'variant', 'level', 'weekday', 'part'],
		field: ['none', 'habit', 'task', 'tag', 'area', 'variant', 'level', 'weekday', 'part', 'option', 'set', 'field'],
		task: ['none', 'habit', 'task', 'tag', 'area', 'variant', 'level', 'weekday', 'part'],
		slips: ['none', 'habit', 'area', 'weekday', 'part'],
		cravings: ['none', 'habit', 'area', 'weekday', 'part'],
		money: ['none', 'habit', 'area', 'weekday']
	};

	const defaultOver = (perLog: string) =>
		measureOf(perLog, measures)?.over ?? (SHARE_MEASURES.includes(perLog) || perLog === 'pctTarget'
			? 'avg'
			: perLog === 'best'
				? 'max'
				: perLog === 'option' || perLog === 'present'
					? 'count'
					: perLog === 'value' && cardFields(c, catalog)[0]?.type === 'number'
						? 'avg'
						: 'sum');

	function fitPerLog() {
		if (!choices.includes(c.perLog)) {
			c.perLog = choices[0] ?? 'done';
			c.overTime = defaultOver(c.perLog);
		}
		if (!SPLITS_BY_SOURCE[c.what.source].includes(c.split)) c.split = 'none';
	}
	function setSource(src: StatCard['what']['source']) {
		if (src === c.what.source) return;
		c.what = { source: src, metrics: [], name: null, taskId: null };
		c.compare.goalFromTargets = false;
		if (src === 'slips' || src === 'cravings') c.perLog = 'count';
		fitPerLog();
		if (c.look.chart === 'sessions' && !['field', 'task'].includes(src)) c.look.chart = 'tile';
		if (c.look.chart === 'streak' && !['outcomes', 'slips'].includes(src)) c.look.chart = 'tile';
	}
	function setPerLog(p: string) {
		c.perLog = p;
		c.overTime = defaultOver(p);
	}
	/** The card with another chart, and the choices that chart can't use put right. */
	function withChart(card: StatCard, ch: ChartKey): StatCard {
		const x = structuredClone(card);
		x.look.chart = ch;
		if (ch === 'tile' || ch === 'calendar') x.split = 'none';
		if (ch === 'calendar' && !['auto', 'day'].includes(x.bucket)) x.bucket = 'auto';
		if (ch === 'line' && x.bucket === 'all') x.bucket = 'auto';
		if (ch === 'breakdown' && x.split === 'none') x.split = breakdownSplit(x, catalog);
		if (ch !== 'bars') x.look.stacked = false;
		if (ch !== 'bars' && ch !== 'line') x.compare.rolling = 0;
		if (ch === 'tile' && x.look.size === 'full') x.look.size = 'small';
		return x;
	}
	const setChart = (ch: ChartKey) => (c = withChart(snap(), ch));
	function chartIssue(ch: ChartKey): string | null {
		const next = withChart(snap(), ch);
		return checkCard(next, statCtx(next, catalog, { hidden, measures })).find((x) => x.severity === 'block' && x.path === 'look.chart')?.reason ?? null;
	}
	const chartRows = $derived((Object.keys(CHARTS) as ChartKey[]).map((k) => ({ k, reason: k === c.look.chart ? null : chartIssue(k) })));

	const perLogOpts = $derived(sorted(choices.map((p) => ({ value: p, label: perLogLabel(p, measures) })), (p) => optionIssue('perLog', p), c.perLog));
	const overOpts = $derived(sorted(Object.entries(OVER_TIME).map(([value, label]) => ({ value, label })), (k) => optionIssue('overTime', k), c.overTime));
	const bucketOpts = $derived(sorted(Object.entries(BUCKETS).map(([value, label]) => ({ value, label })), (k) => optionIssue('bucket', k, ['bucket', 'look.chart']), c.bucket));
	const splitNow = $derived(c.split === 'tag' && c.grouping ? `tag:${c.grouping}` : c.split);
	const splitAll = $derived(
		SPLITS_BY_SOURCE[c.what.source].flatMap((k) =>
			k !== 'tag'
				? [{ value: k, label: k === 'none' ? 'Nothing: all together' : k === 'option' && ctx.parts ? `The parts of its time (${ctx.parts})` : SPLITS[k as keyof typeof SPLITS] }]
				: catalog.groupings.length > 1
					? [{ value: 'tag', label: 'Every grouping' }, ...catalog.groupings.map((g) => ({ value: `tag:${g.id}`, label: g.name }))]
					: [{ value: 'tag', label: catalog.groupings[0]?.name ?? SPLITS.tag }]
		)
	);
	const splitOpts = $derived(sorted(splitAll, (v) => optionIssue('split', v.split(':')[0], ['split', 'look.chart', 'look.stacked']), splitNow));
	function setSplit(v: string) {
		c.split = v.split(':')[0] as StatCard['split'];
		c.grouping = v.startsWith('tag:') ? v.slice(4) : undefined;
	}

	// The words under each choice, in this card's own terms.
	const fields = $derived(cardFields(c, catalog));
	const fieldWord = $derived(c.what.name ?? (fields.length ? fields.map((f) => f.name).join(' and ') : ''));
	const perLogLine = $derived(perLogSaid(c.perLog, { source: c.what.source, field: fieldWord, measure: measureOf(c.perLog, measures), parts: c.split === 'option' ? ctx.parts : null }));
	const overLine = $derived(overSaid(c));

	// Fields grouped by Task, for the field picker, narrowed by what is typed in Find a field.
	let find = $state('');
	const byTask = $derived.by(() => {
		const q = find.trim().toLowerCase();
		return catalog.tasks
			.map((t) => ({ t, ms: catalog.metrics.filter((m) => m.taskId === t.id && (!q || t.name.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))) }))
			.filter((x) => x.ms.length);
	});
	const anyFields = $derived(catalog.metrics.some((m) => catalog.tasks.some((t) => t.id === m.taskId)));
	const names = $derived([...new Set(catalog.metrics.map((m) => m.name))].sort((a, b) => a.localeCompare(b)));
	let rollup = $state(untrack(() => !!initial.what.name));
	function toggleMetric(id: string) {
		const has = c.what.metrics.includes(id);
		c.what.metrics = has ? c.what.metrics.filter((x) => x !== id) : [...c.what.metrics, id].slice(0, 10);
		c.what.name = null;
		fitPerLog();
		if (!choices.includes(c.perLog)) setPerLog(choices[0]);
	}
	function setRollup(on: boolean) {
		rollup = on;
		c.what.metrics = [];
		c.what.name = on ? (names[0] ?? null) : null;
		fitPerLog();
	}
	const toggle = <T,>(xs: T[], x: T) => (xs.includes(x) ? xs.filter((y) => y !== x) : [...xs, x]);

	// The range: a preset, the page's own, or since a date. Clearing the date goes back to the range it had before.
	const today = () => accountToday ?? new Date().toLocaleDateString('en-CA');
	let since = $state(untrack(() => (initial.range.startsWith('since:') ? initial.range.slice(6) : '')));
	let beforeSince = untrack(() => (initial.range.startsWith('since:') ? null : initial.range));
	const rangeSel = $derived(c.range.startsWith('since:') ? 'since' : c.range);
	function pickRange(v: string) {
		if (v !== 'since') return void (c.range = v);
		if (!c.range.startsWith('since:')) beforeSince = c.range;
		since ||= today();
		c.range = `since:${since}`;
	}
	function setSince(d: string) {
		since = d;
		c.range = d ? `since:${d}` : rangeBeforeSince(beforeSince);
	}
	// A date box gives a date after each part typed, so a typed date is kept on Enter or on leaving the box, and one
	// picked from its calendar at once; never part way through typing, when All settings would save it.
	let sinceTyped = false;
	function keepSince(el: HTMLInputElement) {
		sinceTyped = false;
		// A box going away with the range moved off it keeps nothing.
		if (rangeSel !== 'since') return;
		if (sinceReady(el.value)) setSince(el.value);
		else if (!el.value && !el.validity.badInput) setSince('');
		else el.value = since;
	}
	function sinceKey(e: KeyboardEvent & { currentTarget: HTMLInputElement }) {
		if (e.key !== 'Enter') return void (sinceTyped = true);
		e.preventDefault();
		keepSince(e.currentTarget);
	}

	const filterCount = $derived(c.filter.habits.length + c.filter.tags.length + c.filter.areas.length);

	// Live preview, a moment after the last change.
	let preview = $state<CardResult | null>(null);
	let previewCard = $state<StatCard | null>(null);
	let loading = $state(false);
	let failed = $state<string | null>(null);
	$effect(() => {
		const card = snap();
		if (blocks.length) return;
		const t = setTimeout(async () => {
			loading = true;
			try {
				const res = await fetch('/api/stats', {
					method: 'POST',
					headers: { 'content-type': 'application/json' },
					body: JSON.stringify({ op: 'preview', card, ctx: board })
				});
				if (!res.ok) throw new Error((await res.json().catch(() => null))?.message ?? 'This card couldn’t be worked out. Change a choice and the preview tries again.');
				const j = await res.json();
				preview = j.result;
				previewCard = j.card;
				failed = null;
			} catch (e) {
				failed = (e as Error).message;
			} finally {
				loading = false;
			}
		}, 300);
		return () => clearTimeout(t);
	});

	/** What the preview reads now, to offer as a goal: the average bar of one series, or the card's one number. */
	const nowValue = $derived.by(() => {
		if (!preview || preview.empty || preview.kind === 'percent') return null;
		if ((preview.chart === 'bars' || preview.chart === 'line') && preview.series.length === 1) {
			const vs = preview.series[0].values.filter((v): v is number => v !== null);
			return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
		}
		return preview.chart === 'tile' || preview.chart === 'goal' ? preview.total : null;
	});
	const nowGoal = $derived(nowValue !== null && nowValue > 0 ? Number(nowValue.toPrecision(2)) : null);

	function save() {
		const out = snap();
		out.title = out.title.trim() || title;
		return onsave(out);
	}
	let saved = untrack(() => JSON.stringify(snap()));
	/** Saves what changed, unless the rules block it. One that failed is sent again with the next change, or on the way out. */
	async function flush() {
		const now = JSON.stringify(snap());
		if (!live || now === saved || blocks.length) return;
		const was = saved;
		saved = now;
		if ((await save()) === false && saved === now) saved = was;
	}
	$effect(() => {
		void JSON.stringify(snap());
		const t = setTimeout(flush, 800);
		return () => clearTimeout(t);
	});
	onDestroy(() => void flush());
	const usesBucket = $derived(bucketLabel(c.look.chart) !== null);
	const splits = $derived(!['tile', 'calendar'].includes(c.look.chart));
	const top = $derived(topLabel(c));
	// Archived ones after the live ones: a card can still read their history (and says so).
	const habits = $derived(liveFirst(catalog.habits));

	// Compare and goals opens by itself when it holds something, and from a card type that needs a goal.
	let compareOpen = $state(untrack(() => initial.compare.previous || initial.compare.goal !== null || initial.compare.goalFromTargets || initial.compare.running || initial.compare.rolling !== 0));
	let goalBox = $state<HTMLInputElement>();
	async function toGoal() {
		compareOpen = true;
		await tick();
		goalBox?.focus();
	}
	// ----- A new measure, made here for a Task card: name, formula with the Task's field names to put in, and it counts by it -----
	let measuring = $state(false);
	let mName = $state('');
	let mFormula = $state('');
	let mProblem = $state('');
	let mBox = $state<HTMLInputElement>();
	const mFields = $derived([
		...new Set(
			catalog.metrics
				.filter((m) => (!c.what.taskId || m.taskId === c.what.taskId) && ['number', 'count', 'duration'].includes(m.type))
				.map((m) => m.name)
		)
	]);
	/** Put `[Name]` where the cursor is in the formula. */
	async function putField(name: string) {
		const at = mBox?.selectionStart ?? mFormula.length;
		const end = mBox?.selectionEnd ?? at;
		const bit = `[${name}]`;
		mFormula = mFormula.slice(0, at) + bit + mFormula.slice(end);
		await tick();
		mBox?.focus();
		mBox?.setSelectionRange(at + bit.length, at + bit.length);
	}
	async function makeMeasure() {
		const name = mName.trim();
		const formula = mFormula.trim();
		const problem = !name ? 'Give the measure a name.' : !formula ? 'Write its formula, with field names in square brackets.' : formulaProblem(formula);
		if (problem) return void (mProblem = problem);
		if (measures.some((m) => !m.off && m.name.trim().toLowerCase() === name.toLowerCase())) return void (mProblem = `A measure called ${name} is on your list already: pick it above, or give this one another name.`);
		const id = newId();
		// Worked out on each set when the Task logs in sets, else once per log; Settings › Measures changes the rest.
		const sets = catalog.metrics.some((m) => (!c.what.taskId || m.taskId === c.what.taskId) && m.repeats);
		try {
			await statsOp({ op: 'measure.save', measure: { id, name, formula, per: sets ? 'set' : 'log', combine: 'sum', unit: '' } });
		} catch (e) {
			return void (mProblem = (e as Error).message);
		}
		await refreshAll();
		setPerLog(`custom:${id}`);
		measuring = false;
		mName = mFormula = mProblem = '';
		showToast(`Made the measure ${name}, and this card counts by it. Its unit and the rest are under Settings › Measures.`, undoOp({ op: 'measure.delete', id }));
	}

	/** A reason as a sentence, with its full stop. */
	const stop = (s: string) => (/[.!?]$/.test(s) ? s : `${s}.`);
	/** Enter in Name saves a new card that nothing blocks. */
	function nameKey(e: KeyboardEvent) {
		if (e.key !== 'Enter' || live || saving || blocks.length) return;
		e.preventDefault();
		void save();
	}
</script>

<div class="builder">
	<section class="preview card" aria-live="polite">
		<h3>{c.title.trim() || title}</h3>
		<div class="muted meta">Preview{loading ? ' · working it out…' : ''}</div>
		{#if blocks.length}
			<p class="muted">Put right first: {stop(blocks[0].reason)}</p>
		{:else if failed}
			<p class="error">{failed}</p>
		{:else if preview && previewCard}
			<div class:stale={loading}>
				{#if preview.empty}
					<p class="muted">
						{filterCount ? 'Nothing logged here with this card’s own filter on.' : filtered ? 'Nothing logged here with the page’s Filter on.' : c.range === 'all' ? 'Nothing logged yet. The card fills in as you log.' : 'Nothing logged in this range yet. The card fills in as you log.'}
					</p>
					{#if (c.range !== 'all' && c.look.chart !== 'streak') || filterCount}
						<div class="l-cluster">
							{#if c.range !== 'all' && c.look.chart !== 'streak'}<button type="button" class="quiet" onclick={() => (c.range = 'all')}>Try all time</button>{/if}
							{#if filterCount}<button type="button" class="quiet" onclick={() => (c.filter = { habits: [], tags: [], areas: [] })}>Clear this card’s filter</button>{/if}
						</div>
					{/if}
				{:else}
					<Chart card={previewCard} r={preview} rangeKey={c.range === 'page' ? board.range : c.range} />
				{/if}
				{#each preview.notes as n (n)}<p class="muted meta">{n}</p>{/each}
			</div>
		{/if}
	</section>

	<div class="form stack">
		{#if !live}<Hint id="stats-builder" />{/if}
		<div class="field">
			<label class="label" for="{uid}-name">Name</label>
			<input id="{uid}-name" bind:value={c.title} maxlength="60" placeholder={title} onkeydown={nameKey} aria-describedby={describedBy('name', true)} />
			<p class="field-hint meta" id="{uid}-name-h">Left empty, it says what the card shows.</p>
		</div>

		<fieldset class="field-group">
			<legend class="label">What it reads</legend>
			<div class="chips">
				{#each Object.entries(SOURCES) as [k, label] (k)}
					<button type="button" class="toggle" aria-pressed={c.what.source === k} onclick={() => setSource(k as StatCard['what']['source'])}>{label}</button>
				{/each}
			</div>
			{#if c.what.source === 'field'}
				<div class="row mode">
					<label class="inline"><input type="radio" checked={!rollup} onchange={() => setRollup(false)} /> Pick fields</label>
					<label class="inline"><input type="radio" checked={rollup} onchange={() => setRollup(true)} /> Every field with one name</label>
				</div>
				{#if rollup}
					<div class="field">
						<label class="label" for="{uid}-fname">Field name</label>
						<select id="{uid}-fname" aria-describedby={describedBy('fname', true)} value={c.what.name ?? ''} onchange={(e) => ((c.what.name = (e.currentTarget as HTMLSelectElement).value), fitPerLog())}>
							{#each names as n (n)}<option value={n}>{n}</option>{/each}
						</select>
						<p class="field-hint meta" id="{uid}-fname-h">Adds up every field with this name across your Tasks, in one unit. Fields in a unit that can't be converted are left out, with a note.</p>
					</div>
				{:else if anyFields}
					{#if catalog.tasks.length > 1}
						<div class="field find">
							<label class="label" for="{uid}-find">Find a field or Task</label>
							<input id="{uid}-find" type="search" bind:value={find} placeholder={ex('taskSearch')} />
						</div>
					{/if}
					<div class="fields">
						{#each byTask as g (g.t.id)}
							<div class="group">
								<div class="muted meta">{g.t.name}</div>
								<div class="chips">
									{#each g.ms as m (m.id)}
										<button type="button" class="toggle" aria-pressed={c.what.metrics.includes(m.id)} onclick={() => toggleMetric(m.id)}>
											{m.name}{m.unit ? ` (${m.unit})` : ''}{m.repeats ? ' · per set' : ''}
										</button>
									{/each}
								</div>
							</div>
						{:else}
							<p class="muted meta">No field or Task is called “{find.trim()}”. <button type="button" class="link" onclick={() => (find = '')}>Show them all</button></p>
						{/each}
					</div>
				{:else}
					<p class="field-hint meta">No Task has fields yet. Fields are what you fill in when you log, such as {ex('field')}. <a href="/library">Add a field to a Task in the Library</a></p>
				{/if}
			{:else if c.what.source === 'task'}
				<div class="field">
					<label class="label" for="{uid}-task">Task</label>
					<select id="{uid}-task" value={c.what.taskId ?? ''} onchange={(e) => ((c.what.taskId = (e.currentTarget as HTMLSelectElement).value || null), fitPerLog())}>
						<option value="">Every Task</option>
						{#each catalog.tasks as t (t.id)}<option value={t.id}>{t.name}{t.logged ? '' : ' (no logs yet)'}</option>{/each}
					</select>
				</div>
				{#if !catalog.tasks.length}<p class="field-hint meta">There are no Tasks yet. <a href="/library/new">Make a Task</a></p>{/if}
			{/if}
		</fieldset>

		<div class="grid2">
			<div class="field">
				<label class="label" for="{uid}-perlog">Each log counts as</label>
				<select id="{uid}-perlog" aria-describedby={describedBy('perlog', true, perLogOpts.off)} value={c.perLog} onchange={(e) => setPerLog((e.currentTarget as HTMLSelectElement).value)}>
					{#each perLogOpts.offered as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
				<p class="field-hint meta" id="{uid}-perlog-h">{perLogLine}</p>
				{#each perLogOpts.off as line, i (line)}<p class="field-hint meta" id="{uid}-perlog-o{i}">{line}</p>{/each}
			</div>
			<div class="field">
				<label class="label" for="{uid}-over">How the logs combine</label>
				<select id="{uid}-over" aria-describedby={describedBy('over', true, overOpts.off)} bind:value={c.overTime}>
					{#each overOpts.offered as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
				</select>
				<p class="field-hint meta" id="{uid}-over-h">{overLine}</p>
				{#each overOpts.off as line, i (line)}<p class="field-hint meta" id="{uid}-over-o{i}">{line}</p>{/each}
			</div>
		</div>

		{#if c.what.source === 'task'}
			<details bind:open={measuring}>
				<summary>New measure, from this Task’s fields…</summary>
				<div class="stack inner">
					<div class="field">
						<label class="label" for="{uid}-mname">Name of the measure</label>
						<input id="{uid}-mname" bind:value={mName} maxlength="40" placeholder={ex('measure')} />
					</div>
					<div class="field">
						<label class="label" for="{uid}-formula">Formula</label>
						<input id="{uid}-formula" aria-describedby={describedBy('formula', true)} bind:this={mBox} bind:value={mFormula} maxlength="1000" placeholder={ex('formula')} spellcheck="false" autocomplete="off" onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), makeMeasure())} />
						<p class="field-hint meta" id="{uid}-formula-h">Field names go in square brackets, with + - * / and numbers.{mFields.length ? ' Press a field to put it in:' : ' This Task has no number fields yet.'}</p>
					</div>
					{#if mFields.length}
						<div class="chips">{#each mFields as f (f)}<button type="button" onclick={() => putField(f)}>[{f}]</button>{/each}</div>
					{/if}
					{#if mProblem}<p class="error meta" role="alert">{mProblem}</p>{/if}
					<div><button type="button" onclick={makeMeasure}>Make it and count by it</button></div>
				</div>
			</details>
		{/if}

		<fieldset class="field-group">
			<legend class="label">Card type</legend>
			<div class="chips">
				{#each chartRows.filter((r) => !r.reason) as r (r.k)}
					<button type="button" class="toggle" aria-pressed={c.look.chart === r.k} onclick={() => setChart(r.k)}>{CHARTS[r.k]}</button>
				{/each}
			</div>
			<p class="field-hint meta">{CHARTS[c.look.chart]}: {CHART_ABOUT[c.look.chart].charAt(0).toLowerCase()}{CHART_ABOUT[c.look.chart].slice(1)}</p>
			{#if chartRows.some((r) => r.reason)}
				<ul class="field-hint meta not-now" aria-label="Card types not offered for this card">
					{#each chartRows.filter((r) => r.reason) as r (r.k)}
						<li>{stop(r.reason ?? '')}{#if r.k === 'goal' && !why('compare.goal')}{' '}<button type="button" class="link" onclick={toGoal}>Set a goal</button>{/if}</li>
					{/each}
				</ul>
			{/if}
		</fieldset>

		{#if usesBucket || splits}
			<div class="grid2">
				{#if usesBucket}
					<div class="field">
						<label class="label" for="{uid}-bucket">{bucketLabel(c.look.chart)}</label>
						<select id="{uid}-bucket" aria-describedby={describedBy('bucket', false, bucketOpts.off)} bind:value={c.bucket}>
							{#each bucketOpts.offered as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
						</select>
						{#each bucketOpts.off as line, i (line)}<p class="field-hint meta" id="{uid}-bucket-o{i}">{line}</p>{/each}
					</div>
				{/if}
				{#if splits}
					<div class="field">
						<label class="label" for="{uid}-split">{splitLabel(c.look.chart)}</label>
						<select id="{uid}-split" aria-describedby={describedBy('split', false, splitOpts.off)} value={splitNow} onchange={(e) => setSplit((e.currentTarget as HTMLSelectElement).value)}>
							{#each splitOpts.offered as o (o.value)}<option value={o.value}>{o.label}</option>{/each}
						</select>
						{#each splitOpts.off as line, i (line)}<p class="field-hint meta" id="{uid}-split-o{i}">{line}</p>{/each}
					</div>
				{/if}
			</div>
		{/if}

		{#if c.look.chart !== 'streak'}
			<div class="grid2">
				<div class="field">
					<label class="label" for="{uid}-range">Range</label>
					<select id="{uid}-range" value={rangeSel} onchange={(e) => pickRange((e.currentTarget as HTMLSelectElement).value)}>
						<option value="page">{pageWord}</option>
						{#each Object.entries(RANGES) as [k, label] (k)}<option value={k}>{label}</option>{/each}
						<option value="since">Since a date…</option>
					</select>
				</div>
				{#if rangeSel === 'since'}
					<div class="field">
						<label class="label" for="{uid}-since">Since</label>
						<input
							id="{uid}-since"
							type="date"
							class="w-text"
							value={since}
							max={today()}
							aria-describedby={describedBy('since', true)}
							onkeydown={sinceKey}
							onpointerdown={() => (sinceTyped = false)}
							onchange={(e) => !sinceTyped && keepSince(e.currentTarget)}
							onblur={(e) => keepSince(e.currentTarget)}
						/>
						<p class="field-hint meta" id="{uid}-since-h">Press Enter or leave the box to keep a date you type. Cleared, it goes back to the range it had.</p>
					</div>
				{/if}
			</div>
		{/if}

		<details>
			<summary>Only some habits, tags or Areas{filterCount ? ` (${filterCount})` : ''}</summary>
			<div class="stack inner">
				<div>
					<div class="muted meta">Habits</div>
					<div class="chips">
						{#each habits as h (h.id)}
							<button type="button" class="toggle" aria-pressed={c.filter.habits.includes(h.id)} onclick={() => (c.filter.habits = toggle(c.filter.habits, h.id))}>{habitPick(h)}</button>
						{/each}
					</div>
				</div>
				{#if catalog.tags.length}
					<div>
						<div class="muted meta">Tags</div>
						<div class="chips">
							{#each catalog.tags as t (t)}
								<button type="button" class="toggle" aria-pressed={c.filter.tags.includes(t)} onclick={() => (c.filter.tags = toggle(c.filter.tags, t))}>{t}</button>
							{/each}
						</div>
					</div>
				{/if}
				{#if catalog.areas.length}
					<div>
						<div class="muted meta">Areas</div>
						<div class="chips">
							{#each catalog.areas as a (a.id)}
								<button type="button" class="toggle" aria-pressed={c.filter.areas.includes(a.id)} onclick={() => (c.filter.areas = toggle(c.filter.areas, a.id))}>{a.icon} {a.name}</button>
							{/each}
						</div>
					</div>
				{/if}
			</div>
		</details>

		<details bind:open={compareOpen}>
			<summary>Compare and goals</summary>
			<div class="stack inner">
				<Hint id="stats-goal" when={c.compare.goal === null && !c.compare.goalFromTargets} />
				<label class="inline"><input type="checkbox" bind:checked={c.compare.previous} /> Show the change from the period before</label>
				<div class="grid2">
					<div class="field">
						<label class="label" for="{uid}-goal">Goal</label>
						<input
							id="{uid}-goal"
							bind:this={goalBox}
							type="number"
							step="any"
							value={c.compare.goal ?? ''}
							disabled={!!why('compare.goal')}
							oninput={(e) => {
								c.compare.goal = goalOf((e.currentTarget as HTMLInputElement).value);
								if (c.compare.goal === null) c.compare.goalMax = null;
							}}
						/>
					</div>
					<!-- A range needs its bottom first: Up to stands once there is a goal. -->
					{#if c.compare.goal !== null}
						<div class="field">
							<label class="label" for="{uid}-goalmax">Up to, for a goal range</label>
							<input id="{uid}-goalmax" type="number" step="any" value={c.compare.goalMax ?? ''} oninput={(e) => (c.compare.goalMax = goalOf((e.currentTarget as HTMLInputElement).value))} />
						</div>
					{/if}
				</div>
				{#if nowGoal !== null && c.compare.goal === null && !why('compare.goal') && preview}
					<p class="field-hint meta">It reads about {said(nowValue, preview.unit, preview.kind)} now. <button type="button" class="link" onclick={() => (c.compare.goal = nowGoal)}>Start the goal at {nowGoal}</button></p>
				{/if}
				{#each [...new Set([why('compare.goal'), c.compare.goal === null ? null : why('compare.goalMax')])].filter(Boolean) as reason (reason)}<p class="field-hint meta">{stop(reason ?? '')}</p>{/each}
				{#if c.what.source === 'field'}
					<label class="inline">
						<input type="checkbox" bind:checked={c.compare.goalFromTargets} disabled={!!why('compare.goalFromTargets')} /> Use the targets from the plan as the goal
					</label>
					{#if why('compare.goalFromTargets')}<p class="field-hint meta">{stop(why('compare.goalFromTargets') ?? '')}</p>{/if}
				{/if}
				<label class="inline" class:off={!!why('compare.running')}>
					<input type="checkbox" bind:checked={c.compare.running} disabled={!!why('compare.running')} /> Running total
				</label>
				{#if why('compare.running')}<p class="field-hint meta">{stop(why('compare.running') ?? '')}</p>{/if}
				<div class="field">
					<label class="label" for="{uid}-rolling">Smooth with a rolling average</label>
					<select id="{uid}-rolling" aria-describedby={describedBy('rolling', !!why('compare.rolling'))} bind:value={c.compare.rolling} disabled={!!why('compare.rolling')}>
						<option value={0}>None</option>
						<option value={7}>Over 7 days</option>
						<option value={30}>Over 30 days</option>
					</select>
					{#if why('compare.rolling')}<p class="field-hint meta" id="{uid}-rolling-h">{stop(why('compare.rolling') ?? '')}</p>{/if}
				</div>
			</div>
		</details>

		<details>
			<summary>Look</summary>
			<div class="stack inner">
				<div class="grid2">
					<div class="field">
						<label class="label" for="{uid}-size">Size</label>
						<select id="{uid}-size" bind:value={c.look.size}>
							{#each Object.entries(SIZES).filter(([k]) => k !== 'full' || c.look.chart !== 'tile') as [k, label] (k)}<option value={k}>{label}</option>{/each}
						</select>
					</div>
					{#if top}
						<div class="field">
							<label class="label" for="{uid}-top">{top}</label>
							<input
								id="{uid}-top"
								type="number"
								class="w-num"
								inputmode="numeric"
								min="1"
								max="20"
								value={c.look.top}
								aria-describedby={describedBy('top', true)}
								onchange={(e) => {
									const n = clampInt(e.currentTarget.value, 1, 20);
									if (n !== null) c.look.top = n;
									e.currentTarget.value = String(c.look.top);
								}}
							/>
							<p class="field-hint meta" id="{uid}-top-h">A whole number from 1 to 20.</p>
						</div>
					{/if}
				</div>
				{#if c.look.chart === 'bars'}
					<label class="inline">
						<input type="checkbox" bind:checked={c.look.stacked} disabled={!c.look.stacked && !!optionIssue('look.stacked', true)} /> Stack the bars
					</label>
					{#if !c.look.stacked && optionIssue('look.stacked', true)}<p class="field-hint meta">{stop(optionIssue('look.stacked', true) ?? '')}</p>{/if}
				{/if}
			</div>
		</details>

		{#if issues.length}
			<ul class="issues">
				{#each issues as i (i.path + i.reason)}
					<li class:error={i.severity === 'block'} class:muted={i.severity === 'warn'}>{i.reason}</li>
				{/each}
			</ul>
		{/if}

		{#if live}
			<p class="meta" role="status">{blocks.length ? 'This isn’t saved until it is put right.' : problem ? `Not saved. ${problem}` : ''}</p>
			<div class="actions-bar l-stack"><div class="l-cluster"><button type="button" onclick={oncancel}>Close</button></div></div>
		{:else}
			<div class="actions-bar l-stack">
				<div class="l-cluster">
					<button type="button" class="primary" aria-disabled={!!blocks.length || saving} aria-describedby={blocks.length ? `${uid}-save-why` : undefined} onclick={() => !blocks.length && !saving && save()}>{saving ? 'Saving…' : 'Save card'}</button>
					<button type="button" onclick={oncancel}>Cancel</button>
				</div>
				{#if blocks.length}<p class="field-hint meta" id="{uid}-save-why">Save card waits until this is put right: {stop(blocks[0].reason)}</p>{/if}
			</div>
		{/if}
	</div>
</div>

<style>
	.builder {
		display: grid;
		/* A wide chart scrolls in its box; it never widens the form. */
		grid-template-columns: minmax(0, 1fr);
		gap: var(--space-group);
	}
	@media (min-width: 900px) {
		.builder {
			grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
			align-items: start;
		}
		.preview {
			position: sticky;
			top: var(--space-group);
		}
	}
	.preview h3 {
		margin: 0;
		font-size: var(--font-size-card-title);
		overflow-wrap: anywhere;
	}
	.preview > div:nth-child(2) {
		margin-bottom: var(--space-inline);
	}
	.stale {
		opacity: 0.55;
		transition: opacity 0.2s;
	}
	.grid2 {
		display: grid;
		grid-template-columns: repeat(auto-fit, minmax(12rem, 1fr));
		gap: var(--space-inline);
		align-items: start;
	}
	.inline {
		display: flex;
		align-items: center;
		gap: var(--space-tight);
		color: var(--ink);
	}
	.inline.off {
		color: var(--ink-muted);
	}
	.mode {
		margin: var(--space-inline) 0 var(--space-tight);
		gap: var(--space-group);
	}
	.find {
		margin-top: var(--space-inline);
	}
	.fields {
		max-height: 16rem;
		overflow: auto;
		margin-top: var(--space-inline);
	}
	.group + .group {
		margin-top: var(--space-inline);
	}
	.not-now {
		margin: var(--space-tight) 0 0;
		padding-left: var(--space-indent);
	}
	details summary {
		cursor: pointer;
		color: var(--accent);
		font-size: var(--font-size-label);
	}
	.inner {
		margin-top: var(--space-inline);
	}
	/* A field's lines are paragraphs, as in Field's markup; the frame spaces them, so they keep no margin of their own. */
	.field > p {
		margin-block-end: 0;
	}
	.issues {
		margin: 0;
		padding-left: var(--space-indent);
		font-size: var(--font-size-meta);
	}
</style>
