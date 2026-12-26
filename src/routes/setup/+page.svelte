<script lang="ts">
	let { form } = $props();
</script>

<svelte:head><title>Set up ittracks · ittracks</title></svelte:head>

<main class="ob-auth">
	<h1 class="page-title">Welcome to ittracks</h1>
	<p class="meta muted">Create the account for this server. You only do this once.</p>
	<form method="POST" class="card">
		<div class="field">
			<label class="label" for="user">Username</label>
			<input id="user" name="username" defaultValue={form?.username ?? ''} autocomplete="username" required aria-invalid={form?.field === 'username' || undefined} aria-describedby={form?.field === 'username' ? 'user-e' : undefined} />
			{#if form?.field === 'username'}<p class="error meta" id="user-e" role="alert">{form.error}</p>{/if}
		</div>
		<div class="field">
			<label class="label" for="pw">Password</label>
			<p class="field-hint meta" id="pw-h">At least 8 characters.</p>
			<input id="pw" name="password" type="password" autocomplete="new-password" minlength="8" required aria-invalid={form?.field === 'password' || undefined} aria-describedby={form?.field === 'password' ? 'pw-h pw-e' : 'pw-h'} />
			{#if form?.field === 'password'}<p class="error meta" id="pw-e" role="alert">{form.error}</p>{/if}
		</div>
		<div><button class="primary">Create account</button></div>
	</form>
</main>

<style>
	.ob-auth {
		padding-inline: var(--space-group);
	}
	p {
		margin: 0;
	}
</style>
