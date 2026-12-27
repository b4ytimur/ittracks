<script lang="ts" module>
	export type { Way } from './Ways.svelte';
	import { dockFloor } from './Band.svelte';

	// Placement (R2.6) and keys, shared with EditableList's Move menu, which hangs from the grip's row, and BoardTabs.
	/** Below `from` where a menu `tall` px tall fits, else on the side with more room, and how tall it may grow (it scrolls
	 * inside). The floor is the dock's (Band's dockFloor): a menu never runs under the band pill or the tab pill. */
	export function menuFit(from: DOMRect, tall: number, floor = dockFloor()): { up: boolean; room: number } {
		const below = floor - from.bottom - 12;
		const above = from.top - 12;
		const up = tall > below && above > below;
		return { up, room: Math.max(120, up ? above : below) };
	}
	/** How far an open menu moves so it stands 8px clear of the screen's edge on the side it grows toward. */
	export function menuNudge(box: DOMRect, align: 'start' | 'end'): number {
		if (align === 'end') return box.left < 8 ? 8 - box.left : 0;
		// The page's width, not innerWidth: on a phone the menu's own overflow widens innerWidth to fit it.
		const edge = document.documentElement.clientWidth - 8;
		return box.right > edge ? box.right - edge : 0;
	}
	/** While `open()` is true, places the menu again each time the dock's floor moves (echo:floor: the band pill comes,
	 * goes or tucks). No frame loop: one placement per event. */
	export function onFloor(open: () => boolean, place: (floor: number) => void) {
		$effect(() => {
			if (!open()) return;
			const moved = (e: Event) => place((e as CustomEvent<{ floor: number }>).detail.floor);
			window.addEventListener('echo:floor', moved);
			return () => window.removeEventListener('echo:floor', moved);
		});
	}
	/** An open menu's keys: arrows, Home and End move through its items, Esc closes it back to its button, Tab closes it. */
	export function menuKeys(e: KeyboardEvent, items: HTMLElement[], close: (refocus?: boolean) => void) {
		const at = items.indexOf(document.activeElement as HTMLElement);
		const to = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: items.length - 1 }[e.key];
		if (to !== undefined) {
			e.preventDefault();
			items[(to + items.length) % items.length]?.focus();
		} else if (e.key === 'Escape') {
			e.preventDefault();
			e.stopPropagation();
			close();
		} else if (e.key === 'Tab') close(false);
	}
</script>

<script lang="ts">
	// A button that opens a menu: arrow keys, Home, End, Esc; it opens upward where there is no room below. On a phone the
	// same menu is a sheet from the bottom, each choice a row for a thumb (Sheet, sheet.css).
	import { readPhone } from '#lib/wide.ts';
	import { tick } from 'svelte';
	import Sheet from './Sheet.svelte';
	import WayGroups from './WayGroups.svelte';
	import Ways, { type Way } from './Ways.svelte';

	// `trigger` draws the button's face (a word of a sentence); without it the button is ⋯.
	// `align` start hangs the menu from the trigger's start edge (a word in a sentence), end from its end (⋯ at a row's end).
	let { label, menuLabel, items, class: klass = '', trigger, align = 'end' }: { label: string; menuLabel?: string; items: (Way | '-')[]; class?: string; trigger?: import('svelte').Snippet; align?: 'start' | 'end' } = $props();

	const phone = readPhone();
	let sheet = $state<Sheet>();
	let open = $state(false);
	let up = $state(false);
	let room = $state(0);
	let nudge = $state(0);
	let more = $state<HTMLButtonElement>();
	let menu = $state<HTMLElement>();
	const all = () => [...(menu?.querySelectorAll<HTMLElement>('[role^=menuitem]') ?? [])];

	async function show(last = false) {
		if (sheet) {
			sheet.show();
			return all().at(last ? -1 : 0)?.focus();
		}
		open = true;
		await tick();
		const tall = menu?.scrollHeight ?? 0;
		({ up, room } = menuFit(more!.getBoundingClientRect(), tall));
		// Room for it on neither side: the page moves by what is missing, as far as the button stays in sight, so its last
		// rows aren't left to be found by scrolling inside it.
		if (tall > room) {
			const { top, bottom } = more!.getBoundingClientRect();
			window.scrollBy({ top: up ? -Math.min(tall - room, dockFloor() - bottom) : Math.min(tall - room, top - 2 * (bottom - top)), behavior: 'instant' });
			({ up, room } = menuFit(more!.getBoundingClientRect(), tall));
		}
		nudge = 0;
		await tick();
		nudge = menuNudge(menu!.getBoundingClientRect(), align);
		all().at(last ? -1 : 0)?.focus();
	}
	function close(refocus = true) {
		// A sheet puts the focus back itself.
		if (sheet) return sheet.close();
		open = false;
		if (refocus) more?.focus();
	}
	onFloor(
		() => open && !sheet,
		(floor) => more && menu && ({ up, room } = menuFit(more.getBoundingClientRect(), menu.scrollHeight, floor))
	);
</script>

<svelte:window
	onpointerdown={(e) => {
		if (open && !sheet && !menu?.contains(e.target as Node) && !more?.contains(e.target as Node)) close(false);
	}}
/>

<button
	type="button"
	class={klass}
	bind:this={more}
	aria-label={label}
	aria-haspopup="menu"
	aria-expanded={open}
	onclick={() => (open ? close() : show())}
	onkeydown={(e) => {
		if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
			e.preventDefault();
			show(e.key === 'ArrowUp');
		}
	}}>{#if trigger}{@render trigger()}{:else}<span aria-hidden="true">⋯</span>{/if}</button
>
{#if phone.current}
	<Sheet title={menuLabel ?? label} bind:this={sheet} bind:open>
		<div class="way-groups" role="menu" tabindex="-1" aria-label={menuLabel ?? label} bind:this={menu} onkeydown={(e) => menuKeys(e, all(), close)}><WayGroups {items} menu onpick={() => close()} /></div>
	</Sheet>
{:else}
	<div class="menu" class:start={align === 'start'} role="menu" tabindex="-1" aria-label={menuLabel ?? label} data-side={up ? 'up' : null} style:--menu-room="{room}px" style:--menu-nudge="{nudge}px" hidden={!open} bind:this={menu} onkeydown={(e) => menuKeys(e, all(), close)}>
		<Ways {items} menu onpick={() => close()} />
	</div>
{/if}
