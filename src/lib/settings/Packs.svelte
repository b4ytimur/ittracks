<script lang="ts">
	// Starter packs: copied in and yours; taking one out removes only what nothing uses. Each says what it brings, part
	// by part, and which of it you have already, before it is ticked.
	import { refreshAll } from '$app/navigation';
	import { retireHint } from '#lib/hints-client.svelte.ts';
	import { PACKS } from '#lib/packs.ts';
	import { showToast } from '#lib/toast.svelte.ts';
	import { packContents, type Have } from './starts';

	let { packs, have, problem = $bindable('') }: { packs: string[]; have: Have; problem?: string } = $props();
	let busy = $state('');

	const send = async (body: object) => {
		const r = await fetch('/api/packs', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
		return r && { ok: r.ok, data: (await r.json().catch(() => ({}))) as { undo?: unknown; kept?: string[]; error?: string } };
	};
	const list = (xs: string[]) => (xs.length > 3 ? `${xs.slice(0, 3).join(', ')} and ${xs.length - 3} more` : xs.join(', '));
	const HAVE = { new: '', yours: 'yours is kept', adds: 'adds to yours' } as const;
	async function toggle(id: string, name: string) {
		if (busy) return;
		busy = id;
		const on = packs.includes(id);
		const r = await send({ op: on ? 'drop' : 'take', id });
		busy = '';
		if (!r?.ok) return void (problem = r?.data.error ?? `Not changed: ittracks can’t be reached, so ${name} is ${on ? 'still in' : 'not in'}. Try again.`);
		problem = '';
		if (!on) retireHint('settings-packs-first');
		const { undo, kept = [] } = r.data;
		showToast(on ? `Took ${name} out.${kept.length ? ` ${list(kept)} ${kept.length === 1 ? 'stays' : 'stay'}: something uses ${kept.length === 1 ? 'it' : 'them'}.` : ''}` : `${name} is yours now: change anything in it.`, async () => {
			const b = await send({ op: 'undo', undo });
			if (b) await refreshAll();
			return b?.ok ? undefined : (b?.data.error ?? false);
		});
		await refreshAll();
	}
</script>

<div class="l-stack" style="--gap: var(--space-inline)">
	{#each PACKS as p (p.id)}
		<div class="option-row">
			<label class="check"><input type="checkbox" class="pick" checked={packs.includes(p.id)} aria-describedby="pack-{p.id}" onclick={(e) => (e.preventDefault(), toggle(p.id, p.name))} /> {p.name}</label>
			<p class="field-hint meta" id="pack-{p.id}">{p.brings}</p>
		</div>
		<details class="disclosure option-more">
			<summary class="meta"><span class="chev" aria-hidden="true">›</span>What {p.name} brings</summary>
			<dl class="meta brings">
				{#each packContents(p, have) as part (part.label)}
					<dt>{part.label}</dt>
					<dd>{#each part.items as x, i (x.name)}{i ? '; ' : ''}<strong>{x.name}</strong>{#if x.detail}: {x.detail}{/if}{#if !packs.includes(p.id) && HAVE[x.have]}<span class="muted"> ({HAVE[x.have]})</span>{/if}{/each}</dd>
				{/each}
			</dl>
		</details>
	{/each}
</div>

<style>
	p {
		margin: 0;
	}
	.brings {
		margin: 0;
		padding-block: var(--space-tight);
	}
	.brings dt {
		font-weight: 600;
	}
	.brings dd {
		margin: 0 0 var(--space-tight);
	}
</style>
