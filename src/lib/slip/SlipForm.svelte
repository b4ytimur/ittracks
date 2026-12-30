<script lang="ts">
	// A slip of a habit to break, logged or changed: how many, when, and what there was to it. One form wherever it stands:
	// open in the habit's row on a wider screen; in a sheet on a phone, from Today and from the habit's own page. It saves
	// by itself, says so in the band with Undo and has the page read again; with no connection the slip waits in the outbox
	// and counts for the time it says. What is round it only hears that it is done.
	import { untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { addDays } from '#lib/engine/dates.ts';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import NoteBox from '#lib/NoteBox.svelte';
	import { onItsWay, save } from '#lib/outbox.svelte.ts';
	import { showToast, undoWith } from '#lib/toast.svelte.ts';
	import { ex } from '#lib/turn.svelte.ts';
	import { focusOn } from '#lib/ui/focus.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { slipCounts, slipTitle, type DaySlip, type SlipHabit } from './slip.ts';

	let {
		habit,
		slip = null,
		day,
		now,
		hint = false,
		ondone,
		onclose
	}: {
		habit: SlipHabit;
		/** The slip it changes; none: a new one. */
		slip?: DaySlip | null;
		/** The day it is for unless another is picked. */
		day: string;
		/** Today: no slip is later. */
		now: string;
		/** Whether the hint about it shows. */
		hint?: boolean;
		/** Logged, or kept to be sent. */
		ondone: () => void;
		/** Put away without logging, where nothing round it does that (a sheet does). */
		onclose?: () => void;
	} = $props();
	const phone = readPhone();
	const uid = $props.id();
	const ACTION = '/?/slip';

	// It is about one slip from when it opens until it closes, so what it starts with is read once.
	const was = untrack(() => slip);
	let date = $state(untrack(() => day));
	const time = untrack(() => (was ? (was.time ?? '') : day < now ? '' : new Date().toTimeString().slice(0, 5)));
	let feeling = $state(untrack(() => (habit.triggers.some((t) => t.id === was?.feeling) ? was!.feeling! : '')));
	let noted = $state(!!was?.notes);
	/** Its own id, so it counts once however often it is sent. A second change of one slip takes the first one's place while both wait. */
	const op = was?.id ?? crypto.randomUUID();

	let sending = $state(false);
	let why = $state('');
	const act = $derived(was ? 'Save the change' : habit.limited ? 'Log' : 'Log slip');
	const feelings = 'How were you feeling?';

	/** Its button goes as the box comes, so what is typed next goes in the box. */
	function addNote() {
		noted = true;
		void focusOn(`[id="${uid}"] textarea`);
	}

	async function submit(e: SubmitEvent & { currentTarget: HTMLFormElement }) {
		e.preventDefault();
		if (sending) return;
		const fields = [...new FormData(e.currentTarget)].map(([k, v]) => [k, String(v)] as [string, string]);
		// Something past the count, the date and the time is filled in: the hint about them has done its work.
		const told = fields.some(([k, v]) => ['place', 'withWhom', 'feeling', 'notes'].includes(k) && v.trim());
		sending = true;
		why = '';
		const landed = onItsWay(ACTION, fields, habit.name);
		const a = await save(ACTION, fields, habit.name);
		landed();
		sending = false;
		if (a.kind === 'refused') return void (why = a.why);
		retireHint('log-resisted');
		if (told) retireHint('log-slip-details');
		const said = was ? `Changed ${habit.limited ? 'a log' : 'a slip'} of ${habit.name}.` : habit.limited ? `Logged one for ${habit.name}.` : `Slip logged for ${habit.name}.`;
		// The form goes with this: nothing of it is read after.
		ondone();
		if (a.kind === 'later') return void showToast(`${said} It will sync when you're back online.`);
		const id = (a.data?.slipped as { id: string } | undefined)?.id;
		showToast(said, !id ? undefined : a.data?.replaced ? undoWith('/?/reslip', { slip: JSON.stringify(a.data.replaced), drop: id }) : undoWith('/?/unslip', { id }));
		await refreshAll();
	}
</script>

<form id={uid} class="slip {phone.current ? 'su-body' : 'stack'}" tabindex="-1" aria-label="{slipTitle(habit.limited, !!was)}: {habit.name}" onsubmit={submit}>
	<Hint id="log-slip-details" when={hint} />
	<!-- On a phone the sheet says it under its title. -->
	{#if habit.slipMeans && !phone.current}<p class="meta muted">{slipCounts(habit)}</p>{/if}
	<input type="hidden" name="habit" value={habit.habitId} />
	<input type="hidden" name="op" value={op} />
	{#if was}<input type="hidden" name="replaces" value={was.id} />{/if}
	<SheetPart name="When, and how many">
		<div class="row">
			<label>Count <input class="w-num" name="count" type="number" inputmode="numeric" min="1" max="1000" step="1" value={was?.count ?? 1} required /></label>
			<label class="grow">Date <input name="date" type="date" bind:value={date} min={habit.startDate} max={now} required /></label>
			<label>Time <input class="w-time" name="time" type="time" value={time} /></label>
		</div>
		<!-- The two days a slip is most often logged for, one press each. -->
		<div class="chips" role="group" aria-label="Date of the {habit.limited ? 'log' : 'slip'}">
			{#each [[now, 'Today'], [addDays(now, -1), 'Yesterday']] as [d, word] (d)}
				{#if d >= habit.startDate}<button type="button" class="toggle" aria-pressed={date === d} onclick={() => (date = d)}>{word}</button>{/if}
			{/each}
		</div>
	</SheetPart>
	<SheetPart name={feelings} note={habit.triggers.length ? 'Optional' : ''}>
		<div>
			<input type="hidden" name="feeling" value={feeling} />
			{#if habit.triggers.length}
				{#if !phone.current}<span class="muted meta">{feelings} (optional)</span>{/if}
				<div class="chips" role="group" aria-label={feelings}>
					{#each habit.triggers as t (t.id)}
						<button type="button" class="toggle" aria-pressed={feeling === t.id} onclick={() => (feeling = feeling === t.id ? '' : t.id)}>{t.name}</button>
					{/each}
				</div>
			{:else}
				<p class="muted meta">No feelings to pick yet. <a href="/habits/{habit.habitId}#line-feelings">Add feelings to {habit.name}</a> to see which ones come up most.</p>
			{/if}
		</div>
	</SheetPart>
	<SheetPart name="Where, and with whom" note="Optional">
		<div class="row">
			<label class="grow">Where <input name="place" list="{uid}-places" value={was?.place ?? ''} placeholder="Such as {ex('slipPlace', habit.habitId).toLowerCase()}" /></label>
			<label class="grow">With <input name="withWhom" list="{uid}-with" value={was?.withWhom ?? ''} placeholder="Such as {ex('slipWith', habit.habitId)}" /></label>
		</div>
		<datalist id="{uid}-places">
			{#each habit.places as p (p)}<option value={p}></option>{/each}
		</datalist>
		<datalist id="{uid}-with">
			{#each habit.with as w (w)}<option value={w}></option>{/each}
		</datalist>
	</SheetPart>
	{#if noted}
		<SheetPart name="Note" named={false}><NoteBox name="notes" label="Note" rows={2} value={was?.notes ?? ''} placeholder="{ex('slipNote', habit.habitId)} Markdown works." /></SheetPart>
	{:else if phone.current}
		<div class="card ways"><button type="button" onclick={addNote}>Add a note</button></div>
	{/if}
	{#if why}<p class="error meta" role="alert">{why}</p>{/if}
	{#if !phone.current}
		<div class="l-cluster">
			<button disabled={sending}>{act}</button>
			{#if !noted}<button type="button" class="quiet" onclick={addNote}>Add a note</button>{/if}
			{#if onclose}<button type="button" class="quiet" onclick={onclose}>Close</button>{/if}
		</div>
	{/if}
</form>
{#if phone.current}<div class="sheet-foot"><button form={uid} class="sheet-act primary" disabled={sending}>{act}</button></div>{/if}

<style>
	.stack {
		margin-top: var(--space-group);
	}
	/* A whole date shows, its year too, however narrow the row: the time goes to the next line rather than cut it. */
	.stack .grow {
		min-width: 9.5rem;
	}
</style>
