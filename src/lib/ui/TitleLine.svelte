<script lang="ts" module>
	/** Where Esc is the field's own (closing a picker, clearing words, an open popover or dialog), never the page's; and
	 * anywhere while a row is held (EditableList puts .el-dragging on <html>), where Esc only puts the row back. */
	const OWN_ESC = 'input:not([type=radio], [type=checkbox]), textarea, select, [popover], dialog, .el-dragging';
	type Key = { key: string; defaultPrevented: boolean; target: EventTarget | null };

	/** Whether the state is on after a press of its button or a key: a second press leaves, and so does Esc outside a field. */
	export const next = (pressed: boolean, input: 'press' | Key): boolean =>
		input === 'press' ? !pressed : pressed && !(input.key === 'Escape' && !input.defaultPrevented && !(input.target as Element | null)?.closest?.(OWN_ESC));

	/** Which of the state's own controls takes focus once it changed, so focus never falls to the page: the way in and Done
	 * take each other's place; leaving a pressed state takes away what it showed (Select's bulk bar), so focus that fell
	 * from there (`fell`) comes back to the toggle, and focus anywhere else stays. */
	export const refocus = (on: boolean, fromHint: boolean, fell: boolean): 'done' | 'wayIn' | 'toggle' | null =>
		fromHint ? (on ? 'done' : 'wayIn') : !on && fell ? 'toggle' : null;

	/** The arrows' glyphs: a chevron each way, drawn on a 20px square. */
	const BACK = 'M12.5 4.5 7 10l5.5 5.5';
	const FORWARD = 'M7.5 4.5 13 10l-5.5 5.5';
	/** The one arrow a phone has, drawn on a 24px square as its other marks are. */
	const BACK_MARK = 'M14.5 5l-7 7 7 7';

	/** On while the state pins the line (html.pinned), which moves the stuck top of every heading under it (GroupHeading). */
	export const pin = $state({ on: false });
</script>

