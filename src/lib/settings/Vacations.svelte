<script lang="ts">
	// Vacations: each a line inside the line, its dates and note changed where they stand. One under way can end today,
	// which keeps the days already away paused; Remove counts all its days again. Each change has Undo. A new one is planned
	// from the slot at the end, which opens its dates in its place.
	import { refreshAll } from '$app/navigation';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import { addDays } from '#lib/engine/dates.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { runAction, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import { tick } from 'svelte';
	import AddSlot from './AddSlot.svelte';

	type Vacation = { id: string; start: string; end: string; note: string | null };
	let { vacations, today, problem = $bindable('') }: { vacations: Vacation[]; today: string; problem?: string } = $props();

	const day = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });
	const said = (v: { start: string; end: string; note: string | null }) => `${day(v.start)} to ${day(v.end)}${v.note ? `, ${v.note}` : ''}`;
	const when = (v: Vacation) => (v.end < today ? 'Over.' : v.start <= today ? 'Under way.' : 'Planned.');
	const NOT_REACHED = 'Not saved: ittracks can’t be reached, so the vacations are as they were. Try again.';
	let open = $state<Record<string, boolean>>({});
	let start = $state('');
	let end = $state('');
	let note = $state('');
	let busy = $state(false);
	/** The new one's dates are open in the slot's place. */
	let planning = $state(false);

	async function plan(on: boolean) {
		planning = on;
		if (!on) problem = '';
		await tick();
		document.getElementById(on ? 'vac-from' : 'vac-add')?.focus();
	}

	async function add() {
		if (busy) return;
		problem = !start || !end || end < start ? 'Pick a start and an end date, the end not before the start.' : '';
		if (problem) return;
		busy = true;
		const v = { start, end, note: note.trim() };
		const r = await runAction<{ id: string }>('/settings?/vacation', v);
		busy = false;
		if (!r.ok) return void (problem = r.error ?? NOT_REACHED);
		start = end = note = '';
		void plan(false);
		retireHint('settings-vacation-past');
		showToast(`Planned a vacation, ${said({ ...v, note: v.note || null })}.`, undoWith('/settings?/unvacation', { id: r.data!.id }));
		await refreshAll();
	}
	/** New dates or a new note, where it stands. */
	async function change(v: Vacation, next: { start?: string; end?: string; note?: string }, what?: string) {
		const n = { start: next.start ?? v.start, end: next.end ?? v.end, note: next.note ?? v.note ?? '' };
		if (!n.start || !n.end || n.end < n.start) return void (problem = 'Not saved. A vacation ends on or after the day it starts.');
		if (n.start === v.start && n.end === v.end && n.note === (v.note ?? '')) return;
		const r = await runAction<{ was: { start: string; end: string; note: string } }>('/settings?/changeVacation', { id: v.id, ...n });
		if (!r.ok) return void (problem = r.error ?? NOT_REACHED);
		problem = '';
		showToast(what ?? `Changed the vacation to ${said({ ...n, note: n.note || null })}.`, undoWith('/settings?/changeVacation', { id: v.id, ...r.data!.was }));
		await refreshAll();
	}
	/** Back today: the days away stay paused, today and after count. One that starts today is taken away. */
	function endToday(v: Vacation) {
		if (v.start >= today) return remove(v);
		void change(v, { end: addDays(today, -1) }, `Back from the vacation: today counts again, and the ${v.start === addDays(today, -1) ? 'day away stays' : 'days away stay'} paused.`);
	}
	async function remove(v: Vacation) {
		const r = await runAction('/settings?/unvacation', { id: v.id });
		if (!r.ok) return void (problem = r.error ?? NOT_REACHED);
		problem = '';
		showToast(`Removed the vacation, ${said(v)}.${v.start < today ? ' Its past days count again.' : ''}`, undoWith('/settings?/vacation', { id: v.id, start: v.start, end: v.end, note: v.note ?? '' }));
		await refreshAll();
	}
</script>

{#if vacations.length}
	<div class="se-sub">
		{#each vacations as v (v.id)}
			<SaidLine id="vac-{v.id}" label={v.note || 'Vacation'} words="{day(v.start)} to {day(v.end)}. {when(v)}" bind:open={() => !!open[v.id], (o) => (open[v.id] = o)}>
				<div class="se-dates">
					<div class="field"><label class="label" for="vf-{v.id}">From</label><input id="vf-{v.id}" type="date" value={v.start} max={v.end} onchange={(e) => e.currentTarget.value && change(v, { start: e.currentTarget.value })} /></div>
					<div class="field"><label class="label" for="vt-{v.id}">To</label><input id="vt-{v.id}" type="date" value={v.end} min={v.start} onchange={(e) => e.currentTarget.value && change(v, { end: e.currentTarget.value })} /></div>
				</div>
				<div class="field"><label class="label" for="vn-{v.id}">Note</label><input id="vn-{v.id}" value={v.note ?? ''} maxlength="120" placeholder="Optional, such as {ex('vacation', v.id)}" onchange={(e) => change(v, { note: e.currentTarget.value.trim() })} /></div>
				<div class="l-cluster">
					{#if v.start <= today && v.end >= today}<button type="button" aria-describedby="vh-{v.id}" onclick={() => endToday(v)}>End today</button>{/if}
					<button type="button" class="quiet se-del" aria-label="Remove {said(v)}" onclick={() => remove(v)}>Remove</button>
				</div>
				{#if v.start <= today && v.end >= today}<p class="field-hint meta" id="vh-{v.id}">End today keeps the days so far paused. Remove counts every day of it again.</p>
				{:else if v.end < today}<p class="field-hint meta">Remove counts its days again, as if you had not been away.</p>{/if}
			</SaidLine>
		{/each}
	</div>
{/if}
{#if planning}
	<!-- svelte-ignore a11y_no_noninteractive_element_interactions (Esc from any of its controls closes it back to the slot) -->
	<form class="se-form l-stack" aria-label="A new vacation" onsubmit={(e) => (e.preventDefault(), add())} onkeydown={(e) => e.key === 'Escape' && (e.preventDefault(), plan(false))}>
		<div class="se-dates">
			<div class="field"><label class="label" for="vac-from">From</label><input id="vac-from" type="date" bind:value={start} onchange={() => !end && (end = start)} /></div>
			<div class="field"><label class="label" for="vac-to">To</label><input id="vac-to" type="date" bind:value={end} min={start || undefined} /></div>
		</div>
		<div class="field"><label class="label" for="vac-note">Note</label><input id="vac-note" bind:value={note} maxlength="120" placeholder="Optional, such as {ex('vacation')}" /></div>
		<div class="l-cluster"><button aria-disabled={busy}>Plan it</button><button type="button" class="quiet" onclick={() => plan(false)}>Cancel</button></div>
	</form>
{:else}
	<AddSlot id="vac-add" label="Plan a vacation" onclick={() => plan(true)} />
{/if}

<style>
	p {
		margin: 0;
	}
</style>
