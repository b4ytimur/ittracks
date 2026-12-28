<script lang="ts" module>
	/** The line under the name box after New view, said a few ways; {viewName} turns between visits. */
	export const NEW_VIEW_LINES = [
		'Name it, such as “{viewName}”, then press an underlined word to change what it shows.',
		'Type a name like “{viewName}”; the underlined words set what it shows.',
		'Give it a name, for example “{viewName}”, then change any underlined word.',
		'Name this view (“{viewName}”, say), then pick what it shows from the underlined words.'
	] as const;
</script>

<script lang="ts">
	// A page's view as one sentence (TS.1): "Default shows everything, by time, short rows with streaks, done at the
	// end." The view's name opens the views (each with its own sentence), New view (a ghost slot), the starting sentences
	// (TS.10), the layout every page starts from, and the view's own housekeeping: Rename, Delete view, Reset view and what
	// the page opens with, in any mode (MO: the switcher's menu). Every other word is the platform's select laid over it
	// (TS.13, AP.2). A pick changes the view at once and says so in the band, with Undo and Keep as new view.
	import { tick, untrack } from 'svelte';
	import MenuButton, { type Way } from './ui/MenuButton.svelte';
	import InlineText from './ui/InlineText.svelte';
	import SheetPart from './ui/SheetPart.svelte';
	import {
		DEFAULT_VIEW,
		PAGE_LABEL,
		TEMPLATES,
		VIEW_NAME_MAX,
		freshName,
		initialView,
		keptChanges,
		pageState,
		templateById,
		viewState,
		viewStateOf,
		viewsOf,
		wholeAgain,
		type Page,
		type PageState,
		type ViewSettings,
		type ViewState,
		type ViewTemplate
	} from './views';
	import { because, flushViews, saveView, viewTry } from './viewclient';
	import { sentence, type Word } from './view-words';
	import { keptAs, showError, showToast, viewStep } from './toast.svelte';
	import { retireHint } from './hints-client.svelte';
	import { fill, pick } from './examples';
	import { turnNow } from './turn.svelte';
	import { readPhone } from './wide';

	let {
		page,
		views = $bindable(),
		current = $bindable(),
		words,
		starters = [],
		reset,
		say
	}: {
		page: Page;
		views: ViewSettings;
		/** What the page shows: a working copy of the view it is on. */
		current: PageState;
		words: Word[];
		/** Sentences a view can start from (TS.8): after New view, or from Start from a template. */
		starters?: { name: string; state: ViewState }[];
		/** What the page default goes back to with Reset view, in the view-name menu while it differs; none, no Reset. */
		reset?: ViewState;
		/** A view's sentence in words, for the list of views and the starting sentences. */
		say?: (s: ViewState) => string;
	} = $props();

	const phone = readPhone();
	let active = $state(untrack(() => initialView(views, page)));
	/** The view's name is a box where it stands: 'new' right after New view made it (with a hint), 'rename' from Rename. */
	let naming = $state<'new' | 'rename' | null>(null);
	let root = $state<HTMLElement>();
	/** What stands under the sentence: the starting sentences for the view it is on, or the layouts every page starts from. */
	let panel = $state<'start' | 'layout' | null>(null);
	const list = $derived(viewsOf(views, page));
	const nameOf = (id: string) => list.find((x) => x.id === id)?.name ?? 'Default';
	const name = $derived(nameOf(active));
	const copy = (s: PageState) => pageState.parse(JSON.parse(JSON.stringify(s)));
	/** The view starting afresh: what is withheld from this page stays its own. */
	const afresh = (s: ViewState): PageState => ({ ...copy(s), ...(current.withheld === undefined ? {} : { withheld: current.withheld }) });
	const same = (a: ViewState, b: ViewState) => JSON.stringify(viewState.parse(a)) === JSON.stringify(viewState.parse(b));
	const and = (xs: string[]) => (xs.length > 1 ? `${xs.slice(0, -1).join(', ')} and ${xs.at(-1)}` : (xs[0] ?? ''));
	const turn = untrack(turnNow);
	const newLine = fill(pick(NEW_VIEW_LINES, turn, 'view-new'), turn, 'view-new');

	/** Keep a view's new state here and save it a moment later; a save that fails says so, with Retry. */
	function store(id: string, state: ViewState) {
		if (id === DEFAULT_VIEW) views.defaults[page] = state;
		else views.saved = views.saved.map((s) => (s.id === id ? { ...s, state } : s));
		saveView(page, state, id, {
			failed: (why, again) => showError(`Couldn't save the change to ${nameOf(id)}${because(why)}. It shows here, but a reload brings back what was saved.`, again),
			warned: (ws) => ws.forEach((w) => showToast(w))
		});
	}

	// A change the page makes itself (Library's search and tags, a drag into My order) is a change to the view it is on:
	// kept here and saved a moment later, as the view bar did. Not the state the page opened with, nor a view just switched to.
	let opened = true;
	$effect(() => {
		const snap = JSON.stringify(current);
		if (opened) {
			opened = false;
			return;
		}
		untrack(() => {
			const state = pageState.parse(JSON.parse(snap));
			const was = viewStateOf(views, page, active);
			if (was && !same(was, state)) store(active, state);
		});
	});

	/** Private habits show on this page now (whenShown): its views as they load then, and Default kept to what it was all along. */
	export function shownAgain(next: ViewSettings) {
		views = next;
		if (active !== DEFAULT_VIEW) return;
		opened = true;
		current = copy(wholeAgain(current, viewStateOf(next, page, DEFAULT_VIEW)!));
	}

	/** An Undo: the view as it was. With a part of it withheld from this page, as the server has it then: private habits may show by now. */
	async function putBack(id: string, before: PageState) {
		if (before.withheld === undefined) {
			if (active === id) current = copy(before);
			return store(id, before);
		}
		await flushViews();
		const r = await viewTry({ op: 'update', page, view: id, state: before });
		if ('error' in r) return false;
		views = r.views;
		if (active === id) current = copy(viewStateOf(views, page, id) ?? before);
	}

	/** A change to the view from elsewhere on the page (a line's Hide on Today): saved, said in the band, with Undo and Keep as new view. */
	export function change(next: ViewState, said: string, called = 'New view') {
		const id = active;
		const before = copy(current);
		const after = copy(next);
		current = after;
		store(id, after);
		showToast(
			`${nameOf(id)} ${said}.`,
			keptAs(() => putBack(id, before), viewStep({ op: 'update', page, view: id, state: before })),
			undefined,
			{ label: 'Keep as new view', run: () => keep(id, before, after, called) }
		);
	}

	function choose(w: Word, value: string) {
		panel = null;
		retireHint(phone.current ? 'phone-view' : 'views-sentence');
		if (w.set) return w.set(value);
		const o = w.options.find((x) => x.value === value);
		if (o && !o.href) change(w.pick(value), o.said, o.name);
	}

	/** The change moves to a view of its own, and the view it was made on goes back (TS.10). */
	async function keep(from: string, before: ViewState, after: ViewState, called: string) {
		await flushViews();
		const back = await viewTry({ op: 'update', page, view: from, state: before });
		const r = 'error' in back ? back : await viewTry({ op: 'save', page, name: freshName(list.map((x) => x.name), called), state: after });
		if ('error' in r || !r.id) {
			// The view went back before the save failed: it takes the change again, as the band says it keeps it.
			if (!('error' in back)) store(from, after);
			return showError(`Couldn't keep it as a view${because('error' in r ? r.error : '')}. ${nameOf(from)} keeps the change.`);
		}
		retireHint(phone.current ? 'phone-keep' : 'views-keep');
		views = r.views;
		active = r.id;
		current = viewState.parse(copy(after));
		const made = r.id;
		const madeName = nameOf(made);
		const steps = [viewStep({ op: 'delete', id: made }), viewStep({ op: 'update', page, view: from, state: after }), viewStep({ op: 'select', page, view: from })];
		showToast(`Made ${madeName}. ${nameOf(from)} is back as it was.`, keptAs(async () => {
			const gone = await viewTry({ op: 'delete', id: made });
			if ('error' in gone) return false;
			const put = await viewTry({ op: 'update', page, view: from, state: after });
			if ('error' in put) return false;
			views = put.views;
			active = from;
			current = copy(viewStateOf(views, page, from) ?? after);
			void viewTry({ op: 'select', page, view: from });
		}, ...steps));
		await nameBox('new');
	}

	/** A new view, a copy of this one or a starting sentence; its name is typed next, where it stands. Undo goes back to the view it came from. */
	async function make(called: string, state: ViewState): Promise<boolean> {
		await flushViews();
		const from = active;
		const r = await viewTry({ op: 'save', page, name: called, state: copy(state) });
		if ('error' in r || !r.id) {
			showError(`Couldn't make the view${because('error' in r ? r.error : '')}. ${nameOf(from)} is still the one shown.`);
			return false;
		}
		retireHint(phone.current ? 'phone-keep' : 'views-keep');
		views = r.views;
		active = r.id;
		current = viewState.parse(copy(state));
		const made = r.id;
		showToast(`Made ${called}.`, keptAs(async () => {
			const gone = await viewTry({ op: 'delete', id: made });
			if ('error' in gone) return false;
			views = gone.views;
			if (active === made) select(viewStateOf(views, page, from) ? from : DEFAULT_VIEW);
		}, viewStep({ op: 'delete', id: made })));
		await nameBox('new');
		return true;
	}
	/** A name a view was given, not typed: a starting sentence may replace it with its template's. */
	const given = (n: string) => /^New view( \d+)?$/.test(n);
	/** The view takes a template's words, and its name when it still has the one it was given. */
	async function startFrom(t: { name: string; state: ViewState }) {
		const id = active;
		const before = copy(current);
		panel = null;
		void nameClosed(); // the box and the template pressed both go, so the focus goes back to the name
		current = afresh(t.state);
		store(id, current);
		const renamed = id !== DEFAULT_VIEW && given(nameOf(id));
		if (renamed) {
			const r = await viewTry({ op: 'rename', id, name: freshName(list.filter((x) => x.id !== id).map((x) => x.name), t.name) });
			if (!('error' in r)) views = r.views;
		}
		showToast(renamed ? `Made ${nameOf(id)} from its template.` : `${nameOf(id)} now starts from ${t.name}.`, keptAs(() => putBack(id, before), viewStep({ op: 'update', page, view: id, state: before })));
	}
	/** Open the name as a box (InlineText, opened by the page) and put the cursor in it. */
	async function nameBox(kind: 'new' | 'rename') {
		naming = kind;
		await tick();
		const box = root?.querySelector<HTMLInputElement>('input.inline-text');
		box?.focus();
		box?.select();
	}
	/** The box closed: Enter or Esc leave the focus nowhere, so it goes back to the name; a press elsewhere keeps its own. */
	async function nameClosed() {
		naming = null;
		await tick();
		if (document.activeElement === document.body) root?.querySelector<HTMLElement>('.name-menu button')?.focus();
	}
	async function rename(id: string, to: string) {
		const was = nameOf(id);
		const next = to.trim();
		if (!next || next === was) return;
		const r = await viewTry({ op: 'rename', id, name: next });
		if ('error' in r) return showError(`Couldn't rename ${was}${because(r.error)}. It keeps its old name.`);
		views = r.views;
		showToast(`Renamed ${was} to ${next}.`, keptAs(async () => {
			const b = await viewTry({ op: 'rename', id, name: was });
			if ('error' in b) return false;
			views = b.views;
		}, viewStep({ op: 'rename', id, name: was })));
	}

	function select(id: string) {
		const s = viewStateOf(views, page, id);
		if (!s || id === active) return;
		panel = null;
		active = id;
		current = copy(s);
		void viewTry({ op: 'select', page, view: id });
	}

	async function remove() {
		const id = active;
		const gone = views.saved.find((s) => s.id === id);
		if (!gone) return;
		await flushViews();
		// Its Undo puts back only this view (and what the page opens with, when that was it), never changes made since.
		const view = $state.snapshot(gone);
		const index = views.saved.findIndex((s) => s.id === id);
		const open = views.open[page] === id;
		const r = await viewTry({ op: 'delete', id });
		if ('error' in r) return showError(`Couldn't delete ${view.name}${because(r.error)}. It is still here.`);
		views = r.views;
		active = DEFAULT_VIEW;
		current = copy(viewStateOf(views, page, DEFAULT_VIEW)!);
		showToast(`Deleted ${view.name}.`, keptAs(async () => {
			const b = await viewTry({ op: 'undelete', view, index, open });
			if ('error' in b) return false;
			views = b.views;
			active = id;
			current = copy(view.state);
		}, viewStep({ op: 'undelete', view, index, open })));
	}
	function resetDefault() {
		if (!reset || active !== DEFAULT_VIEW) return;
		const before = copy(current);
		current = afresh(reset);
		store(DEFAULT_VIEW, current);
		showToast('Default is back as it came.', keptAs(() => putBack(DEFAULT_VIEW, before), viewStep({ op: 'update', page, view: DEFAULT_VIEW, state: before })));
	}

	// ----- What the page opens with: one of a set, picked in the menu (the view I was on last, Default, a view) -----
	const OPENS = $derived([{ id: 'last', name: 'the view I was on last' }, ...list.map((x) => ({ id: x.id, name: x.name }))]);
	const opens = $derived(OPENS.find((o) => o.id === (views.open[page] ?? 'last')) ?? OPENS[0]);
	async function setOpens(id: string): Promise<string | null> {
		const r = await viewTry({ op: 'open', page, value: id });
		if ('error' in r) return r.error;
		views = r.views;
		return null;
	}
	async function chooseOpens(to: { id: string; name: string }) {
		const was = opens;
		// One kept to a hidden private habit isn't in the list: its Undo names it all the same.
		const wasId = views.open[page] ?? 'last';
		if (to.id === was.id) return;
		const why = await setOpens(to.id);
		if (why !== null) return showError(`Couldn't change what ${PAGE_LABEL[page]} opens with${because(why)}. It still opens with ${was.name}.`);
		showToast(`${PAGE_LABEL[page]} now opens with ${to.name}.`, keptAs(async () => (await setOpens(wasId)) === null, viewStep({ op: 'open', page, value: wasId })));
	}

	// ----- The layout every page starts from (a view template), kept or replacing your own changes, with Undo -----
	const layoutName = $derived(templateById(views.template)?.name ?? 'Standard');
	/** New views from the server: the page stays on its view, and the page default shows as the layout gives it. */
	function apply(next: ViewSettings) {
		views = next;
		if (!viewStateOf(next, page, active)) active = DEFAULT_VIEW;
		if (active === DEFAULT_VIEW) current = copy(viewStateOf(next, page, DEFAULT_VIEW)!);
	}
	async function restore(before: ViewSettings) {
		const r = await viewTry({ op: 'restore', views: before });
		if ('error' in r) return false;
		apply(r.views);
	}
	/** Switch every page to a layout from elsewhere on the page (a suggestion after adding a habit), as the menu does. */
	export async function switchTo(id: string): Promise<boolean> {
		const t = templateById(id);
		if (!t || t.id === views.template) return false;
		return switchLayout(t);
	}
	async function switchLayout(t: ViewTemplate): Promise<boolean> {
		// From the layouts under the sentence, the focus goes back to the view's name first, so the band's Undo returns it there.
		if (panel) await closePanel();
		await flushViews();
		const was = layoutName;
		const r = await viewTry({ op: 'template', id: t.id, keep: true });
		if ('error' in r || !r.previous) {
			showError(`Couldn't switch to ${t.name}${because('error' in r ? r.error : '')}. Every page still starts from ${was}.`);
			return false;
		}
		const before = r.previous;
		apply(r.views);
		const kept = keptChanges(r.views);
		showToast(
			`Every page now starts from ${t.name}.${kept.length ? ` Kept your own: ${and(kept)}.` : ''}`,
			keptAs(() => restore(before), viewStep({ op: 'restore', views: before })),
			undefined,
			kept.length ? { label: 'Start clean', run: () => clean(t) } : undefined
		);
		return true;
	}
	/** The layout pressed is the one now: what it keeps of yours, and Start clean, when there is anything to drop. */
	async function sameLayout(t: ViewTemplate) {
		await closePanel();
		const kept = keptChanges(views);
		if (!kept.length) return showToast(`Every page already starts from ${t.name} as it comes.`);
		showToast(`Every page starts from ${t.name}, with your own: ${and(kept)}.`, undefined, undefined, { label: 'Start clean', run: () => clean(t) });
	}
	/** The layout's own words everywhere, without your changes on top: its own Undo puts them back. */
	async function clean(t: ViewTemplate) {
		await flushViews();
		const r = await viewTry({ op: 'template', id: t.id, keep: false });
		if ('error' in r || !r.previous) return 'error' in r && r.error ? r.error : false;
		const before = r.previous;
		apply(r.views);
		showToast(`Every page now starts from ${t.name} as it comes, without your own changes.`, keptAs(() => restore(before), viewStep({ op: 'restore', views: before })));
	}

	/** Open what stands under the sentence, and put the focus on its first choice. */
	async function openPanel(p: 'start' | 'layout') {
		panel = p;
		await tick();
		root?.querySelector<HTMLElement>('.panel button')?.focus();
	}
	/** Close it; the focus goes back to the view's name. */
	async function closePanel() {
		panel = null;
		await tick();
		root?.querySelector<HTMLElement>('.name-menu button')?.focus();
	}

	/** The page default differs from what it came as, so Reset view has something to do. */
	const changed = $derived(!!reset && active === DEFAULT_VIEW && !same(current, reset));
	// The view's own acts after the views: a view you made renames and deletes, the page default resets while it differs.
	const acts = $derived<Way[]>(
		active !== DEFAULT_VIEW
			? [
					{ label: 'Rename view', onselect: () => nameBox('rename') },
					{ label: 'Delete view', onselect: remove }
				]
			: changed
				? [{ label: 'Reset view', value: 'Default as it came', onselect: resetDefault }]
				: []
	);
	/** Each view's sentence under its name, so a view shows what it holds before it is picked. */
	const sayOf = (id: string) => (id === active ? sentence(words) : say ? say(viewStateOf(views, page, id) ?? current) : undefined);
	const items = $derived<(Way | '-')[]>([
		...list.map((x) => ({ label: x.name, checked: x.id === active, value: sayOf(x.id), onselect: () => select(x.id) })),
		{
			label: 'New view',
			value: starters.length ? `A copy of ${name}, or start from a template.` : `A copy of ${name}. You name it next.`,
			ghost: true,
			onselect: () => make(freshName(list.map((x) => x.name)), current).then((ok) => ok && starters.length && (panel = 'start'))
		},
		'-',
		// This view's own acts, then what every page starts from.
		...(starters.length ? [{ label: 'Start from a template', value: `${name} takes a template’s words.`, onselect: () => openPanel('start') }] : []),
		...acts,
		...(starters.length || acts.length ? ['-' as const] : []),
		{ label: `Layout: ${layoutName}`, value: 'What every page starts from', onselect: () => openPanel('layout') },
		'-',
		...OPENS.map((o) => ({ label: `${PAGE_LABEL[page]} opens with ${o.name}`, checked: o.id === opens.id, onselect: () => chooseOpens(o) }))
	]);
	const shownOf = (w: Word) => w.shown ?? w.options.find((o) => o.value === w.value)?.label ?? '';
	const kindOf = (value: string) => (value.includes(':') ? value.slice(0, value.indexOf(':') + (value.startsWith('more:') ? 3 : 0)) : '');
	function itemsOf(w: Word): (Way | '-')[] {
		const out: (Way | '-')[] = [];
		w.options.forEach((o, i) => {
			if (i && o.value !== '_' && w.options[i - 1].value !== '_' && kindOf(o.value) !== kindOf(w.options[i - 1].value)) out.push(o.group ? { label: o.group, heading: true } : '-');
			// A choice that needs something first opens where that is set; one of several is ticked on its own; an act never.
			if (o.href) out.push({ label: o.label, href: o.href });
			else
				out.push({
					label: o.label,
					value: o.note,
					...(o.act ? {} : o.checked !== undefined ? { checked: o.checked, multi: true } : { checked: o.value === w.value }),
					onselect: () => choose(w, o.value)
				});
		});
		return out;
	}
