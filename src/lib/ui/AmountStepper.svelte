<script lang="ts">
	// A day's one number, filled in in one go: − and + beside it, held to repeat, or typed. Nothing is sent for each tap:
	// the number goes a moment after the last change, at once with Enter, and when the page is left before that.
	import { untrack } from 'svelte';
	import NumberField from './NumberField.svelte';

	let {
		name,
		value,
		step,
		unit = '',
		large = false,
		caption,
		read,
		onset
	}: {
		/** The habit, for screen readers. */
		name: string;
		/** What the day holds; null when nothing is logged yet. */
		value: number | null;
		step: number;
		unit?: string;
		large?: boolean;
		caption?: string;
		/** How typed text is read, for a time (NumberField). */
		read?: (text: string) => number | null;
		/** Put the day at this number: false when it wasn't, so the box goes back to what the day holds. */
		onset: (to: number) => boolean | Promise<boolean>;
	} = $props();

	/** Long enough to go on pressing, short enough that the row answers. */
	const WAIT_MS = 900;
	/** What is on the way in; none once it was sent and the day holds it. */
	let draft = $state<number | null | undefined>(undefined);
	let timer: ReturnType<typeof setTimeout> | undefined;
	const shown = $derived(draft === undefined ? value : draft);

	// The day holds another number now: sent and saved, or logged on another device.
	$effect(() => {
		void value;
		untrack(() => timer === undefined && (draft = undefined));
	});
	async function send() {
		clearTimeout(timer);
		timer = undefined;
		const to = draft;
		// An emptied box says nothing: the number that was there stands.
		if (to === null || to === undefined || to === value) return void (draft = undefined);
		if (!(await onset(to)) && draft === to) draft = undefined;
	}
	function change(v: number | null) {
		draft = v;
		clearTimeout(timer);
		timer = setTimeout(send, WAIT_MS);
	}
	// Leaving the page, or the row, right after a tap still sends it.
	$effect(() => {
		const leave = () => void (timer !== undefined && send());
		addEventListener('pagehide', leave);
		return () => {
			removeEventListener('pagehide', leave);
			leave();
		};
	});
</script>

<NumberField value={shown} {step} {unit} {large} {caption} {read} label={name} placeholder="0" onchange={change} onenter={send} />
