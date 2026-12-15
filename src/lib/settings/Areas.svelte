<script lang="ts">
	// Your Areas, kept where they stand whatever the lists are grouped by: press a name to rename it, its grip moves it,
	// its ⋯ holds Colour and icon, which opens its swatches under it, and Delete; the slot at the end adds one. Each change
	// is said in the band with Undo; what can't be saved stays as it was, and says why once: in the band with Retry when
	// sending it again may work, else on the line.
	import { tick } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { AREA_COLORS, COLOR_NAMES } from '#lib/area-colors.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { showError, showToast } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { keepFocus } from '#lib/ui/row-more.ts';
	import { AREA_ICON_MAX, AREA_NAME_MAX, areaNameProblem, areaOp, areaRetry, areaUndo } from './areas';
	import { iconFit } from './starts';

	type Area = { id: string; name: string; color: string; icon: string; habits: number; tasks: number };
	let { areas, problem = $bindable('') }: { areas: Area[]; problem?: string } = $props();

	let order = $state.raw<string[] | null>(null);
	const list = $derived(order ? [...areas].sort((a, b) => order!.indexOf(a.id) - order!.indexOf(b.id)) : areas);
	/** The Area whose colours are open. */
	let picking = $state<string | null>(null);

	const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;
	/** What is in it, in words. */
	const holds = (a: Area) => [a.habits && plural(a.habits, 'habit'), a.tasks && plural(a.tasks, 'Task')].filter(Boolean).join(' and ') || 'Nothing in it yet';

	/** Send it; say why when it wasn't saved, and offer it again when that may work. True when it was, with what came back. */
	async function send(body: object): Promise<Record<string, unknown> | null> {
		const r = await areaOp(body);
		if (!r.ok) {
			// One place says it, so a screen reader hears it once: the band, with Retry, or the line.
			const again = areaRetry(r.status);
			problem = again ? '' : r.error;
			if (again) showError(r.error, () => send(body));
			if (r.status === 404) await refreshAll();
			return null;
		}
		problem = '';
		retireHint('settings-areas');
		await refreshAll();
		return r.data;
	}
	async function change(a: Area, values: { name?: string; color?: string; icon?: string }) {
		if (values.name !== undefined && (problem = areaNameProblem(values.name))) return;
		const was = 'name' in values ? { name: a.name } : 'icon' in values ? { icon: a.icon } : { color: a.color };
		if (!(await send({ op: 'change', id: a.id, ...values }))) return;
		const what = values.name ? `Renamed ${a.name} to ${values.name.trim()}.` : 'icon' in values ? (values.icon ? `${a.name} has the icon ${values.icon} now.` : `${a.name} has no icon now.`) : `${a.name} has a new colour.`;
		showToast(what, areaUndo({ op: 'change', id: a.id, ...was }));
	}
	async function remove(a: Area) {
		const r = await send({ op: 'delete', id: a.id });
		if (r) showToast(`Deleted ${a.name}.${a.habits || a.tasks ? ` Its ${holds(a)} ${a.habits + a.tasks === 1 ? 'has' : 'have'} no Area now.` : ''}`, areaUndo({ op: 'restore', deleted: r.deleted }));
	}
	async function add(name?: string) {
		const n = name?.trim();
		if (!n || (problem = areaNameProblem(n))) return;
		const r = await send({ op: 'add', name: n });
		if (r?.existed) showToast(`There is an Area called ${n} already.`);
		else if (r) showToast(`Added the Area ${n}. Give it a colour and icon here.`, areaUndo({ op: 'delete', id: r.id }));
	}
	async function move(ids: string[], said: string) {
		const before = areas.map((a) => a.id);
		order = ids;
		if (await send({ op: 'move', order: ids })) showToast(said, areaUndo({ op: 'move', order: before }));
		order = null;
	}
	/** The row's ⋯, by its Area: Esc in the colours gives it the focus back. */
	const moreOf = (id: string) => document.querySelector<HTMLElement>(`li[data-key="${CSS.escape(id)}"] > .card > .verb button[aria-haspopup="menu"]`);
	/** Colour and icon open under the row, on the colour it has; again, they close. */
	async function pick(a: Area) {
		picking = picking === a.id ? null : a.id;
		await tick();
		document.querySelector<HTMLElement>(`#area-colors-${a.id} [aria-pressed="true"]`)?.focus();
	}
