<script lang="ts">
	// The selection bar: how many are ticked, select all shown, and one button per bulk action
	// for this kind of row (catalog.ts). An action asks for its input, previews exactly what it
	// will do (and what it leaves as it is, and why), then applies it in one go with Undo.
	// It talks to the same `bulk` action as the API and the MCP server. While Select is on, the bar stands in the band
	// in place of the change's line, so its head offers "Undo the last change" while the server can take it back.
	// Undoing it in either place takes the other away.
	import { tick, untrack } from 'svelte';
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { band, dismissAbout, showToast } from '#lib/toast.svelte.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import { barSays, buttonsFor, openingButton, takesAnswer, TARGETS, type BulkButton, type TargetKind } from './catalog';
	import { initialValues, type FieldSources } from './fields';
	import { forgetLast, keepLast, last } from './last.svelte';
	import BulkForm from './BulkForm.svelte';

	interface Line {
		id: string;
		label: string;
		detail?: string;
	}
	interface Answer {
		preview: boolean;
		batch: string | null;
		summary: string;
		count: number;
		changes: Line[];
		skipped: { reason: string; items: Line[] }[];
		notes: string[];
	}

	let {
		kind,
		selected,
		visible,
		today,
		sources = {},
		outcome = $bindable(new Map()),
		onchanged = () => refreshAll()
	}: {
		kind: TargetKind;
		/** Ticked ids, owned by the page (a SvelteSet shared with its lists). */
		selected: Set<string>;
		/** Ids of the rows shown now, for "Select all". */
		visible: string[];
		today: string;
		/** Option lists the action forms read (areas, fields, units). */
		sources?: FieldSources | ((ids: string[]) => FieldSources);
		/** What the open action will do to each row, for the page to show on it. */
		outcome?: Map<string, { tag?: string; reason?: string }>;
		/** After a change or its Undo. */
		onchanged?: () => unknown;
	} = $props();

	const t = $derived(TARGETS[kind]);
	const buttons = $derived(buttonsFor(kind));
	const ids = $derived([...selected]);
	const allShown = $derived(visible.length > 0 && visible.every((id) => selected.has(id)));
	const lists = $derived(typeof sources === 'function' ? sources(ids) : sources);

	let open = $state<BulkButton | null>(null);
	let values = $state<Record<string, unknown>>({});
	let preview = $state<Answer | null>(null);
	/** An apply is away: the bar stays Applying… with Apply out of reach until its answer, never a preview's, ends it. */
	let busy = $state(false);
	let error = $state('');

	function pick(b: BulkButton) {
		// The only action stays open: pressing it again chooses it, it doesn't put it away ("Nothing would change").
		if (open?.id === b.id) return only?.id === b.id ? undefined : close();
		open = b;
		values = initialValues(b.fields, today, lists);
		preview = null;
		error = '';
	}
	function close() {
		open = null;
		preview = null;
		error = '';
	}
	/** With one action there is nothing to choose: the bar opens on it, and again after it applies. */
	const only = $derived(openingButton(kind));
	untrack(() => only && pick(only));
	function selectAll() {
		if (allShown) for (const id of visible) selected.delete(id);
		else for (const id of visible) selected.add(id);
	}

	async function call(name: string, input: unknown): Promise<{ ok: true; result: unknown } | { ok: false; error: string; code?: string }> {
		try {
			const r = await fetch(`/api/v1/actions/${name}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(input) });
			const body = await r.json();
			return body.ok ? { ok: true, result: body.result } : { ok: false, error: body.error?.message ?? 'Something went wrong.', code: body.error?.code };
		} catch {
			return { ok: false, error: 'Nothing was changed: the app couldn’t be reached. Try again.' };
		}
	}

	const input = (apply: boolean) => {
		const raw = open!.toInput(values);
		// Optional text left empty is left out.
		const action = Object.fromEntries(Object.entries(raw).filter(([, v]) => v !== ''));
		return { action: { name: open!.action, ...action }, ids, apply };
	};

	let asked = 0;
	/** Apply was pressed while the check `asked` was still away: it applies when that check comes back. */
	let applyNext = 0;
	async function run(apply: boolean) {
		if (!open || !ids.length) return;
		const act = open.id;
		const mine = ++asked;
		if (apply) busy = true;
		error = '';
		const r = await call('bulk', input(apply));
		if (apply) busy = false;
		// The selection or the input changed while it was away: an old preview is dropped, an apply's result never is.
		if (!takesAnswer(apply, mine, asked)) return;
		if (!r.ok) {
			error = r.error;
			return;
		}
		const a = r.result as Answer;
		if (!apply) {
			preview = a;
			// Apply was pressed while this check was away, with nothing changed since.
			if (applyNext === mine && a.count) run(true);
			applyNext = 0;
			return;
		}
		close();
		if (only) pick(only);
		await onchanged();
		// Applying made the bar inert, which drops focus: it goes back to the action's own button.
		if (document.activeElement === document.body) document.querySelector<HTMLElement>(`.selbar [data-act="${act}"]`)?.focus();
		retireHint('bulk-first');
		if (!a.batch) return void showToast(a.summary);
		const batch = a.batch;
		keepLast(batch, a.summary);
		showToast(`${a.summary}.`, () => undo(batch), about(batch));
	}

	/** What the band's line for a bulk change is about, so an Undo from the bar can take it away. */
	const about = (batch: string) => `bulk:${batch}`;
	/** Take a bulk change back, from its line in the band or from the bar's head; says what was kept. A failure the server
	 *  can still take back later (offline, a server error) keeps both ways; one it never can (undone already, gone) drops the bar's. */
	async function undo(batch: string) {
		// What it took back, said with it: "Undone: Skipped 3 days."
		const what = last.batch === batch && last.summary ? `Undone: ${last.summary}.` : 'Undone.';
		const u = await call('bulk_undo', { batch });
		if (!u.ok) {
			if (u.code === 'conflict' || u.code === 'not_found') forgetLast(batch);
			return u.error;
		}
		forgetLast(batch);
		dismissAbout(about(batch));
		const res = u.result as { kept: number };
		await onchanged();
		showToast(res.kept ? `${what} ${res.kept} changed again since, so ${res.kept === 1 ? 'it was' : 'they were'} kept.` : what);
	}
	async function undoLast() {
		if (!last.batch) return;
		const why = await undo(last.batch);
		if (typeof why === 'string') error = why;
		// The link goes with the change it took back, which drops focus: it goes to the head's other links beside it, else
		// to the first action, else to the bar itself, never to the page.
		await tick();
		if (document.activeElement && document.activeElement !== document.body) return;
		const bar = document.querySelector<HTMLElement>('.selbar');
		(bar?.querySelector<HTMLElement>('.selbar-head button, [data-act]') ?? bar)?.focus();
	}

	// A new selection or input makes an old preview wrong: ask again, a moment after the last change.
	let form = $state<HTMLFormElement>();
	$effect(() => {
		void ids.length;
		void JSON.stringify(values);
		const on = open && ids.length;
		preview = null;
		asked++;
		const t = setTimeout(() => on && (!form || form.checkValidity()) && run(false), 300);
		return () => clearTimeout(t);
	});
	$effect(() => {
		outcome = new Map<string, { tag?: string; reason?: string }>([
			...(preview?.skipped ?? []).flatMap((s) => s.items.map((i) => [i.id, { reason: s.reason }] as const)),
			...(preview?.changes ?? []).map((c) => [c.id, { tag: c.detail || 'Changes' }] as const)
		]);
	});
	/** Items left as they are: an item that changes on some days and stays on others changes. */
	const left = $derived.by(() => {
		const changes = new Set((preview?.changes ?? []).map((c) => c.id));
		return new Set((preview?.skipped ?? []).flatMap((s) => s.items.map((i) => i.id)).filter((id) => !changes.has(id))).size;
	});
	const say = $derived(barSays({ error, applying: busy, filled: !form || form.checkValidity(), preview, left }));
	const ready = $derived(!!preview?.count && !busy);
	/** Bring the next row that changes into view. */
	let at = -1;
	function jump() {
		const els = (preview?.changes ?? []).map((c) => document.querySelector<HTMLElement>(`li[data-key="${CSS.escape(c.id)}"]`)).filter((x) => x !== null);
		if (!els.length) return;
		at = (at + 1) % els.length;
		els[at].scrollIntoView({ block: 'center' });
	}
	$effect(() => {
		band.select = bar;
		// Closing the bar takes its preview off the page's rows too.
		return () => {
			band.select = null;
			outcome = new Map();
		};
	});
</script>

{#snippet bar()}
	<section class="selbar focus-inset" aria-label="Change the selected {t.many}" tabindex="-1">
		<p class="selbar-head">
			<span class="selbar-count num" aria-live="polite">{ids.length ? `${ids.length} selected` : 'None selected'}</span>
			{#if visible.length && !allShown}<button class="link meta" type="button" onclick={selectAll}>Select all {visible.length}</button>{/if}
			{#if ids.length}<button class="link meta" type="button" onclick={() => selected.clear()}>Clear</button>{/if}
			{#if last.batch && !busy}<button class="link meta" type="button" aria-label="Undo the last change: {last.summary}" onclick={undoLast}>Undo the last change</button>{/if}
		</p>
		{#if !ids.length}<Hint id="bulk-first" />{/if}
		{#if error && !(open && ids.length)}<p class="selbar-say error" role="alert">{error}</p>{/if}
		{#if ids.length}
			<div class="chips selbar-acts" role="group" aria-label="Change" inert={busy}>
				{#each buttons as b (b.id)}
					<button type="button" class="toggle" data-act={b.id} aria-pressed={open?.id === b.id} onclick={() => pick(b)}>{b.label}</button>
				{/each}
			</div>
		{/if}
		{#if open && ids.length}
			<form
				bind:this={form}
				class="stack panel"
				onsubmit={(e) => {
					e.preventDefault();
					if (ready) run(true);
					// Still checking: Apply goes ahead once the check is back, if it finds something to change.
					else if (!preview && !busy && !error) applyNext = asked;
				}}
			>
				<!-- Applying: all but the status line is inert, so its Applying… is still announced. -->
				<div class="part" inert={busy}><BulkForm fields={open.fields} bind:values sources={lists} /></div>
				<div class="selbar-commit">
					<p class="selbar-say" role="status">{say}</p>
					{#if (preview?.count ?? 0) > 1}<button class="link meta" type="button" onclick={jump} inert={busy}>Jump to next</button>{/if}
					<span class="selbar-go" inert={busy}>
						<button class="small primary" aria-disabled={!ready}>{busy ? 'Applying…' : preview?.count ? `Apply ${preview.count} ${preview.count === 1 ? 'change' : 'changes'}` : 'Apply'}</button>
						<button class="small" type="button" onclick={close}>Cancel</button>
					</span>
				</div>
			</form>
		{/if}
	</section>
{/snippet}

<style>
	.selbar-head,
	.selbar-say {
		margin: 0;
	}
	.panel {
		margin-top: var(--space-inline);
	}
	.part {
		display: contents;
	}
</style>
