<script lang="ts">
	import { dayFormat } from '#lib/day-format.ts';
	import { describeAsks, describeSchedule } from '#lib/describe.ts';
	import { forest } from '#lib/engine/tree.ts';
	import { untrack } from 'svelte';
	import { SvelteSet } from 'svelte/reactivity';
	import { readPhone, wideQuery } from '#lib/wide.ts';
	import ViewSentence from '#lib/ViewSentence.svelte';
	import { habitsInMyOrder, habitsWords, sentence } from '#lib/view-words.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import { hintNow, type HintId } from '#lib/hints.ts';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import { pick } from '#lib/examples.ts';
	import { exFill, turnNow } from '#lib/turn.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import AreaGroups from '#lib/ui/AreaGroups.svelte';
	import PagePair from '#lib/ui/PagePair.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { backToMore, focusBox, keepFocus, pressedRow } from '#lib/ui/row-more.ts';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import StatusTag from '#lib/ui/StatusTag.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import BulkBar from '#lib/bulk/BulkBar.svelte';
	import { mergeOrder, moveKey, type Move } from '#lib/ui/list.ts';
	import { isFollow, isGroup } from '#lib/engine/schedule.ts';
	import { consistencyText } from '#lib/engine/stats.ts';
	import { saveLayout } from '#lib/viewclient.ts';
	import { runAction, showError, showToast, undoApi, undoSteps, undoThen, undoWith } from '#lib/toast.svelte.ts';
	import { inSentence } from '#lib/echo.ts';
	import { goneAt } from '#lib/undelete.ts';
	import { fromTemplate, groupBy, keepsEmptyAreas, manualOrder, passes, sameState, type HabitLineKey, type ViewState } from '#lib/views.ts';
	import { whenShown } from '#lib/private/client.svelte.ts';

	let { data } = $props();

	type Habit = (typeof data.habits)[number];
	/** The list as shown, changed at once by edits here and refreshed from the server after. */
	let habits = $derived(data.habits);
	/** The page's one second state: a tap ticks a habit instead of opening it, to change several together. */
	let selecting = $state(false);
	/**
	 * A phone's other one: the grips and each row's ⋯ (Rename, Archive), which a wider screen has in place. Until then its
	 * rows are a name and a line, in one card an Area (day-list.css).
	 */
	let arranging = $state(false);
	const selected = new SvelteSet<string>();
	let outcome = $state(new Map<string, { tag?: string; reason?: string }>());
	/** The row whose name is a box now (its ⋯ › Rename): its group's key and the habit, as grouped by Identity a habit has a row under each. */
	let renaming = $state<string | null>(null);
	let renamingRow: Element | null = null;
	const areaOptions = $derived(data.areas.map((a) => ({ value: a.id, label: a.name })));
	const rangeOptions = $derived(data.ranges.map((r) => ({ value: r, label: r })));

	let views = $state(untrack(() => data.views));
	let viewDismissed = $state(false);
	let sentenceBar = $state<ReturnType<typeof ViewSentence>>();
	/** The layout a ready-made habit suggests: switched as the view-name menu's Layout does, with Undo and Start clean. */
	async function switchView(id: string) {
		if (await sentenceBar?.switchTo(id)) viewDismissed = true;
	}
	let view = $state(untrack(() => data.initial));
	whenShown(() => {
		if (sentenceBar) return sentenceBar.shownAgain(data.views);
		views = data.views;
		view = data.initial;
	});
	/**
	 * A change to the view from the side column: said in the band with Undo and Keep as new view, as the sentence's words
	 * are. Pressing what is on already changes nothing, so the band says nothing.
	 */
	function setView(next: ViewState, said: string, called: string) {
		if (sameState(next, view)) return;
		if (sentenceBar) sentenceBar.change(next, said, called);
		else view = next;
	}
	/** Every Area, or one Area on or off among those on, as the sentence's list of Areas does; said as what the list shows then. */
	function sideArea(id: string | null) {
		const a = id ? area(id) : undefined;
		const areas = a ? (view.areas.includes(a.id) ? view.areas.filter((x) => x !== a.id) : [...view.areas, a.id]) : [];
		const next = { ...view, areas };
		setView(next, `now shows ${habitsWords(next, wordsCtx)[0].shown}`, a?.name ?? 'Every Area');
	}
	function sideIdentity(i: string) {
		const off = view.identity === i;
		setView({ ...view, identity: off ? null : i }, off ? 'now shows every identity' : `now shows only “${i}”`, off ? 'Every identity' : i);
	}
	const clearFilters = () => setView({ ...view, areas: [], identity: null, direction: 'all' }, 'now shows every habit', 'Every habit');
	const show = (k: HabitLineKey) => views.habits.lines.includes(k);
	/** The lines on each habit, kept for the account: the sentence's last word (TS.12). */
	function setLines(lines: HabitLineKey[], said: string) {
		const before = views.habits;
		views.habits = { ...views.habits, lines };
		void saveLayout({ op: 'patch', habits: { lines } }, () => (views.habits = before), () => setLines(lines, said)).then(
			(ok) => ok && showToast(said, undoThen(undoApi('/api/views', { op: 'patch', habits: { lines: before.lines } }), () => (views.habits = before)))
		);
	}

	const area = (id: string | null) => data.areas.find((a) => a.id === id);
	/** "My order": one order of habits, shared with Today. */
	const mine = (list: Habit[]) => manualOrder(list, views.today.order, (h) => h.id);
	const shown = $derived.by(() => {
		const list = habits.filter((h) => (view.archived || !h.archived) && passes(view, h));
		if (view.sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
		if (view.sort === 'consistency') return [...list].sort((a, b) => (b.consistency ?? -1) - (a.consistency ?? -1));
		if (view.sort === 'created') return [...list].sort((a, b) => b.createdAt - a.createdAt);
		return mine(list);
	});
	const byArea = $derived(view.group === 'area');
	/** Grouped by Area with nothing filtering, every Area shows, empty ones too, and New Area ends them. */
	const allAreas = $derived(keepsEmptyAreas(view));
	const groups = $derived(groupBy(shown, view.group, { areas: data.areas }, { keepEmpty: allAreas }));
	const phone = readPhone();
	/** A phone's list as it stands, not being arranged: no grips, no ⋯, no slot. */
	const still = $derived(phone.current && !arranging);
	/** The sentence reads "in my order", so the order you see is yours: each habit has its grip (MO). */
	const gripped = $derived(habitsInMyOrder(view) && !still);
	/** Arrange, from a phone's ⋯: the grips move my order, so a list in another one goes back to it, with Undo in the band. */
	function arrange(on: boolean) {
		arranging = on;
		if (on) retireHint('phone-arrange');
		if (on && !habitsInMyOrder(view)) setView({ ...view, sort: 'manual' }, 'is now in my order', 'My order');
	}
	const select = $derived({ label: 'Select', pressed: selecting, onchange: (on: boolean) => ((selecting = on), on && retireHint(phone.current ? 'phone-arrange' : 'views-select')), hint: 'Tick habits to change them together.' });
	const states = $derived(phone.current ? [select, { label: 'Arrange', pressed: arranging, onchange: arrange, hint: 'Drag ⠿ to move a habit; ⋯ renames or archives it.' }] : select);
	/** A phone says what the list leaves out beside its count, as its sentence is in the ⋯. */
	const narrowed = $derived(view.areas.length > 0 || !!view.identity || view.direction !== 'all' || view.archived);
	const identityNames = $derived([...new Set(habits.flatMap((h) => h.identities))].sort());
	const identitiesOn = $derived(!views.hidden.includes('identities'));
	/** The habits the side column counts: the ones not archived. */
	const live = $derived(habits.filter((h) => !h.archived));
	// The server draws what this browser said last time (#lib/wide.ts); in the browser the screen itself answers.
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	const sideSays = $derived([data.areas.length ? 'Areas' : '', identitiesOn ? 'Identities' : '', 'Add from'].filter(Boolean).join(', '));
	const wordsCtx = $derived({ areas: data.areas, identities: identitiesOn ? identityNames : [], lines: views.habits.lines, setLines, identitiesOn });
	const words = $derived(habitsWords(view, wordsCtx));
	/** A group with nothing inside yet: what Put inside is for. */
	const emptyGroup = $derived(habits.some((h) => !h.archived && isGroup(h.schedule) && !habits.some((x) => x.parentId === h.id)));
	// One at a time, under the sentence: its words, then the grips and Put inside where they show, Select on a long list,
	// and a view of its own while Habits has none.
	const hintIds = $derived<HintId[]>([
		'views-sentence',
		...(gripped && shown.length >= 3 ? ['views-order' as const] : []),
		...(gripped && emptyGroup && shown.length >= 2 ? ['views-nest' as const] : []),
		...(shown.length >= 6 ? ['views-select' as const] : []),
		...(views.saved.some((s) => s.page === 'habits') ? [] : ['views-keep' as const])
	]);
	/** With no habits yet: what one can be, said a few ways, each with this visit's examples. */
	const emptyLine = exFill(
		pick(
			[
				'A habit is something to build, like “{habit}”, or to break, like “{breakHabit}”. Start from the Gallery or make your own.',
				'Build something such as “{habit}”, or ease off something such as “{breakHabit}”. New habit or the Gallery starts one.',
				'Habits you add show here, such as “{habit}”. Pick one from the Gallery or make your own.',
				'Anything you do, or want to do less of, can be a habit, like “{habit}”. Start with New habit.'
			],
			untrack(turnNow),
			'habits-empty'
		),
		'habits-empty'
	);

	/** A list of siblings was reordered by its grips. It goes into the one shared order (My order, shared with Today) in the places those habits held. */
	function reorder(part: string[], said: string) {
		retireHint('views-order');
		const order = mergeOrder(mine(habits).map((h) => h.id), part);
		const before = views.today.order;
		const back = () => (views.today = { ...views.today, order: before });
		views.today = { ...views.today, order };
		void saveLayout({ op: 'patch', today: { order } }, back, () => void reorder(part, said)).then(
			(ok) =>
				ok &&
				showToast(said, undoThen(undoApi('/api/views', { op: 'patch', today: { order: before } }), back))
		);
		return true;
	}

	const byId = (id: string) => habits.find((h) => h.id === id);
	/**
	 * A group, or a routine: a habit that already holds habits or has a routine's rule. A plain habit with no Tasks
	 * could hold habits too, but that turns it into a routine judged from them, so it is done on purpose from its page
	 * (Put habits inside this one), never by a grip or the Move menu.
	 */
	const isHolder = (h: (typeof habits)[number]) =>
		h.holds && (isGroup(h.schedule) || habits.some((x) => x.parentId === h.id) || !!(h.schedule as { rollup?: unknown } | null)?.rollup);
	/**
	 * Which moves the grips offer: before and after always; inside only a group or a routine, for a build habit. A
	 * group only goes in a group, and a habit that follows its routine's schedule only in a routine. The server checks
	 * again.
	 */
	function canDrop(m: Move) {
		if (m.position !== 'inside') return true;
		const h = byId(m.key);
		const into = byId(m.target);
		if (!h || !into || h.direction !== 'build' || !isHolder(into) || into.archived) return false;
		if (isGroup(h.schedule) && !isGroup(into.schedule)) return false;
		return !(isFollow(h.schedule) && isGroup(into.schedule));
	}
	/** A move inside that only a habit to break misses: the Move menu says why, instead of leaving it out. */
	function whyNot(m: Move) {
		if (m.position !== 'inside') return null;
		const h = byId(m.key);
		const into = byId(m.target);
		return h?.direction === 'break' && into && isHolder(into) && !into.archived ? 'A habit to break can’t sit inside another habit yet.' : null;
	}
	/** Whether a habit can leave `from` for the level it sits at: one that follows its routine's schedule needs a routine to be in. */
	function canLeave(id: string, from: Habit) {
		const h = byId(id);
		if (!h || !isFollow(h.schedule)) return true;
		const to = from.parentId ? byId(from.parentId) : null;
		return !!to && !isGroup(to.schedule);
	}

	/**
	 * Indent and outdent: put a habit inside another (at the end of what it holds) or out to the
	 * level of the habit that held it (just after it). Saved at once, with Undo.
	 */
	async function moveTo(id: string, parentId: string | null, after: string, done: string, also?: { label: string; run: () => unknown }) {
		const h = byId(id);
		if (!h) return;
		const was = { parentId: h.parentId, order: views.today.order };
		const order = moveKey(mine(habits).map((x) => x.id), id, after, 'after');
		habits = habits.map((x) => (x.id === id ? { ...x, parentId } : x));
		views.today = { ...views.today, order };
		const r = await runAction('/habits?/move', { id, parent: parentId ?? '' });
		if (!r.ok) {
			habits = habits.map((x) => (x.id === id ? { ...x, parentId: was.parentId } : x));
			views.today = { ...views.today, order: was.order };
			return showError(r.error ?? `Couldn't move ${inSentence(h.name)}. It stays where it was.`);
		}
		saveLayout({ op: 'patch', today: { order } }, () => (views.today = { ...views.today, order: was.order }));
		showToast(
			done,
			undoThen(undoSteps(undoWith('/habits?/move', { id, parent: was.parentId ?? '' }), undoApi('/api/views', { op: 'patch', today: { order: was.order } })), () => {
				views.today = { ...views.today, order: was.order };
			}),
			undefined,
			also
		);
	}
	function indent(id: string, into: string) {
		retireHint('views-order');
		retireHint('views-nest');
		const h = byId(id);
		const g = byId(into);
		const last = mine(habits.filter((x) => x.parentId === into && x.id !== id)).at(-1);
		// A habit with past days: the move counts from today on, or, asked here, from its start.
		const past = !!h && h.startDate < data.today;
		moveTo(id, into, last?.id ?? into, `Moved ${inSentence(h?.name ?? '')} into ${inSentence(g?.name ?? '')}${past ? ', from today on' : ''}.`, past ? { label: 'Past days too', run: () => pastToo(id, into) } : undefined);
	}
	/** The move counts on the habit's past days too, with an Undo back to from today on. */
	async function pastToo(id: string, into: string) {
		const r = await runAction<{ undo: string | null; groupStart: string | null }>('/habits?/move', { id, parent: into, applies: 'past' });
		if (!r.ok) return r.error ?? false;
		const undo = r.data?.undo;
		const g = byId(into);
		const start = r.data?.groupStart ? ` ${inSentence(g?.name ?? '')} now starts ${new Date(r.data.groupStart + 'T12:00:00').toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}.` : '';
		showToast(`${inSentence(byId(id)?.name ?? '')} counts in ${inSentence(g?.name ?? '')} on its past days too.${start}`, undo ? undoApi('/api/undo', { id: undo }) : undefined);
	}
	function outdent(id: string, from: Habit) {
		moveTo(id, from.parentId, from.id, `Moved ${inSentence(byId(id)?.name ?? '')} out of ${inSentence(from.name)}.`);
	}

	async function rename(h: Habit, name: string) {
		const before = h.name;
		habits = habits.map((x) => (x.id === h.id ? { ...x, name } : x));
		const r = await runAction('/habits?/rename', { id: h.id, name });
		if (!r.ok) {
			habits = habits.map((x) => (x.id === h.id ? { ...x, name: before } : x));
			return showError(r.error ?? `Couldn't rename ${before}. It keeps its old name.`);
		}
		showToast(`Renamed to “${name}”.`, undoWith('/habits?/rename', { id: h.id, name: before }));
	}

	/** Archive, Unarchive or Put back (a deleted one), from the habit's ⋯: at once, with Undo in the band. An archived habit leaves the list unless it shows the archived, and the focus goes to the next row (keepFocus). */
	async function archive(h: Habit) {
		const to = !h.archived;
		// Put back, for a deleted one: brought back, it isn't about to go any more.
		habits = habits.map((x) => (x.id === h.id ? { ...x, archived: to, deleteAfter: null } : x));
		const r = await runAction(to ? '/habits?/archive' : '/habits?/unarchive', { id: h.id });
		if (!r.ok) {
			habits = habits.map((x) => (x.id === h.id ? { ...x, archived: !to, deleteAfter: h.deleteAfter } : x));
			return showError(r.error ?? `Couldn't ${to ? 'archive' : 'bring back'} ${h.name}. It is as it was.`);
		}
		if (to) showToast(`Archived ${h.name}. Its logs are kept.`, undoWith('/habits?/unarchive', { id: h.id }));
		// Undo puts a deleted one back to deleted, not just archived.
		else showToast(`${inSentence(h.name)} is back.`, h.deleteAfter ? undoWith(`/habits/${h.id}?/delete`, {}) : undoWith('/habits?/archive', { id: h.id }));
	}
	const cueText = (c: { time: string | null; range?: string | null } | null) => c?.time ?? c?.range ?? null;
	const ago = dayFormat({ day: 'numeric', month: 'short' });
	const lineFor = (h: (typeof data.habits)[number]) => {
		if (h.deleteAfter) return `Deleted. It goes for good with its logs on ${goneAt(h.deleteAfter)}.`;
		const a = area(h.areaId);
		return [
			show('schedule') ? (h.direction === 'break' ? 'Break habit' : h.tracker ? `Tracker · ${describeAsks(h.schedule)}` : (isGroup(h.schedule) || !h.holds || !habits.some((x) => x.parentId === h.id) ? '' : 'Routine · ') + describeSchedule(h.schedule, data.habits.find((x) => x.id === h.parentId), h.variants)) : null,
			show('cue') ? cueText(h.cue) : null,
			show('area') && a && view.group !== 'area' ? `${a.name}` : null,
			show('consistency') && h.consistency !== null ? consistencyText({ consistency: h.consistency, days: h.consistencyDays }) : null,
			show('last') && h.tracker ? (h.last ? `last ${h.last}` : 'nothing logged yet') : null,
			show('last') && h.direction !== 'break' && !h.tracker ? (h.lastDone ? `last done ${ago(h.lastDone)}` : 'not done yet') : null
		]
			.filter(Boolean)
			.join(' · ');
	};
</script>

<svelte:head><title>Habits · ittracks</title></svelte:head>

<TitleLine
	title="Habits"
	hint={`${shown.length} ${shown.length === 1 ? 'habit' : 'habits'}${phone.current && narrowed ? ` · ${words[0].shown}` : ''}`}
	add={{ label: 'New habit', href: '/habits/new' }}
	more={[...(phone.current ? [{ label: 'Areas', href: '/settings?g=track#areas' }] : []), ...(identitiesOn ? [{ label: 'Identities', href: '/identities' }] : []), { label: 'Gallery', href: '/gallery' }, { label: 'Add a template file', href: '/habits/import' }]}
	view={habits.length ? sentenceOf : undefined}
	state={states}
/>
<PagePair at="/habits" />

{#snippet sentenceOf()}
	<ViewSentence
		bind:this={sentenceBar}
		page="habits"
		bind:views
		bind:current={view}
		{words}
		reset={fromTemplate(views.template).defaults.habits}
		say={(s) => sentence(habitsWords(s, wordsCtx))}
	/>
{/snippet}

{#if phone.current && habits.length}<Hint id={['phone-view', ...(shown.length >= 3 ? ['phone-arrange' as const] : []), ...(views.saved.some((s) => s.page === 'habits') ? [] : ['phone-keep' as const])]} when={!selecting && !arranging} />{/if}
<!-- A phone has it in the ⋯, and what the side column holds in the ⋯ and the sentence's own words. -->
{#if habits.length && !phone.current}
	{@render sentenceOf()}
	<!-- Not while selecting: the band's select line has its own. -->
	<Hint id={hintIds} when={!selecting} />
	{#if !wide.current}<details class="disclosure side-fold"><summary class="meta"><span class="chev" aria-hidden="true">›</span>{sideSays}</summary><div>{@render side()}</div></details>{/if}
{/if}

<!-- The side column, beside the list from 64rem and folded under the sentence on a phone (TS.15). Pressing an Area or an
     Identity changes the view, as its word in the sentence does. -->
{#snippet side()}
	{#if data.areas.length}
		<GroupHeading title="Areas" />
		<div class="side-card side-list" role="group" aria-label="Areas">
			<button type="button" class="side-row" aria-pressed={!view.areas.length} onclick={() => sideArea(null)}>Every Area<span class="num">{live.length}</span></button>
			{#each data.areas as a (a.id)}
				<button type="button" class="side-row" aria-pressed={view.areas.includes(a.id)} onclick={() => sideArea(a.id)}>{a.name}<span class="num">{live.filter((h) => h.areaId === a.id).length}</span></button>
			{/each}
		</div>
		<div class="side-foot"><a class="quiet" href="/settings?g=track#areas">Change Areas</a></div>
	{:else}
		<!-- One hint at a time: this one waits until the sentence's hints are done with. -->
		<Hint id="views-areas" when={!selecting && live.length >= 4 && hintNow(seenHints(), hintIds) === null} />
	{/if}
	{#if identitiesOn}
		<GroupHeading title="Identities" />
		{#if identityNames.length}
			<div class="side-card side-list" role="group" aria-label="Identities">
				{#each identityNames as i (i)}
					<button type="button" class="side-row" aria-pressed={view.identity === i} onclick={() => sideIdentity(i)}>{i}<span class="num">{live.filter((h) => h.identities.includes(i)).length}</span></button>
				{/each}
			</div>
		{/if}
		<div class="side-foot"><a class="quiet" href="/identities">{identityNames.length ? 'Open Identities' : 'Say who you want to be'}</a></div>
	{/if}
	<GroupHeading title="Add from" />
	<div class="side-foot"><a class="button" href="/gallery">Gallery</a><a class="button" href="/habits/import">Add a template file</a></div>
{/snippet}

<div class="page-cols">
	<div class="page-main">
		{#if data.added}
			<p class="notice added">
				<span class="notice-text"
					>Added "{data.added}"{data.inside ? ` and the ${data.inside === 1 ? 'habit' : `${data.inside} habits`} inside it` : ''}{data.created ? ` with ${data.created} new ${data.created === 1 ? 'Task' : 'Tasks'}` : ''}{data.reused
						? `${data.created ? ',' : ''} using ${data.reused} from your Library`
						: ''}. It's on Today when it's due.</span
				>
			</p>
		{/if}
		{#if data.suggestView && !viewDismissed}
			{@const sv = data.suggestView}
			<div class="notice added">
				<span class="notice-text">This habit works well with the <strong>{sv.name}</strong> layout. {sv.summary} The view’s name in the line above switches layouts any time.</span>
				<span class="notice-acts"><button type="button" class="quiet" onclick={() => switchView(sv.id)}>Switch to {sv.name}</button><button type="button" class="quiet" onclick={() => (viewDismissed = true)}>No thanks</button></span>
			</div>
		{/if}

		{#if habits.length === 0}
			<EmptyState text={emptyLine} />
		{:else if !shown.length && (view.areas.length || view.identity || view.direction !== 'all')}
			<EmptyState kind="filtered" text="No habit shows for “{words[0].shown}”." onclear={clearFilters} />
		{:else if !shown.length}
			{@const deleted = habits.filter((h) => h.deleteAfter).length}
			<!-- Every habit is archived (or deleted): the way to see them is the sentence's "and the archived". -->
			<EmptyState
				kind="filtered"
				text={deleted === habits.length ? `Every habit is deleted. Until ${deleted === 1 ? 'it goes' : 'they go'} for good, ${deleted === 1 ? 'it' : 'each'} can be put back.` : deleted ? 'Every habit is archived or deleted.' : 'Every habit is archived.'}
				clearLabel={deleted === habits.length ? 'Show the deleted' : 'Show the archived'}
				onclear={() => setView({ ...view, archived: true }, 'now shows every habit and the archived', 'With archived')} />
		{/if}

		{#if selecting}
			<BulkBar kind="habit" {selected} bind:outcome visible={shown.map((h) => h.id)} today={data.today} sources={{ areas: areaOptions, ranges: rangeOptions }} />
		{/if}

		<AreaGroups {groups} areas={data.areas} {byArea} {selecting} {still} {allAreas} slotOpen={gripped || selecting}>
			{#snippet group(g)}
				<!-- A habit inside a group sits in a list of its own under it; one whose group isn't listed sits at the top. -->
				{@const tree = forest(g.items)}
				{#snippet rows()}{@render habitList(tree.roots, tree.kids, g.label || 'Habits', null, g.key)}{/snippet}
				{#if phone.current && g.items.length}<div class="card day-list">{@render rows()}</div>{:else}{@render rows()}{/if}
			{/snippet}
		</AreaGroups>
	</div>
	{#if wide.current}<aside class="page-side" aria-label="Around your habits">{@render side()}</aside>{/if}
</div>

{#snippet habitList(items: Habit[], kids: Map<string, Habit[]>, name: string, holder: Habit | null, gk: string)}
	<EditableList
		{items}
		key={(h) => h.id}
		label={(h) => h.name}
		{selecting}
		{selected}
		rowCard
		slotOpen={byArea && !still}
		holder={(h) => !!kids.get(h.id)?.length}
		href={(h) => `/habits/${h.id}`}
		selectScope={(h) => (kids.get(h.id)?.length ? 'unit' : 'item')}
		childKeys={(k) => (kids.get(k) ?? []).map((x) => x.id)}
		ariaLabel={name}
		{canDrop}
		{whyNot}
		onmove={gripped ? (m, order, text) => (m.position === 'inside' ? (indent(m.key, m.target), true) : reorder(order, text)) : undefined}
		onoutdent={gripped && holder ? (k) => (outdent(k, holder), true) : undefined}
		canOutdent={holder ? (k) => canLeave(k, holder) : undefined}
		outOf={holder?.name}
	>
		{#snippet row(h)}
			{@const o = outcome.get(h.id)}
			{#if renaming === `${gk}:${h.id}`}<span class="name"
					><InlineText value={h.name} bind:open={() => renaming === `${gk}:${h.id}`, (v) => !v && ((renaming = null), backToMore(renamingRow))} label="Name of {h.name}" maxlength={120} onsave={(v) => rename(h, v)} /></span
				>
			{:else if selecting}<span class="name">{h.name}</span>
			{:else}<a class="name" href="/habits/{h.id}">{h.name}</a>{/if}
			{#if o?.tag}<span class="tags"><span class="tag pending"><span aria-hidden="true">→</span> {o.tag}</span></span>
			{:else if h.archived}<span class="tags"><StatusTag status="archived" /></span>{/if}
			{#if o?.reason || lineFor(h)}<p class="meta-line label">{o?.reason ?? lineFor(h)}</p>{/if}
		{/snippet}
		{#snippet actions(h)}
			{#if !still}<span class="more"
				><MenuButton
					class="quiet glyph"
					label="More on {h.name}"
					items={[
						{ label: 'Rename', onselect: () => ((renamingRow = pressedRow()), (renaming = `${gk}:${h.id}`), focusBox(renamingRow)) },
						{ label: h.deleteAfter ? 'Put back' : h.archived ? 'Unarchive' : 'Archive', onselect: () => keepFocus(() => archive(h)) }
					]}
				/></span
			>{/if}
		{/snippet}
		{#snippet children(h)}
			{#if kids.get(h.id)?.length}
				{@render habitList(kids.get(h.id)!, kids, `Inside ${h.name}`, h, gk)}
			{/if}
		{/snippet}
	</EditableList>
{/snippet}

<style>
	.added {
		margin-bottom: var(--space-group);
	}
	/* A row's ⋯: its glyph ends on the verb edge, and its wrapper is the menu's anchor, so the menu hangs 4px under the
	   button on a row of any height (a row with a line under its meta has a taller verb slot). */
	.more {
		position: relative;
		display: flex;
		margin-inline-end: calc(-1 * var(--space-tight));
	}
</style>
