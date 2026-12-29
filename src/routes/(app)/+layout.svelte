<script lang="ts">
	import { navigating, page } from '$app/state';
	import { onNavigate, preloadCode, refreshAll } from '$app/navigation';
	import { nextTurn, turnNow } from '#lib/turn.svelte.ts';
	import { quietNow } from '#lib/hints-client.svelte.ts';
	import { LEFT_COOKIE, leftValue } from '#lib/turn-cookie.ts';
	import Band, { sendFloor } from '#lib/ui/Band.svelte';
	import Ground from '#lib/ui/Ground.svelte';
	import AddHere from '#lib/ui/AddHere.svelte';
	import AddButton from '#lib/talk/AddButton.svelte';
	import { carryOut, stays, toEdit } from '#lib/tell/carry-out.ts';
	import { send, Talk } from '#lib/tell/talk.svelte.ts';
	import { newId } from '#lib/stats/model.ts';
	import { provideAdding } from '#lib/ui/adding.svelte.ts';
	import { keepBand, showToast } from '#lib/toast.svelte.ts';
	import { discard, outbox, retry, startOutbox } from '#lib/outbox.svelte.ts';
	import { askForDownloads, bandFollows, sayHidden, setPrivacy, watchIdle } from '#lib/private/client.svelte.ts';
	import { isGone, online as reachable, reach, subscribe } from '#lib/reachability.ts';
	import { dayIsOver, isOld } from '#lib/fresh.ts';
	import { COPY } from '#lib/copy.ts';
	import { hasTodayAhead, keepPages, watchKeeping } from '#lib/keeping-client.ts';
	import FocusPin from '#lib/focus/FocusPin.svelte';
	import FocusScreen from '#lib/focus/FocusScreen.svelte';
	import FocusAsk from '#lib/focus/FocusAsk.svelte';
	import { closeFocus, focus, keepFocus, offerFocus, renewFocus, setTimer, type Seen } from '#lib/focus/focus.svelte.ts';
	import { lit, TAB_PAGES, tabsFor } from '#lib/tabs.ts';
	import { followTrail } from '#lib/trail.svelte.ts';
	import { readPhone } from '#lib/wide.ts';
	import { goOnReminding } from '#lib/reminders/browser.ts';
	import { untrack } from 'svelte';

	let { data, children } = $props();

	// The trail: each page reached is a step the title line's ‹ and › move along (#lib/trail).
	followTrail();

	// Each page moved to shows the next examples and hint wordings (src/lib/turn.svelte.ts).
	onNavigate((n) => {
		if (n.from?.url.pathname !== n.to?.url.pathname) nextTurn();
		// The focus timer's full screen is a view over the page: going to another one (Back) closes it; the timer runs on.
		if (focus.open) closeFocus();
	});
	// As the page is left, say where it was, its turn and whether its hints were quiet: a reload of it is the same visit,
	// with the same words and no hint that wasn't there (#lib/turn-cookie.ts). Before a reload's request goes out.
	$effect(() => {
		const left = () => {
			document.cookie = `${LEFT_COOKIE}=${leftValue({ at: location.pathname + location.search, turn: turnNow(), quiet: quietNow() })}; path=/; max-age=60; samesite=lax`;
		};
		addEventListener('beforeunload', left);
		return () => removeEventListener('beforeunload', left);
	});

	// Four large tabs on a phone, a tab for each page on a wider screen (#lib/tabs.ts).
	const phone = readPhone();
	const tabs = $derived(tabsFor(phone.current));
	// On a phone the bar's + adds, on every page: the page says what it makes itself (offerAdd).
	const adding = provideAdding();
	let adder = $state<AddHere>();
	const panel = () => adder?.show();
	// One conversation with "Say anything", whether it is typed in the panel or said to the held +.
	const tell = new Talk({ send, changed: refreshAll, newId });
	/** Where the tabs say you are: the page being opened, from the tap on, before its data has come. */
	const at = $derived((navigating.to?.url ?? page.url).pathname);

	// The scripts of the pages a tap opens from here, fetched and read once this one has settled, so the first tap on each
	// waits only for its data.
	const NEXT = [...TAB_PAGES.map((p) => p.route), '/(app)/log/[id]', '/(app)/habits/[id]'] as const;
	const SETTLED_MS = 1500;
	$effect(() => {
		const t = setTimeout(async () => {
			// One at a time, so a tap meanwhile is answered between two of them.
			for (const route of NEXT) await preloadCode(route).catch(() => undefined);
		}, SETTLED_MS);
		return () => clearTimeout(t);
	});

	// What this device may need while the server doesn't answer is kept on it (#lib/keeping.ts), after the page's own work.
	$effect(() => (data.client.offlineCache && !data.linkOnly ? watchKeeping(2 * SETTLED_MS) : undefined));

	const waiting = $derived(outbox.items.filter((q) => !q.refused));
	const refused = $derived(outbox.items.filter((q) => q.refused));
	/** What waited is in, or was refused since it changed elsewhere: the page and the timer read their numbers again. */
	async function synced(n: number) {
		if (n) showToast(`Synced ${n} saved ${n === 1 ? 'change' : 'changes'}.`);
		void renewFocus();
		await refreshAll();
	}
	async function tryAgain(id: string) {
		const n = await retry(id);
		if (n) await synced(n);
	}

	// Private habits shown: the band keeps nothing said meanwhile, and ten minutes with nothing done hide them again.
	setPrivacy(() => data.privacy);
	const shown = $derived(data.privacy.shown);
	/** What the timer says of a private habit. */
	const seen = $derived<Seen>(shown || (data.privacy.quiet ? 'quiet' : false));
	setTimer(() => (page.data.linkOnly ? null : { initial: data.focus, shown: seen }));
	$effect(() => {
		if (shown) return watchIdle();
	});
	const hidden = $derived(data.privacy.hidden > 0);
	$effect(() => {
		if (hidden) return askForDownloads();
	});
	$effect(() => {
		const now = data.privacy;
		untrack(() => bandFollows(now));
	});
	$effect(() => untrack(() => sayHidden(data.privacy.quiet)));

	const account = $derived(data.account!.id);
	// Their own values, so what starts with them doesn't start over each time the layout loads again.
	const linkOnly = $derived(data.linkOnly);
	// The band's Undos that are steps survive a reload, for this account.
	$effect(() => keepBand(account));
	// The focus timer: one clock for this account, in step across its tabs and devices, logging each round as it ends on
	// any page. It starts from the one the layout read on the server, and takes it again when the layout loads again.
	$effect(() => (linkOnly ? undefined : keepFocus(account, untrack(() => data.focus?.held ?? null))));
	$effect(() => {
		const held = data.focus?.held ?? null;
		untrack(() => offerFocus(held));
	});
	const remindKey = $derived(data.remindKey);
	$effect(() => void (remindKey && goOnReminding(remindKey).catch(() => null)));
	let online = $state(true);
	/** The device has a network, but the server doesn't answer. */
	let gone = $state(false);
	$effect(() => {
		const say = (up: boolean) => {
			online = up;
			gone = isGone();
			if (up) untrack(() => void renew());
		};
		say(reachable());
		const unsubscribe = subscribe(say);
		const stop = startOutbox(account, (n) => void synced(n));
		return () => {
			unsubscribe();
			stop();
		};
	});

	// What is shown is read anew when someone comes back to it, when the server answers again, and when the day a list is for
	// ends (#lib/fresh.ts). While the server doesn't answer, Today says whose list it still is.
	let endedDay = $state('');
	let renewing = false;
	/** A day this device says is over and the server doesn't: the server's word stands. */
	let stillOn = '';
	const listed = () => (page.route.id === '/(app)' ? (page.data as { now: string; dayStart: string }) : null);
	const over = () => {
		const d = listed();
		return d && d.now !== stillOn && dayIsOver(d.now, d.dayStart) ? d.now : '';
	};
	/** Something may be half written: the page stays. */
	const typing = () => !!document.activeElement?.closest('input, textarea, select, [contenteditable], dialog');
	async function renew() {
		endedDay = over();
		const html = document.documentElement;
		if (renewing || document.visibilityState !== 'visible' || !(endedDay || html.hasAttribute(COPY) || isOld(data.readAt))) return;
		renewing = true;
		const answered = await reach();
		if (answered) {
			html.removeAttribute(COPY);
			await refreshAll();
			keepPages();
		} else if (endedDay && !page.data.past && !typing() && (await hasTodayAhead())) {
			// The day began without the server: its list, drawn ahead, is on this device.
			location.replace('/');
			return;
		}
		renewing = false;
		if (answered && endedDay === listed()?.now) stillOn = endedDay;
		endedDay = over();
	}
	$effect(() => {
		const back = () => void renew();
		// Only the day's end is looked for while the page stays open: what is on it stays as it is.
		const t = setInterval(() => over() && back(), 30_000);
		document.addEventListener('visibilitychange', back);
		return () => {
			clearInterval(t);
			document.removeEventListener('visibilitychange', back);
		};
	});

	// The dock is one column, band pill over tab pill, so one observer measures it, and the page's end stays clear of it
	// whatever the band holds (a wrapped line, the selection bar): echo-shelf.css takes --tabbar-height into the reserve.
	// The tab pill alone is --tabs-height: a hidden band's tab stands on it, and the reserve then counts only those two.
	// Each time it resizes (the band mounts, grows or goes), open menus re-place on the new floor (echo:floor).
	let dock = $state<HTMLElement>();
	$effect(() => {
		const box = dock;
		if (!box) return;
		const root = document.documentElement.style;
		const measure = new ResizeObserver(() => {
			root.setProperty('--tabbar-height', `${box.offsetHeight}px`);
			root.setProperty('--tabs-height', `${box.querySelector<HTMLElement>(':scope > .tabbar')?.offsetHeight ?? 0}px`);
			sendFloor();
		});
		measure.observe(box, { box: 'border-box' });
		return () => {
			measure.disconnect();
			root.removeProperty('--tabbar-height');
			root.removeProperty('--tabs-height');
		};
	});

	const status = $derived(
		[
			online ? '' : `${gone ? 'Your ittracks server doesn’t answer.' : 'Offline.'} Changes are saved on this device.`,
			endedDay && page.route.id === '/(app)' ? `This is still the list of ${new Date(`${endedDay}T12:00:00`).toLocaleDateString(undefined, { weekday: 'long', day: 'numeric', month: 'long' })}.` : '',
			waiting.length ? `${waiting.length} waiting to sync${outbox.syncing ? '…' : '.'}` : ''
		]
			.filter(Boolean)
			.join(' ')
	);
