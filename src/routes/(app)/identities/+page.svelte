<script lang="ts">
	// Who you want to be: a list of sentences, each with its habits and what shows it, in words. The page exists to keep
	// this list and a sentence opens nothing, so it is always arranged: tap a sentence to change it, its grip moves it,
	// Delete is the row's one verb, and the slot at the end adds one. Under each sentence are its habits: + Habit gives it
	// another and × takes one off, each with Undo. No mode.
	// On a phone it is one quiet list, a row for each sentence with its habits and its week, and a tap opens the rest in a
	// sheet: each habit with its ×, Add a habit, Change the sentence, Delete. + writes a new one, and Arrange, in the ⋯,
	// brings the grips.
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showError, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import { keepFocus } from '#lib/ui/focus.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { readPhone } from '#lib/wide.ts';

	let { data } = $props();
	const phone = readPhone();
	let order = $state.raw<string[] | null>(null);
	const list = $derived(order ? [...data.identities].sort((a, b) => order!.indexOf(a.id) - order!.indexOf(b.id)) : data.identities);
	type Row = (typeof data.identities)[number];
	const habits = $derived<{ id: string; name: string }[]>(data.habits ?? []);
	/** The habits a sentence can still be given. */
	const free = (i: Row) => habits.filter((h) => !i.habits.some((x) => x.id === h.id));

	const times = (n: number) => (n === 1 ? 'once' : n === 2 ? 'twice' : `${n} times`);
	/** Words, never a score, and never that there was nothing. */
	const evidence = (i: Row) =>
		i.week ? `You did it ${times(i.week)} this week${i.total > i.week ? `, ${times(i.total)} in all` : ''}.` : i.total ? `You did it ${times(i.total)} so far.` : i.habits.length ? 'It starts with the next one you do.' : 'No habit stands for it yet. Give it one with + Habit.';

	async function run<T>(action: string, fields: Record<string, string>): Promise<T | null> {
		const r = await runAction<T>(`/identities?/${action}`, fields);
		if (!r.ok) return showError(r.error ?? 'Not saved: ittracks can’t be reached, so the list is as it was. Try again.'), null;
		await refreshAll();
		return (r.data ?? {}) as T;
	}
	async function add(name?: string) {
		const statement = name?.trim();
		if (!statement) return;
		const r = await run<{ added: string | null }>('add', { statement });
		const added = r?.added;
		if (added) {
			showToast(`Added “${statement}”.`, async () => {
				// An Undo of a Delete may have given it that one's habits since: then it stays, and the band says so.
				const u = await runAction<{ kept: boolean }>('/identities?/unadd', { id: added });
				return u.ok && (u.data?.kept ? `Not undone: “${statement}” has habits now, so it stays.` : true);
			});
		} else if (r) showToast(`“${statement}” is there already.`);
	}
	async function rename(i: Row, statement: string) {
		const r = await run<{ taken: boolean }>('rename', { id: i.id, statement });
		if (r?.taken) showToast(`“${statement}” is there already.`);
		else if (r)
			showToast(`Changed “${i.statement}”.`, async () => {
				// Another one may say the old sentence by now: that is refused too, and the band says so.
				const u = await runAction<{ taken: boolean }>('/identities?/rename', { id: i.id, statement: i.statement });
				return u.ok && (u.data?.taken ? `Not undone: “${i.statement}” is there already.` : true);
			});
	}
	async function remove(i: Row) {
		const r = await run<{ deleted: object }>('delete', { id: i.id });
		if (r?.deleted) showToast(`Deleted “${i.statement}”. Its habits stay.`, undoWith('/identities?/restore', { deleted: JSON.stringify(r.deleted) }));
		if (quiet) await keepFocus(list.length ? '.day-list button.name' : '[data-add]');
	}
	async function move(ids: string[], said: string) {
		const was = list.map((i) => i.id);
		order = ids;
		if (await run('order', { ids: ids.join(',') })) showToast(said, undoWith('/identities?/order', { ids: was.join(',') }));
		order = null;
	}
	/** Give a sentence a habit, or take one off it. */
	async function link(i: Row, h: { id: string; name: string }, on: boolean) {
		const fields = { id: i.id, habit: h.id };
		if (!(await run(on ? 'link' : 'unlink', fields))) return;
		if (on) retireHint('identities-habits');
		showToast(on ? `${h.name} stands for “${i.statement}” now.` : `${h.name} no longer stands for “${i.statement}”. Its logs stay.`, undoWith(`/identities?/${on ? 'unlink' : 'link'}`, fields));
	}

	// A phone's own: the grips only while arranging, and the sheets, one for the sentence that was tapped and one for a new.
	let arranging = $state(false);
	const quiet = $derived(phone.current && !arranging);
	const week = (n: number) => `${times(n)} this week`;
	const rowLine = (i: Row) => [i.habits.map((h) => h.name).join(', ') || 'No habit stands for it yet', i.week ? week(i.week) : ''].filter(Boolean).join(' · ');
	let sheet = $state<Sheet>();
	let newSheet = $state<Sheet>();
	let openId = $state('');
	/** The one in the sheet; it stays drawn as the sheet closes. */
	const seen = $derived(list.find((i) => i.id === openId));
	/** Its sentence, while it is being changed. */
	let changing = $state(false);
	let words = $state('');
	async function see(i: Row) {
		openId = i.id;
		changing = false;
		await tick();
		sheet?.show();
	}
	async function write(sentence: string, on?: Sheet) {
		words = sentence;
		if (on) on.show();
		else changing = true;
		await tick();
		document.querySelector<HTMLInputElement>('dialog[open] .sentence > input')?.focus();
	}
	function changed(e: SubmitEvent) {
		e.preventDefault();
		const i = seen;
		const statement = words.trim();
		if (!i || !statement) return;
		changing = false;
		sheet?.close();
		if (statement !== i.statement) void rename(i, statement);
	}
	function written(e: SubmitEvent) {
		e.preventDefault();
		if (!words.trim()) return;
		newSheet?.close();
		void add(words);
	}
