<script lang="ts" module>
	/** What the server says of adding, on every page. */
	export interface CanAdd {
		/** The day by the server, and when a day starts: what "tomorrow" is counted from. */
		today: string;
		dayStart: string;
		/** To-dos are switched on, and a time on one reminds. */
		todos: boolean;
		reminds: boolean;
		/** Past days can still be logged. */
		past: boolean;
		/** The day has a note, or can have one. */
		note: boolean;
		/** "Say anything" is on: there is a key for it. */
		tell: boolean;
		/** Holding the + makes words of what is said (server/hear): on for this server, and "Say anything" is there to carry them out. */
		talk: boolean;
	}
</script>

<script lang="ts">
	// What a phone's + opens, on any page: the sheet to add from (AddSheet), with what the page itself makes first.
	import { refreshAll } from '$app/navigation';
	import { addDays } from '#lib/engine/dates.ts';
	import { dayIsOver } from '#lib/fresh.ts';
	import type { Talk } from '#lib/tell/talk.svelte.ts';
	import AddSheet from './AddSheet.svelte';
	import { ownFirst, type Offer } from './adding.svelte.ts';
	import type { Way } from './Ways.svelte';

	let { can, offer, tell }: { can: CanAdd; offer: Offer; /** The conversation with "Say anything", which goes on between the sheet and the held +. */ tell: Talk } = $props();

	let sheet = $state<AddSheet>();
	export function show() {
		// Left open past midnight: the days in a to-do's words are counted from today's.
		if (dayIsOver(can.today, can.dayStart)) void refreshAll();
		sheet?.show();
	}
	/** Opens it to write to "Say anything". */
	export const write = () => sheet?.write();
	const note = $derived<Way | null>(offer.note === undefined ? (can.note ? { label: 'Note for today', href: '/#note' } : null) : offer.note);
	const items = $derived(
		ownFirst(offer.own, [
			{ label: 'Habit', href: '/habits/new' },
			{ label: 'Task in the Library', href: '/library/new' },
			...(can.past ? [{ label: 'Log a past day', href: `/?day=${addDays(can.today, -1)}` }] : []),
			...(note ? [note] : [])
		])
	);
</script>

<AddSheet tell={can.tell ? tell : null} todo={can.todos ? { today: can.today, reminds: can.reminds } : null} {items} bind:this={sheet} />
