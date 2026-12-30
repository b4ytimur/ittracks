<script lang="ts">
	// Settings: one page of lines. Each opens where it stands and is saved as it is left, with Undo. A first visit has a
	// short tour; after it, each group shows one hint at a time, beside the line it is about. On a phone it is More: the
	// pages without a tab, then each group folded into one line, one open at a time, and a setting opens in a sheet.
	import { tick, untrack } from 'svelte';
	import { readPhone, wideQuery } from '#lib/wide.ts';
	import { prefersReducedMotion } from 'svelte/motion';
	import { page } from '$app/state';
	import { goto, refreshAll } from '$app/navigation';
	import { deserialize } from '$app/forms';
	import { openFocus } from '#lib/focus/focus.svelte.ts';
	import { privateWays, readPrivacy } from '#lib/private/client.svelte.ts';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import SaidSheet from '#lib/detail/SaidSheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import SheetTicks from '#lib/ui/SheetTicks.svelte';
	import { LINES_FOR } from '#lib/detail/sections.ts';
	import { PAST_DAYS_CHOICES } from '#lib/engine/backfill.ts';
	import { outbox } from '#lib/outbox.svelte.ts';
	import { checkViews } from '#lib/rules/views.ts';
	import type { SettingsSet } from '#lib/server/settings-patch.ts';
	import Areas from '#lib/settings/Areas.svelte';
	import Assistants from '#lib/settings/Assistants.svelte';
	import Backups from '#lib/settings/Backups.svelte';
	import Copy from '#lib/settings/Copy.svelte';
	import Groupings from '#lib/settings/Groupings.svelte';
	import Keys from '#lib/settings/Keys.svelte';
	import { ELSEWHERE, FEATURE_HIDES, featureName, matches, menuNames, passwordChanged, revokeOffer, settingGroups, type Line } from '#lib/settings/lines.ts';
	import LogOut from '#lib/settings/LogOut.svelte';
	import SignedIn from '#lib/settings/SignedIn.svelte';
	import Private from '#lib/settings/Private.svelte';
	import Measures from '#lib/settings/Measures.svelte';
	import Packs from '#lib/settings/Packs.svelte';
	import Parts from '#lib/settings/Parts.svelte';
	import QuickLinks from '#lib/settings/QuickLinks.svelte';
	import SayAnything from '#lib/settings/SayAnything.svelte';
	import Shortcuts from '#lib/settings/Shortcuts.svelte';
	import { customPast, NEW_KINDS, NEW_LINE_WORDS, newLineChoices, readDays, type NewKind } from '#lib/settings/starts.ts';
	import Reminders from '#lib/settings/Reminders.svelte';
	import Restore from '#lib/settings/Restore.svelte';
	import DeleteAll from '#lib/settings/DeleteAll.svelte';
	import Sync from '#lib/settings/Sync.svelte';
	import { alsoOn } from '#lib/settings/sync.ts';
	import UpdateCheck from '#lib/settings/UpdateCheck.svelte';
	import { NO_ANSWER, saveSetting } from '#lib/settings/save.ts';
	import { hintCount, hintNow, HINTS_OFF, type HintId } from '#lib/hints.ts';
	import { forgetRetired, hintsHeld, retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import { exFill } from '#lib/turn.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import Tour from '#lib/ui/Tour.svelte';
	import { isStill, setStill } from '#lib/ui/still.svelte.ts';
	import TaskTypes from '#lib/settings/TaskTypes.svelte';
	import Theme from '#lib/settings/Theme.svelte';
	import { shownName, themeById } from '#lib/themes/custom.ts';
	import Units from '#lib/settings/Units.svelte';
	import Vacations from '#lib/settings/Vacations.svelte';
	import { showError, showToast } from '#lib/toast.svelte.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import { because, viewOp, viewTry } from '#lib/viewclient.ts';
	import { FEATURES, PAGES, PAGE_LABEL, type FeatureKey, type Page } from '#lib/views.ts';

	let { data } = $props();

	// ----- The dust (EL.13) -----
	// This device's own, kept in a cookie the server reads too (data.still), so the box is drawn as the browser keeps it.
	// Less motion is read once the page has hydrated, so the server's words and the first client render agree.
	let lessMotion = $state(false);
	$effect(() => {
		lessMotion = prefersReducedMotion.current;
	});
	function stillDust(on: boolean) {
		setStill(on);
		showToast(on ? 'The dust is still on this device.' : 'The dust drifts on this device.', () => setStill(!on));
	}

	const s = $derived(data.settings);
	const views = $derived(data.views);
	/** The habits the app icon's menu can take anew: those a quick log logs. */
	const quick = $derived(data.habits.filter((h) => h.quick));
	const phone = readPhone();
	/** The settings that ask more than one thing: each question of theirs is a part by itself. The rest are one part. */
	const IN_PARTS = ['past', 'newhabits', 'areas', 'theme', 'reminders', 'backups', 'templates', 'links', 'tell', 'assistants', 'private', 'sync'];
	const groups = $derived(
		settingGroups({
			...s,
			phone: phone.current,
			today: data.today,
			username: data.username,
			areas: data.areas,
			pinned: menuNames(s.pinned, data.habits),
			vacations: data.vacations,
			journalOff: views.hidden.includes('journal'),
			measures: data.stats.measures,
			packs: data.packs,
			startPage: PAGE_LABEL[views.startPage],
			hidden: views.hidden,
			devices: data.devices,
			notify: data.client.notify,
			habits: data.habits.length,
			keys: data.keys,
			tell: data.tell?.model ?? null,
			backup: data.backup,
			elsewhere: data.elsewhere.length,
			waiting: outbox.items.length,
			local: data.client.auth === 'local',
			private: { passcode: data.privacy.passcode, canPassword: data.privacy.canPassword },
			sync: data.sync,
			updateCheck: data.updateCheck,
			still: isStill(data.still),
			lessMotion,
			theme: shownName(themeById(s.theme, s.themes)),
			scheme: s.scheme
		})
	);

	// ----- Hints -----
	/** The hint each line can show now, by what it holds. */
	const lineHint = $derived<Record<string, HintId | undefined>>({
		daystart: !s.dayStart || s.dayStart === '00:00' ? 'settings-daystart' : undefined,
		parts: s.ranges.length ? undefined : 'settings-parts-first',
		vacation: data.vacations.length ? undefined : 'settings-vacation-past',
		areas: data.areas.length ? 'settings-areas' : undefined,
		units: 'settings-units-step',
		groupings: data.tags.length ? 'settings-groupings-weights' : 'settings-groupings-start',
		measures: data.stats.measures.some((m) => !m.off) ? undefined : 'settings-measure-first',
		packs: data.packs.length ? undefined : 'settings-packs-first',
		shortcuts: s.pinned.length || !quick.length ? undefined : 'settings-shortcuts'
	});
	/** One hint at a time in a group, once the tour is done with (a phone has none): the first open line's that isn't. */
	function hinted(ls: Line[]): string | undefined {
		const seen = seenHints();
		if (!phone.current && !seen.includes('settings-tour')) return undefined;
		return ls.find((l) => opened[l.id] && lineHint[l.id] && hintNow(seen, [lineHint[l.id]!]))?.id;
	}
	/** A line used is a hint done with. */
	const RETIRES: Record<string, HintId> = { daystart: 'settings-daystart', parts: 'settings-parts-first', units: 'settings-units-step' };

	// ----- Finding one -----
	let q = $state('');
	const has = (l: Line, group: string) => matches(q.trim(), l.label, l.words, l.says, l.also, group);
	const shown = $derived(q.trim() ? groups.map((g) => ({ ...g, lines: g.lines.filter((l) => has(l, g.title)) })).filter((g) => g.lines.length) : groups);
	const elsewhere = $derived(q.trim() ? ELSEWHERE.filter((e) => matches(q.trim(), e.label, e.place, e.also)) : ELSEWHERE);
	const found = $derived(shown.reduce((n, g) => n + g.lines.length, 0) + elsewhere.length);

	// ----- Which group shows (TS.15) -----
	// One group at a time, each line closed until it is opened where it stands (SE.1). ?g= names it; a link to a line (#past) shows the line's group. On a wide
	// screen the first group shows until another is pressed; on a narrower one the list of groups shows instead, and a group
	// is a page of its own. On a phone the one shown is the one open in the list.
	// The server draws what this browser said last time (#lib/wide.ts); in the browser the screen itself answers.
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	const ofLine = (id: string) => groups.find((g) => g.lines.some((l) => l.id === id))?.id;
	const chosen = $derived.by(() => {
		const g = page.url.searchParams.get('g');
		if (g === 'elsewhere' || groups.some((x) => x.id === g)) return g;
		return ofLine(page.url.hash.slice(1)) ?? (wide.current ? groups[0].id : null);
	});
	const group = $derived(groups.find((g) => g.id === chosen));
	const searching = $derived(!!q.trim());
	/** The group shown is a page of its own. */
	const alone = $derived(!!chosen && !wide.current && !phone.current);
	/** On a phone: open a group where it stands, or fold it. The address says which, so Back finds it open. */
	const fold = (id: string) => void goto(chosen === id ? '/settings' : `?g=${id}`, { replace: true, reset: false });

	// ----- More: this page on a phone (#lib/tabs.ts) -----
	// The pages without a tab stand over the groups, and finding a setting opens from its mark in the title line.
	const privacyOf = readPrivacy();
	const pages = $derived([...(views.hidden.includes('identities') ? [] : [{ href: '/identities', label: 'Identities' }]), { href: '/gallery', label: 'Gallery' }]);
	let finding = $state(false);
	async function find() {
		finding = !finding;
		q = '';
		await tick();
		if (finding) document.getElementById('se-q')?.focus();
	}

	let problem = $state<Record<string, string>>({});
	/** The lines opened, by id. They stay open across groups and searches, as they were left. */
	let opened = $state<Record<string, boolean>>({});
	/** A line open and in view, and focus on its first control. A phone shows one sheet at a time, and it takes the focus. */
	async function show(id: string) {
		if (phone.current) opened = {};
		opened[id] = true;
		await tick();
		document.getElementById(`line-${id}`)?.scrollIntoView({ block: 'center' });
		if (!phone.current) document.querySelector<HTMLElement>(`#line-${id} > .su-body :is(input, select, button, a)`)?.focus({ preventScroll: true });
	}
	/** A link from one line to another: the other's group, then the line. */
	function go(id: string) {
		const g = ofLine(id);
		if (!g) return;
		q = '';
		if (page.url.hash === `#${id}`) void show(id);
		else void goto(`?g=${g}#${id}`);
	}
	// A link to a line shows it.
	$effect(() => {
		const id = page.url.hash.slice(1);
		if (id) untrack(() => void show(id));
	});

	// ----- Saving -----
	let drawn = $state<Record<string, number>>({});
	/**
	 * Why it wasn't saved, said in one place so a screen reader hears it once: the band, with Retry, when sending it
	 * again may work (no answer), else the line.
	 */
	function sayWhy(line: string, why: string, retry?: () => unknown) {
		if (why && retry) showError(why, retry);
		problem[line] = retry ? '' : why;
		// The reason is said inside the line, so a line closed meanwhile opens to say it.
		if (why && !retry) opened[line] = true;
	}
	/** It wasn't saved: say why, and show the line's controls as they are saved. */
	async function failed(line: string, why: string, retry?: () => unknown) {
		sayWhy(line, why, retry);
		const controls = () => [...document.querySelectorAll<HTMLElement>(`#line-${line} .su-body :is(input, button, select)`)];
		const at = controls().indexOf(document.activeElement as HTMLElement);
		drawn[line] = (drawn[line] ?? 0) + 1;
		await tick();
		controls()[at]?.focus();
	}
	/**
	 * Hints back, or off. It waits for the retires under way and saves over what the server holds then, so what this
	 * tab retired is in the list it saves; this tab forgets its own retires only once the server has that list.
	 */
	async function setHints(change: (now: string[]) => string[], done: string) {
		const was = await hintsHeld();
		const why = await saveSetting({ hints: change(seenHints()) }, () => ({ hints: was }), done);
		if (why) return void failed('hints', why, why === NO_ANSWER ? () => setHints(change, done) : undefined);
		problem.hints = '';
		forgetRetired();
		// Show every hint again goes once none is retired: focus goes to Show hints, not to the page.
		await tick();
		if (!document.activeElement || document.activeElement === document.body) document.querySelector<HTMLElement>('#line-hints .su-body input')?.focus();
	}
	async function save(line: string, set: SettingsSet, done: string, renames?: Record<string, string>, unitRenames?: Record<string, string>) {
		if (RETIRES[line]) retireHint(RETIRES[line]);
		const why = await saveSetting(set, () => Object.fromEntries(Object.keys(set).map((k) => [k, data.settings[k as keyof typeof data.settings]])) as SettingsSet, done, renames, unitRenames);
		const retry = why === NO_ANSWER ? () => save(line, set, done, renames, unitRenames) : undefined;
		// These keep what is being typed (Task types: fields waiting for what they need, and the field being added).
		if (why && !['parts', 'units', 'groupings', 'types'].includes(line)) return void failed(line, why, retry);
		sayWhy(line, why, retry);
	}
	async function view(line: string, body: Record<string, unknown>, back: Record<string, unknown>, done: string) {
		const r = await viewTry({ op: 'patch', ...body });
		// Only a missing answer goes to the band with Retry; the server's own reason goes to the line.
		if ('error' in r) return void (r.error ? failed(line, `Not saved${because(r.error)}.`) : failed(line, NO_ANSWER, () => view(line, body, back, done)));
		problem[line] = '';
		showToast(done, async () => !!(await viewOp({ op: 'patch', ...back })));
		await refreshAll();
	}
	function toggle(f: FeatureKey) {
		const was = [...views.hidden];
		const off = !was.includes(f);
		view('features', { hidden: off ? [...was, f] : was.filter((x) => x !== f) }, { hidden: was }, `${featureName(f)} ${off ? 'is off. What you set in it is kept.' : 'is on.'}`);
	}
	/** What the view rules say only because a feature is off. */
	const offIssues = $derived.by(() => {
		const without = new Set(checkViews({ ...views, hidden: [] }, { ranges: s.ranges.length }).map((i) => i.reason));
		return data.viewIssues.filter((i) => !without.has(i.reason));
	});
	// ----- Logging past days -----
	/** Another number of days back was picked, and waits for its number. */
	let pastOwn = $state(false);
	const pastWords = (n: number) => `Up to ${n === 1 ? '1 day' : `${n} days`} back`;
	function pastDays(box: HTMLInputElement) {
		const n = readDays(box.value);
		if (n === null) return void failed('past', 'Not saved. Days back is a whole number from 1 to 3650.');
		// A number that is one of the choices shows as that choice.
		if (!customPast(n)) pastOwn = false;
		if (n !== s.pastDays) save('past', { pastDays: n }, `Past days: ${pastWords(n).toLowerCase()}.`);
	}

	// ----- New habits -----
	let newKind = $state<NewKind>('build');
	function startWith(id: string) {
		const now = s.newLines[newKind] ?? [];
		const on = !now.includes(id);
		const next = { ...s.newLines, [newKind]: on ? [...now, id] : now.filter((x) => x !== id) };
		save('newhabits', { newLines: next }, on ? `Every new ${NEW_KINDS[newKind]} starts with ${NEW_LINE_WORDS[id]}.` : `A new ${NEW_KINDS[newKind]} no longer starts with ${NEW_LINE_WORDS[id]}.`);
	}

	// ----- Other apps -----
	let made = $state<{ name: string; secret: string } | null>(null);
	let pasted = $state('');
	const keyText = $derived(pasted.trim() || made?.secret || 'itk_…');

	let busy = $state(false);
	async function password(e: SubmitEvent) {
		e.preventDefault();
		const form = e.target as HTMLFormElement;
		if (busy) return;
		busy = true;
		let changed = false;
		try {
			const res = await fetch('/settings?/password', { method: 'POST', body: new FormData(form), headers: { 'x-sveltekit-action': 'true' } });
			const r = deserialize(await res.text());
			problem.password = r.type === 'success' ? '' : ((r.type === 'failure' && (r.data as { error?: string })?.error) || 'Not changed.');
			if (r.type === 'success') {
				changed = true;
				form.reset();
				const ended = r.data as Parameters<typeof passwordChanged>[0];
				if (ended.revoked) made = null;
				showToast(passwordChanged(ended));
			}
		} catch {
			problem.password = 'Not changed: ittracks can’t be reached, so your password is as it was. Try again.';
		}
		busy = false;
		if (changed) await refreshAll();
	}
</script>

<svelte:head><title>{alone ? `${group?.title ?? 'Set where they act'} · Settings` : phone.current ? 'More' : 'Settings'} · ittracks</title></svelte:head>

{#if alone}
	<TitleLine title={group?.title ?? 'Set where they act'} back={{ href: '/settings', label: 'Settings' }} hint={group ? `${group.lines.length} ${group.lines.length === 1 ? 'setting' : 'settings'}` : `${ELSEWHERE.length} places, each on its own page`} />
{:else}
	{#snippet findMark()}
		<button type="button" class="icon-button" aria-label="Find a setting" aria-expanded={finding} onclick={find}
			><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M10.5 4.5a6 6 0 1 0 0 12 6 6 0 0 0 0-12M15 15l5 5" /></svg></button
		>
	{/snippet}
	<TitleLine title={phone.current ? 'More' : 'Settings'} actions={phone.current ? findMark : undefined} more={phone.current ? privateWays(privacyOf?.()) : []} hint={`${data.client.auth === 'local' ? '' : `Signed in as ${data.username}. `}${Object.keys(FEATURES).length - views.hidden.length} of ${Object.keys(FEATURES).length} features in use.`} />
	{#if finding || !phone.current}<div class="search se-find page-wide" role="search">
		<label class="vh" for="se-q">Find a setting</label>
		<input id="se-q" type="search" placeholder="Find a setting" bind:value={q} autocomplete="off" />
		{#if q}<button type="button" class="quiet glyph search-clear focus-inset" aria-label="Clear search" onclick={() => ((q = ''), document.getElementById('se-q')?.focus())}>×</button>{/if}
		{#if searching}<p class="result-line meta" role="status">{found} {found === 1 ? 'setting' : 'settings'}</p>{/if}
	</div>{/if}
{/if}
<!-- Outside the branches above, so it stays where it was when a step's link opens a group as a page of its own. A phone's lines say enough by themselves. -->
{#if !phone.current && hintNow(seenHints(), ['settings-tour'])}<div class="page-wide se-tour"><Tour id="settings-tour" when={!searching} /></div>{/if}

<div class="page-cols">
	<div class="page-main">
		{#if searching}
			<!-- A search lists the matching lines from every group, each closed until it is opened. -->
			{#each shown as g (g.id)}{@render groupLines(g.title, g.lines, true)}{/each}
			{#if elsewhere.length}{@render places(elsewhere, true)}{/if}
			{#if !found}<EmptyState kind="filtered" text="No setting matches “{q.trim()}”." clearLabel="Clear search" onclear={() => (q = '')} />{/if}
		{:else if phone.current}
			<nav class="card se-groups se-pages" aria-label="More pages">
				<button type="button" class="se-group" aria-haspopup="dialog" onclick={openFocus}><span class="se-group-name">Focus timer</span></button>
				{#each pages as p (p.href)}<a class="se-group" href={p.href}><span class="se-group-name">{p.label}</span></a>{/each}
			</nav>
			<GroupHeading title="Settings" />
			<div class="fold-lines">
				{#each groups as g (g.id)}
					<FoldLine title={g.title} open={chosen === g.id} onfold={() => fold(g.id)}><div class="su-rows se-rows">{@render rows(g.lines)}</div></FoldLine>
				{/each}
				<FoldLine title="Set where they act" open={chosen === 'elsewhere'} onfold={() => fold('elsewhere')}><div class="su-rows se-rows">{@render ways(ELSEWHERE)}</div></FoldLine>
			</div>
		{:else if chosen === 'elsewhere'}
			{@render places(ELSEWHERE, wide.current)}
		{:else if group}
			{@render groupLines(group.title, group.lines, wide.current)}
		{:else}
			<!-- The groups, each with what it is set to. -->
			<nav class="card se-groups" aria-label="Settings groups">
				{#each groups as g (g.id)}
					<a class="se-group" href="?g={g.id}"><span class="se-group-text"><span class="se-group-name">{g.title}</span><span class="se-group-says meta">{#each g.lines as l, i (l.id)}{i ? ' ' : ''}{l.label}: {exFill(l.words, l.id)}{/each}</span></span><span class="chev" aria-hidden="true">›</span></a>
				{/each}
				<a class="se-group" href="?g=elsewhere"><span class="se-group-text"><span class="se-group-name">Set where they act</span><span class="se-group-says meta">{ELSEWHERE.map((e) => e.label).join(', ')}.</span></span><span class="chev" aria-hidden="true">›</span></a>
			</nav>
		{/if}
	</div>
	<!-- From 64rem, the groups beside the one shown: the way around Settings, in view while it scrolls (TS.15). -->
	{#if wide.current}
		<aside class="page-side se-index" aria-label="Settings groups">
			<GroupHeading title="Groups" />
			<nav class="side-card side-list" aria-label="Settings groups">
				{#each groups as g (g.id)}<a class="side-row" href="?g={g.id}" aria-current={!searching && chosen === g.id ? 'page' : undefined} onclick={() => (q = '')}>{g.title}<span class="num">{g.lines.length}</span></a>{/each}
				<a class="side-row" href="?g=elsewhere" aria-current={!searching && chosen === 'elsewhere' ? 'page' : undefined} onclick={() => (q = '')}>Set where they act<span class="num">{ELSEWHERE.length}</span></a>
			</nav>
		</aside>
	{/if}
</div>

{#snippet groupLines(title: string, ls: Line[], head: boolean)}
	<section class="se-sec su-sec" aria-label={title}>
		{#if head}<GroupHeading {title} count={String(ls.length)} />{/if}
		<div class="card {phone.current ? 'su-rows se-rows' : 'su-lines'}">{@render rows(ls)}</div>
	</section>
{/snippet}
{#snippet rows(ls: Line[])}
	{@const hintAt = hinted(ls)}
	{@const One = phone.current ? SaidSheet : SaidLine}
	{#each ls as l (l.id)}
		<One id={l.id} label={l.label} words={exFill(l.words, l.id)} bind:open={() => !!opened[l.id], (v) => (opened[l.id] = v)} problem={problem[l.id]}>
			{#if l.id !== 'password'}<p class="field-hint meta">{exFill(l.says, l.id)}</p>{/if}
			{#if hintAt === l.id && lineHint[l.id]}<Hint id={lineHint[l.id]!} />{/if}
			{#key drawn[l.id]}
				{#if IN_PARTS.includes(l.id)}{@render body(l.id)}
				{:else}<SheetPart name={l.label} named={false} blocks>{@render body(l.id)}</SheetPart>{/if}
			{/key}
		</One>
	{/each}
{/snippet}
<!-- On a phone, the same places as rows of the list: a tap goes there. -->
{#snippet ways(list: typeof ELSEWHERE)}
	{#each list as e (e.label)}<a class="su-open" href={e.href}><span class="su-label meta">{e.label}</span><span class="su-words">{e.phone ?? e.place}</span></a>{/each}
{/snippet}

{#snippet places(list: typeof ELSEWHERE, head: boolean)}
	<section class="se-sec su-sec" aria-label="Set where they act">
		{#if head}<GroupHeading title="Set where they act" count={String(list.length)} />{/if}
		{#if phone.current}<div class="card su-rows se-rows">{@render ways(list)}</div>
		{:else}<ul class="card places">
			{#each list as e (e.label)}<li><a href={e.href}>{e.label}</a> <span class="meta muted">{e.place}</span></li>{/each}
		</ul>{/if}
	</section>
{/snippet}

{#snippet body(id: string)}
	{#if id === 'daystart'}
		<div><input id="daystart-t" type="time" class="w-time" aria-label="Day starts at" value={s.dayStart ?? '00:00'} onblur={(e) => e.currentTarget.value && e.currentTarget.value !== (s.dayStart ?? '00:00') && save('daystart', { dayStart: e.currentTarget.value }, `The day starts at ${e.currentTarget.value} now.`)} /></div>
	{:else if id === 'parts'}
		<Parts ranges={s.ranges} dayStart={s.dayStart} used={data.usedRanges} habits={data.habits} bind:problem={() => problem.parts ?? '', (v) => (problem.parts = v)} onsave={(ranges, said, renames) => save('parts', { ranges }, said, renames)} />
	{:else if id === 'vacation'}
		<Vacations vacations={data.vacations} today={data.today} bind:problem={() => problem.vacation ?? '', (v) => (problem.vacation = v)} />
	{:else if id === 'past'}
		<SheetPart name="How far back">
		{#if phone.current}
			<SheetPick
				label="How far back you can log"
				value={customPast(s.pastDays) || pastOwn ? 'own' : String(s.pastDays)}
				onpick={(v) => {
					if (v === 'own') return (pastOwn = true), void tick().then(() => document.getElementById('past-n')?.focus());
					const c = PAST_DAYS_CHOICES.find((x) => String(x.value) === v)!;
					((pastOwn = false), save('past', { pastDays: c.value }, `Past days: ${c.label}.`));
				}}
				options={[...PAST_DAYS_CHOICES.map((c) => ({ value: String(c.value), label: c.label })), { value: 'own', label: 'Another number of days' }]}
			/>
		{:else}
		<div class="l-stack" style="--gap: var(--space-inline)" role="radiogroup" aria-label="How far back you can log">
			{#each PAST_DAYS_CHOICES as c (c.label)}
				<label class="check"><input type="radio" class="choice" name="past" checked={s.pastDays === c.value && !pastOwn} onchange={() => ((pastOwn = false), save('past', { pastDays: c.value }, `Past days: ${c.label}.`))} /> {c.label}</label>
			{/each}
			<label class="check"><input type="radio" class="choice" name="past" checked={customPast(s.pastDays) || pastOwn} onchange={() => ((pastOwn = true), tick().then(() => document.getElementById('past-n')?.focus()))} /> Another number of days</label>
		</div>
		{/if}
		{#if customPast(s.pastDays) || pastOwn}
			<div class="field option-more">
				<label class="label" for="past-n">Days back</label>
				<p class="field-hint meta" id="past-n-h">1 is yesterday only; up to 3650.</p>
				<input id="past-n" class="num w-num" type="number" min="1" max="3650" step="1" inputmode="numeric" aria-describedby="past-n-h" value={customPast(s.pastDays) ? s.pastDays : ''} onchange={(e) => pastDays(e.currentTarget)} />
			</div>
		{/if}
		</SheetPart>
		{#if s.pastDays !== 0}
			<SheetPart name="Yesterday">
			<div class="option-row">
				<label class="check"><input type="checkbox" class="pick" checked={s.nudgeYesterday} aria-describedby="nudge-h" onchange={(e) => save('past', { nudgeYesterday: e.currentTarget.checked }, e.currentTarget.checked ? 'Today asks about yesterday.' : 'Today no longer asks about yesterday.')} /> Ask about yesterday</label>
				<p class="field-hint meta" id="nudge-h">A line on Today when yesterday has habits left unlogged.</p>
			</div>
			</SheetPart>
		{/if}
	{:else if id === 'daynote'}
		<label class="check"><input type="checkbox" class="pick" checked={s.dayNote} onchange={(e) => save('daynote', { dayNote: e.currentTarget.checked }, e.currentTarget.checked ? 'The day note is on Today.' : 'The day note is off. What you wrote is kept.')} /> A day note on Today</label>
		{#if views.hidden.includes('journal')}<p class="meta">The Journal is switched off, so the note stays hidden. <button type="button" class="link" onclick={() => go('features')}>Features</button></p>{/if}
		<p class="meta"><a href="/history?notes">Everything you wrote</a> is in History.</p>
	{:else if id === 'newhabits'}
		<SheetPart name="What + Habit opens">
		<div class="option-row">
			<label class="check"><input type="checkbox" class="pick" checked={s.guidedSetup} aria-describedby="guided-h" onchange={(e) => save('newhabits', { guidedSetup: e.currentTarget.checked }, e.currentTarget.checked ? 'New habits ask how to start.' : phone.current ? 'New habits ask for a name and a kind.' : 'New habits open the full page.')} /> Ask how to start</label>
			<p class="field-hint meta" id="guided-h">{phone.current ? 'Said in a line, from the Gallery, as a copy, or by hand. Off, it is by hand at once.' : 'From the Gallery, step by step, as a copy, or blank.'}</p>
		</div>
		</SheetPart>
		{#if phone.current}
			<SheetPart name="Lines every new one starts with">
				<label>For a new <select bind:value={newKind}>{#each Object.entries(NEW_KINDS) as [k, word] (k)}<option value={k}>{word}</option>{/each}</select></label>
				<SheetTicks label="Lines a new {NEW_KINDS[newKind]} starts with" options={newLineChoices(LINES_FOR[newKind], views.hidden).map((id) => ({ value: id, label: NEW_LINE_WORDS[id] }))} on={s.newLines[newKind] ?? []} onturn={startWith} />
			</SheetPart>
			<p class="field-hint meta">The rest come with Add a line on the {NEW_KINDS[newKind]}’s page.</p>
		{:else}
		<div class="field">
			<span class="label" id="nl-l">Lines every new one starts with</span>
			<div class="chips" role="radiogroup" aria-label="Kind of habit">
				{#each Object.entries(NEW_KINDS) as [k, word] (k)}<label class="toggle"><input type="radio" class="vh" name="nl-kind" checked={newKind === k} onchange={() => (newKind = k as NewKind)} /><span data-reserve={word.charAt(0).toUpperCase() + word.slice(1)}>{word.charAt(0).toUpperCase() + word.slice(1)}</span></label>{/each}
			</div>
			<div class="chips" role="group" aria-labelledby="nl-l">
				{#each newLineChoices(LINES_FOR[newKind], views.hidden) as id (id)}<button type="button" class="toggle" aria-pressed={!!s.newLines[newKind]?.includes(id)} onclick={() => startWith(id)}>{NEW_LINE_WORDS[id]}</button>{/each}
			</div>
			<p class="field-hint meta">The rest come with their + button on the {NEW_KINDS[newKind]}’s page.</p>
		</div>
		{/if}
	{:else if id === 'areas'}
		<Areas areas={data.areas} bind:problem={() => problem.areas ?? '', (v) => (problem.areas = v)} />
	{:else if id === 'shortcuts'}
		<Shortcuts pinned={s.pinned} habits={data.habits.filter((h) => h.quick || s.pinned.includes(h.id))} waiting={data.pinWaiting} bind:problem={() => problem.shortcuts ?? '', (v) => (problem.shortcuts = v)} />
	{:else if id === 'units'}
		<Units kinds={s.units} used={data.usedUnits} bind:problem={() => problem.units ?? '', (v) => (problem.units = v)} onsave={(units, said, renames) => save('units', { units }, said, {}, renames)} />
	{:else if id === 'measures'}
		<Measures measures={data.stats.measures} fields={data.stats.fields} suggestions={data.stats.suggestions} />
	{:else if id === 'groupings'}
		<Groupings groupings={s.groupings} tags={data.tags} unseen={data.tagsUnseen} bind:problem={() => problem.groupings ?? '', (v) => (problem.groupings = v)} onsave={(groupings, said) => save('groupings', { groupings }, said)} />
	{:else if id === 'types'}
		<TaskTypes types={s.taskTypes} plain={data.plainTypes} bind:problem={() => problem.types ?? '', (v) => (problem.types = v)} onsave={(taskTypes, said) => save('types', { taskTypes }, said)} />
	{:else if id === 'packs'}
		<Packs packs={data.packs} have={{ units: s.units, groupings: s.groupings, measures: data.stats.measures, taskTypes: s.taskTypes }} bind:problem={() => problem.packs ?? '', (v) => (problem.packs = v)} />
	{:else if id === 'theme'}
		<Theme theme={s.theme} scheme={s.scheme} themes={s.themes} bind:problem={() => problem.theme ?? '', (v) => (problem.theme = v)} />
	{:else if id === 'startpage'}
		{#if phone.current}<SheetPick label="Start page" value={views.startPage as Page} options={PAGES.map((p) => ({ value: p, label: PAGE_LABEL[p] }))} onpick={(p) => view('startpage', { startPage: p }, { startPage: views.startPage as Page }, `The app opens on ${PAGE_LABEL[p]}.`)} />
		{:else}
		<div class="chips" role="radiogroup" aria-label="Start page">
			{#each PAGES as p (p)}<label class="toggle"><input type="radio" class="vh" name="startpage" checked={views.startPage === p} onchange={() => view('startpage', { startPage: p }, { startPage: views.startPage as Page }, `The app opens on ${PAGE_LABEL[p]}.`)} /><span data-reserve={PAGE_LABEL[p]}>{PAGE_LABEL[p]}</span></label>{/each}
		</div>
		{/if}
	{:else if id === 'dust'}
		<div class="option-row">
			<label class="check"><input type="checkbox" class="pick" checked={!isStill(data.still) && !lessMotion} disabled={lessMotion} aria-describedby="dust-h" onchange={(e) => stillDust(!e.currentTarget.checked)} /> Drifting dust</label>
			<p class="field-hint meta" id="dust-h">{lessMotion ? 'This device asks for less motion, so the dust stays still.' : 'Off: the specks go at once, on this device only.'}</p>
		</div>
	{:else if id === 'hints'}
		<div class="option-row">
			<label class="check"><input type="checkbox" class="pick" checked={!s.hints.includes(HINTS_OFF)} aria-describedby="hints-h" onchange={(e) => {
					const on = e.currentTarget.checked;
					setHints((now) => (on ? now.filter((h) => h !== HINTS_OFF) : [...now, HINTS_OFF]), on ? 'Hints are on.' : 'Hints are off.');
				}} /> Show hints</label>
			<p class="field-hint meta" id="hints-h">Off: no hint shows anywhere. Which ones you are done with is kept.</p>
		</div>
		{#if hintCount(s.hints).retired && !s.hints.includes(HINTS_OFF)}<div class="l-cluster"><button type="button" onclick={() => setHints(() => [], 'Every hint shows again.')}>Show every hint again</button></div>{/if}
	{:else if id === 'features'}
		<div class="l-stack" style="--gap: var(--space-inline)">
			{#each Object.keys(FEATURES) as FeatureKey[] as f (f)}
				<div class="option-row">
					<label class="check"><input type="checkbox" class="pick" checked={!views.hidden.includes(f)} aria-describedby="f-{f}" onchange={() => toggle(f)} /> {featureName(f)}</label>
					<p class="field-hint meta" id="f-{f}">Off: {FEATURE_HIDES[f][0].toLowerCase() + FEATURE_HIDES[f].slice(1)}</p>
				</div>
			{/each}
		</div>
		{#each offIssues as i (i.reason)}<p class="meta" role="status">{i.reason}</p>{/each}
	{:else if id === 'reminders'}
		<Reminders device={data.device} devices={data.devices} reminders={data.reminders} bind:problem={() => problem.reminders ?? '', (v) => (problem.reminders = v)} />
	{:else if id === 'download'}
		<div class="l-cluster"><a class="button" href="/api/v1/export?format=json" download>Everything (JSON)</a><a class="button" href="/api/v1/export?format=csv" download>Tables (CSV)</a><a class="button" href="/print">A page to print</a></div>
	{:else if id === 'backups'}
		<Backups plan={data.backup.plan} last={data.backup.state} container={data.backup.container} copies={data.backup.copies} shell={data.backup.shell} inGroup={data.backup.inGroup} also={alsoOn(data.sync)} bind:problem={() => problem.backups ?? '', (v) => (problem.backups = v)} />
	{:else if id === 'restore'}
		<Restore local={data.client.auth === 'local'} also={alsoOn(data.sync)} bind:problem={() => problem.restore ?? '', (v) => (problem.restore = v)} />
	{:else if id === 'erase'}
		<DeleteAll bind:problem={() => problem.erase ?? '', (v) => (problem.erase = v)} />
	{:else if id === 'sync'}
		<Sync now={data.sync!} bind:problem={() => problem.sync ?? '', (v) => (problem.sync = v)} />
	{:else if id === 'updates'}
		<UpdateCheck on={data.updateCheck ?? true} bind:problem={() => problem.updates ?? '', (v) => (problem.updates = v)} />
	{:else if id === 'journal'}
		{#if views.hidden.includes('journal')}<p class="meta">Turn the Journal on in <button type="button" class="link" onclick={() => go('features')}>Features</button> to download it.</p>
		{:else}<div><a class="button" href="/journal/export" download>Download the journal</a></div>{/if}
	{:else if id === 'templates'}
		<SheetPart name="Add one"><div class="l-cluster"><a class="button" href="/habits/import">Add a template file</a><a class="button" href="/gallery">Gallery</a></div></SheetPart>
		{#if data.habits.length}
			<SheetPart name="Make one from a habit">
			<ul class="habits">
				{#each data.habits as h (h.id)}
					<li class="act-row"><span class="status-text">{h.name}</span><span class="se-more"><MenuButton class="quiet glyph" label="More for {h.name}" menuLabel={h.name} items={[{ label: 'Save as a file', href: `/habits/${h.id}/template.json`, download: true }, { label: 'Share…', href: `/habits/${h.id}/share` }]} /></span></li>
				{/each}
			</ul>
			</SheetPart>
		{/if}
	{:else if id === 'keys'}
		<Keys keys={data.keys} habits={data.habits} scopes={data.scopes} bind:created={made} bind:problem={() => problem.keys ?? '', (v) => (problem.keys = v)} />
	{:else if id === 'links'}
		<QuickLinks habits={data.habits} fields={data.habitFields} origin={data.origin} {keyText} bind:secret={pasted} made={!!made} />
	{:else if id === 'tell'}
		<SayAnything now={data.tell} hear={data.hear} bind:problem={() => problem.tell ?? '', (v) => (problem.tell = v)} />
	{:else if id === 'assistants'}
		<Assistants origin={data.origin} discovery={data.client.mcpDiscovery} script={data.mcpScript} scopes={data.scopes} {keyText} keys={data.keys} />
	{:else if id === 'scripts'}
		<Copy text={`curl -H "Authorization: Bearer ${keyText}" "${data.origin}/api/v1/export?format=csv" -o ittracks.zip`} label="the command" />
		<p class="meta">The actions the MCP server uses live under <code>/api/v1/actions</code>. They are still changing and aren't documented for other uses yet.</p>
	{:else if id === 'password'}
		<form class="l-stack" onsubmit={password}>
			<input class="vh" name="username" value={data.username} autocomplete="username" tabindex="-1" aria-hidden="true" readonly />
			<div class="field"><label class="label" for="pw-now">Current password</label><input id="pw-now" name="current" type="password" autocomplete="current-password" required /></div>
			<div class="field"><label class="label" for="pw-new">New password</label><p class="field-hint meta" id="pw-h">{groups.flatMap((g) => g.lines).find((l) => l.id === 'password')?.says}</p><input id="pw-new" name="next" type="password" autocomplete="new-password" minlength="8" required aria-describedby="pw-h" /></div>
			{#if data.keys.length}
				{@const offer = revokeOffer(data.keys.map((k) => k.name))}
				<div class="option-row">
					<label class="check"><input type="checkbox" class="pick" name="keys" aria-describedby="pw-keys" /> {offer.label}</label>
					<p class="field-hint meta" id="pw-keys">{offer.says}</p>
				</div>
			{/if}
			<div><button aria-disabled={busy}>Change password</button></div>
		</form>
	{:else if id === 'private'}
		<Private passcode={data.privacy.passcode} canPassword={data.privacy.canPassword} quiet={data.privacy.quiet} hidden={data.privacy.hidden > 0} />
	{:else if id === 'devices'}
		<SignedIn others={data.elsewhere} bind:problem={() => problem.devices ?? '', (v) => (problem.devices = v)} />
	{:else if id === 'logout'}
		<LogOut />
	{/if}
{/snippet}

<style>
	p {
		margin: 0;
	}
	.places,
	.habits {
		list-style: none;
		margin: 0;
		padding-inline-start: 0;
	}
	.places {
		padding: var(--space-inline) var(--space-group);
	}
	.places li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-inline);
		min-height: var(--control-md);
	}
	.se-sec + .se-sec {
		margin-block-start: var(--space-section);
	}
	.se-tour > :global(.tour) {
		margin-block-end: var(--space-group);
	}
	button.link {
		padding: 0;
		border: 0;
		min-height: 0;
		background: none;
		color: var(--accent-ink);
		font: inherit;
		text-decoration: underline;
		cursor: pointer;
	}
</style>