<script lang="ts">
	// The top of a page: the trail's ‹ and › on a line of their own (back to where you came from, forward again:
	// #lib/trail), then the title line: its title, the focus timer (FocusTab, quiet), its one add and its ⋯, with the line
	// under it. ‹ goes to the page you came from, passing over repeats and pages you finished; with nothing behind it is
	// the page's link to its parent (back), and on a page without one it can't act. The arrows stand above the title, not
	// beside it, so they never read as a day's previous and next (P.53). A page with a second
	// state (Select, Change the plan) shows it as one pressed button here. While it is on, the line pins, the other actions
	// step back in place (so nothing moves), and the line under the title says what a tap does now. Esc or a second
	// press leaves, and focus left in what the state showed (Select's bulk bar) comes back to its button. Its look is
	// title-line.css. A state that changes one line of the page (the Log's Change the plan) has its way in at the end of
	// the hint line instead, and while it is on the title line holds one primary, Done, in the actions' place. While
	// private habits show, an open padlock after the ⋯ hides them.
	// On a phone the line keeps to what a thumb can hit: the ⋯ is a mark of 44px, what the page adds is in the bar's +, a state is entered from the
	// ⋯ and left by Done in the actions' place, and the timer shows only while it runs. A page under another has one arrow
	// there, ‹, a mark at the start of the title's own line (a page with a tab has its tab); with no › beside it, it can't
	// read as a day's previous. What the page shows (its view's sentence) stands in the ⋯'s sheet there.
	import { tick, type Snippet } from 'svelte';
	import MenuButton, { type Way } from './MenuButton.svelte';
	import Sheet from './Sheet.svelte';
	import WayGroups from './WayGroups.svelte';
	import { offerAdd } from './adding.svelte.ts';
	import FocusTab from '#lib/focus/FocusTab.svelte';
	import { readTimer } from '#lib/focus/focus.svelte.ts';
	import { nameStep, step, stepTo } from '#lib/trail.svelte.ts';
	import PrivateLock from './PrivateLock.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { ask, askedBy, hidePrivate, nowShown, privateWays, readPrivacy } from '#lib/private/client.svelte.ts';

	interface State {
		label: string;
		pressed: boolean;
		onchange: (pressed: boolean) => void;
		hint: string;
		/** 'hint': a quiet button with the label ends the hint line, no pressed button; while on, Done is the line's one primary. A phone enters every state from the ⋯. */
		way?: 'hint';
	}
	let {
		title,
		back,
		add,
		addHidden = false,
		first = [],
		more = [],
		actions,
		hint,
		view,
		state: states, // `state` would shadow the $state rune here
		privateLine = true
	}: {
		/** The page's name: the h1, and the name ‹ and › say for this page on the way back to it. */
		title: string;
		/** The page's parent: where ‹ goes while the trail has nothing behind (a page opened afresh or from a link). */
		back?: { href: string; label: string };
		/** The one thing the page makes, first after the title (New habit). On a phone it is the first thing the bar's + offers, as `row` says it there. */
		add?: { label: string; row?: string; href?: string; onclick?: () => void };
		/** The add steps back in place while another one is open (Stats' card builder), so the line never moves. */
		addHidden?: boolean;
		/** What is done with the thing itself (a slip logged on its page): it opens the ⋯, over the page's states and `more`. */
		first?: Way[];
		/** Everything else the page offers, in the ⋯ after the add. */
		more?: (Way | '-')[];
		/** Today's own frame and a day's Back to today; every other page uses add and more. Its own ⋯ holds privateWays. */
		actions?: Snippet;
		/** The line under the title: words, or more than words (a day's date and count). */
		hint?: string | Snippet;
		/** On a phone: what the page shows, over the choices in the ⋯'s sheet. The page draws it itself on a wider screen. */
		view?: Snippet;
		/**
		 * The page's second state, as a pressed button outside the actions; hint is what the line says while it is on. A
		 * phone can have several (Select, Arrange), each entered from the ⋯; one is on at a time.
		 */
		state?: State | State[];
		/** Whether the ⋯ can show private habits and the padlock hide them; /private asks on its own. */
		privateLine?: boolean;
	} = $props();

	const phone = readPhone();
	const all = $derived(states ? [states].flat() : []);
	/** The state that is on, else the one its button enters. */
	const second = $derived<State | undefined>(all.find((s) => s.pressed) ?? all[0]);
	const on = $derived(!!second?.pressed);
	offerAdd(() => (add && !on && !addHidden ? { own: { label: add.row ?? add.label, href: add.href, onselect: add.onclick } } : {}));
	// The trail: this page names its step, and the arrows read where they go (none before the browser has said).
	$effect(() => nameStep(title));
	const backTo = $derived(stepTo(-1));
	const ahead = $derived(stepTo(1));
	// The focus timer, on every page with tabs (a page opened from a link only has none, as it has no tab pill).
	const timerOf = readTimer();
	const timer = $derived(timerOf?.());
	// Private habits: the line says nothing of them. While hidden, a hidden row's name asks for the passcode, and so does
	// Show private habits in the ⋯ (the page's own ⋯ on Today), on a layer over the page (PrivateLock), so nothing moves.
	// While shown, an open padlock after the ⋯ hides them. One switch for the whole app; /private asks on its own.
	const privacyOf = readPrivacy();
	const privacy = $derived(privateLine ? privacyOf?.() : undefined);
	const hiddenNow = $derived(privacy?.hidden ?? 0);
	const shownNow = $derived(!!privacy?.shown);
	const fromHint = $derived(second?.way === 'hint' && !phone.current);
	const fromMenu = $derived(phone.current && !!second);
	const moreAll = $derived.by((): (Way | '-')[] => {
		const ways = actions ? [] : privateWays(privacy);
		// A page with actions of its own has its states' way in there too (Today's Arrange).
		const states: (Way | '-')[] = fromMenu && !actions ? [...all.map((s) => ({ label: s.label, onselect: () => go('press', s) })), ...more] : more;
		const own: (Way | '-')[] = first.length && states.length ? [...first, '-', ...states] : [...first, ...states];
		return ways.length && own.length ? [...own, '-', ...ways] : [...own, ...ways];
	});
	let hider = $state<HTMLButtonElement>();
	// Shown: focus goes to the padlock that hides them again; left unanswered, back to what asked.
	const closeAsk = () => {
		ask.open = false;
		void tick().then(() => (shownNow ? nowShown() || hider?.focus() : askedBy()?.focus()));
	};
	// The page loads afresh once they hide; only a refusal stays here.
	const hide = () => void hidePrivate();
	// Done is described by the state's hint, so a screen reader hears what changes, as a pressed toggle says it is pressed.
	const uid = $props.id();
	let done = $state<HTMLButtonElement>();
	let wayIn = $state<HTMLButtonElement>();
	let toggle = $state<HTMLButtonElement>();
	let bar = $state<HTMLElement>();
	let sheet = $state<Sheet>();
	// Stuck: pinned (the state on, or keyboard focus inside the line, title-line.css) and at the top over scrolled rows,
	// never at the top of the page. Only then does the line take a fill. Read on scroll, and on a key, a focus coming or
	// going and a change of state, since each can pin the line without a scroll (a key shows a clicked control's focus).
	let stuck = $state(false);
	const measure = () => {
		const pinned = on || !!bar?.querySelector(':focus-visible');
		stuck = pinned && !!bar && bar.getBoundingClientRect().top <= 0 && window.scrollY > 0;
	};
	$effect(measure);
	const go = (input: 'press' | Key, s = second) => {
		if (!s || next(s.pressed, input) === s.pressed) return;
		const had = document.activeElement;
		s.onchange(!s.pressed);
		void tick().then(() => {
			const at = document.activeElement;
			const to = refocus(on, fromHint || fromMenu, at !== had && (!at || at === document.body));
			if (to) ({ done, wayIn: fromMenu ? [...(bar?.querySelectorAll<HTMLElement>('.title-actions > [aria-haspopup]') ?? [])].at(-1) : wayIn, toggle })[to]?.focus();
		});
	};
	$effect(() => {
		if (!on) return;
		document.documentElement.classList.add('pinned');
		pin.on = true;
		return () => {
			document.documentElement.classList.remove('pinned');
			pin.on = false;
		};
	});
