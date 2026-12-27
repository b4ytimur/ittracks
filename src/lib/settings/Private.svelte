<script lang="ts">
	// Settings › Account › Private habits: make the passcode, change it, or set a new one with the recovery phrase (or,
	// on a server, the sign-in password) when it is forgotten. Setting it anew makes a new phrase too.
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import { invalidateAll } from '$app/navigation';
	import { sendPrivate } from '#lib/private/client.svelte.ts';
	import MakePasscode from '#lib/private/MakePasscode.svelte';
	import Phrase from '#lib/private/Phrase.svelte';
	import { showToast } from '#lib/toast.svelte.ts';

	let { passcode, canPassword }: { passcode: boolean; canPassword: boolean } = $props();
	const uid = $props.id();
	let problem = $state({ change: '', reset: '' });
	let busy = $state(false);
	let phrase = $state('');
	let reset = $state(false);
	let by = $state<'phrase' | 'password'>('phrase');

	async function send(e: SubmitEvent, action: 'change' | 'reset') {
		e.preventDefault();
		if (busy) return;
		const form = e.target as HTMLFormElement;
		busy = true;
		problem[action] = ''; // the same words again are said again
		const sent = await sendPrivate(action, Object.fromEntries([...new FormData(form)].map(([k, v]) => [k, String(v)])));
		busy = false;
		if (!sent.ok) {
			problem[action] = sent.problem;
			return;
		}
		problem[action] = '';
		form.reset();
		if (action === 'change') showToast('Passcode changed.');
		else {
			phrase = String(sent.data.phrase ?? '');
			reset = true;
			await invalidateAll();
		}
	}
</script>

{#if phrase}
	<SheetPart name="Your recovery phrase" blocks>
	<!-- Made or set anew here: the phrase stays in view while the line is open, whatever the page reloads. -->
	{#if reset}<p class="meta">Passcode set anew. Private habits are shown here; on every other sign-in they are hidden.</p>{/if}
	<Phrase {phrase} />
	</SheetPart>
{:else if !passcode}
	<SheetPart name="Make a passcode" blocks><MakePasscode intro="Private habits show on every page until there is one. With one, they hide until it is given." onmade={(p) => (phrase = p)} /></SheetPart>
{:else}
	<SheetPart name="Change the passcode">
	<form class="l-stack" method="POST" action="/private?/change" onsubmit={(e) => send(e, 'change')} aria-label="Change the passcode">
		<div class="field"><label class="label" for="{uid}-now">Passcode now</label><input id="{uid}-now" class="w-text" name="current" type="password" autocomplete="off" autocapitalize="none" spellcheck="false" required /></div>
		<div class="field"><label class="label" for="{uid}-next">New passcode</label><p class="field-hint meta" id="{uid}-nh">At least 4 characters.</p><input id="{uid}-next" class="w-text" name="next" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" required minlength="4" aria-describedby="{uid}-nh" /></div>
		<div class="field">
			<label class="label" for="{uid}-again">New passcode again</label><input id="{uid}-again" class="w-text" name="again" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" required aria-invalid={problem.change ? 'true' : undefined} aria-describedby="{uid}-cm" />
			<p class="error meta" id="{uid}-cm" role="alert">{problem.change}</p>
		</div>
		<div><button aria-disabled={busy}>Change passcode</button></div>
	</form>
	</SheetPart>
	<SheetPart name="Another way in" named={false}>
	<details class="disclosure private-forgot">
		<summary class="meta"><span class="chev" aria-hidden="true">›</span>Forgot it?</summary>
		<form class="l-stack" method="POST" action="/private?/reset" onsubmit={(e) => send(e, 'reset')} aria-label="Set a new passcode">
			{#if canPassword}
				<fieldset class="field-group">
					<legend class="label">Set a new one with</legend>
					<div class="chips">
						<label class="toggle"><input type="radio" class="vh" name="by" value="phrase" bind:group={by} /><span data-reserve="The recovery phrase">The recovery phrase</span></label>
						<label class="toggle"><input type="radio" class="vh" name="by" value="password" bind:group={by} /><span data-reserve="Your sign-in password">Your sign-in password</span></label>
					</div>
				</fieldset>
			{/if}
			{#if by === 'password' && canPassword}
				<div class="field"><label class="label" for="{uid}-pw">Sign-in password</label><input id="{uid}-pw" class="w-text" name="password" type="password" autocomplete="current-password" required /></div>
			{:else}
				<div class="field"><label class="label" for="{uid}-ph">Recovery phrase</label><p class="field-hint meta" id="{uid}-phh">The eight words you were shown when you made the passcode.</p><input id="{uid}-ph" class="w-text" name="phrase" autocomplete="off" autocapitalize="none" spellcheck="false" required aria-describedby="{uid}-phh" /></div>
			{/if}
			<div class="field"><label class="label" for="{uid}-rn">New passcode</label><input id="{uid}-rn" class="w-text" name="next" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" required minlength="4" /></div>
			<div class="field">
				<label class="label" for="{uid}-ra">New passcode again</label><input id="{uid}-ra" class="w-text" name="again" type="password" autocomplete="new-password" autocapitalize="none" spellcheck="false" required aria-invalid={problem.reset ? 'true' : undefined} aria-describedby="{uid}-rm" />
				<p class="error meta" id="{uid}-rm" role="alert">{problem.reset}</p>
			</div>
			<p class="field-hint meta">Private habits hide on every other sign-in, and you get a new recovery phrase.</p>
			<div><button aria-disabled={busy}>Set the new passcode</button></div>
		</form>
	</details>
	</SheetPart>
{/if}

<style>
	.error:empty {
		display: none;
	}
	.private-forgot {
		margin-block-start: var(--space-group);
	}
</style>