</script>

<svelte:head><title>Identities · ittracks</title></svelte:head>

<TitleLine title="Identities" back={phone.current ? { href: '/settings', label: 'More' } : { href: '/habits', label: 'Habits' }} hint={phone.current ? 'Who you want to be, and the habits that show it.' : list.length ? 'Who you want to be, and the habits that stand for each. Press a sentence to change it.' : 'Who you want to be, as sentences, and the habits that stand for each.'}
	add={phone.current ? { label: 'New identity', onclick: () => void write('', newSheet) } : undefined}
	state={phone.current && list.length > 1 ? { label: 'Arrange', pressed: arranging, onchange: (on: boolean) => (arranging = on), hint: 'Drag ⠿ to move one. Press a sentence to change it.' } : undefined}
/>

<Hint id="identities-habits" when={!phone.current && list.length > 0 && !list.some((i) => i.habits.length)} />
{#if !list.length}<EmptyState text="None yet. Write one as a sentence, such as “{ex('identity')}”." />{/if}
{#if quiet}
	{#if list.length}
		<div class="card day-list">
			<ul class="elist" aria-label="Identities">
				{#each list as i (i.id)}
					<li>
						<div class="card">
							<div class="content">
								<button type="button" class="name" aria-haspopup="dialog" onclick={() => see(i)}>{i.statement}</button>
								<p class="meta-line meta">{rowLine(i)}</p>
							</div>
						</div>
					</li>
				{/each}
			</ul>
		</div>
	{/if}
{:else}<EditableList
	items={list}
	key={(i) => i.id}
	label={(i) => i.statement}
	rowCard
	ariaLabel="Identities"
	onmove={(_, ids, text) => (void move(ids, text), true)}
	onremove={remove}
	removeLabel="Delete"
	onadd={phone.current ? undefined : add}
	addLabel="New identity"
	addPlaceholder={ex('identity')}
	addMaxlength={120}
>
	{#snippet row(i)}
		<span class="name"><InlineText value={i.statement} editing label="Change identity" onsave={(v) => rename(i, v)} /></span>
		<p class="meta-line meta">{evidence(i)}</p>
	{/snippet}
	{#snippet lines(i)}
		{#if !phone.current}<div class="l-cluster">
			{#each i.habits as h (h.id)}
				<span class="habit-of meta"><a href="/habits/{h.id}">{h.name}</a><button type="button" class="quiet glyph" aria-label="Take {h.name} off “{i.statement}”" onclick={() => link(i, h, false)}>×</button></span>
			{/each}
			{#if free(i).length}
				<!-- A menu, not a select: a habit is given only when it is pressed or picked with Enter, never as the arrows pass it. -->
				<span class="habit-add"
					><MenuButton class="quiet" align="start" label="+ Habit for “{i.statement}”" menuLabel="Habits for “{i.statement}”" items={free(i).map((h) => ({ label: h.name, onselect: () => void link(i, h, true) }))}
						>{#snippet trigger()}+ Habit{/snippet}</MenuButton
					></span
				>
			{/if}
		</div>{/if}
	{/snippet}
</EditableList>{/if}

{#if phone.current}
	<Sheet title={seen?.statement ?? ''} line={seen && evidence(seen)} bind:this={sheet}>
		{#if seen}
			{@const i = seen}
			<SheetPart name="Habits that show it">
			{#if i.habits.length}
				<ul class="shown-by" aria-label="Habits for “{i.statement}”">
					{#each i.habits as h (h.id)}
						<li>
							<a href="/habits/{h.id}">{h.name}{#if h.week}{' '}<span class="meta">· {week(h.week)}</span>{/if}</a>
							<button type="button" class="icon-button" aria-label="Take {h.name} off “{i.statement}”" onclick={() => (sheet?.close(), void link(i, h, false))}
								><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button
							>
						</li>
					{/each}
				</ul>
			{/if}
			{#if free(i).length}
				<div class="ways">
					<MenuButton label="Add a habit to “{i.statement}”" menuLabel="Add a habit" items={free(i).map((h) => ({ label: h.name, onselect: () => (sheet?.close(), void link(i, h, true)) }))}>
						{#snippet trigger()}<span class="menu-label">+ Add a habit</span>{/snippet}
					</MenuButton>
				</div>
			{/if}
			</SheetPart>
			{#if changing}<SheetPart name="Change the sentence">{@render sentence('Change the sentence', 'Done', changed)}</SheetPart>
			{:else}<WayGroups items={[{ label: 'Change the sentence', onselect: () => write(i.statement) }, { label: 'Delete this identity', onselect: () => (sheet?.close(), void remove(i)) }]} />
			{/if}
		{/if}
	</Sheet>
	<Sheet title="New identity" line="A sentence about who you want to be" bind:this={newSheet}><SheetPart name="New identity" named={false}>{@render sentence('New identity', 'Add', written)}</SheetPart></Sheet>
{/if}

{#snippet sentence(label: string, done: string, onsubmit: (e: SubmitEvent) => void)}
	<form class="sentence" {onsubmit}>
		<input aria-label={label} bind:value={words} maxlength="120" placeholder={ex('identity')} autocomplete="off" enterkeyhint="done" />
		<button class="primary" aria-disabled={!words.trim()}>{done}</button>
	</form>
{/snippet}

<style>
	.habit-of {
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
	}
	/* In a sheet: each habit a row that opens it, and its × a thumb's size at the end. */
	.shown-by {
		list-style: none;
		margin: 0;
		padding: 0;
	}
	.shown-by > li {
		display: flex;
		align-items: center;
		min-block-size: calc(13 * var(--pitch));
		border-block-start: 1px solid var(--line);
	}
	.shown-by a {
		flex: 1;
		min-inline-size: 0;
		padding-block: calc((var(--target-touch) - 1lh) / 2);
		color: var(--ink);
		font-weight: 600;
		text-decoration: none;
		overflow-wrap: anywhere;
	}
	.shown-by a > .meta {
		font-weight: 400;
	}
	.shown-by .icon-button {
		margin-inline-end: calc(-1 * var(--space-inline));
	}
	.sentence {
		display: grid;
		gap: var(--space-group);
	}
	.sentence > button {
		min-block-size: var(--target-act);
	}
	/* The menu hangs from here. */
	.habit-add {
		position: relative;
	}
</style>
