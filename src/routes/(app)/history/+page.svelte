<script lang="ts">
	// What happened, a day at a time, newest first. The Journal is this page with notes only.
	import { tick, untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { readPhone, wideQuery } from '#lib/wide.ts';
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import { enhance } from '#lib/enhance.ts';
	import ViewSentence from '#lib/ViewSentence.svelte';
	import DaysBlock from '#lib/days/DaysBlock.svelte';
	import YearStrip from '#lib/days/YearStrip.svelte';
	import { datesIn, historyHref, type Count } from '#lib/days/days.ts';
	import { addDays } from '#lib/engine/dates.ts';
	import { historyWords, sentence } from '#lib/view-words.ts';
	import { fromTemplate } from '#lib/views.ts';
	import { whenShown } from '#lib/private/client.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import type { HintId } from '#lib/hints.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { showToast } from '#lib/toast.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import PagePair from '#lib/ui/PagePair.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import BulkBar from '#lib/bulk/BulkBar.svelte';
	import DayNote from '#lib/DayNote.svelte';
	import Markdown from '#lib/Markdown.svelte';
	import { dayCount, dayTitle, placeNotes, type DayLog } from '#lib/history/day.ts';
	import { counts } from '#lib/engine/scoring.ts';
	import { dayExcerpt } from '#lib/journal.ts';
	import { saveLayout } from '#lib/viewclient.ts';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { spanSaid, WHY_SAID } from '#lib/focus/clock.ts';
	import { dropLine, giveAsk } from '#lib/focus/focus.svelte.ts';

	let { data } = $props();
	const phone = readPhone();

	let views = $state(untrack(() => data.views));
	let view = $state(untrack(() => data.initial));
	let sentenceBar = $state<ReturnType<typeof ViewSentence>>();
	whenShown(() => {
		if (sentenceBar) return sentenceBar.shownAgain(data.views);
		views = data.views;
		view = data.initial;
	});
	/** Select days, the page's one second state. The Journal has none, so going there leaves it. */
	let selecting = $state(false);
	$effect.pre(() => {
		if (data.notesOnly) selecting = false;
	});
	const selected = new SvelteSet<string>();
	let outcome = $state(new Map<string, { tag?: string; reason?: string }>());
	let q = $derived(data.q);

	type Occ = (typeof data.history)[number][1]['occurrences'][number];
	type Note = (typeof data.notes)[string]['items'][number];
	const title = (d: string) => dayTitle(d, data.today);
	const levelName = { minimum: 'Minimum', target: 'Target', stretch: 'Stretch' } as const;

	const fits = (x: { habitId: string; areaId: string | null }) =>
		(!view.habit || x.habitId === view.habit) && (!view.areas.length || view.areas.includes(x.areaId ?? ''));
	const filtering = $derived(!!view.habit || view.areas.length > 0 || view.status !== 'all');
	type Day = (typeof days)[number];
	/** Days with only what passes the filters; empty days drop out. */
	const days = $derived.by(() => {
		const out = data.history
			.map(([date, day]) => {
				const w = data.notes[date];
				// With notes only, the rows that have one.
				const wrote = (kind: 'slip' | null) => (x: { habitId: string }) => !data.notesOnly || (w?.items ?? []).some((i) => i.habitId === x.habitId && (i.kind === 'slip') === (kind === 'slip'));
				const status = data.notesOnly ? 'all' : view.status;
				const occurrences = status === 'slip' ? [] : day.occurrences.filter((o) => fits(o) && wrote(null)(o) && (status === 'all' || o.status === status));
				const slips = status === 'all' || status === 'slip' ? day.slips.filter((s) => fits(s) && wrote('slip')(s)) : [];
				// A note belongs to its habit; the day's own note shows while nothing is filtered.
				const shows = (i: { habitId: string | null }) => [...occurrences, ...slips].some((x) => x.habitId === i.habitId);
				const items = (w?.items ?? []).filter((i) => (view.habit ? i.habitId === view.habit : view.areas.length || status !== 'all' ? shows(i) : true));
				// Focus time is no habit's: it shows while nothing filters, searches or keeps to notes.
				const focus = filtering || data.notesOnly || data.q || data.mood ? [] : (data.focus[date] ?? []);
				const todos = filtering || data.notesOnly || data.q || data.mood ? [] : (data.todos[date] ?? []);
				return { date, occurrences, slips, focus, todos, items, notes: placeNotes(items, occurrences, slips), moods: data.notesOnly ? (w?.moods ?? []) : [], count: dayCount(countedOn(date, day.occurrences)) };
			})
			.filter((d) => d.occurrences.length || d.slips.length || d.focus.length || d.todos.length || d.items.length || d.moods.length);
		return view.sort === 'oldest' ? out.reverse() : out;
	});
	/** A day's logs as its count sees them: today's also holds what is still to do. */
	const countedOn = <T extends DayLog>(date: string, logs: T[]): DayLog[] => (date === data.today ? [...logs, ...data.openToday] : logs);
	const logsOf = $derived(new Map(data.history.map(([date, d]) => [date, countedOn(date, d.occurrences)])));
	const yesterday = $derived(dayCount(logsOf.get(data.yesterday) ?? []));
	// The server draws what this browser said last time (#lib/wide.ts); in the browser the screen itself answers.
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	const withLogs = $derived(data.history.filter(([, d]) => d.occurrences.some((o) => o.status === 'done')).length);

	/** A tracker's log is a record: it says Logged, never done or missed. */
	const logged = (o: Occ) => !counts(o) && o.status !== 'skipped';
	function words(o: Occ): string {
		const done = logged(o) ? 'Logged' : o.status === 'done' ? `Done${o.levels?.enabled ? ` at ${levelName[o.level ?? 'target']}` : ''}` : o.status === 'skipped' ? 'Skipped' : 'Missed';
		const values = views.history.values ? (data.values[o.id] ?? []).join(' · ') : data.entryCounts[o.id] ? `${data.entryCounts[o.id]} ${data.entryCounts[o.id] === 1 ? 'entry' : 'entries'}` : '';
		return [done, o.variant, data.partial[o.id] || null, values].filter(Boolean).join(' · ');
	}
	const canLog = (date: string) => data.canBackfill && date < data.today && (!data.windowFrom || date >= data.windowFrom);
	const hrefOf = (o: Occ, date: string) => (o.status === 'done' || logged(o) ? `/log/${o.id}` : `/?day=${date}`);

	/** Show or hide what each log holds, from the sentence or the ⋯: the line above the tabs says so, with Undo. */
	function setValues(on: boolean, said = true) {
		if (on === views.history.values) return;
		const before = views.history;
		views.history = { ...before, values: on };
		saveLayout({ op: 'patch', history: { values: on } }, () => (views.history = before), () => setValues(on, false));
		if (said) showToast(on ? 'History now shows what each log holds.' : 'History now shows logs without their values.', () => setValues(!on, false));
	}
	/** The address for these filters; browsing keeps how far back it goes. */
	function at(o: { q?: string; notes?: boolean; mood?: string; days?: number }) {
		const p = new URLSearchParams();
		if (o.notes ?? data.notesOnly) p.set('notes', '');
		if (o.q ?? data.q) p.set('q', o.q ?? data.q);
		if (o.mood ?? data.mood) p.set('mood', o.mood ?? data.mood);
		if (o.days) p.set('days', String(o.days));
		const s = p.toString().replace(/notes=(&|$)/, 'notes$1');
		return `/history${s ? `?${s}` : ''}`;
	}
	// ----- A phone: one day at a time -----
	// The days block picks the day under it (its address says which, so ‹ and a reload keep it), and the earlier ones are
	// folded lines. A search, a filter, Notes only and Select days are about many days, so those keep the list.
	const oneDay = $derived(phone.current && !filtering && !selecting && !data.notesOnly && !data.q && !data.mood && !data.setup);
	/** Read once the page stands: the server never sees the address's #. */
	let picked = $state<string | null>(null);
	$effect(() => {
		const d = /^#d-(\d{4}-\d\d-\d\d)$/.exec(page.url.hash)?.[1];
		picked = d && d <= data.today ? d : null;
	});
	const dayOn = $derived(picked ?? data.today);
	const onIt = $derived(days.find((d) => d.date === dayOn));
	const earlier = $derived(days.filter((d) => d.date !== dayOn));
	/** Which of the earlier days are open: each visit starts with them folded. */
	const unfolded = new SvelteSet<string>();
	const flip = (d: string) => void (unfolded.delete(d) || unfolded.add(d));
	const foldsOpen = $derived(views.history.phone);
	function foldPhone(own: Partial<typeof views.history.phone>) {
		const before = views.history;
		views.history = { ...before, phone: { ...before.phone, ...own } };
		saveLayout({ op: 'patch', history: { phone: views.history.phone } }, () => (views.history = before));
	}
	let searching = $state(false);
	let findBox = $state<HTMLInputElement>();
	async function openSearch() {
		searching = true;
		await tick();
		findBox?.focus();
	}

	/** The days the list draws now: a day goes to its place in it, else (historyHref) to the list loaded back to it or its page. */
	const listed = $derived(new Set(oneDay ? datesIn(addDays(data.today, 1 - data.days), data.today) : days.map((x) => x.date)));
	const dayHref = (d: string, c: Count | undefined) => historyHref(d, data.today, listed, data.days, !!c?.[1], (n) => at({ days: n }));
	const find = (e: Event) => {
		e.preventDefault();
		goto(at({ q: q.trim() }), { reset: false });
	};
	/** The search box: on a phone once Search in the ⋯ asked for it, or while something is searched. */
	const finding = $derived(!phone.current || searching || data.notesOnly || !!data.q || !!data.mood);
	const wordsCtx = $derived({ areas: data.areas, habits: data.habits, values: views.history.values, setValues });
	const viewWords = $derived(historyWords(view, wordsCtx));
	/** Nothing filters the days any more: said in the band, with Undo and Keep as new view, as the sentence's words are. */
	function clearFilters() {
		const next = { ...view, habit: null, areas: [], status: 'all' as const };
		if (sentenceBar) sentenceBar.change(next, 'now shows every day', 'Every day');
		else view = next;
	}
	// One at a time, under the sentence: its words, Select days once there are days to tick, then a view of its own.
	const hintIds = $derived<HintId[]>([
		'views-sentence',
		...(days.length >= 6 ? ['views-select-days' as const] : []),
		...(views.saved.some((s) => s.page === 'history') ? [] : ['views-keep' as const])
	]);
	let openNotes = $state<Record<string, boolean>>({});
	/** Long enough to fold: more than about four lines. */
	const long = (text: string) => text.length > 280 || text.split('\n').length > 5;
	let setupProblem = $state('');
</script>

<svelte:head><title>{data.notesOnly ? 'Journal' : 'History'} · ittracks</title></svelte:head>

<TitleLine
	title="History"
	hint={data.notesOnly
		? `${days.length} ${days.length === 1 ? 'day' : 'days'} with something written`
		: [`${withLogs} ${withLogs === 1 ? 'day' : 'days'} with logs`, yesterday.of ? `${yesterday.done} of ${yesterday.of} done yesterday` : '', phone.current && filtering ? viewWords[0].shown : ''].filter(Boolean).join(' · ')}
	state={data.notesOnly ? undefined : { label: 'Select days', pressed: selecting, onchange: (on) => ((selecting = on), on && retireHint('views-select-days')), hint: 'Tick days to skip them together.' }}
	add={data.canBackfill ? { label: 'Log a past day', href: '/day' } : undefined}
	addHidden={!!data.setup}
	view={!data.notesOnly && data.history.length ? sentenceOf : undefined}
	more={[
		...(phone.current && !finding ? [{ label: 'Search', onselect: openSearch }] : []),
		...(phone.current && data.journal && !data.notesOnly ? [{ label: 'Notes only', onselect: () => void goto('/history?notes') }] : []),
		{ label: views.history.values ? 'Hide what a log holds' : 'Show what a log holds', onselect: () => setValues(!views.history.values) },
		{ label: 'A page to print', href: '/print' },
		...(data.journal ? [{ label: 'Export the journal', href: '/journal/export' }] : [])
	]}
/>
<PagePair at="/history" />

{#if finding}<form class="row find page-wide" role="search" onsubmit={find}>
	<input class="grow" type="search" bind:this={findBox} bind:value={q} placeholder={data.notesOnly ? 'Words in any entry' : 'Search habits and notes'} aria-label="Search" />
	{#if data.journal}<button type="button" class="toggle" aria-pressed={data.notesOnly} onclick={() => goto(at({ notes: !data.notesOnly, mood: '' }), { reset: false })}>Notes only</button>{/if}
	{#if data.q || data.mood}<button type="button" class="link" onclick={() => ((searching = false), goto(data.notesOnly ? '/history?notes' : '/history'))}>Clear</button>{/if}
</form>{/if}
{#if data.notesOnly && data.moods.length}
	<div class="chips" role="group" aria-label="Mood">
		{#each data.moods as m (m)}<button type="button" class="toggle" aria-pressed={data.mood === m} onclick={() => goto(at({ mood: data.mood === m ? '' : m }) === '/history?notes' ? '/history?notes' : data.mood === m ? `/history?notes${data.q ? `&q=${encodeURIComponent(data.q)}` : ''}` : at({ mood: m }), { reset: false })}>{m}</button>{/each}
	</div>
{/if}
{#snippet sentenceOf()}
	<ViewSentence
		bind:this={sentenceBar}
		page="history"
		bind:views
		bind:current={view}
		words={viewWords}
		reset={fromTemplate(views.template).defaults.history}
		say={(s) => sentence(historyWords(s, wordsCtx))}
	/>
{/snippet}
<!-- A phone has it in the ⋯. -->
{#if phone.current && !data.notesOnly && data.history.length}<Hint id="phone-view" when={!selecting} />{/if}
{#if !data.notesOnly && data.history.length && !phone.current}
	{@render sentenceOf()}
	<Hint id={hintIds} when={!selecting} />
{/if}

<!-- The last 12 months across the top, folding to its heading; the days block at the top of the side column, or over the
     days below 64rem. It leaves the 12 months to the strip, which a phone folds into a line under the day. -->
{#if !data.notesOnly && !data.q && !phone.current}<YearStrip today={data.today} first={data.block.first} counts={data.year.counts} open={data.year.open} href={dayHref} />{/if}
{#snippet block()}<DaysBlock {...data.block} twelve={false} chosen={oneDay ? dayOn : null} href={(d) => dayHref(d, data.year.counts[d])} />{/snippet}

<div class="page-cols">
	<div class="page-main">
		{#if !data.notesOnly && !data.q && !wide.current && !(phone.current && selecting)}{@render block()}{/if}
		{#if selecting}
			<BulkBar kind="day" {selected} bind:outcome onend={() => (selecting = false)} visible={days.flatMap((d) => d.occurrences.map((o) => o.id))} today={data.today} />
		{/if}

		{#if data.ready}
			<p class="notice" role="status"><span class="notice-text">{data.ready.includes('habit') ? 'Added the Journal habit to Today. ' : ''}{data.ready.includes('note') ? 'The day note is on Today now. ' : ''}</span><span class="notice-acts"><a class="quiet" href="/settings#daynote">Change in Settings</a></span></p>
		{/if}
		{#if data.setup}
			<form method="POST" action="/journal?/setup" class="card stack hi-setup" use:enhance={() => async ({ result, update }) => {
				setupProblem = result.type === 'failure' ? String(result.data?.error ?? 'Not set up.') : '';
				await update({ reset: false });
			}}>
				<h2 class="card-title">Do you want a daily journal?</h2>
				<p class="meta">Your journal is private: it never goes into templates or anything you share. Both can be changed later.</p>
				<label class="check"><input type="checkbox" class="pick" name="habit" checked={!data.setup.hasJournal} disabled={data.setup.hasJournal} /> A Journal habit: a few lines each evening with a daily prompt, and a mood you can chart{data.setup.hasJournal ? ' (you have one)' : ''}</label>
				<label class="check"><input type="checkbox" class="pick" name="dayNote" checked={!data.setup.dayNote} disabled={data.setup.dayNote} /> A day note on Today: one free note per day, no streak{data.setup.dayNote ? ' (it is on)' : ''}</label>
				{#if setupProblem}<p class="error meta" role="alert">{setupProblem}</p>{/if}
				<div class="l-cluster"><button class="primary">Set up</button><a class="button" href="/history?notes">Not now</a></div>
			</form>
		{/if}
		{#if data.dayNote !== null && !data.q && !data.mood}<div class="hi-daynote"><DayNote date={data.today} text={data.dayNote} link={false} /></div>{/if}
		{#if data.lookBack.length}
			<GroupHeading title="On this day" foldColumn />
			<ul class="elist hi-back" aria-label="On this day">
				{#each data.lookBack as x (x.date)}
					<li><div class="card link"><span class="slot"></span><div class="content"><a class="name" href={x.href}>{x.label}</a><p class="meta-line">{title(x.date)}</p></div><div class="lines"><p class="row-line">{dayExcerpt(x.day!) || x.day!.moods.map((m) => `${m.field}: ${m.value}`).join(' · ')}</p></div></div></li>
				{/each}
			</ul>
		{/if}

		{#if !days.length}
			{#if data.q || data.mood}<EmptyState kind="range" text="Nothing matches." />
			{:else if filtering}<EmptyState kind="filtered" text="Nothing in the last {data.days} days shows for “{viewWords[0].shown}”." onclear={clearFilters} />
			{:else}<EmptyState kind="range" text={data.notesOnly ? `Nothing written in the last ${data.days} days. Journal fields, notes on logs and slips, and day notes show up here.` : `Nothing logged in the last ${data.days} days yet.`} />{/if}
		{/if}

		{#snippet note(it: Note, k: string, date: string, alone = '')}
			<!-- Under its row a note needs no name, only its field's; one that stands alone says what it is. -->
			<div class="hi-notewrap" class:note-of={alone}>
				{#if alone}<p class="meta"><span class="muted">{alone}</span> <a class="quiet" href={it.href} aria-label="Change {alone}, {title(date)}">Change</a></p>
				{:else if it.kind === 'field' || it.kind === 'row'}<p class="meta muted">{it.title.slice((it.habit ?? '').length).replace(/^ · /, '')}</p>{/if}
				<div class:hi-clamp={long(it.text) && !openNotes[k]}><Markdown text={it.text} small /></div>
				{#if long(it.text)}<button type="button" class="quiet hi-show" aria-expanded={!!openNotes[k]} aria-label="{openNotes[k] ? 'Show less' : 'Show the whole note'} of {alone || it.habit}, {title(date)}" onclick={() => (openNotes[k] = !openNotes[k])}>{openNotes[k] ? 'Show less' : 'Show the whole note'}</button>{/if}
			</div>
		{/snippet}

		{#snippet logIt(date: string)}<a class="quiet verb" href="/?day={date}" aria-label="Log {title(date)}">Log this day</a>{/snippet}
		<!-- What a day holds, under its heading or its folded line. On a phone its rows stand in one card. -->
		{#snippet inDay(day: Day)}
			{#each day.notes.day as it, i (i)}{@render note(it, `${day.date}:d${i}`, day.date, it.title)}{/each}
			{#if day.moods.length}<p class="tags moods">{#each day.moods as m (m.field + m.value)}<span class="tag">{m.field}: {m.value}</span>{/each}</p>{/if}
			{#if !phone.current}{@render rowsOf(day)}{:else if day.occurrences.length || day.slips.length || day.focus.length || day.todos.length}<div class="card day-list">{@render rowsOf(day)}</div>{/if}
			{#each day.notes.rest as it, i (i)}{@render note(it, `${day.date}:${i}`, day.date, it.title)}{/each}
		{/snippet}
		{#snippet rowsOf(day: Day)}
			{#if day.occurrences.length}
				<EditableList
					items={day.occurrences}
					key={(o) => o.id}
					label={(o) => `${o.habit}, ${title(day.date)}`}
					{selecting}
					{selected}
					rowCard
					density={phone.current ? undefined : 'compact'}
					href={(o) => hrefOf(o, day.date)}
					itemClass={(o) => (o.status === 'missed' && !logged(o) ? 'hi-missed' : '')}
					ariaLabel={title(day.date)}
				>
					{#snippet row(o)}
						{@const out = outcome.get(o.id)}
						{#if !selecting}<a class="name" href={hrefOf(o, day.date)}>{o.habit}</a>{:else}<span class="name">{o.habit}</span>{/if}
						<!-- The row is the day, so its tag says what happens to it: Skip is the only bulk action on days. -->
						{#if out?.tag}<span class="tags"><span class="tag pending"><span aria-hidden="true">→</span> Skipped</span></span>{/if}
						<p class="meta-line">{#if logged(o)}<span class="mark" aria-hidden="true">•</span>{' '}{:else if o.status !== 'missed'}<span class="mark" aria-hidden="true">{o.status === 'done' ? '✓' : '↷'}</span>{' '}{/if}{out?.reason ?? words(o)}</p>
					{/snippet}
					{#snippet lines(o)}
						{#each day.notes.row.get(o.id) ?? [] as it, i (i)}{@render note(it, `${o.id}:${i}`, day.date)}{/each}
					{/snippet}
				</EditableList>
			{/if}
			{#if day.slips.length}
				<ul class="elist slips" data-density={phone.current ? undefined : 'compact'} aria-label="Slips on {title(day.date)}">
					{#each day.slips as s, i (i)}
						<li><div class="card link"><span class="slot"></span><div class="content"><a class="name" href="/?day={day.date}">{s.habit}</a><p class="meta-line">Slip{s.count !== 1 ? ` × ${s.count}` : ''}</p></div><div class="lines">{#each day.notes.slip.get(i) ?? [] as it, n (n)}{@render note(it, `${day.date}:s${i}:${n}`, day.date)}{/each}</div></div></li>
					{/each}
				</ul>
			{/if}
			{#if day.focus.length}
				<!-- Focus time: the timer's minutes for no habit, one card for the day, each stretch a line with its ⋯. -->
				<ul class="elist focus-time" data-density={phone.current ? undefined : 'compact'} aria-label="Focus time on {title(day.date)}">
					<li>
						<div class="card">
							<span class="slot"></span>
							<div class="content"><span class="name"><span class="ft-dot" aria-hidden="true"></span>Focus time</span><p class="meta-line num">{spanSaid(day.focus.reduce((n, l) => n + l.minutes, 0))} · no habit</p></div>
							<div class="lines">
								{#each day.focus as l (l.id)}
									<div class="ft-line">
										<p class="row-line num">{l.from}–{l.to} · {WHY_SAID[l.why]}</p>
										<span class="meta num">{l.minutes} min</span>
										<MenuButton
											class="quiet glyph lg-more"
											label="More for {l.from}–{l.to}, {l.minutes} min of focus time"
											menuLabel="{l.from}–{l.to}"
											items={[
												{ label: 'Give it to a habit…', onselect: () => giveAsk(l) },
												{ label: `Delete these ${l.minutes} min`, onselect: () => void dropLine(l) }
											]}
										/>
									</div>
								{/each}
							</div>
						</div>
					</li>
				</ul>
			{/if}
			{#if day.todos.length}
				<!-- To-dos ticked that day: one card of their words, no part of the day's count. -->
				<ul class="elist todos-done" data-density={phone.current ? undefined : 'compact'} aria-label="To-dos done on {title(day.date)}">
					<li>
						<div class="card">
							<span class="slot"></span>
							<div class="content"><span class="name">To-dos</span><p class="meta-line"><span class="mark" aria-hidden="true">✓</span> {day.todos.map((t) => t.text).join(' · ')}</p></div>
						</div>
					</li>
				</ul>
			{/if}
		{/snippet}

		{#if oneDay}
			{#if days.length || picked}
				<section class="hi-day" aria-label={title(dayOn)}>
					<GroupHeading title={title(dayOn)} foldColumn count={onIt?.count.of ? `${onIt.count.done} of ${onIt.count.of} done` : undefined} verb={canLog(dayOn) ? verb : undefined} />
					{#snippet verb()}{@render logIt(dayOn)}{/snippet}
					{#if onIt}{@render inDay(onIt)}
					{:else}
						<div class="card hi-none">
							{#if dayOn === data.today}<p>Nothing logged yet. <a href="/">Log it on Today</a>.</p>
							{:else if listed.has(dayOn)}<p>Nothing logged.</p>
							{:else}<p>This day is older than what is loaded here. <a href={dayHref(dayOn, [0, 1])}>Show it</a>.</p>{/if}
						</div>
					{/if}
				</section>
			{/if}
			<div class="fold-lines">
				<FoldLine title="Last 12 months" open={foldsOpen.year} onfold={() => foldPhone({ year: !foldsOpen.year })}>
					<YearStrip bare today={data.today} first={data.block.first} counts={data.year.counts} href={dayHref} />
				</FoldLine>
				{#if earlier.length}
					<FoldLine title="Earlier days" open={foldsOpen.earlier} onfold={() => foldPhone({ earlier: !foldsOpen.earlier })}>
						{#each earlier as day (day.date)}
							<FoldLine title={title(day.date)} count={day.count.of ? `${day.count.done} of ${day.count.of}` : undefined} open={unfolded.has(day.date)} onfold={() => flip(day.date)}>
								{@render inDay(day)}
								{#if canLog(day.date)}<p class="fold-end">{@render logIt(day.date)}</p>{/if}
							</FoldLine>
						{/each}
						{@render older()}
					</FoldLine>
				{/if}
			</div>
		{:else}
			<div class="hi-days">
				{#each days as day (day.date)}
					<!-- Focusable, so a day opened from the days block or the year strip takes focus where the page scrolls to. -->
					<section class="hi-day" id="d-{day.date}" tabindex="-1">
						<GroupHeading title={title(day.date)} slotOpen={selecting} foldColumn count={!data.notesOnly && day.count.of ? `${day.count.done} of ${day.count.of}` : undefined} verb={canLog(day.date) ? verb : undefined} />
						{#snippet verb()}{@render logIt(day.date)}{/snippet}
						{@render inDay(day)}
					</section>
				{/each}
			</div>
			{@render older()}
		{/if}

		{#snippet older()}
			{#if days.length && !data.q && !data.mood}
				<div class="hi-end">
					<a class="button" href="{at({ days: data.days * 4 })}{picked ? `#d-${picked}` : ''}" data-sveltekit-reset="false">Show older</a>
					<span class="meta muted">Since {title(days.reduce((m, d) => (d.date < m ? d.date : m), days[0].date))}</span>
				</div>
			{/if}
			{#if data.canBackfill && data.windowFrom && days.some((d) => d.date < data.windowFrom!)}
				<p class="meta muted">Days before {title(data.windowFrom)} can only be looked at. <a href="/settings#past">Change it in Settings</a>.</p>
			{/if}
		{/snippet}
	</div>
	{#if !data.notesOnly && !data.q && wide.current}
		<aside class="page-side">{@render block()}</aside>
	{/if}
</div>

<style>
	p,
	h2 {
		margin: 0;
	}
	.find {
		align-items: center;
	}
	/* After the day's rows the slips keep the rows' gap, 16 while they float; under the heading, a list's. */
	:global(.elist) + .slips,
	:global(.elist) + .focus-time,
	:global(.elist) + .todos-done {
		margin-block-start: var(--gap);
	}
	/* Focus time's mark: the accent dot the timer's ask gives it, before its name. */
	.ft-dot {
		display: inline-block;
		inline-size: 0.5rem;
		block-size: 0.5rem;
		margin-inline-end: var(--space-inline);
		border-radius: 50%;
		background: var(--accent);
		vertical-align: 0.1em;
	}
	/* A stretch: when and how it ended, its minutes, its ⋯ at the card's edge (.lg-more ends its glyph on the padding edge). */
	.ft-line {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		border-block-start: 1px solid var(--line);
	}
	.ft-line > .row-line {
		flex: 1;
		min-inline-size: 0;
	}
	.moods {
		margin-block-end: var(--space-inline);
	}
	.note-of {
		padding: var(--space-inline) var(--space-group) 0;
	}
</style>