</script>

{#snippet chevron(d: string)}<svg width="20" height="20" viewBox="0 0 20 20" aria-hidden="true"
		><path {d} fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round" /></svg
	>{/snippet}

<svelte:window onscroll={measure} onkeydown={(e) => (go(e), measure())} onkeyup={measure} />

{#snippet mark(d: string, wide = 1.75)}<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={wide} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path {d} /></svg>{/snippet}
{#snippet dots()}{@render mark('M5.5 12h.01M12 12h.01M18.5 12h.01', 2.75)}{/snippet}

{#if !phone.current}<nav class="title-steps" aria-label="Back and forward">
	{#if backTo}<button type="button" class="title-step" aria-label="Back to {backTo.title}" title="Back to {backTo.title}" onclick={() => step(-1)}>{@render chevron(BACK)}</button>
	{:else if back}<a class="title-step" href={back.href} aria-label="Back to {back.label}" title="Back to {back.label}">{@render chevron(BACK)}</a>
	{:else}<button type="button" class="title-step" aria-label="Back" disabled>{@render chevron(BACK)}</button>{/if}
	{#if ahead}<button type="button" class="title-step" aria-label="Forward to {ahead.title}" title="Forward to {ahead.title}" onclick={() => step(1)}>{@render chevron(FORWARD)}</button>
	{:else}<button type="button" class="title-step" aria-label="Forward" disabled>{@render chevron(FORWARD)}</button>{/if}
</nav>{/if}
<header class="titlebar" class:titlebar-large={phone.current} class:stuck data-mode={on ? 'state' : 'use'} data-add-hidden={addHidden ? '' : null} onfocusin={measure} onfocusout={measure} bind:this={bar}>
	{#if back && phone.current}
		{#if backTo}<button type="button" class="icon-button title-back" aria-label="Back to {backTo.title}" onclick={() => step(-1)}>{@render mark(BACK_MARK, 2)}</button>
		{:else}<a class="icon-button title-back" href={back.href} aria-label="Back to {back.label}">{@render mark(BACK_MARK, 2)}</a>{/if}
	{/if}
	<h1 class="page-title">{title}</h1>
	{#if timer}<FocusTab initial={timer.initial} shown={timer.shown} running={phone.current} />{/if}
	{#if (fromHint || fromMenu) && on}
		<div class="title-actions" data-done><button type="button" class="primary" aria-describedby="{uid}-state" bind:this={done} onclick={() => go('press')}>Done</button></div>
	{:else if actions || (add && !phone.current) || moreAll.length || shownNow || (view && phone.current)}
		<div class="title-actions" inert={on}>
			{#if actions}{@render actions()}{/if}
			{#if phone.current}<!-- The bar's + has it. -->
			{:else if add?.href}<a class="button primary" data-add href={add.href}>{add.label}</a>
			{:else if add}<button type="button" class="primary" data-add onclick={add.onclick}>{add.label}</button>{/if}
			{#if view && phone.current}<button type="button" class="icon-button" aria-label="More on {title}" aria-haspopup="dialog" onclick={() => sheet?.show()}>{@render dots()}</button>
			{:else if moreAll.length}<MenuButton class={phone.current ? 'icon-button' : 'button'} label="More on {title}" menuLabel={phone.current ? title : undefined} trigger={phone.current ? dots : undefined} items={moreAll} />{/if}
			{#if shownNow}<button type="button" class="title-hide" aria-label="Hide private habits" bind:this={hider} onclick={hide}
					><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"
						><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" transform="rotate(-28 5.5 7) translate(0 -1)" /></svg
					></button
				>{/if}
		</div>
	{/if}
	{#if second && !fromHint && !fromMenu}<button type="button" class="toggle" aria-pressed={on} bind:this={toggle} onclick={() => go('press')}><span data-reserve={second.label}>{second.label}</span></button>{/if}
</header>
{#if hint !== undefined || (second && (on || !fromMenu))}
	<p class="hint-line meta" data-mode={on ? 'state' : 'use'}>
		<span data-hint="use" inert={on}
			>{#if typeof hint === 'function'}{@render hint()}{:else}{hint ?? ''}{/if}{#if second && fromHint}<span class="hint-tools"><button type="button" class="quiet" bind:this={wayIn} onclick={() => go('press')}>{second.label}</button></span>{/if}</span
		>
		{#if second}<span data-hint="state" id={fromHint || fromMenu ? `${uid}-state` : undefined} inert={!on}>{second.hint}</span>{/if}
	</p>
{/if}
{#if view && phone.current}
	<Sheet {title} bind:this={sheet}>
		{@render view()}
		<WayGroups items={moreAll} onpick={() => sheet?.close()} />
	</Sheet>
{/if}
<!-- The passcode, on a layer over the whole page; it stays through the moment they show, to open and fade. -->
{#if (hiddenNow || shownNow) && ask.open && !on}<PrivateLock id="ask-private" onclose={closeAsk} />{/if}
