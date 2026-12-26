<script lang="ts">
	// The account's passcode, made the first time a habit is kept private (the habit's page) or in Settings, under
	// Account. Made, private habits show on this sign-in until they hide, and the recovery phrase shows once.
	import { invalidateAll } from '$app/navigation';
	import { sendPrivate } from './client.svelte.ts';
	import Phrase from './Phrase.svelte';

	// reload: every page's data again, so each knows there is a passcode now (Settings). The habit's page leaves it to its
	// own save, so the habit being changed there is not drawn afresh under the person changing it.
	let { intro, onmade, reload = true }: { intro?: string; onmade?: (phrase: string) => void; reload?: boolean } = $props();
	const uid = $props.id();
	let passcode = $state('');
	let again = $state('');
	let problem = $state('');
	let busy = $state(false);
	let phrase = $state('');

	const enter = (e: KeyboardEvent) => e.key === 'Enter' && (e.preventDefault(), void make());

	async function make() {
		if (busy) return;
		busy = true;
		problem = ''; // the same words again are said again
		const sent = await sendPrivate('make', { passcode, again });
		busy = false;
		if (!sent.ok) {
			problem = sent.problem;
			return;
		}
		problem = '';
		passcode = again = '';
		phrase = String(sent.data.phrase ?? '');
		onmade?.(phrase);
		if (reload) await invalidateAll();
	}
</script>

{#if phrase}
	<Phrase {phrase} />
{:else}
	<!-- A group, not a form: it can stand inside another (the habit's). Its fields name a form that isn't there, so the
	     habit's form neither sends nor checks them; Enter in one makes the passcode. -->
	<div class="l-stack" role="group" aria-label="Make a passcode">
		{#if intro}<p class="field-hint meta">{intro}</p>{/if}
		<div class="field">
			<label class="label" for="{uid}-new">Passcode</label>
			<p class="field-hint meta" id="{uid}-h">At least 4 characters. Not your sign-in password: a passcode of its own.</p>
			<input id="{uid}-new" class="w-text" form="{uid}-none" name="passcode" type="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" onkeydown={enter} bind:value={passcode} aria-describedby="{uid}-h" />
		</div>
		<div class="field">
			<label class="label" for="{uid}-again">The passcode again</label>
			<input id="{uid}-again" class="w-text" form="{uid}-none" name="again" type="password" autocomplete="new-password" autocapitalize="none" autocorrect="off" spellcheck="false" onkeydown={enter} bind:value={again} aria-invalid={problem ? 'true' : undefined} aria-describedby="{uid}-m" />
			<p class="error meta" id="{uid}-m" role="alert">{problem}</p>
		</div>
		<div><button type="button" aria-disabled={busy} onclick={make}>Make the passcode</button></div>
	</div>
{/if}

<style>
	.error:empty {
		display: none;
	}
</style>