</script>

<!-- Esc in the colours closes them, with nothing changed, and the focus goes back to their button. -->
<svelte:window
	onkeydown={(e) => {
		if (!picking || e.key !== 'Escape' || !document.getElementById(`area-colors-${picking}`)?.contains(e.target as Node)) return;
		e.preventDefault();
		const id = picking;
		picking = null;
		void tick().then(() => moreOf(id)?.focus());
	}}
/>

<EditableList
	items={list}
	key={(a) => a.id}
	label={(a) => a.name}
	rowCard
	ariaLabel="Areas"
	onmove={(_, ids, text) => (void move(ids, text), true)}
	onadd={add}
	addLabel="New Area"
	addPlaceholder={ex('area')}
	addMaxlength={AREA_NAME_MAX}
>
	{#snippet row(a)}
		<span class="name area-name"><span class="swatch" style:--c={a.color}></span>{#if a.icon}<span aria-hidden="true">{a.icon}</span>{/if}<InlineText value={a.name} editing label="Name of {a.name}" maxlength={AREA_NAME_MAX} onsave={(v) => change(a, { name: v })} /></span>
		<p class="meta-line meta">{holds(a)}</p>
	{/snippet}
	{#snippet actions(a)}
		<MenuButton class="quiet glyph" label="More for {a.name}" menuLabel={a.name} items={[{ label: 'Colour and icon', onselect: () => void pick(a) }, { label: 'Delete', onselect: () => void keepFocus(() => remove(a)) }]} />
	{/snippet}
	{#snippet lines(a)}
		{#if picking === a.id}
			<div class="l-stack colors-of" id="area-colors-{a.id}" role="group" aria-label="Colour and icon of {a.name}">
				<div class="l-cluster">
					{#each [...new Set([a.color, ...AREA_COLORS])] as c (c)}
						<button type="button" class="pick-color" aria-pressed={c === a.color} aria-label={COLOR_NAMES[c] ?? c} onclick={() => c !== a.color && change(a, { color: c })}><span class="swatch" data-size="picker" style:--c={c}></span></button>
					{/each}
					<label class="other-color"><span class="vh">Another colour for {a.name}</span><input type="color" value={a.color} onchange={(e) => e.currentTarget.value !== a.color && change(a, { color: e.currentTarget.value })} /></label>
				</div>
				<div class="field">
					<label class="label" for="area-icon-{a.id}">Icon</label>
					<p class="field-hint meta" id="area-icon-h-{a.id}">One symbol or up to two letters, shown before its name.</p>
					<input id="area-icon-{a.id}" class="w-num" aria-describedby="area-icon-h-{a.id}" placeholder={ex('areaIcon', a.id)} value={a.icon} onchange={(e) => {
						const v = iconFit(e.currentTarget.value, AREA_ICON_MAX);
						e.currentTarget.value = v;
						if (v !== a.icon) void change(a, { icon: v });
					}} />
				</div>
			</div>
		{/if}
	{/snippet}
</EditableList>
{#if !areas.length}<p class="meta">Add your first, such as {ex('area')}, with New Area above.</p>{/if}

<style>
	p {
		margin: 0;
	}
	.area-name {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-inline);
	}
	.colors-of {
		--gap: var(--space-inline);
		padding-block: var(--space-inline);
	}
	.pick-color,
	.other-color {
		display: grid;
		place-items: center;
		width: var(--control-md);
		height: var(--control-md);
		padding: 0;
	}
	.pick-color[aria-pressed='true'] {
		border-color: var(--line-chosen);
		box-shadow: var(--chosen-shadow);
	}
	.other-color input {
		width: var(--control-md);
		height: var(--control-md);
		padding: 0;
		border-radius: var(--radius-control);
		cursor: pointer;
	}
</style>
