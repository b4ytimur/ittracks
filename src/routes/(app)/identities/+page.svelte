<script lang="ts">
	// Who you want to be: a list of sentences, each with its habits and what shows it, in words. The page exists to keep
	// this list and a sentence opens nothing, so it is always arranged: tap a sentence to change it, its grip moves it,
	// Delete is the row's one verb, and the slot at the end adds one. Under each sentence are its habits: + Habit gives it
	// another and × takes one off, each with Undo. No mode.
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showError, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import Hint from '#lib/ui/Hint.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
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
</script>

<svelte:head><title>Identities · ittracks</title></svelte:head>

<TitleLine title="Identities" back={phone.current ? { href: '/settings', label: 'More' } : { href: '/habits', label: 'Habits' }} hint={list.length ? 'Who you want to be, and the habits that stand for each. Press a sentence to change it.' : 'Who you want to be, as sentences, and the habits that stand for each.'} />

<Hint id="identities-habits" when={list.length > 0 && !list.some((i) => i.habits.length)} />
{#if !list.length}<EmptyState text="None yet. Write one as a sentence, such as “{ex('identity')}”." />{/if}
<EditableList
	items={list}
	key={(i) => i.id}
	label={(i) => i.statement}
	rowCard
	ariaLabel="Identities"
	onmove={(_, ids, text) => (void move(ids, text), true)}
	onremove={remove}
	removeLabel="Delete"
	onadd={add}
	addLabel="New identity"
	addPlaceholder={ex('identity')}
	addMaxlength={120}
>
	{#snippet row(i)}
		<span class="name"><InlineText value={i.statement} editing label="Change identity" onsave={(v) => rename(i, v)} /></span>
		<p class="meta-line meta">{evidence(i)}</p>
	{/snippet}
	{#snippet lines(i)}
		<div class="l-cluster">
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
		</div>
	{/snippet}
</EditableList>

<style>
	.habit-of {
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
	}
	/* The menu hangs from here. */
	.habit-add {
		position: relative;
	}
</style>
