<script lang="ts">
	// A Collection's page, started over for each Collection (see Collection.svelte).
	import Collection from './Collection.svelte';

	let { data, form } = $props();
</script>

{#key data.collection.id || 'new'}<Collection {data} {form} />{/key}
