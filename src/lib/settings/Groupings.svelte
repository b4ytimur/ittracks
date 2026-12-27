<script lang="ts">
	// Your groupings, each a line inside the line: its members, and its levels with what each counts, strongest first.
	// A level's grip moves it, since its place is its strength; one that is off the list, kept for the Tasks that have
	// it, can be put back. A grouping's grip moves it too: the first is where a member typed on a Task's page goes unless
	// another is picked, so members that are in it only for being first are put in it by name as another takes its place.
	// A member's ⋯ moves it to another grouping or removes it, a level's removes it, and the slots at the ends add a
	// member, a level and a grouping.
	import { ex, exList } from '#lib/turn.svelte.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import { tick, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import AddSlot from './AddSlot.svelte';
	import { keepRowFocus } from './row-acts';
	import { readNumber } from '#lib/number-text.ts';
	import { groupingsProblem, type Grouping, type GroupingLevel } from '#lib/groupings.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';

	let {
		groupings,
		tags,
		unseen = [],
		problem = $bindable(''),
		onsave
	}: {
		groupings: Grouping[];
		/** Every tag, the grouping it is in (null: the first), and the level each Task has it at. */
		tags: { id: string; name: string; grouping: string | null; levels: number[] }[];
		/** The tags only hidden private habits have: where they are and at which levels, with nothing that says which. */
		unseen?: { grouping: string | null; levels: number[] }[];
		problem?: string;
		onsave: (groupings: Grouping[], said: string) => void;
	} = $props();

	const copy = (gs: Grouping[]) => JSON.parse(JSON.stringify(gs)) as Grouping[];
	let rows = $state<Grouping[]>(untrack(() => copy(groupings)));
	let seen = untrack(() => JSON.stringify(groupings));
	$effect(() => {
		const now = JSON.stringify(groupings);
		if (now === seen) return;
		seen = now;
		untrack(() => {
			rows = copy(groupings);
			problem = '';
		});
	});
	let open = $state<Record<string, boolean>>({});

	const isIn = (g: Grouping) => (t: { grouping: string | null }) => (groupings.some((x) => x.id === t.grouping) ? t.grouping : groupings[0].id) === g.id;
	const membersOf = (g: Grouping) => tags.filter(isIn(g));
	/** What keeps a grouping or a level: its members, and the tags this page isn't shown. */
	const holdersOf = (g: Grouping) => [...membersOf(g), ...unseen.filter(isIn(g))];
	const tasks = (n: number) => `${n} ${n === 1 ? 'Task' : 'Tasks'}`;
	const inUse = (g: Grouping, l: GroupingLevel) => holdersOf(g).reduce((n, t) => n + t.levels.filter((x) => x === l.id).length, 0);
	const used = (g: Grouping) => holdersOf(g).reduce((n, t) => n + t.levels.length, 0);
	const shown = (g: Grouping) => g.levels.filter((l) => !l.off);
	const words = (g: Grouping) => {
		const n = membersOf(g).length;
		return `${n} ${n === 1 ? g.one || 'member' : 'members'}. ${shown(g).filter((l) => l.name).map((l) => `${l.name} ${l.weight}`).join(', ') || 'No levels yet'}.`;
	};

	/** A grouping that is half made, said as what it still needs; '' when none is. */
	const halfMade = (gs: Grouping[]) => {
		const g = gs.find((x) => !x.name.trim() || !x.levels.some((l) => l.name.trim() && !l.off));
		return !g ? '' : g.name.trim() ? `Not saved yet. Give ${g.name.trim()} a level.` : 'Not saved yet. Give the new grouping a name.';
	};
	function save(next: Grouping[], said: string, gone = '') {
		rows = next;
		// Half-made ones stay here until they have their names, and the line says what each still needs.
		const whole = next
			.filter((g) => g.name.trim() && g.levels.some((l) => l.name.trim()))
			.map((g) => ({ ...g, name: g.name.trim(), one: g.one.trim() || g.name.trim().toLowerCase(), levels: g.levels.filter((l) => l.name.trim()) }));
		const lost = groupings.find((g) => g.id !== gone && !whole.some((w) => w.id === g.id));
		const wrong = lost ? `Not saved. ${lost.name} needs a name.` : groupingsProblem(whole);
		problem = wrong || halfMade(next);
		if (wrong || JSON.stringify(whole) === JSON.stringify(groupings)) return;
		retireHint('settings-groupings-start');
		onsave(whole, said);
	}
	const edit = (id: string, f: (g: Grouping) => Grouping) => rows.map((g) => (g.id === id ? f($state.snapshot(g) as Grouping) : ($state.snapshot(g) as Grouping)));
	const editLevel = (id: string, level: number, v: Partial<GroupingLevel>) => edit(id, (g) => ({ ...g, levels: g.levels.map((l) => (l.id === level ? { ...l, ...v } : l)) }));
	/** Not saved yet: half made, so it can't move. */
	const isNewKey = (k: string) => !groupings.some((x) => x.id === k);
	const isNew = (g: Grouping) => isNewKey(g.id);

	function renameLevel(g: Grouping, l: GroupingLevel, name: string) {
		const was = groupings.find((x) => x.id === g.id)?.levels.find((x) => x.id === l.id)?.name;
		if (!name && was) return void (problem = `Not saved. ${was} needs a name; Remove in its ⋯ takes it off the list.`);
		save(editLevel(g.id, l.id, { name }), was ? `Renamed ${was} to ${name}.` : `Added the level ${name}.`);
	}
	function weigh(g: Grouping, l: GroupingLevel, box: HTMLInputElement) {
		const v = readNumber(box.value);
		if (!box.value.trim() || !(v >= 0)) {
			box.value = String(l.weight);
			return void (problem = 'Not saved. A level counts nothing or more.');
		}
		retireHint('settings-groupings-weights');
		save(editLevel(g.id, l.id, { weight: v }), `${l.name} counts ${v} now.`);
	}
	/**
	 * The levels on the list in this order, strongest first. One off the list keeps its own place among them, since its
	 * place is its strength for the Tasks that still have it; only the places of those on the list are filled anew.
	 */
	function moveLevels(g: Grouping, keys: string[], said: string) {
		save(
			edit(g.id, (x) => {
				let i = 0;
				return {
					...x,
					levels: x.levels.map((l) => {
						if (l.off) return l;
						const k = keys[i++];
						return x.levels.find((y) => String(y.id) === k) ?? l;
					})
				};
			}),
			said
		);
	}
	/** Off the list, kept for the Tasks that have them. */
	const offLevels = (g: Grouping) => g.levels.filter((l) => l.off && l.name);
	function putBack(g: Grouping, l: GroupingLevel) {
		save(edit(g.id, (x) => ({ ...x, levels: x.levels.map((y) => (y.id === l.id ? { id: y.id, name: y.name, weight: y.weight } : y)) })), `${l.name} is on the list of ${g.name} again.`);
	}
	function removeLevel(g: Grouping, l: GroupingLevel) {
		const n = inUse(g, l);
		save(edit(g.id, (x) => ({ ...x, levels: n ? x.levels.map((y) => (y.id === l.id ? { ...y, off: true } : y)) : x.levels.filter((y) => y.id !== l.id) })), n ? `${l.name} is off the list. ${n === 1 ? '1 Task that has it keeps it.' : `${n} Tasks that have it keep it.`}` : `Removed the level ${l.name || ''}.`);
	}
	/**
	 * The groupings in this order; half-made ones stay at the end. A new first is said, since it means something. The
	 * members that were in the old first only for being first are put in it by name as it saves (settings-patch.ts).
	 */
	function moveGroupings(keys: string[], said: string) {
		const saved = keys.filter((k) => !isNewKey(k));
		const next = [...saved.flatMap((k) => rows.filter((g) => g.id === k)), ...rows.filter((g) => isNew(g))].map((g) => $state.snapshot(g) as Grouping);
		const newFirst = next[0].id !== groupings[0].id;
		save(next, newFirst ? `${said} A member typed on a Task’s page goes to ${next[0].name} now, unless you pick another.` : said);
	}
	/** A new level, its name box focused. */
	async function addLevel(g: Grouping) {
		const id = Math.max(0, ...g.levels.map((l) => l.id)) + 1;
		rows = edit(g.id, (x) => ({ ...x, levels: [...x.levels, { id, name: '', weight: 0 }] }));
		await tick();
		document.querySelector<HTMLInputElement>(`input[data-level="${g.id}-${id}"]`)?.focus();
	}
	async function addGrouping() {
		const id = crypto.randomUUID();
		rows = [...rows, { id, name: '', one: '', levels: [{ id: 1, name: 'main', weight: 1 }] }];
		open[id] = true;
		await tick();
		document.getElementById(`gn-${id}`)?.focus();
	}
	/** A member's acts, in its ⋯: to another grouping, and away while no Task has it. */
	const memberActs = (g: Grouping, t: (typeof tags)[number]) => [
		...groupings.filter((x) => x.id !== g.id).map((x) => ({ label: `Move to ${x.name}`, onselect: () => void keepRowFocus(() => moveMember(t, x.id)) })),
		...(t.levels.length ? [] : [{ label: 'Remove', onselect: () => void keepRowFocus(() => removeMember(g, t)) }])
	];

	/** What a member action says when it gets no answer. */
	const UNREACHED = 'ittracks can’t be reached, so nothing changed. Try again.';
	async function addMember(g: Grouping, name: string) {
		const r = await runAction<{ id: string }>('/settings?/addTag', { name, grouping: g.id });
		if (!r.ok) return ((problem = r.error ?? `Not added: ${UNREACHED}`), false);
		retireHint('settings-groupings-start');
		problem = '';
		showToast(`Added ${name} to ${g.name}.`, undoWith('/settings?/removeTag', { id: r.data!.id }));
		await refreshAll();
	}
	async function removeMember(g: Grouping, t: (typeof tags)[number]) {
		const r = await runAction('/settings?/removeTag', { id: t.id });
		if (!r.ok) return void (problem = r.error ?? `Not removed: ${UNREACHED}`);
		problem = '';
		showToast(`Removed ${t.name}.`, undoWith('/settings?/addTag', { name: t.name, grouping: g.id }));
		await refreshAll();
	}
	async function renameMember(t: (typeof tags)[number], name: string) {
		const r = await runAction<{ was: string; name: string }>('/settings?/renameTag', { id: t.id, name });
		if (!r.ok) return void (problem = r.error ?? `Not renamed: ${UNREACHED}`);
		problem = '';
		showToast(`Renamed ${r.data!.was} to ${r.data!.name}, also in rules and filters.`, undoWith('/settings?/renameTag', { id: t.id, name: r.data!.was }));
		await refreshAll();
	}
	async function moveMember(t: (typeof tags)[number], to: string) {
		const r = await runAction<{ was: string }>('/settings?/moveTag', { id: t.id, grouping: to });
		if (!r.ok) return void (problem = r.error ?? `Not moved: ${UNREACHED}`);
		problem = '';
		showToast(`${t.name} is in ${groupings.find((g) => g.id === to)?.name} now.`, undoWith('/settings?/moveTag', { id: t.id, grouping: r.data!.was }));
		await refreshAll();
	}