</script>

<!-- Esc in what stands under the sentence closes it, with nothing changed. -->
<svelte:window onkeydown={(e) => panel && e.key === 'Escape' && root?.querySelector('.panel')?.contains(e.target as Node) && (e.preventDefault(), closePanel())} />

<!-- On a phone it stands in the ⋯'s sheet, a question of its own there. -->
<SheetPart name="What {PAGE_LABEL[page]} shows">
<div class="view-sentence" bind:this={root}>
	<div class="sentence">
		{#if naming}
			<span class="name"
				><InlineText
					value={name}
					bind:open={() => naming !== null, (v) => !v && nameClosed()}
					label="Name of {name}"
					maxlength={VIEW_NAME_MAX}
					onsave={(v) => rename(active, v)}
				/></span
			>
		{:else}
			<span class="name-menu">
				<MenuButton class="word-button" align="start" label="{name}: the views of {PAGE_LABEL[page]}" menuLabel="Views of {PAGE_LABEL[page]}" {items}>
					{#snippet trigger()}<span class="shown name">{name}</span>{/snippet}
				</MenuButton>
			</span>
		{/if}
		<span>shows</span>
		{#each words as w (w.key)}
			<span class="part"
				>{#if w.before}<span class="before">{w.before}</span>{/if}{#if w.fixed}<span class="said">{shownOf(w)}</span>{:else}<span class="word-menu"
						><MenuButton class="word-button" align="start" label="{w.what}: {shownOf(w)}" menuLabel={w.what} items={itemsOf(w)}
							>{#snippet trigger()}<span class="shown">{shownOf(w)}</span>{/snippet}</MenuButton
						></span
					>{/if}{w.after}</span
			>
		{/each}
	</div>
	{#if naming === 'new'}<p class="hint meta">{newLine}</p>{/if}
	{#if panel === 'start' && starters.length}
		<div class="panel" role="group" aria-label="Start {name} from a template">
			<p class="meta muted">{name} can start from a template’s words. Each still changes on its own after.</p>
			<ul class="starts">
				{#each starters as t (t.name)}
					<li>
						<button type="button" onmousedown={(e) => e.preventDefault()} onclick={() => startFrom(t)}>{t.name}</button>
						{#if say}<span class="meta muted">{say(t.state)}</span>{/if}
					</li>
				{/each}
			</ul>
			<button type="button" class="quiet" onclick={closePanel}>Close</button>
		</div>
	{:else if panel === 'layout'}
		<div class="panel" role="group" aria-label="The layout every page starts from">
			<p class="meta muted">A layout sets each page’s Default, the lines on Habits and which extras show. Your own changes stay; Start clean in the band drops them.</p>
			<ul class="starts">
				{#each TEMPLATES as t (t.id)}
					<li>
						<button type="button" class="toggle" aria-pressed={t.id === views.template} onclick={() => (t.id === views.template ? sameLayout(t) : switchLayout(t))}>{t.name}</button>
						<span class="meta muted">{t.summary}</span>
					</li>
				{/each}
			</ul>
			<button type="button" class="quiet" onclick={closePanel}>Close</button>
		</div>
	{/if}
</div>
</SheetPart>

<style>
	/* Words on the ground, over the floats' shadows (EL.3). At z 1 the sentence is a stacking context, so while a word's
	   menu is open it rises to z-heading, as a heading does: the menu then opens over the hints, headings and rows after it. */
	.view-sentence {
		position: relative;
		z-index: 1;
		margin-block: var(--space-tight) var(--space-group);
	}
	.view-sentence:has(:global(.word-button[aria-expanded='true'])) {
		z-index: var(--z-heading);
	}
	/* In a sheet its frame has the room round it. */
	:global(.sheet) .view-sentence {
		margin-block: 0;
	}
	/* Every part on one baseline: a part that ends in a comma takes the comma's taller line box, so lining parts up by
	   their tops left a word with nothing after it ("by Area" before "in my order") 4px high. */
	.sentence {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-tight);
		margin: 0;
		color: var(--ink-muted);
		line-height: var(--control-md); /* each line is an M control tall, and each word in it an S control (24) */
	}
	/* A word keeps its comma: no gap inside a part, only between parts. */
	.part {
		display: inline-flex;
		align-items: baseline;
	}
	.before {
		margin-inline-end: var(--space-tight);
	}
	.shown {
		border-bottom: 1px dashed var(--line-control);
		line-height: var(--control-sm);
		overflow-wrap: anywhere;
	}
	/* A word with nothing to choose is said in ink, without the rule a pressable word has. */
	.said {
		color: var(--ink);
		overflow-wrap: anywhere;
	}
	.name {
		font-weight: 600;
		color: var(--ink);
	}
	/* The views open under the name, from its start: the menu's own placement is for ⋯ at a row's end. */
	.name-menu,
	.word-menu {
		position: relative;
		display: inline-flex;
	}
	/* Under the sentence: the starting sentences or the layouts, each a chip with what it does beside it. */
	.panel {
		display: flex;
		flex-direction: column;
		align-items: flex-start;
		gap: var(--space-inline);
		margin-block-start: var(--space-inline);
	}
	.panel p {
		margin: 0;
	}
	.starts {
		display: flex;
		flex-direction: column;
		gap: var(--space-inline);
		margin: 0;
		padding: 0;
		list-style: none;
	}
	.starts li {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: var(--space-tight) var(--space-inline);
	}
	.starts .meta {
		flex: 1 1 14rem;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	.view-sentence :global(.word-button) {
		min-height: var(--target-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink);
		font: inherit;
		text-align: start; /* a word that wraps in large text */
		cursor: pointer;
	}
	/* Under a coarse pointer a ruled word's hit area is its line (control-md), not Button's 44px: lines are 32px apart, so a
	   taller area would take the bottom of the word (or the date) above it. */
	@media (pointer: coarse) {
		.view-sentence :global(.word-button)::before {
			inset-block: calc((100% - var(--control-md)) / 2);
		}
	}
	/* In a sheet there is room for a thumb: the lines are a touch target apart, and a word takes the whole of its line. */
	:global(.sheet) .sentence {
		line-height: var(--target-touch);
	}
	@media (pointer: coarse) {
		:global(.sheet) .view-sentence :global(.word-button)::before {
			inset-block: calc((100% - var(--target-touch)) / 2);
		}
	}
	.hint {
		margin: var(--space-tight) 0 0;
		color: var(--ink);
	}
	@media (hover: hover) {
		.view-sentence :global(.word-button:hover .shown) {
			border-bottom-color: var(--ink);
		}
	}
</style>
