<!-- A page that isn't there, or couldn't be shown: said inside the app's frame, so its tabs and the way back stay. -->
<script lang="ts">
	import { page } from '$app/state';
	import TitleLine from '#lib/ui/TitleLine.svelte';

	const gone = $derived(page.status === 404);
	const why = $derived(page.error?.message);
</script>

<TitleLine title={gone ? 'Not here' : 'Something went wrong'} back={{ href: '/', label: 'Today' }} />
<p>{gone ? 'This page isn’t there, or not any more.' : why && why !== 'Internal Error' ? why : 'The page couldn’t be shown. Nothing you logged is lost.'}</p>
<p><a href="/">Go to Today</a></p>