</script>

<div class="se-sub">
	<EditableList
		items={rows}
		key={(g) => g.id}
		label={(g) => g.name || 'the new grouping'}
		layout="bare"
		ariaLabel="Groupings"
		canDrop={(m) => m.position !== 'inside' && !isNewKey(m.key) && !isNewKey(m.target)}
		onmove={groupings.length > 1 ? (_, keys, text) => (moveGroupings(keys, text), true) : undefined}
	>
		{#snippet row(g, gctx)}
			<div class="g-row">
				{#if !isNew(g)}{#if gctx.grip}{@render gctx.grip()}{/if}{/if}
				<div class="g-line">
					<SaidLine
						id="grouping-{g.id}"
						label={g.name || 'New grouping'}
						words={words(g)}
						bind:open={() => !!open[g.id], (v) => (open[g.id] = v)}
						onremove={rows.length > 1 && !used(g) ? () => save(rows.filter((x) => x.id !== g.id).map((x) => $state.snapshot(x) as Grouping), `Deleted ${g.name || 'a grouping'}.`, g.id) : undefined}
						removeLabel="Delete {g.name || 'it'}"
					>
						<div class="se-dates">
							<div class="field"><label class="label" for="gn-{g.id}">Name</label><input id="gn-{g.id}" value={g.name} maxlength="40" placeholder="{exList('grouping')}…" onchange={(e) => save(edit(g.id, (x) => ({ ...x, name: e.currentTarget.value.trim() })), isNew(g) ? `Added ${e.currentTarget.value.trim()}.` : `Renamed ${g.name} to ${e.currentTarget.value.trim()}.`)} /></div>
							<div class="field"><label class="label" for="go-{g.id}">One is called</label><input id="go-{g.id}" value={g.one} maxlength="40" placeholder={ex('groupingOne')} aria-describedby="goh-{g.id}" onchange={(e) => save(edit(g.id, (x) => ({ ...x, one: e.currentTarget.value.trim() })), `One of ${g.name} is called ${e.currentTarget.value.trim()}.`)} /></div>
						</div>
						<p class="field-hint meta" id="goh-{g.id}">The word for one member, as Stats titles use it: “Sets per {g.one || ex('groupingOne')}”.</p>
						{#if isNew(g)}<p class="meta">Name it, and its members can be added here.</p>{/if}
						{#if !isNew(g)}
							<div class="field">
								<span class="label">Members</span>
								{#each membersOf(g) as t (t.id)}
									{@const acts = memberActs(g, t)}
									<div class="act-row">
										<span class="status-text"><InlineText editing value={t.name} label="Name of {g.one || 'the member'}" maxlength={40} onsave={(v) => renameMember(t, v)} /> <span class="muted meta">· {t.levels.length ? tasks(t.levels.length) : 'no Task yet'}</span></span>
										{#if acts.length}<span class="se-more"><MenuButton class="quiet glyph" label="More for {t.name}" menuLabel={t.name} items={acts} /></span>{/if}
									</div>
								{/each}
								<AddSlot label="Add {g.one ? `${/^[aeiou]/i.test(g.one) ? 'an' : 'a'} ${g.one}` : 'a member'}" placeholder="Such as {ex('member', g.id)}" maxlength={40} onadd={(name) => addMember(g, name)} />
								<p class="field-hint meta">A Task gets members, each at a level, on its own page in the <a href="/library">Library</a>.</p>
							</div>
						{/if}
						<div class="l-stack" style="--gap: var(--space-inline)">
							<span class="label">Levels, strongest first</span>
							<p class="field-hint meta">How much a Task works on a member. Its number is what a log counts toward that member on Stats: 1 in full, 0.5 half, 0 not at all.</p>
							<EditableList items={shown(g)} key={(l) => String(l.id)} label={(l) => l.name || 'the new level'} layout="bare" ariaLabel="Levels of {g.name || 'the new grouping'}" onmove={(_, keys, text) => (moveLevels(g, keys, text), true)}>
								{#snippet row(l, ctx)}
									<div class="se-unit level">
										{#if ctx.grip}{@render ctx.grip()}{/if}
										<input class="level-name" data-level="{g.id}-{l.id}" value={l.name} maxlength="30" placeholder={ex('levelName', `${g.id}-${l.id}`)} aria-label="Name of {l.name ? `the level ${l.name}` : 'the new level'}" onchange={(e) => renameLevel(g, l, e.currentTarget.value.trim())} />
										<span class="meta muted se-eq">counts</span><input class="num se-to" inputmode="decimal" value={l.weight} aria-label="{l.name || 'The new level'} counts" onchange={(e) => weigh(g, l, e.currentTarget)} />
										{#if shown(g).length > 1 || !l.name}<span class="se-more"><MenuButton class="quiet glyph" label="More for {l.name || 'the new level'}" menuLabel={l.name || 'The new level'} items={[{ label: 'Remove', onselect: () => void keepRowFocus(() => removeLevel(g, l)) }]} /></span>{/if}
									</div>
								{/snippet}
							</EditableList>
							<AddSlot label="Add a level" onclick={() => addLevel(g)} />
							{#if offLevels(g).length}
								<p class="meta muted">Off, kept for the Tasks that have {offLevels(g).length === 1 ? 'it' : 'them'}: {#each offLevels(g) as l, i (l.id)}{i ? ', ' : ''}{l.name} <button type="button" class="link" aria-label="Put {l.name} back on the list" onclick={() => putBack(g, l)}>Put back</button>{/each}</p>
							{/if}
						</div>
						{#if rows.length > 1 && used(g)}<p class="meta muted">Tasks have its members, so it can't be deleted. Move them to another grouping first.</p>{/if}
					</SaidLine>
				</div>
			</div>
		{/snippet}
	</EditableList>
</div>
{#if groupings.length > 1}<p class="field-hint meta">Drag or tap a grouping’s ⠿ to reorder; a member typed on a Task’s page goes to the first, {groupings[0].name}.</p>{/if}
<AddSlot label="Add a grouping" onclick={addGrouping} />

<style>
	/* A member's name and its count share a line: the rule is as wide as the name. */
	.status-text {
		display: flex;
		flex-wrap: wrap;
		align-items: baseline;
		gap: 0 var(--space-tight);
	}
	.status-text > :global(button.inline-text)::after {
		width: 0;
	}
	p {
		margin: 0;
	}
	/* A grouping's grip beside its line, on the line's first row. */
	.g-row {
		display: flex;
		align-items: flex-start;
		gap: var(--space-tight);
	}
	.g-line {
		flex: 1;
		min-inline-size: 0;
	}
	.level > .level-name {
		flex: 1 1 8rem;
		min-inline-size: 0;
	}
</style>