</script>

<!-- A page with a hidden private habit draws its scramble in pixel type (app.css): fetched with the page, not after it. -->
<svelte:head>{#if data.privacy.hidden && !data.privacy.quiet}<link rel="preload" href="/fonts/ittracks-pixels.woff2" as="font" type="font/woff2" crossorigin="anonymous" />{/if}</svelte:head>

<div class="app">
	<Ground stillAtLoad={data.still} clock={data.dust} />
	{#each refused as q (q.id)}
		<div class="refused" role="alert">
			Not saved: {q.label}. {q.refused}
			<button class="small" onclick={() => tryAgain(q.id)}>{q.stale ? 'Keep mine' : 'Try again'}</button>
			<button class="small" onclick={() => showToast(`Discarded a change to ${q.label}.`, discard(q.id))}>{q.stale ? 'Use the other one' : 'Discard'}</button>
		</div>
	{/each}
	<main class="main">
		{@render children()}
	</main>
	<!-- The dock: the band, then the tabs. The band is no part of the navigation; it comes first, so focus reaches it before the tabs. -->
	<div class="dock" bind:this={dock}>
		<Band {status} face={data.band} />
		{#if !page.data.linkOnly}
			<nav class="tabbar" class:tabbar-large={phone.current} aria-label="Main">
				{#each tabs as tab, i (tab.href)}
					{#if phone.current && i === tabs.length / 2}<AddButton onadd={panel} can={data.canAdd?.talk} told={(words) => carryOut(tell, words, panel)} edit={(words, all) => toEdit(tell, words, all, () => adder?.write())} broke={(words, why) => stays(tell, tell.text, panel, words, why)} />{/if}
					<a class="tab" href={tab.href} data-reserve={phone.current ? undefined : tab.label} aria-current={lit(tab, at) ? 'page' : undefined}
						>{#if phone.current}<svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width={tab.stroke ?? 1.75} stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d={tab.icon} /></svg>{/if}{tab.label}</a
					>
				{/each}
			</nav>
		{/if}
	</div>
	{#if phone.current && data.canAdd}<AddHere can={data.canAdd} offer={adding} {tell} bind:this={adder} />{/if}
	<!-- The focus timer lives in each page's title line; while it runs and the line has scrolled away, its pin stays. -->
	{#if !page.data.linkOnly}<FocusPin initial={data.focus} shown={seen} /><FocusScreen shown={seen} privateIds={data.privacy.ids} goal={data.focusGoal} /><FocusAsk shown={seen} privateIds={data.privacy.ids} />{/if}
</div>

<style>
	.refused {
		padding: var(--space-tight) var(--space-group);
		border-bottom: 1px solid var(--line);
		background: var(--surface-raised);
		color: var(--danger);
		text-align: center;
		font-size: var(--font-size-meta);
	}
</style>
