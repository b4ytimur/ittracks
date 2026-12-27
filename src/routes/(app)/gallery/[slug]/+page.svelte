<script lang="ts">
	import TemplateAdd from '#lib/say/TemplateAdd.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	let { data } = $props();
</script>

<svelte:head><title>{data.template.name} · Gallery · ittracks</title></svelte:head>

<TitleLine title={data.template.name} back={{ href: '/gallery', label: 'Gallery' }} hint={data.template.description.split('\n')[0]} />

{#if data.saved}<p class="notice" role="status"><span class="notice-text">Kept in your templates. Add it from here whenever you like, or download it to send to someone.</span></p>{/if}

<TemplateAdd {data} />
