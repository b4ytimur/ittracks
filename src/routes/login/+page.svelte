<script lang="ts">
	let { form } = $props();
	/** Who the new password is for, in the line that says how to set one; a name with spaces in quotes, as a terminal needs. */
	const who = $derived(!form?.username ? '<your username>' : /^[\w.@-]+$/.test(form.username) ? form.username : `"${form.username.replace(/(["\\$`])/g, '\\$1')}"`);
</script>

<svelte:head><title>Log in · ittracks</title></svelte:head>

<main class="ob-auth">
	<h1 class="page-title">ittracks</h1>
	<form method="POST" class="card">
		<div class="field">
			<label class="label" for="user">Username</label>
			<input id="user" name="username" defaultValue={form?.username ?? ''} autocomplete="username" required aria-invalid={form?.field === 'username' || undefined} aria-describedby={form?.field === 'username' ? 'user-e' : undefined} />
			{#if form?.field === 'username'}<p class="error meta" id="user-e" role="alert">{form.error}</p>{/if}
		</div>
		<div class="field">
			<label class="label" for="pw">Password</label>
			<input
				id="pw"
				name="password"
				type="password"
				autocomplete="current-password"
				required
				aria-invalid={form?.field === 'password' || undefined}
				aria-describedby={form?.field === 'password' ? (form.forgot ? 'pw-e pw-f' : 'pw-e') : undefined}
			/>
			{#if form?.field === 'password'}<p class="error meta" id="pw-e" role="alert">{form.error}</p>{/if}
			{#if form?.forgot}
				<p class="meta muted" id="pw-f">
					Forgot it? Whoever runs this server can set a new one there, in the app’s folder: <code>docker compose exec ittracks node scripts/set-password.mjs --reset {who}</code>, or without Docker,
					<code>node scripts/set-password.mjs --reset {who}</code>.
				</p>
			{/if}
		</div>
		<div><button class="primary">Log in</button></div>
	</form>
</main>

<style>
	.ob-auth {
		padding-inline: var(--space-group);
	}
	p {
		margin: 0;
	}
	code {
		overflow-wrap: anywhere;
	}
</style>
