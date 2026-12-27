<script lang="ts">
	import { dayFormat } from '#lib/day-format.ts';
	import { enhance } from '#lib/enhance.ts';
	import { queueable } from '#lib/queueable.ts';
	import { undoShows } from '#lib/echo.ts';
	import { announce, band, bandHidden, dismiss, dismissAbout, hold, keptAs, release, runAction, showError, showToast, undoWith, viewStep } from '#lib/toast.svelte.ts';
	import type { ActionResult, SubmitFunction } from '$app/forms';
	import { flushSync, onDestroy, onMount, tick, untrack, type Snippet } from 'svelte';
	import { page } from '$app/state';
	import { goto } from '$app/navigation';
	import { outbox, save as saveNow } from '#lib/outbox.svelte.ts';
	import { money, unitFor } from '#lib/stats/format.ts';
	import { plainText } from '#lib/markdown.ts';
	import { waitingOn } from '#lib/queue.ts';
	import ViewSentence from '#lib/ViewSentence.svelte';
	import MenuButton from '#lib/ui/MenuButton.svelte';
	import { inMyOrder, numberMenu, ownNumber, phoneWords, sentence, todayWords } from '#lib/view-words.ts';
	import { saveLayout } from '#lib/viewclient.ts';
	import { headlineKind, headlineText } from '#lib/engine/stats.ts';
	import { amountText, isPartial, meets, progressText } from '#lib/engine/progress.ts';
	import { leftText, rollupDay, rollupText, type LeftOpen } from '#lib/engine/rollup.ts';
	import { refreshAll } from '$app/navigation';
	import { addDays, daysBetween } from '#lib/engine/dates.ts';
	import DayNote from '#lib/DayNote.svelte';
	import TodoBox from '#lib/todos/TodoBox.svelte';
	import AddSheet from '#lib/ui/AddSheet.svelte';
	import TodoCard from '#lib/todos/TodoCard.svelte';
	import { shown as shownTodos } from '#lib/todos/sync.svelte.ts';
	import { isNow, shape } from '#lib/todos.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import Tour from '#lib/ui/Tour.svelte';
	import { hintNow, type HintId } from '#lib/hints.ts';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import { askPasscode, askPasscodeFor, privateWays, readPrivacy, whenShown } from '#lib/private/client.svelte.ts';
	import { LOCKED_NAME, spoken } from '#lib/private/scramble.ts';
	import { dropClocksOf } from '#lib/log/clocks.svelte.ts';
	import { ex, exFill, turnNow } from '#lib/turn.svelte.ts';
	import { pick } from '#lib/examples.ts';
	import { EMPTY_TODAY_LINES } from '#lib/hints/start.ts';
	import { aheadHref } from '#lib/ahead/ahead.ts';
	import { answerRaise, type RaiseAnswer } from '#lib/log/raise.ts';
	import RaiseAsk from '#lib/log/RaiseAsk.svelte';
	import NoteBox from '#lib/NoteBox.svelte';
	import EarlyAsk from '#lib/log/EarlyAsk.svelte';
	import SavedNote from '#lib/log/SavedNote.svelte';
	import Box from '#lib/say/Box.svelte';
	import Start from '#lib/say/Start.svelte';
	import { NO_ANSWER, saveSetting } from '#lib/settings/save.ts';
	import { defaultStep } from '#lib/task-types.ts';
	import { units } from '#lib/units-here.ts';
	import { readerFor } from '#lib/time-text.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import EmptyState from '#lib/ui/EmptyState.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import LogControl, { type Way } from '#lib/ui/LogControl.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import OldLevels from './OldLevels.svelte';
	import AmountStepper from '#lib/ui/AmountStepper.svelte';
	import LogCircle from '#lib/ui/LogCircle.svelte';
	import LogSheet from '#lib/ui/LogSheet.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import SheetTicks from '#lib/ui/SheetTicks.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import StatusTag from '#lib/ui/StatusTag.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import { SvelteMap, SvelteSet } from 'svelte/reactivity';
	import { readPhone, wideQuery } from '#lib/wide.ts';
	import { focusOn, keepFocus, rowOf } from '#lib/ui/focus.ts';
	import { focus as timer, focusOn as focusTimerOn, openFocus } from '#lib/focus/focus.svelte.ts';
	import { mergeOrder } from '#lib/ui/list.ts';
	import { cueClock, dayOrder, isEarly, type AsksEarly } from '#lib/engine/day.ts';
	import { momentNow, momentsText, momentWord, type MomentOn } from '#lib/engine/moments.ts';
	import { timeline, type Slot } from '#lib/engine/stack.ts';
	import { usualWay } from '#lib/log/usual.ts';
	import { BROKEN_SAYS, hoursWords } from '#lib/detail/words.ts';
	import type { Level } from '#lib/engine/streak.ts';
	import DaysBlock from '#lib/days/DaysBlock.svelte';
	import { countedRows, statusCount } from '#lib/days/days.ts';
	import {
		STARTERS,
		fromTemplate,
		groupBy,
		initialState,
		manualOrder,
		movedPart,
		onPhone,
		partAt,
		passes,
		pickedOnPhone,
		sameSide,
		type FeatureKey,
		type LineKey,
		type StatKey
	} from '#lib/views.ts';

	let { data, form } = $props();
	// ----- A break habit's ⋯: a slip, a craving resisted earlier, and the day's slips and cravings to change or remove -----
	type DaySlip = NonNullable<typeof data.breakDays>[string]['slips'][number];
	/** The break habit whose slip form is open, and the slip it changes (none: a new one). */
	let slipOpen = $state<string | null>(null);
	let slipEdit = $state<DaySlip | null>(null);
	/** The slip form's date, and whether its note is open. */
	let slipDate = $state('');
	let slipNote = $state(false);
	/** Resisted earlier…: the break habit whose form is open. */
	let earlierOpen = $state<string | null>(null);
	/** The break habit whose day of slips and cravings is listed. */
	let listOpen = $state<string | null>(null);
	/**
	 * A row that was just finished keeps its place for a moment, with its reward and its own Undo;
	 * then it goes where finished rows go, and the band has the Undo.
	 */
	const just = new SvelteMap<string, { words: string; undo?: () => void }>();
	const HOLD_MS = 4500;
	let left = false;
	onDestroy(() => (left = true));
	function celebrate(habitId: string, entry?: number, undo?: () => Promise<unknown>) {
		const item = data.build.find((b) => b.habitId === habitId);
		const jar = item?.reward?.jar;
		const words = item?.reward?.celebrate
			? [
					item.reward.message || ex('cheer', habitId),
					jar ? `${money(jar.total, jar.unit)}${jar.goal ? ` toward ${jar.goal}` : ''}` : ''
				]
					.filter(Boolean)
					.join(' · ')
			: '';
		just.set(habitId, {
			words,
			undo:
				undo &&
				(async () => {
					if (!(await undo())) return void showError(`Not undone: the server didn’t answer, so ${item?.name ?? 'it'} is still logged.`);
					if (entry) dismiss(entry);
					announce(`Undone. ${item?.name ?? 'It'} is open again.`);
					// Due again before it loses its hold, so the row never leaves the list (focus stays its own).
					await refreshAll();
					just.delete(habitId);
					void keepFocus(nameOf(habitId));
				})
		});
		if (entry) hold(entry);
		setTimeout(() => {
			if (entry) release(entry);
			if (left) return; // another page by now: its band has the Undo, and there are no rows to land
			just.delete(habitId);
			// In the same tick the hold ends, a row still finished lands, so one remounted in Done mounts landing. An Undo
			// in the hold reopened it, so it doesn't.
			const now = data.build.find((b) => b.habitId === habitId);
			if (now && isDone(now)) land(habitId);
		}, HOLD_MS);
	}
	/**
	 * Rows landing (EL.5): at the end of its hold a finished row drops onto the ground once (ListRow's land). Only the
	 * hold's end puts a row here, so a row loaded done, a reload or a view change never lands. It leaves when its land
	 * ends (landed), or after --duration-pop with no land running (reduced motion, or a row that isn't shown).
	 */
	const landing = new SvelteSet<string>();
	function land(habitId: string) {
		landing.add(habitId);
		const token = getComputedStyle(document.documentElement).getPropertyValue('--duration-pop').trim();
		const ms = token.endsWith('ms') ? parseFloat(token) : parseFloat(token) * 1000;
		setTimeout(async () => {
			const lands = () => [...document.querySelectorAll(`${rowOf(habitId)} > .card`)].flatMap((c) => c.getAnimations().filter((a) => a instanceof CSSAnimation && a.animationName === 'land'));
			for (let running = lands(); running.length; running = lands()) await Promise.all(running.map((a) => a.finished.catch(() => {})));
			landing.delete(habitId);
		}, ms || 0);
	}
	/** A land ended: its row is landed. */
	function landed(e: AnimationEvent) {
		const key = e.animationName === 'land' ? (e.target as Element).closest<HTMLElement>('li[data-key]')?.dataset.key : undefined;
		if (key) landing.delete(key);
	}
	onMount(() => {
		if (data.finished) {
			celebrate(data.finished);
			history.replaceState(history.state, '', data.past ? `/?day=${data.today}` : '/');
		}
	});
	let feeling = $state('');

	/** Actions taken offline, shown as done until they sync. */
	let pending = $state<Record<string, 'done' | 'skipped'>>({});
	/** What waits in the outbox for each log here: finished offline, or +1 taps not sent yet. */
	const waiting = $derived(waitingOn(outbox.items));
	/** Sent since: its row is the server's again, so an Undo or a second Done there shows. */
	const waited = new Set<string>();
	$effect(() => {
		const now = waiting.finished;
		untrack(() => {
			for (const id of waited)
				if (!now.has(id)) {
					waited.delete(id);
					delete pending[id];
				}
			for (const id of now) waited.add(id);
		});
	});
	/** Its number is still on the way in: taps, or a total, that wait to be sent. */
	const numberWaits = (id: string) => (waiting.taps.get(id) ?? 0) !== 0 || waiting.set.has(id);
	/** A habit's one number with what waits for it: two taps offline on 3 of 8 glasses show 5 of 8, a day put at 6 shows 6. */
	const shownProgress = (item: Item) => {
		const p = item.progress;
		const id = item.occurrence?.id;
		if (p?.kind !== 'amount' || !id || !numberWaits(id)) return p;
		return { ...p, value: Math.max(0, Math.round(((waiting.set.get(id) ?? p.value) + (waiting.taps.get(id) ?? 0) * stepBy(p)) * 1000) / 1000) };
	};
	/**
	 * Logs finished or skipped offline and still waiting in the outbox show that here. A +1 waiting leaves its row
	 * open, so the next tap can be made; the row is done once its waiting taps reach the target, as the server will
	 * make it.
	 */
	const queuedStatus = $derived(
		new Map<string, 'done' | 'skipped'>([
			...[...waiting.finished].map((id): [string, 'done' | 'skipped'] => [id, waiting.skipped.has(id) ? 'skipped' : 'done']),
			...data.build.flatMap((b): [string, 'done'][] => {
				const p = b.occurrence && numberWaits(b.occurrence.id) ? shownProgress(b) : null;
				return p?.kind === 'amount' && !p.less && meets(p.value, p.target, false) ? [[b.occurrence!.id, 'done']] : [];
			}),
			...data.build.flatMap((b): [string, 'done'][] => (b.occurrence && waiting.times.has(b.occurrence.id) && timesOf(b).every((m) => m.done) ? [[b.occurrence.id, 'done']] : []))
		])
	);
	/** Its times of the day, for a habit done several times a day (engine/moments.ts), with those tapped offline done too. */
	const timesOf = (item: Item): MomentOn[] => {
		const taps = item.moments.length ? waiting.times.get(item.occurrence!.id) : undefined;
		return taps ? item.moments.map((m) => ({ clock: m.clock, done: m.done || taps.has(atField(m)) })) : item.moments;
	};
	const atField = (m: MomentOn) => m.clock ?? 'any';
	/** The time its Done is about now: null while the next is still to come, and on a past day, which is logged whole. */
	const timeNow = (item: Item): MomentOn | null => (data.past ? null : momentNow(timesOf(item), now, data.dayStart));
	/** Still open, with nothing to log until its next time. */
	const between = (item: Item) => !data.past && item.moments.length > 0 && isOpen(statusOf(item.occurrence!)) && !timeNow(item) && timesOf(item).some((m) => !m.done);
	const statusOf = (o: { id: string; status: string }): string => pending[o.id] ?? (isOpen(o.status) ? queuedStatus.get(o.id) : undefined) ?? o.status;
	/** Still to log: due, or on a past day missed (it can be logged after the fact). */
	const isOpen = (st: string) => st === 'due' || st === 'missed';
	/** The last minute of a day that starts at `start`: a past day's timeline ends there, all of it past. */
	const lastMinute = (start: string) => {
		const m = (Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5)) + 1439) % 1440;
		return `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
	};
	/** A past day can only be looked at: further back than Settings allow logging, or past days are off. */
	const locked = $derived(data.past && data.window !== 'ok');

	// A quick-log link answers here: in the band, or as a notice when it could not.
	let notDue = $state<{ text: string; habit?: string } | null>(null);
	$effect(() => {
		const f = data.flash;
		if (!f) return;
		untrack(() => {
			if (f.kind === 'notDue') notDue = f;
			else if (f.kind === 'error') showError(f.text);
			else if (f.kind === 'did' && f.slip) showToast(f.text, undoWith('/?/unslip', { id: f.slip }));
			else if (f.kind === 'did' && f.craving) showToast(f.text, undoWith('/?/uncraving', { id: f.craving }));
			else showToast(f.text, f.kind === 'did' && f.occurrence ? undoWith('/?/undo', { occurrence: f.occurrence, clear: f.clear ? '1' : '' }) : undefined, f.kind === 'did' ? f.occurrence : undefined);
		});
	});

	// Back from a log: say what was logged and offer Undo.
	onMount(() => {
		const id = page.url.searchParams.get('did');
		if (!id) return;
		const clear = page.url.searchParams.get('clear') === '1';
		// Finished short of what counts for this habit: it stays open, and says why.
		const short = page.url.searchParams.get('short');
		const item = data.build.find((b) => b.occurrence?.id === id);
		if (item && short && isOpen(item.occurrence!.status)) showToast(`Saved ${item.name}${item.progress ? `: ${progressText(item.progress)}` : ''}. ${shortOf(short)}`);
		// One of its times, and the day stays open for the next.
		else if (item?.moments.length && isOpen(item.occurrence!.status)) showToast(`Saved ${item.name}. ${momentsText(item.moments, null)}.`);
		else if (item) showToast(`Logged ${item.name}.`, undoWith('/?/undo', { occurrence: id, clear: clear ? '1' : '' }), id);
		const u = new URL(page.url.href);
		u.searchParams.delete('did');
		u.searchParams.delete('clear');
		u.searchParams.delete('short');
		void goto(u, { shallow: true, replace: true });
	});

	/** Logged short of what counts: today it stays open until the day ends; a past day is judged at once. */
	const shortOf = (short: string) =>
		`It counts once it reaches ${short === 'target' ? 'the full target' : 'the Minimum'}, ${data.past ? 'and that day counts as missed until it does' : 'and stays open until the day ends'}.`;
	type Did = { occurrence: string; habit: string; clear: boolean; undo?: string; skipped?: boolean; short?: 'minimum' | 'target'; times?: { time: string; done: boolean }[]; time?: string; left?: LeftOpen[]; nothing?: boolean };
	/** A row's name: it stays put while the row's controls change, so focus waits there. */
	const nameOf = (habitId: string) => `${rowOf(habitId)} :is(a, button).name`;
	/** The group or routine row a row sits in on Today, if any. */
	const parentRow = (b: Item) => (b.parentId ? data.build.find((x) => x.habitId === b.parentId && x.group) : undefined);
	/** A tap that finished the group or routine a row sits in: that one's celebration too, up the tree. */
	function celebrateUp(item: Item) {
		for (let p = parentRow(item); p; p = parentRow(p)) if (p.reward?.celebrate && groupNow(p).status === 'done') celebrate(p.habitId);
	}
	/** After a +1: on the row's +1 while it is there, then its Undo, then its name. */
	async function keepPlusFocus(habitId: string) {
		const row = rowOf(habitId);
		await keepFocus(`${row} button.log-act`);
		await keepFocus(`${row} button.log-undo`);
		await keepFocus(nameOf(habitId));
	}
	/** After a quick action: say what happened and offer Undo. */
	function afterDid(result: ActionResult) {
		if (result.type !== 'success') return;
		const did = result.data?.did as Did | undefined;
		if (!did) return;
		const undo = undoWith('/?/undo', { occurrence: did.occurrence, clear: did.clear ? '1' : '', undo: did.undo ?? '' });
		// A routine with habits still to do inside it: say which, and why (one waits for its time).
		if (did.nothing && did.left?.length) showToast(`Nothing in ${did.habit} to mark yet. ${leftText(did.left)}`);
		else if (did.left?.length) showToast(`Logged ${did.habit}. ${leftText(did.left)}`, undo);
		// One of its times: which, and what comes next.
		else if (did.times) showToast(`Logged ${did.habit}${did.time && did.time !== 'any' ? `, ${did.time}` : ''}. ${momentsText(did.times.map((t) => ({ clock: t.time === 'any' ? null : t.time, done: t.done })), null)}.`, undo);
		// Short of what counts for this habit: it stays open, and says why.
		else if (did.short) showToast(`Logged ${did.habit}. ${shortOf(did.short)}`, undo);
		else {
			const entry = showToast(`${did.skipped ? 'Skipped' : 'Logged'} ${did.habit}${data.past ? `, ${shortDate(data.today)}` : ''}.`, undo, did.occurrence);
			const item = data.build.find((b) => b.occurrence?.id === did.occurrence);
			if (item && !did.skipped) {
				celebrate(item.habitId, entry, undo);
				celebrateUp(item);
			}
		}
		const item = data.build.find((b) => b.occurrence?.id === did.occurrence);
		if (item) void keepFocus(nameOf(item.habitId));
	}
	/**
	 * The row's Undo worked: say so, since the band's line about it goes, and keep focus on the row. Its own Undo puts
	 * the day back as it was (a slip on a past routine would otherwise turn done days into missed for good).
	 */
	function reopened(item: Item, was?: { copy: string }) {
		dismissAbout(item.occurrence!.id);
		// One tap of several on a past day: what is left can still count as done.
		const now = data.build.find((b) => b.habitId === item.habitId);
		const left = now?.occurrence && now.occurrence.status === 'done' ? now : null;
		showToast(left ? `Took back the last change to ${item.name}${left.progress ? `: ${progressText(left.progress)}` : ''}.` : `${item.name} is open again.`, was ? undoWith('/?/restore', was) : undefined);
		void keepFocus(nameOf(item.habitId));
	}
	const undoSubmit =
		(item: Item): SubmitFunction =>
		() =>
		async ({ result, update }) => {
			await update();
			if (result.type === 'success') reopened(item, result.data?.undone as { copy: string } | undefined);
		};
	/** What a finished row's ⋯ holds. On a past day the note is written under the row: a log with Tasks still opens, one without has only the note. */
	const doneWays = (item: Item, st: string): Way[] => {
		const o = item.occurrence!;
		if (pending[o.id]) return [];
		const note = noteWays(item);
		return [
			...(note.length && !o.slotCount ? [] : [{ label: item.group || o.slotCount > 0 || locked ? 'Open the log' : 'Add a note…', href: `/log/${o.id}` }]),
			...note,
			...(!locked && !undoShows(band.entries, o.id, bandHidden()) && (!item.group || item.group.undoable)
				? [{ label: 'Undo', action: '?/undo', fields: { occurrence: o.id }, submit: undoSubmit(item) }]
				: []),
			...(!locked && !data.past && !item.group && o.slotCount > 0 && st === 'done' ? [{ label: 'Clear the log', action: '?/clear', fields: { occurrence: o.id }, submit: clearSubmit(item) }] : [])
		];
	};
	/**
	 * Done on a past day short of its number ("1 of 6 glasses"): any of it counts for that day at once, but there is more
	 * to count, so its row stays where it is and keeps its step.
	 */
	const counting = (b: Item) => {
		const p = data.past && !locked && b.occurrence?.status === 'done' ? b.progress : null;
		return p?.kind === 'amount' && !p.less && isPartial(p);
	};
	/** A tap held until its habit's question is answered (EarlyAsk): what it would have sent, and when. */
	let asking = $state.raw<{ id: string; asks: AsksEarly; now: string; yes: Pick<Way, 'action' | 'fields' | 'submit'> } | null>(null);
	/**
	 * A habit can ask before it is logged long before its time: such a tap waits under its row, and goes through once
	 * answered. A day with something counted already has its answer.
	 */
	const asksFirst =
		(item: Item, submit: SubmitFunction, at?: string | null): SubmitFunction =>
		(input) => {
			const clock = nowTime();
			// One of several times is early or not by its own clock.
			const asks = item.early && at ? { ...item.early, at, part: null } : item.early;
			const p = shownProgress(item);
			if (data.past || !isEarly(asks, clock) || (p?.kind === 'amount' && p.value > 0)) return submit(input);
			input.cancel();
			const go: SubmitFunction = (again) => {
				asking = null;
				return submit(again);
			};
			asking = { id: item.occurrence!.id, asks, now: clock, yes: { action: input.action.search, fields: Object.fromEntries([...input.formData].map(([k, v]) => [k, String(v)])), submit: go } };
		};
	function notYet(item: Item) {
		asking = null;
		void keepFocus(nameOf(item.habitId));
	}
	const quick = (occurrenceId: string, name: string, kind: 'done' | 'skipped' = 'done', at?: MomentOn) =>
		queueable(`${name}`, {
			onQueued: () => {
				// One time of several: the row shows it done by what waits, and stays open for the next.
				if (!at) pending[occurrenceId] = kind;
				showToast(`${kind === 'skipped' ? 'Skipped' : 'Logged'} ${name}${at?.clock ? `, ${at.clock}` : ''}. It will sync when you're back online.`);
				// As online, focus waits on the row's name rather than falling to the page.
				const item = data.build.find((b) => b.occurrence?.id === occurrenceId);
				if (item) void keepFocus(nameOf(item.habitId));
			},
			after: afterDid
		});

	type Counted = { occurrence: string; copy?: string | null; value: number; target: number; unit: string; done: boolean; less?: boolean };
	/** "Water: 5 of 6 glasses." */
	const countedText = (name: string, p: Counted) => {
		const n = (x: number) => String(Math.round(x * 100) / 100);
		return `${name}: ${n(p.value)} of ${p.less ? 'at most ' : ''}${n(p.target)}${p.unit ? ` ${p.unit}` : ''}${p.done && meets(p.value, p.target, !!p.less) ? '. Done!' : '.'}`;
	};
	/** +1 from Today: count one more toward the target, with Undo taking that tap back. */
	const plus = (occurrenceId: string, name: string) =>
		queueable(`${name}`, {
			adds: true,
			// The row counts the tap at once ("5 of 8 glasses") and stays open for the next one.
			onQueued: () => {
				const item = data.build.find((b) => b.occurrence?.id === occurrenceId);
				const p = item ? shownProgress(item) : null;
				showToast(`Counted for ${name}${p ? `: ${progressText(p)}` : ''}. It will sync when you're back online.`);
			},
			after: (result) => {
				if (result.type !== 'success') return;
				const p = result.data?.plus as Counted | undefined;
				if (!p) return;
				retireHint('log-amount');
				const undo = undoWith('/?/plus', { occurrence: p.occurrence, by: '-1', copy: p.copy ?? '' });
				const entry = showToast(countedText(name, p), undo);
				const item = data.build.find((b) => b.occurrence?.id === p.occurrence);
				// Done folds away on a phone: the row that just filled up stands for the hold, so its circle is seen to turn into a ✓.
				if (item && p.done && phone.current) celebrate(item.habitId, entry, undo);
				if (item && p.done) celebrateUp(item);
				// Focus stays on the +1 for the next tap (Enter again counts again); once done, on the row's Undo, else its name.
				if (item) void keepPlusFocus(item.habitId);
			}
		});
	/**
	 * A past day's number, put at what its − and + came to (AmountStepper): one change with one Undo, however many steps it
	 * took. False when the day doesn't hold it, so the box shows what the day does.
	 */
	async function fill(item: Item, to: number): Promise<boolean> {
		const id = item.occurrence!.id;
		const was = shownProgress(item);
		// None of something to reach is what an empty day says already; none of a most is worth saying.
		if (to === 0 && was?.kind === 'amount' && !was.value && !was.less) return false;
		const a = await saveNow('/?/amount', [['occurrence', id], ['value', String(to)]], item.name);
		if (a.kind === 'refused') {
			showError(`Not saved for ${item.name}: ${a.why}`);
			return false;
		}
		if (a.kind === 'later') {
			const p = shownProgress(data.build.find((b) => b.occurrence?.id === id) ?? item);
			showToast(`Counted for ${item.name}${p ? `: ${progressText(p)}` : ''}. It will sync when you're back online.`);
			return true;
		}
		const p = a.data?.plus as Counted | undefined;
		if (p) {
			const undo = p.copy ? undoWith('/?/amount', { occurrence: id, copy: p.copy }) : undefined;
			const entry = showToast(countedText(item.name, p), undo);
			// Full: the row holds its place for a moment, so its − and + don't go from under the finger unseen.
			if (p.done && meets(p.value, p.target, !!p.less)) {
				celebrate(item.habitId, entry, undo);
				celebrateUp(item);
			}
		}
		await refreshAll();
		void keepPlusFocus(item.habitId);
		return true;
	}
	/**
	 * Resisted, now or earlier: said in the band, with Undo. The earlier form closes, and focus waits on the row's name.
	 * Offline it waits in the outbox like a +1: each tap carries its own id, day and time, so it counts once, for the
	 * moment it was tapped, however late it is sent.
	 */
	const resisted =
		(name: string, habitId: string): SubmitFunction =>
		(input) => {
			if (!String(input.formData.get('date') ?? '')) input.formData.set('date', data.today);
			if (!data.past && !String(input.formData.get('time') ?? '')) input.formData.set('time', nowTime());
			return queueable(name, {
				adds: true,
				onQueued: () => {
					earlierOpen = null;
					void keepFocus(nameOf(habitId));
					showToast(`Counted a resisted craving for ${name}. It will sync when you're back online.`);
				},
				after: async (result) => {
					if (result.type === 'error') return void showError(`Not counted: the server didn’t answer, so ${name} has no new resisted craving.`);
					if (result.type === 'success' && result.data?.cravingId) {
						retireHint('log-resisted');
						earlierOpen = null;
						await keepFocus(nameOf(habitId));
						showToast(`Counted a resisted craving for ${name}.`, undoWith('/?/uncraving', { id: String(result.data.cravingId) }));
					}
				}
			})(input);
		};
	/** The day's slips and cravings of a break habit (none when the data has none). */
	const breakDay = (id: string) => data.breakDays?.[id] ?? { slips: [] as DaySlip[], cravings: [] as { id: string; time: string | null }[], with: [] as string[] };
	/** One slip in words: "14:20 · ×2 · At work · Stressed · with friends". */
	const slipText = (sl: DaySlip) =>
		[sl.time, sl.count > 1 ? `×${sl.count}` : '', sl.place, sl.feelingName, sl.withWhom ? (/^alone$/i.test(sl.withWhom) ? 'alone' : `with ${sl.withWhom}`) : '', plainText(sl.notes?.trim().split('\n')[0])].filter(Boolean).join(' · ') || 'No details';
	/** Open the slip form, new or to change one slip; one form open at a time. */
	function openSlip(b: { habitId: string; triggers: { id: string }[] }, sl: DaySlip | null = null) {
		slipOpen = b.habitId;
		slipEdit = sl;
		earlierOpen = null;
		slipDate = data.today;
		slipNote = !!sl?.notes;
		feeling = sl?.feeling && b.triggers.some((t) => t.id === sl.feeling) ? sl.feeling : '';
		// Into view, and read by its name: the form is under the row, on a phone often behind the tab bar.
		void focusOn('form.slip').then(() => document.querySelector('form.slip')?.scrollIntoView({ block: 'nearest' }));
	}
	/** Open the slip form of a habit that was hidden until just now: its row holds its feelings only now. */
	function openSlipOf(habitId: string) {
		const b = data.breaking.find((x) => x.habitId === habitId);
		if (b) openSlip(b);
	}
	/** Close the slip form. Given its row, focus waits on the row's name, as the form's own buttons go with it. */
	function closeSlip(habitId?: string) {
		slipOpen = null;
		slipEdit = null;
		if (habitId) void keepFocus(nameOf(habitId));
	}
	/** Close the earlier form from its own button: focus waits on the row's name. */
	function closeEarlier(habitId: string) {
		earlierOpen = null;
		void keepFocus(nameOf(habitId));
	}
	/** Remove a slip of the day, with Undo that puts it back as it was. With the last one gone, focus waits on the row's name. */
	async function dropSlip(b: { habitId: string; name: string }, sl: DaySlip) {
		const r = await runAction<{ unslipped?: Record<string, unknown> }>('/?/unslip', { id: sl.id });
		if (!r.ok) return void showError(`Not removed: the server didn’t answer, so the slip of ${b.name} is still logged.`);
		if (slipEdit?.id === sl.id) closeSlip();
		showToast(`Removed a slip of ${b.name}${sl.time ? ` at ${sl.time}` : ''}.`, r.data?.unslipped ? undoWith('/?/reslip', { slip: JSON.stringify(r.data.unslipped) }) : undefined);
		await refreshAll();
		void keepFocus(nameOf(b.habitId));
	}
	/** Remove a resisted craving of the day, with Undo that counts it again at its time. */
	async function dropCraving(b: { habitId: string; name: string }, c: { id: string; time: string | null }) {
		const r = await runAction('/?/uncraving', { id: c.id });
		if (!r.ok) return void showError(`Not removed: the server didn’t answer, so the craving of ${b.name} still counts.`);
		showToast(`Removed a resisted craving of ${b.name}${c.time ? ` at ${c.time}` : ''}.`, undoWith('/?/craving', { habit: b.habitId, date: data.today, time: c.time ?? '' }));
		await refreshAll();
		void keepFocus(nameOf(b.habitId));
	}
	/** A break habit's ⋯: log a slip, a craving resisted earlier, and the day's slips and cravings to change or remove. */
	function breakWays(b: { habitId: string; name: string; limit: unknown; triggers: { id: string }[] }): (Way | '-')[] {
		const d = breakDay(b.habitId);
		const when = data.past ? 'that day' : 'today';
		// "Slips today…", "Slips and resisted cravings today…"; a limit's are all "Logged today…".
		const what = !d.slips.length && !d.cravings.length ? '' : b.limit ? 'Logged' : [d.slips.length ? 'Slips' : '', d.cravings.length ? (d.slips.length ? 'resisted cravings' : 'Resisted cravings') : ''].filter(Boolean).join(' and ');
		return [
			{ label: b.limit ? 'Log one…' : 'Log a slip…', onselect: () => (slipOpen === b.habitId && !slipEdit ? closeSlip() : openSlip(b)) },
			{ label: 'Resisted earlier…', onselect: () => ((earlierOpen = earlierOpen === b.habitId ? null : b.habitId), closeSlip()) },
			...(what ? ['-' as const, { label: `${what} ${when}…`, onselect: () => (listOpen = listOpen === b.habitId ? null : b.habitId) }] : [])
		];
	}
	const stepBy = (p: { type: string; unit: string; step: number | null }) => p.step ?? defaultStep(p.type, p.unit, units());
	const stepLabel = (p: { type: string; unit: string; step: number | null }) => {
		const step = stepBy(p);
		return `+${step}${p.unit ? ` ${unitFor(step, p.unit)}` : ''}`;
	};

	// Asked the first time it matters: does a log after midnight still count for yesterday?
	let problem = $state('');
	async function startDay(at: string) {
		problem = await saveSetting({ dayStart: at }, () => ({ dayStart: null }), at === '00:00' ? 'The day starts at midnight.' : `The day starts at ${at}.`);
	}
	// A hint stands once, and goes for good when its thing is done.
	const anyDone = $derived(data.build.some((b) => b.occurrence?.status === 'done'));
	const retire = retireHint;
	$effect(() => {
		if (anyDone && !seenHints().includes('done')) untrack(() => retire('done'));
	});

	// ----- The view: one sentence, and every word of it kept with the view (TS.1, TS.2) -----
	let views = $state(untrack(() => data.views));
	/** The view as it is kept, which its sentence changes. */
	let kept = $state(untrack(() => initialState(data.views, 'today')));
	/** A phone draws the same day as quiet lists: the view as onPhone has it, each row with the one circle that logs it and
	 * a sheet for the rest, and the other lists folded into lines (day-list.css). */
	const phone = readPhone();
	const view = $derived(phone.current ? onPhone(kept) : kept);
	let sentenceBar = $state<ReturnType<typeof ViewSentence>>();
	whenShown(() => {
		if (sentenceBar) return sentenceBar.shownAgain(data.views);
		views = data.views;
		kept = initialState(views, 'today');
	});
	const featureOf: Partial<Record<LineKey, FeatureKey>> = {
		levels: 'levels',
		reframe: 'reframe',
		bundle: 'rewards',
		reward: 'rewards',
		progression: 'progression',
		identities: 'identities'
	};
	const hidden = (f: FeatureKey) => views.hidden.includes(f);
	const featureOn = (k: LineKey) => !(featureOf[k] && hidden(featureOf[k]!));
	/** How much a row says (TS.4): names 0, short 1, open 2, every line 3. Up next is open; a row opened by hand says it all. */
	const RANK = { names: 0, short: 1, open: 2, full: 3 } as const;
	const NEED: Record<LineKey, number> = { cue: 2, headline: 1, levels: 2, bundle: 2, reframe: 3, reward: 3, identities: 3, progression: 3 };
	/** Rows opened with ›, until the page is left: an open row says it all, with its lines' Hide and Show and its Number. */
	const opened = new SvelteSet<string>();
	const rankOf = (id: string) => (opened.has(id) ? 3 : Math.max(RANK[view.rows], id === upNext && view.rows !== 'names' ? 2 : 0));
	/** A kind of line shows on a row: its feature is on, the view keeps it, and the row says that much. */
	const shows = (id: string, k: LineKey, r = rankOf(id)) => featureOn(k) && !view.hide.includes(k) && r >= NEED[k];
	/** An open row lists the hidden kinds too, each with its verb (TS.9). */
	const listed = (id: string, k: LineKey, open = opened.has(id)) => featureOn(k) && (open || shows(id, k));
	/**
	 * A tracker shows its last value unless it has a number of its own; its logs read "logged". A number picked on the
	 * habit's Stats tab shows until the row's own Number picks another; picked for this habit, it shows also where the
	 * view's number is Nothing, as the row's own does, so its Number menu says what the row shows.
	 */
	const headlineOf = (item: Item, tracker = false, r = rankOf(item.habitId), num = view.num) => {
		if (!r) return ''; // names only, and the row not opened
		const own = views.today.headlineFor[item.habitId];
		if (!own && data.headlines[item.habitId]) return data.headlines[item.habitId];
		const kind = headlineKind(own, num, tracker);
		if (kind === 'none') return '';
		return headlineText(kind, item.stats, item.streak, { last: item.last, tracker, perWeek: 'perWeek' in item ? item.perWeek : null });
	};
	const LINE_SAID: Record<LineKey, string> = { cue: 'when and where', headline: 'the number', levels: 'the Minimum', bundle: 'treats', reframe: 'reframe lines', reward: 'jars and savings', identities: 'identities', progression: 'suggestions to raise' };
	/** Hide or show one kind of line in this view, from a row opened with ›. */
	function flipLine(k: LineKey) {
		const off = view.hide.includes(k);
		sentenceBar?.change({ ...kept, hide: off ? kept.hide.filter((x) => x !== k) : [...kept.hide, k] }, `${off ? 'shows' : 'hides'} ${LINE_SAID[k]}`, off ? 'New view' : `Without ${LINE_SAID[k]}`);
	}

	/** Change a Today setting kept for the account (the habit order, folds, one habit's number) here at once, and save it. */
	function setToday(patch: Partial<typeof views.today>): Promise<unknown> {
		const before = views.today;
		views.today = { ...views.today, ...patch };
		return saveLayout({ op: 'patch', today: patch }, () => (views.today = before), () => void setToday(patch));
	}
	const toggleIn = <T,>(list: T[], v: T) => (list.includes(v) ? list.filter((x) => x !== v) : [...list, v]);

	/** `todos-later` is Later under the To-dos, which starts closed: its key says it is open. */
	const folded = (k: string) => views.today.folded.includes(foldKey(k));
	// Stored keys are short and few; a long group name folds by its start.
	const foldKey = (k: string) => k.slice(0, 64);
	const fold = (k: string) => setToday({ folded: toggleIn(views.today.folded, foldKey(k)).slice(-100) });
	/** A move, said once it is saved. */
	const moved = (patch: Partial<typeof views.today>, said: string, undo: () => Promise<unknown>) => void setToday(patch).then((ok) => ok && showToast(said, undo));
	/** A phone's second state: the grips, which a wider screen has in place. */
	let arranging = $state(false);
	/** The sentence reads "in my order", so the order you see is yours: each habit and tracker has its grip (MO). In any other order there is none; picking My order brings them back. A phone has them while it is arranged (its ⋯). */
	const gripped = $derived(inMyOrder(view) && (!phone.current || arranging));
	/** The grips move my order, so a list in another one goes back to it, with Undo in the band. */
	const arrange = (on: boolean) => {
		arranging = on;
		if (on && !inMyOrder(view)) {
			const next = pickedOnPhone(kept, { ...view, sort: 'manual' });
			sentenceBar?.change(next, 'is now in my order on a phone', 'My order');
		}
	};
	/** A list was reordered by its grips: it goes into the one habit order (My order), shared with the Habits page. */
	function reorderHabits(key: string, part: string[], said: string) {
		const was = views.today.order;
		retire('views-order');
		const ids = [...data.build, ...data.tracking, ...data.breaking, ...data.paused, ...data.resting].map((b) => b.habitId);
		moved({ order: mergeOrder([...was, ...ids.filter((id) => !was.includes(id))], movedPart(part, key, sunk)) }, said, keptAs(async () => !!(await setToday({ order: was })), viewStep({ op: 'patch', today: { order: was } })));
		return true;
	}
	/** A habit's own number, from its open row: said in the band, with the Undo that puts back this habit's number only, so numbers picked since stay. */
	function setHeadline(item: { habitId: string; name: string }, v: StatKey | '') {
		const was = views.today.headlineFor[item.habitId] ?? '';
		if (was === v) return;
		const { next, said: own } = ownNumber(views.today.headlineFor, item.habitId, item.name, v);
		// Without a number of its own, a habit with one picked on its Stats tab shows that one.
		const said = v === '' && data.headlines[item.habitId] ? `${item.name} now shows its Stats number.` : own;
		moved({ headlineFor: next }, said, async () => !!(await setToday({ headlineFor: ownNumber(views.today.headlineFor, item.habitId, item.name, was).next })));
	}

	/** Raise or Not yet, from a row: at once, said in the band with Undo; the line goes, so focus waits on the row's name. */
	const answering = new SvelteSet<string>();
	async function answer(a: RaiseAnswer, item: { habitId: string; name: string }, slots: string[] | null = null) {
		if (answering.has(item.habitId)) return;
		answering.add(item.habitId);
		aboutSheet?.close();
		await answerRaise(a, { id: item.habitId, name: item.name }, refreshAll, slots);
		answering.delete(item.habitId);
		void keepFocus(nameOf(item.habitId));
	}

	// The time of day, for "what fits now". Ticks once a minute.
	let now = $state(nowTimeInit());
	function nowTimeInit() {
		return new Date().toTimeString().slice(0, 5);
	}
	onMount(() => {
		const t = setInterval(() => (now = nowTimeInit()), 60_000);
		return () => clearInterval(t);
	});
	const partNames = $derived(data.ranges.map((r) => r.name));
	const currentPart = $derived(partAt(data.ranges, now));
	/** The part of the day it is for. A routine with no time of its own goes by the first habit in it that has one, as by time. */
	const partOf = (b: Item): string | null => {
		const at = placed(b);
		if (at) return at.clock && partAt(data.ranges, at.clock);
		return partOfCue(b);
	};
	/** Where a habit done several times a day stands in it: at the time it is now, else the next to come, else its last. */
	const placed = (b: Item): MomentOn | null => (b.moments.length ? (timeNow(b) ?? timesOf(b).find((m) => !m.done) ?? b.moments.at(-1)!) : null);
	const partOfCue = (b: Item): string | null =>
		b.cue.range ?? (b.cue.time ? partAt(data.ranges, b.cue.time) : ((b.group?.routine && kidsOf(b.habitId).map(partOf).find(Boolean)) || null));
	let showAll = $state(false);

	/** Every habit the view lets through, groups and the habits inside them alike. */
	const filtered = $derived.by(() => {
		if (view.direction === 'break') return [];
		let list = data.build.filter((b) => passes(view, { ...b, direction: 'build' }));
		if (view.status === 'done') list = list.filter((b) => !isOpen(statusOf(b.occurrence!)));
		if (view.sort === 'name') list = [...list].sort((a, b) => a.name.localeCompare(b.name));
		if (view.sort === 'manual') list = manualOrder(list, views.today.order, (b) => b.habitId);
		if (view.sort === 'streak') list = [...list].sort((a, b) => Number(b.atRisk) - Number(a.atRisk));
		return list;
	});
	// A habit whose group is shown sits inside the group's card; the rest stand on their own.
	const shownIds = $derived(new Set(filtered.map((b) => b.habitId)));
	const sorted = $derived(filtered.filter((b) => !b.parentId || !shownIds.has(b.parentId)));
	const kidsOf = (id: string) => filtered.filter((b) => b.parentId === id);
	/** A group's count today, live: habits done offline count at once. */
	const groupNow = (item: Item) => {
		const g = item.group!;
		// A routine marked Done or Skip offline: it shows as marked until it syncs.
		if (g.routine && statusOf(item.occurrence!) !== item.occurrence!.status) return { done: g.done, total: g.total, status: statusOf(item.occurrence!) };
		const kids = data.build.filter((b) => b.parentId === item.habitId && b.occurrence);
		if (!kids.length) return { done: g.done, total: g.total, status: statusOf(item.occurrence!) };
		const day = rollupDay(kids.map((k) => ({ status: statusOf(k.occurrence!) as 'due' | 'done' | 'skipped' | 'missed' })), g, { past: data.past });
		return day ? { done: day.done, total: day.total, status: day.status } : { done: g.done, total: g.total, status: statusOf(item.occurrence!) };
	};
	/** "What fits now" keeps what fits this part of the day, what's still due from earlier, and anything without a time. */
	const timeHidden = $derived.by(() => {
		if (!view.fits || showAll || !currentPart || data.past) return new Set<string>();
		const at = partNames.indexOf(currentPart);
		return new Set(
			sorted
				.filter((b) => {
					const p = partOf(b);
					if (!p || !partNames.includes(p) || p === currentPart) return false;
					const earlier = partNames.indexOf(p) < at;
					return !(earlier && statusOf(b.occurrence!) === 'due');
				})
				.map((b) => b.habitId)
		);
	});
	const isDone = (b: Item) => !isOpen(statusOf(b.occurrence!));
	/** By time: the first slot each group stands in, where its heading keeps its count, time and controls. */
	const homeSlot = $derived.by(() => {
		const m = new Map<string, string>();
		if (tl) for (const sl of [...tl.past, ...(tl.anyTime ? [tl.anyTime] : []), ...tl.ahead]) for (const b of sl.items) if (b.group && !m.has(b.habitId)) m.set(b.habitId, sl.key);
		return m;
	});
	/** Finished, and past its moment in place. A group done by its rule with a habit inside still due isn't: that habit is still to do. */
	const settled = (b: Item): boolean => isDone(b) && !counting(b) && !just.has(b.habitId) && kidsOf(b.habitId).every(settled);
	const shownBuild = $derived.by(() => {
		let list = sorted.filter((b) => !timeHidden.has(b.habitId));
		if (view.done === 'bottom') list = [...list.filter((b) => !settled(b)), ...list.filter(settled)];
		if (view.done === 'collapse' || view.done === 'hide') list = list.filter((b) => !settled(b));
		return list;
	});
	const doneFolded = $derived(view.done === 'collapse' ? sorted.filter((b) => !timeHidden.has(b.habitId) && settled(b)) : []);
	/** Done habits sunk to the end of the list (done at the end), which a move puts back apart from the rest. */
	const sunk = $derived(new Set(view.done === 'bottom' ? shownBuild.filter(settled).map((b) => b.habitId) : []));
	/** A habit's time on the timeline: its cue's, or its anchor's when it is stacked after one. */
	const timeOf = (b: Item, depth = 0): { clock: string | null; label: string | null } => {
		const at = placed(b);
		if (at) return { clock: at.clock, label: at.clock };
		const clock = cueClock(b.cue, data.ranges);
		if (clock) return { clock, label: b.cue.time ?? b.cue.range };
		const anchor = b.afterHabitId && depth < 8 ? data.build.find((x) => x.habitId === b.afterHabitId) : undefined;
		return anchor ? timeOf(anchor, depth + 1) : { clock: null, label: null };
	};
	/**
	 * By time with no groups: the day as a timeline, with a Now line (Today, option B). Null when nothing has a time, so
	 * the list stays as it was. A group's time whose habits are all done follows the done word too (`done`, below).
	 */
	const tl = $derived.by(() => {
		if (view.sort !== 'cue' || view.group !== 'none') return null;
		const items = shownBuild
			.filter((b) => !sunk.has(b.habitId))
			.map((b) => {
				// A routine with a time of its own is done in one go, at that time. Without one, its habits stand at their own
				// times as a group's do (a roster that runs across the day), and a habit with no time at the first habit's.
				const own = timeOf(b);
				const loose = !!b.group?.routine && !own.clock;
				const kids = b.group && (!b.group.routine || loose) ? kidsOf(b.habitId).map((k) => ({ id: k.habitId, ...timeOf(k), done: settled(k) })) : undefined;
				const first = loose ? kidsOf(b.habitId).map((k) => timeOf(k)).find((t) => t.clock) : undefined;
				return { ...b, id: b.habitId, ...(first ?? own), kids };
			});
		const t = timeline(items, data.past ? lastMinute(data.dayStart) : now, data.dayStart, view.done !== 'keep');
		return t.past.length || t.ahead.length ? t : null;
	});
	/**
	 * What is finished, as the done word says: sunk to the end (the timeline's last slot, `doneSlot`) or folded into Done
	 * (`doneFold`), whole habits and, by time, a group's finished time. Hidden, it is in neither.
	 */
	const doneSlot = $derived(
		view.done === 'bottom' && tl && (sunk.size || tl.done.items.length)
			? { ...tl.done, items: [...shownBuild.filter((b) => sunk.has(b.habitId)), ...tl.done.items] }
			: null
	);
	const doneFold = $derived(
		view.done === 'collapse' && (doneFolded.length || tl?.done.items.length)
			? { key: 'done', label: 'Done', items: [...doneFolded, ...(tl?.done.items ?? [])], only: tl?.done.only ?? new Map<string, Set<string>>() }
			: null
	);
	/** The habits a group holds in one slot of the timeline: those at that time, or all of them. */
	const kidsIn = (s: Slot<Item> | undefined, id: string) => kidsOf(id).filter((k) => !s?.only.get(id) || s.only.get(id)!.has(k.habitId));
	const leavesIn = (s: Slot<Item>): Item[] => s.items.flatMap((b) => (b.group ? leavesOf(kidsIn(s, b.habitId)) : [b]));
	/** The one row whose Log stands out: what is stacked on something done, or else the first one due. */
	const upNext = $derived.by(() => {
		if (data.past) return undefined;
		const tops: [Item, Slot<Item> | undefined][] = tl ? [...tl.past, ...(tl.anyTime ? [tl.anyTime] : []), ...tl.ahead].flatMap((s) => s.items.map((b): [Item, Slot<Item>] => [b, s])) : shownBuild.map((b) => [b, undefined]);
		const due = tops.flatMap(([b, s]) => [b, ...kidsIn(s, b.habitId)]).filter((b) => !isDone(b) && !between(b) && !(b.group && !b.group.routine && kidsOf(b.habitId).length));
		return (due.find((b) => b.upNext) ?? due[0])?.habitId;
	});
	/** Whether Up next is on a holder's shelf, at any depth, among the habits it holds in this slot: the holder floats high. */
	const holdsUpNext = (s: Slot<Item> | undefined, id: string): boolean => !!upNext && kidsIn(s, id).some((k) => k.habitId === upNext || holdsUpNext(s, k.habitId));
	const areaOf = (id: string | null) => data.areas.find((a) => a.id === id);
	/** The habits a list stands for: a group or routine counts through the habits inside it, at any depth. */
	const leavesOf = (items: Item[]): Item[] => items.flatMap((b) => (b.group ? leavesOf(kidsOf(b.habitId)) : [b]));
	const groups = $derived(groupBy(shownBuild.map((b) => ({ ...b, part: partOf(b) })), view.group, { areas: data.areas, parts: partNames }));
	/** Break habits the view lets through: in My order too, which every habit shares with the Habits page. */
	const breakingShown = $derived.by(() => {
		if (view.direction === 'build') return [];
		const list = data.breaking.filter((b) => passes(view, { ...b, direction: 'break' }));
		return view.sort === 'manual' ? manualOrder(list, views.today.order, (b) => b.habitId) : list;
	});
	const pausedShown = $derived(view.sort === 'manual' ? manualOrder(data.paused, views.today.order, (b) => b.habitId) : data.paused);
	const restingShown = $derived(view.sort === 'manual' ? manualOrder(data.resting, views.today.order, (b) => b.habitId) : data.resting);
	/** Trackers the view lets through, in its order: by name, or in My order. */
	const trackingShown = $derived.by(() => {
		if (view.direction === 'break') return [];
		const list = data.tracking.filter((b) => passes(view, { ...b, direction: 'build' }));
		if (view.sort === 'name') return [...list].sort((a, b) => a.name.localeCompare(b.name));
		if (view.sort === 'manual') return manualOrder(list, views.today.order, (b) => b.habitId);
		return list;
	});
	const identityNames = $derived([...new Set([...data.build, ...data.breaking].flatMap((b) => b.identities))].sort());
	// Today's own ⋯: a past day, Identities, then Show private habits while any are hidden (TitleLine adds it on every
	// other page).
	const privacyOf = readPrivacy();
	const todayMore = $derived.by(() => {
		const own = [{ label: 'Look ahead', href: '/ahead' }, ...(data.canBackfill ? [{ label: 'Log a past day', href: dayHref(addDays(data.now, -1)) }] : []), ...(!hidden('identities') ? [{ label: 'Identities', href: '/identities' }] : [])];
		const ways = privateWays(privacyOf?.());
		return ways.length && own.length ? [...own, '-' as const, ...ways] : [...own, ...ways];
	});
	// ----- To-dos: things to do once, in a card of their own; never in the count -----
	const todos = $derived(data.todos && shownTodos(data.todos, data.now));
	/** A view that keeps to some habits leaves them out; "habits only" does by name. */
	const todosHere = $derived(!!todos && view.todos && view.direction === 'all' && view.status === 'all' && !view.areas.length && !view.identity);
	/** One is on the card, so what counts and what is done says "habits". */
	const besideTodos = $derived(todosHere && !!todos?.some((t) => isNow(t, data.now)));
	/** The open ones for today: what has no day, or a later one, isn't counted at anyone. */
	const openTodos = $derived(todosHere && todos ? shape(todos, data.now, true).today.filter((t) => !t.doneOn).length : 0);
	/** From the count in the title line to the card, past the habits: on a phone it is below them. */
	async function toTodos() {
		if (folded('todos')) fold('todos');
		// The box at the top goes first: closing it on the way would move the card.
		writing = false;
		await tick();
		const card = document.getElementById('todos');
		card?.focus({ preventScroll: true });
		card?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth' });
	}
	/** The box under the title is open. A phone writes a to-do in the sheet its + opens. */
	let writing = $state(false);
	let writeButton = $state<HTMLButtonElement>();
	const wordsCtx = $derived({ todos: !!data.todos, areas: data.areas, identities: hidden('identities') ? [] : identityNames, parts: data.ranges.length > 0, breaking: data.breaking.length > 0, identitiesOn: !hidden('identities') });
	const wordsOf = $derived(phone.current ? phoneWords : todayWords);
	const words = $derived(wordsOf(kept, wordsCtx));
	/** A phone says when the view leaves habits out, as its sentence is in the ⋯. */
	const narrowed = $derived(phone.current && !['scope:all', 'scope:habits'].includes(words[0].value));
	// Counted as the days block and History count a day.
	const dueLeaves = $derived(countedRows(data.build));
	const doneCount = $derived(dueLeaves.filter(isDone).length);
	/**
	 * The day's [done, due] as the days block and History count it: a skip is neither. A past day takes the block's own
	 * count, which also holds habits archived since.
	 */
	const dayCount = $derived((data.past ? data.block?.counts?.[data.today] : null) ?? statusCount(dueLeaves.map((b) => statusOf(b.occurrence!))));
	const skippedCount = $derived(dueLeaves.filter((b) => statusOf(b.occurrence!) === 'skipped').length);
	const countText = $derived(
		!dayCount[1] ? `${skippedCount} skipped` : `${dayCount[0]} of ${dayCount[1]} ${besideTodos && !phone.current ? 'habits ' : ''}done${skippedCount ? ` · ${skippedCount} skipped` : ''}`
	);
	/** Everything due is done or skipped. */
	const allDone = $derived(dueLeaves.length > 0 && doneCount === dueLeaves.length && view.direction !== 'break');
	/** A word of the sentence lets less through: what fits now, only what to build, to break or is done, an Area, an identity. */
	const filtering = $derived(view.fits || view.direction !== 'all' || view.status === 'done' || view.areas.length > 0 || !!view.identity);
	/** There is something that day (due, Breaking or tracked), and the sentence's filters let none of it through. */
	const nothingShown = $derived(
		filtering &&
			data.build.length + data.breaking.length + data.tracking.length > 0 &&
			!shownBuild.length &&
			!doneFolded.length &&
			!breakingShown.length &&
			!trackingShown.length &&
			!timeHidden.size &&
			!allDone
	);
	/** No habit at all on this day, in any list: Today is the start. */
	const noHabits = $derived(!data.build.length && !data.tracking.length && !data.resting.length && !data.breaking.length && !data.paused.length && !data.later.length);
	/** The line under the title then, one of a few, picked once a visit. */
	const emptyLine = untrack(() => exFill(pick(EMPTY_TODAY_LINES, turnNow(), 'today-empty')));
	/** Nothing is due today: the habit due next, to say when it is. */
	const nextUp = $derived(data.past || data.build.length ? null : (data.resting.filter((r) => r.nextDue).sort((a, b) => a.nextDue!.localeCompare(b.nextDue!))[0] ?? null));

	// ----- The date opens the days block (TS.5) -----
	let strip = $state(false);
	/** From 64rem the side column holds the days block, always shown (TS.11). */
	// The server draws what this browser said last time (#lib/wide.ts); in the browser the screen itself answers.
	// svelte-ignore state_referenced_locally
	const wide = wideQuery(data.wide);
	// One at a time, under the sentence: 'done' while something is due, then the view's own (its words, a row's ›, the
	// grips, a view of its own), and 'days' while the days block is on screen. The view's first look, a short tour, comes
	// once 'done' is dealt with, while Today has no view of its own; nothing else stands while it does.
	const seen = $derived(seenHints());
	const dueNow = $derived(data.build.some((b) => b.occurrence?.status === 'due'));
	const savedToday = $derived(views.saved.some((s) => s.page === 'today'));
	const tourWhen = $derived(!data.past && !savedToday && (!dueNow || seen.includes('done')));
	const touring = $derived(tourWhen && hintNow(seen, ['views-today']) === 'views-today');
	/** A habit counted toward one number is still open: its + has a hint of its own. */
	const amountOpen = $derived(!locked && filtered.some((b) => b.progress?.kind === 'amount' && isOpen(statusOf(b.occurrence!)) && !pending[b.occurrence!.id]));
	const hintIds = $derived<HintId[]>([
		...(dueNow ? ['done' as const] : []),
		'views-sentence',
		...(amountOpen ? ['log-amount' as const] : []),
		...(shownBuild.length || trackingShown.length ? ['views-open-row' as const] : []),
		...(gripped && shownBuild.length + breakingShown.length + trackingShown.length >= 3 ? ['views-order' as const] : []),
		...(wide.current || strip ? ['days' as const] : []),
		...(savedToday ? [] : ['views-keep' as const])
	]);
	// The tour's first step says what the sentence's hint says: done with one, done with both.
	$effect(() => {
		if (seen.includes('views-today') && !seen.includes('views-sentence')) untrack(() => retire('views-sentence'));
	});
	/** Prepare for tomorrow, Paused and Not due today: at the end, each list under its own heading. */
	const later = $derived((data.prep.length > 0 && !hidden('prep')) || data.paused.length > 0 || data.resting.length > 0 || data.later.length > 0);

	// "Yesterday wasn't logged": hidden on this device until the next day, once dismissed.
	const yesterday = $derived(addDays(data.today, -1));
	const weekdayLong = dayFormat({ weekday: 'long' });
	const yesterdayName = $derived(weekdayLong(yesterday));
	let nudgeHiddenFor = $state<string | null>(null);
	onMount(() => {
		try {
			nudgeHiddenFor = localStorage.getItem('nudge-hidden');
		} catch {
			/* storage blocked */
		}
	});
	function hideNudge() {
		nudgeHiddenFor = yesterday;
		try {
			localStorage.setItem('nudge-hidden', yesterday);
		} catch {
			/* storage blocked */
		}
	}

	const wholeDay = dayFormat({ weekday: 'long', day: 'numeric', month: 'long' });
	const dayMonth = dayFormat({ day: 'numeric', month: 'long' });
	const weekdayShort = dayFormat({ weekday: 'short' });
	const weekdayAndDate = dayFormat({ weekday: 'long', day: 'numeric', month: 'short' });
	/** How far back the day shown is: 0 on Today. */
	const ago = $derived(data.past ? daysBetween(data.today, data.now) : 0);
	/** The title: Today, Yesterday, or the weekday of a day further back. */
	const title = $derived(!ago ? 'Today' : ago === 1 ? 'Yesterday' : weekdayLong(data.today));
	const dateLabel = $derived(
		ago > 1 ? `${dayMonth(data.today)} · ${ago} days ago` : wholeDay(data.today)
	);
	const prevDay = $derived(addDays(data.today, -1));
	const nextDay = $derived(addDays(data.today, 1));
	/** Today, or Today with a date. */
	const dayHref = (d: string) => (d >= data.now ? '/' : `/?day=${d}`);
	const plural = (n: number, word: string) => `${n} ${word}${n === 1 ? '' : 's'}`;
	const shortDate = dayFormat({ weekday: 'short', day: 'numeric', month: 'short' });
	const shortest = dayFormat({ day: 'numeric', month: 'short' });
	/** "tomorrow, Nov 28", or the day and date further off ("Mon, Nov 30"): when a card that isn't for today is for. */
	const dueWhen = (d: string) =>
		d === addDays(data.today, 1) ? `tomorrow, ${shortest(d)}` : shortDate(d);
	const limiting = $derived(data.breaking.some((b) => b.limit));
	const nowTime = () => new Date().toTimeString().slice(0, 5);
	const levelName = { minimum: 'Minimum', target: 'Target', stretch: 'Stretch' } as const;

	type Item = (typeof data.build)[number];
	const cueLine = (c: Item['cue']) =>
		[c.after ? `after ${c.after}` : null, c.time ?? c.range, c.place].filter(Boolean).join(' · ');
	/** Its when and where; the times of one done several times a day are said by themselves (timesText). */
	const cueOf = (item: Item): Item['cue'] => (item.moments.length ? { ...item.cue, time: null, range: null } : item.cue);
	/** "20:00, 1 of 2 done": which time its Done is about, and how many are logged. A finished day says it only when some are not. */
	const timesText = (item: Item, st: string): string | null => {
		const times = timesOf(item);
		if (!times.length || st === 'skipped') return null;
		if (isOpen(st)) return momentsText(times, timeNow(item));
		const n = times.filter((m) => m.done).length;
		return n && n < times.length ? `${n} of ${times.length} times` : null;
	};
	/** A private habit while they are hidden, in any of Today's lists (src/lib/server/withhold.ts lockToday): its scramble and its one-press log. */
	const isLocked = (item: object) => 'locked' in item && item.locked === true;
	/** Private habits shown on this sign-in: their rows say Private. */
	const privateShown = $derived(new Set(data.privacy?.ids));
	/** A shown private habit's name: the moment they show, it decodes from its scramble (#lib/private/decode.ts). */
	const decodes = (habitId: string) => (privateShown.has(habitId) ? '' : undefined);
	/** What a control or a screen reader calls a row: a hidden private habit is "Private habit", never its scramble. */
	const calledAs = (item: { name: string }) => (isLocked(item) ? LOCKED_NAME : item.name);
	/** A hidden habit to break: whether it keeps a limit, so its ⋯ says Log one… (lockedBreakRow keeps only that). */
	const limitedOf = (b: Breaking) => ('limited' in b ? b.limited : !!b.limit);
	/** The focus timer on this log (#lib/focus): what its clock is doing, while a session is under way on it. */
	const timerOn = (occurrence: string) => {
		const c = timer.clock;
		if (!c || c.aim?.occurrence !== occurrence || c.status === 'idle') return null;
		return c.status === 'paused' ? 'Focus paused' : c.status === 'ready' ? 'Round ready' : c.phase === 'focus' ? 'Focusing' : 'On a break';
	};
	/**
	 * A habit whose log takes minutes, today: its ⋯ starts the focus timer on it (Open the timer while it is already
	 * on it). A past day, a day only looked at and a hidden private habit have none.
	 */
	const timerWays = (item: Item): Way[] => {
		const o = item.occurrence;
		if (!o || !item.timed || data.past || locked || isLocked(item) || item.group) return [];
		const t = item.timed;
		const aim = { habitId: item.habitId, occurrence: o.id, date: data.today, name: item.name, private: privateShown.has(item.habitId), value: t.value, target: t.target, unit: t.unit, parts: t.parts, splitBy: t.splitBy };
		return [{ label: timerOn(o.id) ? 'Open the timer' : 'Focus on this', onselect: () => focusTimerOn(aim) }];
	};
	const withTimer = (item: Item, ways: (Way | '-')[]): (Way | '-')[] => {
		const t = timerWays(item);
		return t.length && ways.length ? [...t, '-', ...ways] : [...t, ...ways];
	};
	const meta = (item: Item, r = rankOf(item.habitId)) => {
		const o = item.occurrence!;
		const st = item.group ? groupNow(item).status : statusOf(o);
		if (isLocked(item)) return [doneWhen(item, st), 'Private', timesText(item, st) ?? cueOf(item).time ?? cueOf(item).range].filter(Boolean).join(' · ');
		const g = item.group ? groupNow(item) : null;
		const progress = shownProgress(item);
		const open = r >= 2;
		const says = r >= 1;
		return [
			timerOn(o.id),
			says ? doneWhen(item, st) : null,
			// Tapped offline: it shows as done (or counted) at once, and says it still waits to reach the server.
			waiting.finished.has(o.id) || numberWaits(o.id) ? 'Waits to sync' : null,
			open && view.group !== 'area' ? areaOf(item.areaId)?.name : null,
			timesText(item, st),
			st === 'due' && item.inProgress && !item.moments.length ? (item.countsAlready ? 'Counts already' : 'In progress') : null,
			says && item.multiVariant ? o.variantName : null,
			g?.total ? rollupText(g, item.group!.target) : null,
			says && progress && !item.moments.length && st !== 'skipped' && (st === 'due' || isPartial(progress)) ? progressText(progress) : null,
			shows(item.habitId, 'cue', r) && !cueListed(item) ? cueLine(cueOf(item)) : says ? (cueOf(item).time ?? cueOf(item).range) : null,
			headlineOf(item, false, r),
			privateShown.has(item.habitId) ? 'Private' : null
		]
			.filter(Boolean)
			.join(' · ');
	};
	/**
	 * When it was done: the time that day, or the day it was done when that was earlier (a week's habit done on Monday).
	 * A past day logged after the fact says when it was entered, so it doesn't read as counted for that day. A past
	 * day's miss says so.
	 */
	const doneWhen = (item: Item, st: string) => {
		// A day only looked at says Missed in the control's place already.
		if (st === 'missed') return locked ? null : 'Missed';
		const at = item.occurrence?.doneAt;
		if (st !== 'done' || !at || item.group) return null;
		if (at.date === data.today) return `Done ${at.time}`;
		return at.date > data.today ? `Done, entered ${shortDate(at.date)}` : `Done ${shortDate(at.date)}`;
	};
	/**
	 * An open row lists its when and where among its lines, with Hide or Show, instead of in its meta: a habit's always, a
	 * group's while this view hides it, so a hidden when and where (and Breaking's if-then plan with it) can come back.
	 */
	const cueListed = (item: Item, open = opened.has(item.habitId)) => open && !!cueLine(cueOf(item)) && (!item.group || view.hide.includes('cue'));
	type Breaking = (typeof data.breaking)[number];
	/** A Breaking row's one line: its limit's count, the days it has held, and what was resisted; `whole` adds the longest run. */
	const breakMeta = (b: Breaking, whole: boolean) =>
		[
			// A limit down to 0 allows none, so "0 of 0" counts nothing: only a slip is said.
			b.limit && (b.limit.max > 0 || b.limit.used > 0)
				? `${b.limit.max > 0 ? `${b.limit.used} of ${b.limit.max}` : b.limit.used} ${b.limit.period === 'week' ? (data.past ? 'that week' : 'this week') : data.past ? 'that day' : 'today'}${b.limit.hours ? `, ${hoursWords(b.limit.hours)}` : ''}`
				: null,
			b.limit?.closed ? `none allowed ${data.past ? 'that day' : 'today'}` : null,
			`${plural(b.days, b.limit?.period === 'week' ? 'week' : 'day')}${b.limit ? ' within limit' : ''}`,
			b.limit || !whole ? null : `longest ${plural(b.longest, 'day')}`,
			b.slippedToday && !b.limit ? `${b.slippedToday} ${data.past ? 'that day' : 'today'}` : null,
			b.resistedThisWeek ? `resisted ${b.resistedThisWeek}× ${data.past ? 'that week' : 'this week'}` : null
		]
			.filter(Boolean)
			.join(' · ');
	/** An urge let pass, now: one tap. */
	const resistedWay = (b: Breaking): Way => ({ label: 'Resisted', action: '?/craving', fields: { habit: b.habitId, ...(data.past ? { date: data.today } : {}) }, submit: resisted(b.name, b.habitId) });
	type Resting = (typeof data.resting)[number];
	const restMeta = (item: Resting) => [item.nextDue ? `Due ${dueWhen(item.nextDue)}${item.nextVariant ? `: ${item.nextVariant}` : ''}` : item.ended ? `Ended ${dueWhen(item.ended)}` : '', item.streak].filter(Boolean).join(' · ');
	/** What a Breaking row's slips cost: this month, and what was saved so far. Hidden with jars and savings. */
	const costLine = (b: Breaking) =>
		b.cost && !hidden('cost') ? `Slips this month cost ${money(b.cost.month, b.cost.unit)}${b.cost.saved !== null ? ` · saved ${money(b.cost.saved, b.cost.unit)} so far` : ''}` : '';
	/**
	 * The lines of a Breaking row the view can hide: its if-then plan (it goes with when and where), its reframe line, its
	 * identities and what its slips cost. An open row lists each with Hide or Show, so a hidden one comes back from the
	 * row as a habit's does.
	 */
	const breakLines = (b: Breaking) => {
		const plan = b.ifThen;
		const out: { k: LineKey; text: string }[] = [];
		if (plan && (plan.then || plan.habit) && !hidden('ifThen')) out.push({ k: 'cue', text: `If I ${plan.when || 'feel the urge'}, I will ${[plan.then, plan.habit].filter(Boolean).join(' or ')}.` });
		if (b.reframe && featureOn('reframe')) out.push({ k: 'reframe', text: b.reframe });
		if (b.identities.length && featureOn('identities')) out.push({ k: 'identities', text: b.identities.join(' · ') });
		if (costLine(b)) out.push({ k: 'reward', text: costLine(b) });
		return out;
	};
	/** The lines under a row's meta, as much as the view and the row say (TS.4); an open row lists the hidden kinds too (listed). */
	const rowLines = (item: Item, st: string, open = opened.has(item.habitId)) => {
		const o = item.occurrence!;
		const out: { k: LineKey; text: string }[] = [];
		if (cueListed(item, open)) out.push({ k: 'cue', text: cueLine(cueOf(item)) });
		if (item.levels?.minimum && st === 'due') out.push({ k: 'levels', text: `Minimum: ${item.levels.minimum}` });
		if (item.bundle) out.push({ k: 'bundle', text: `${item.bundle.strict ? (o.status === 'done' ? 'Earned' : 'After this') : 'Pair with'}: ${item.bundle.reward}` });
		if (item.reframe) out.push({ k: 'reframe', text: item.reframe });
		if (item.reward?.jar) out.push({ k: 'reward', text: `Jar: ${money(item.reward.jar.total, item.reward.jar.unit)}${item.reward.jar.goal ? ` toward ${item.reward.jar.goal}` : ''}` });
		if (item.identities.length) out.push({ k: 'identities', text: item.identities.join(' · ') });
		return out.filter((l) => listed(item.habitId, l.k, open));
	};
	/**
	 * Opening the row changes it, so it has a ›. A habit's open row has its Number; a group or routine has none, so it opens
	 * only when it would then list a line with its Hide or Show, or say more than it does now.
	 */
	const opens = (item: Item, st: string) =>
		!item.group ||
		opened.has(item.habitId) ||
		rowLines(item, st, true).length > 0 ||
		(!!item.progression && st === 'due' && featureOn('progression')) ||
		meta(item, 3) !== meta(item);
	/** Finished, in words: "Done at Minimum". */
	const ended = (item: Item) => {
		const st = item.group ? groupNow(item).status : statusOf(item.occurrence!);
		if (st === 'done') return `Done${item.levels || (item.group && item.occurrence?.level === 'minimum') ? ` at ${levelName[item.occurrence?.level ?? 'target']}` : ''}`;
		return st === 'skipped' ? 'Skipped' : null;
	};
	/** What a finished row's control says (option B): the level it was logged at where levels count, else Done; or Skipped. */
	const doneWord = (item: Item, st: string) =>
		st === 'skipped' ? 'Skipped' : item.levels || (item.group && item.occurrence?.level === 'minimum') ? levelName[item.occurrence?.level ?? 'target'] : 'Done';
	// ----- A past day's note, where its row stands: the log's ?/note keeps it, so the day stays done, skipped or missed -----
	/** The log whose note is open under its row. */
	let noting = $state<string | null>(null);
	/** Each note as typed on this visit, over the one the day was loaded with. */
	const notesNow = $state<Record<string, string>>({});
	const noteOf = (id: string) => notesNow[id] ?? data.notes?.[id] ?? '';
	function openNote(id: string) {
		notesNow[id] ??= data.notes?.[id] ?? '';
		noting = id;
		void focusOn(`[data-note="${CSS.escape(id)}"] textarea`);
	}
	function closeNote(habitId: string) {
		noting = null;
		void keepFocus(nameOf(habitId));
	}
	/** On a past day that can still change, a habit's ⋯ adds a note to its log, or changes it; what is logged stays. */
	const noteWays = (item: Item): Way[] =>
		data.past && !locked && !item.group && item.occurrence
			? [{ label: noteOf(item.occurrence.id).trim() ? 'Change the note…' : 'Add a note…', onselect: () => openNote(item.occurrence!.id) }]
			: [];

	/** Start early: said in the band, with Undo (Not today). */
	const startedEarly: SubmitFunction = () => async ({ result, update }) => {
		await update();
		if (result.type !== 'success' || !result.data?.early) return;
		const e = result.data.early as { occurrence: string; habit: string };
		showToast(`Started ${e.habit} early: it is on today's list.`, undoWith('/?/unearly', { occurrence: e.occurrence }));
	};
	/** Not today: the early start goes back to resting, with Undo that starts it early again. */
	const notToday: SubmitFunction = () => async ({ result, update }) => {
		await update();
		if (result.type !== 'success' || !result.data?.notToday) return;
		const n = result.data.notToday as { habit: string; variant: string; name: string };
		showToast(`${n.name} isn't started early any more.`, undoWith('/?/early', { habit: n.habit, variant: n.variant }));
	};
	/** Its step toward its one number ("+1 glass", "+5 min"), or null. */
	const stepOf = (item: Item): Way | null => {
		const p = item.progress?.kind === 'amount' && !pending[item.occurrence!.id] ? item.progress : null;
		return p && { label: stepLabel(p), action: '?/plus', fields: { occurrence: item.occurrence!.id }, submit: asksFirst(item, plus(item.occurrence!.id, item.name)) };
	};
	/**
	 * A past day's row that counts a step at a time: its number, for the − and + that stand in the +1's place there. The day
	 * is over, so what it came to is known, and filled in in one go. Null for every other row.
	 */
	const fillOf = (item: Item, st: string) => {
		if (!data.past || locked || !(counting(item) || (isOpen(st) && waysOf(item).act.action === '?/plus'))) return null;
		const p = shownProgress(item);
		return p?.kind === 'amount' ? p : null;
	};
	/**
	 * The ways to log a habit done several times a day: Done is the time it is now, ⋯ has the others. While the next is still
	 * to come there is nothing to press but ⋯, so a second tap after the morning's never logs the evening's. A past day is
	 * logged whole. Once one is logged the day isn't skipped any more: at its end it counts as far as it came.
	 */
	function waysOfTimes(item: Item, skip: Way): { act: Way; ways: (Way | '-')[]; waits?: boolean } {
		const o = item.occurrence!;
		const times = timesOf(item);
		const cur = timeNow(item);
		const at = (label: string, m: MomentOn | null, level?: Level): Way => ({
			label,
			action: '?/quick',
			fields: { occurrence: o.id, at: m ? atField(m) : 'all', ...(level ? { level } : {}) },
			submit: asksFirst(item, quick(o.id, item.name, 'done', m ?? undefined), m?.clock)
		});
		const wait = between(item);
		const button: Level | null = item.logButton === 'minimum' && item.levels && featureOn('levels') ? 'minimum' : null;
		const log: Way = { label: 'Log', href: `/log/${o.id}` };
		const done = at(button ? levelName[button] : 'Done', cur, button ?? undefined);
		const act: Way = wait ? { label: `${times.filter((m) => m.done).length} of ${times.length}`, onselect: () => void openAbout('day', item.habitId) } : item.logButton === 'log' ? log : done;
		const others = times.filter((m) => !m.done && m !== cur).map((m) => at(`${m.clock && !data.past && dayOrder(m.clock, data.dayStart) > dayOrder(now, data.dayStart) ? 'Done early' : 'Done'}: ${momentWord(m.clock)}`, m));
		const levels = item.levels && featureOn('levels') && !wait ? (['minimum', 'target', 'stretch'] as const).filter((l) => l !== (button ?? 'target')).map((l) => ({ ...at(levelName[l], cur, l), value: item.levels![l] })) : [];
		return {
			act,
			ways: [...(act === log ? [{ ...done, label: cur ? `Done: ${momentWord(cur.clock)}` : 'Done: all' }] : []), ...others, ...levels, ...(act === log ? [] : [{ ...log, label: 'Open the log' }]), ...noteWays(item), ...(times.some((m) => m.done) ? [] : ['-' as const, skip])],
			waits: wait
		};
	}
	/** The usual way to log a habit, and the others. */
	function waysOf(item: Item): { act: Way; ways: (Way | '-')[]; waits?: boolean } {
		const o = item.occurrence!;
		const fields = { occurrence: o.id };
		const log = asksFirst(item, quick(o.id, item.name));
		// Started early with nothing in it yet: Not today takes the start back, where a Skip would use up the rotation's turn.
		const skip: Way = item.startedEarly
			? { label: 'Not today', action: '?/unearly', fields, submit: notToday }
			: { label: data.past ? 'Skip' : 'Skip today', action: '?/skip', fields, submit: quick(o.id, item.name, 'skipped') };
		if (item.moments.length) return waysOfTimes(item, skip);
		if (item.group) return { act: { label: 'Start', href: `/log/${o.id}` }, ways: [{ label: 'Mark all done', action: '?/done', fields, submit: log }, '-', skip] };
		// On a past day the note is written under the row (noteWays); today a habit with nothing to fill in has its level
		// and note on the log screen.
		const note = noteWays(item);
		const details: Way[] =
			!o.slotCount && note.length ? note : [{ label: !o.slotCount ? 'Add a note…' : item.progress?.kind === 'amount' && o.fieldCount <= 1 && !data.past ? 'Add an amount…' : 'Open the log', href: `/log/${o.id}` }, ...note];
		const post = o.slotCount ? '?/quick' : '?/done';
		// A past day nothing is logged on yet can be logged as another of its Variants (done another way that day): Log opens
		// one with Tasks, Done logs one with nothing to fill in. A log holding anything, missed or not, keeps its Variant.
		const others = data.past && item.multiVariant && !data.logged?.includes(o.id) ? (data.variants?.[item.habitId] ?? []).filter((v) => v.name !== o.variantName) : [];
		const variants: (Way | '-')[] = others.length
			? [
					...others.map((v): Way => (v.slotted ? { label: `Log ${v.name}…`, action: '?/open', fields: { habit: item.habitId, date: data.today, variant: v.id }, submit: openSubmit(item.name, false) } : { label: `Done as ${v.name}`, action: '?/open', fields: { habit: item.habitId, date: data.today, variant: v.id, done: '1' }, submit: log })),
					'-'
				]
			: [];
		// A number to reach counts a step (the +1) unless the habit picked another button.
		const toReach = item.progress?.kind === 'amount' && !pending[o.id] ? item.progress : null;
		const amount = !!toReach;
		const usual = usualWay({ inProgress: item.inProgress, button: item.logButton, canRepeat: item.canRepeat, amount, levels: !!item.levels && featureOn('levels') });
		const onButton: Level | null = o.slotCount && (usual === 'minimum' || usual === 'target') ? usual : null;
		// The levels in ⋯ log one in a tap; the one on the button isn't said twice.
		const levels: Way[] =
			item.levels && featureOn('levels') && !item.inProgress && (o.slotCount === 0 || onButton || item.canRepeat)
				? (['minimum', 'target', 'stretch'] as const).filter((l) => l !== onButton).map((l) => ({ label: levelName[l], value: item.levels![l], action: post, fields: { ...fields, level: l }, submit: log }))
				: [];
		const rest = [...variants, ...levels, ...details, '-' as const, skip];
		const step: Way[] = toReach ? [stepOf(item)!] : [];
		const same: Way[] = item.canRepeat ? [{ label: 'Same as last', action: '?/same', fields, submit: log }] : [];
		if (usual === 'step') return { act: step[0], ways: rest };
		if (o.slotCount) {
			if (usual === 'resume') return { act: { label: 'Resume', href: `/log/${o.id}` }, ways: [...note, ...(note.length ? ['-' as const] : []), skip] };
			// A level on the button logs its plan in one tap: Done is the Target, Minimum the Minimum's.
			if (onButton) return { act: { label: onButton === 'target' ? 'Done' : levelName[onButton], action: '?/quick', fields: onButton === 'target' ? fields : { ...fields, level: onButton }, submit: log }, ways: [...step, ...same, ...rest] };
			if (usual === 'same') return { act: same[0], ways: [...step, ...rest] };
			return { act: { label: 'Log', href: `/log/${o.id}` }, ways: [...step, ...same, ...variants, ...levels, ...note, ...(levels.length || note.length || same.length || step.length ? ['-' as const] : []), skip] };
		}
		return { act: { label: 'Done', action: '?/done', fields, submit: log }, ways: rest };
	}

	/**
	 * Log on a day a habit has no log: Done logs it here, offline too (it waits); Log opens the full log, and with no answer
	 * says so where it stands.
	 */
	const openSubmit =
		(name: string, plain: boolean, hint?: HintId): SubmitFunction =>
		(input) => {
			if (hint) retireHint(hint);
			if (plain) return queueable(name, { onQueued: () => showToast(`Logged ${name}. It will sync when you're back online.`), after: afterDid })(input);
			return async ({ result, update }) => {
				if (result.type === 'error') return void showError(`Not opened: the server didn’t answer, so ${name} has no log yet.`);
				await update();
			};
		};
	/**
	 * A habit's log on a day it has none (a tracker's, or a day it wasn't due): Done when there is nothing to fill in, else
	 * Log, which opens the full log; its Variants beside it when it has several, each with Done or Log by what it holds.
	 */
	function openWays(item: { habitId: string; name: string; locked?: boolean; plain?: boolean }, hint: 'log-extra' | 'log-tracker'): { act: Way; ways: Way[] } {
		const vs = data.variants?.[item.habitId] ?? [];
		// A hidden one says what its own row keeps (withhold.ts lockToday): its Variants and what it holds aren't sent.
		const plain = isLocked(item) ? !!item.plain : !!data.plain?.includes(item.habitId);
		const fields = { habit: item.habitId, date: data.today };
		return {
			// A day it isn't due says so on the button, so a stray tap on a weekly shot doesn't read as the usual Done.
			act: { label: plain ? (hint === 'log-extra' ? 'Done anyway' : 'Done') : 'Log', action: '?/open', fields: plain ? { ...fields, done: '1' } : fields, submit: openSubmit(item.name, plain, hint) },
			ways: vs.map((v) => ({ label: `${v.slotted ? 'Log' : 'Done'}: ${v.name}`, action: '?/open', fields: { ...fields, variant: v.id, ...(v.slotted ? {} : { done: '1' }) }, submit: openSubmit(item.name, !v.slotted, hint) }))
		};
	}
	/** Clear the log, from a finished row's ⋯: said in the band, with the Undo that puts the log back as it was. */
	const clearSubmit =
		(item: Item): SubmitFunction =>
		() =>
		async ({ result, update }) => {
			if (result.type === 'error') return void showError(`Not cleared: the server didn’t answer, so ${item.name} keeps its log.`);
			await update();
			const c = result.type === 'success' ? (result.data?.cleared as { occurrence: string; habit: string; copy: string } | undefined) : undefined;
			if (!c) return;
			dismissAbout(c.occurrence);
			dropClocksOf(c.occurrence);
			// Refused when the day was logged again since: the band says so, and what is logged now stays.
			showToast(`Cleared the log of ${c.habit}. It is open again.`, keptAs(async () => {
				const r = await runAction('/?/restore', { copy: c.copy });
				return r.ok || (r.error ?? false);
			}, { action: '/?/restore', fields: { copy: c.copy } }));
			void keepFocus(nameOf(item.habitId));
		};
	/**
	 * One hint at a time beside the day: the open slip form's, then Breaking's, Tracking's and the end lists' (each in its
	 * own section, so none stack).
	 */
	const sideHint = $derived(
		!phone.current && hintNow(seenHints(), [
			...(slipOpen && !slipEdit ? (['log-slip-details'] as const) : []),
			...(breakingShown.length ? (['log-resisted'] as const) : []),
			...(trackingShown.length && !locked ? (['log-tracker'] as const) : []),
			...(data.resting.length && !locked && later && view.direction === 'all' && !view.fits ? (['log-extra'] as const) : [])
		])
	);
	/** The day note while it is off: turned on from the end of Today, with Undo. */
	let dayNoteWhy = $state('');
	async function addDayNote() {
		const why = await saveSetting({ dayNote: true }, () => ({ dayNote: false }), 'The day note is on, at the end of Today. Settings › Day note turns it off.');
		dayNoteWhy = why === NO_ANSWER ? 'Not turned on: the server didn’t answer, so the day note is still off.' : why;
	}

	// ----- A phone: a row's circle, its sheet, and the lists folded into lines -----
	/** The row whose sheet is open, by its list. It stays set as the sheet closes, so nothing changes under it. */
	type Where = 'day' | 'breaking' | 'tracking' | 'resting';
	let about = $state<{ in: Where; id: string } | null>(null);
	let aboutSheet = $state<ReturnType<typeof LogSheet>>();
	async function openAbout(list: Where, id: string) {
		about = { in: list, id };
		retire('phone-row');
		await tick();
		aboutSheet?.show();
	}
	/** A list's own number on a row, or in its sheet, which says it whether or not the rows do. */
	const numberOf = (item: Item | (typeof data.tracking)[number], tracker = false) => headlineOf(item as Item, tracker, 1, kept.num === 'none' ? 'streak' : kept.num);
	const undoWay = (item: Item): Way | undefined => {
		const o = item.occurrence!;
		if (locked || pending[o.id] || (item.group && !item.group.undoable)) return undefined;
		const held = just.get(item.habitId)?.undo;
		return held ? { label: 'Undo', onselect: held } : { label: 'Undo', action: '?/undo', fields: { occurrence: o.id }, submit: undoSubmit(item) };
	};
	/** What a row's circle is: what a tap does, how far a step has come, or what it was logged as. None on a group done through the habits inside it. */
	function circleOf(item: Item): { act?: Way; part?: number; done?: { said: string; skipped: boolean; mark?: string }; undo?: Way } | null {
		const st = item.group ? groupNow(item).status : statusOf(item.occurrence!);
		if (item.group && !item.group.routine) return null;
		if (locked && isOpen(st)) return { done: { said: 'Missed', skipped: true, mark: '–' } };
		const step = stepOf(item);
		if (isOpen(st) || counting(item)) {
			const act = isOpen(st) ? waysOf(item).act : step!;
			const p = shownProgress(item);
			return { act, part: step && act.action === step.action && p?.kind === 'amount' ? p.value / (p.target || 1) : undefined };
		}
		return { done: { said: ended(item) ?? doneWord(item, st), skipped: st === 'skipped' }, undo: undoWay(item) };
	}
	/** A row's one line on a phone, as much as the view's rows say: what the day asks, or how far it is, and when. */
	const shortMeta = (item: Item, r = rankOf(item.habitId)) => {
		const o = item.occurrence!;
		const st = item.group ? groupNow(item).status : statusOf(o);
		if (isLocked(item)) return meta(item);
		const g = item.group ? groupNow(item) : null;
		const p = shownProgress(item);
		const says = r >= 1;
		return [
			timerOn(o.id),
			!says ? null : st === 'skipped' ? 'Skipped' : doneWhen(item, st),
			waiting.finished.has(o.id) || numberWaits(o.id) ? 'Waits to sync' : null,
			r >= 2 && view.group !== 'area' ? areaOf(item.areaId)?.name : null,
			timesText(item, st),
			// A number says it is under way by itself.
			st === 'due' && item.inProgress && !p && !item.moments.length ? (item.countsAlready ? 'Counts already' : 'In progress') : null,
			says && item.multiVariant ? o.variantName : null,
			g?.total ? rollupText(g, item.group!.target) : null,
			says && p && !item.moments.length && st !== 'skipped' && (st === 'due' || isPartial(p)) ? amountText(p) : null,
			!says || !isOpen(st) ? null : shows(item.habitId, 'cue', r) ? cueLine(cueOf(item)) : (cueOf(item).time ?? cueOf(item).range),
			headlineOf(item, false, r),
			privateShown.has(item.habitId) ? 'Private' : null
		]
			.filter(Boolean)
			.join(' · ');
	};
	/** When and where, for the sheet: what its line doesn't say already. */
	const cueNote = (c: Item['cue']) => [c.after ? `After ${c.after}` : null, c.place].filter(Boolean).join(' · ');
	/** The one large button of a sheet, as a sentence: "Add 1 glass", "Start logging". */
	const largeAct = (act: Way): Way => ({ ...act, label: act.label === 'Log' ? 'Start logging' : act.label.replace(/^\+/, 'Add ') });
	interface About {
		title: string;
		line: string;
		note?: string;
		act?: Way & { quiet?: boolean };
		ways: (Way | '-')[];
		/** What else the row has to say, a line each. */
		says: string[];
		warn?: string;
		/** A habit of the day, whose targets it may suggest to raise. */
		item?: Item;
		/** Its number is filled in here (fillOf), with how the day stands. */
		fills?: string;
	}
	const openPage = (item: { habitId: string; name: string }): Way => ({ label: `Open ${item.name}`, href: `/habits/${item.habitId}/chain` });
	/** What a wider screen's open row changes in place: which of its lines this view shows, and a number of its own. */
	let saysSheet = $state<Sheet>();
	const saysWay: Way = { label: 'What this row says', onselect: () => saysSheet?.show() };
	/** Those for the row whose sheet is open: every kind of line it has, shown or not, and the numbers it can say. */
	const rowSays = $derived.by(() => {
		const of = <T extends { habitId: string; name: string }>(list: T[]) => list.find((x) => x.habitId === about?.id && !isLocked(x));
		if (!about) return null;
		if (about.in === 'breaking') {
			const b = of(data.breaking);
			const lines = b ? breakLines(b) : [];
			return b && lines.length ? { item: b, lines, number: null } : null;
		}
		const tracker = about.in === 'tracking';
		const item = tracker ? of(data.tracking) : about.in === 'day' ? of(data.build) : undefined;
		if (!item) return null;
		const day = tracker ? null : (item as Item);
		const lines = !day ? [] : [...rowLines(day, day.group ? groupNow(day).status : statusOf(day.occurrence!), true), ...(day.progression && featureOn('progression') ? [{ k: 'progression' as const, text: `Raise them after ${day.progression.hits} times in a row` }] : [])];
		const number = day?.group ? null : numberMenu(item.habitId, views.today.headlineFor[item.habitId], tracker ? 'last' : view.num, data.headlines[item.habitId], (v) => setHeadline(item, v));
		return lines.length || number ? { item, lines, number } : null;
	});
	/** Rows of its sheet that belong together: a card of them, named where it holds more than one. */
	const together = (name: string, rows: (Way | '-')[]): (Way | '-')[] => (rows.length > 1 ? [{ label: name, heading: true }, ...rows] : rows.length ? ['-', ...rows] : []);
	/** What the open sheet says and offers, as the row stands now. */
	const aboutNow = $derived.by((): About | null => {
		if (!about) return null;
		const id = about.id;
		if (about.in === 'day') {
			const item = data.build.find((b) => b.habitId === id);
			if (!item || isLocked(item)) return null;
			const st = item.group ? groupNow(item).status : statusOf(item.occurrence!);
			const c = circleOf(item);
			const open = isOpen(st);
			const fills = !!fillOf(item, st);
			// A past day's number is filled in in the sheet itself, in the large button's place.
			const act = !c || fills || (open && between(item)) ? undefined : c.done ? c.undo && { ...c.undo, quiet: true } : c.act && largeAct(c.act);
			// Undo is the button already.
			const all = (open ? waysOf(item).ways : doneWays(item, st)).filter((w): w is Way => w !== '-' && w.label !== 'Undo');
			// Skip is the last way of an open one, and no way to log it: it stands with the timer.
			const last = open && all.at(-1)?.action?.match(/skip|unearly/) ? all.length - 1 : all.length;
			return {
				title: item.name,
				// "Done at Minimum 08:10": the row's words, with the level it was logged at.
				line: [st === 'done' ? shortMeta(item, 1).replace(/^Done(?! at)/, ended(item) ?? 'Done') : shortMeta(item, 1), headlineOf(item, false, 1) ? '' : numberOf(item)].filter(Boolean).join(' · '),
				note: cueNote(item.cue),
				act,
				ways: [...together(open ? 'Other ways to log it' : 'This log', all.slice(0, last)), ...together(open ? 'Do it later, or not today' : 'Go on with it', [...timerWays(item), ...all.slice(last)]), '-', ...(rowSays ? [saysWay] : []), openPage(item)],
				fills: fills ? st : undefined,
				says: rowLines(item, st, true).filter((l) => l.k !== 'cue' && l.k !== 'levels' && !view.hide.includes(l.k)).map((l) => l.text),
				warn: item.atRisk && st === 'due' ? `You missed last time. Don't miss twice${item.levels ? ': even the Minimum counts' : ''}.` : undefined,
				item
			};
		}
		if (about.in === 'breaking') {
			const b = data.breaking.find((x) => x.habitId === id);
			if (!b || isLocked(b)) return null;
			return {
				title: b.name,
				line: breakMeta(b, true),
				act: resistedWay(b),
				ways: [...together('Other ways to log it', breakWays(b).slice(0, 2)), ...breakWays(b).slice(2), '-', ...(rowSays ? [saysWay] : []), openPage(b)],
				says: [...breakLines(b).filter((l) => !view.hide.includes(l.k)).map((l) => l.text), ...(b.limit?.next ? [`${b.limit.next.max} from ${shortDate(b.limit.next.date)}`] : []), ...(b.top.length ? [`Most slips: ${b.top.slice(0, 2).map(triggerLine).join(' · ')}`] : [])],
				warn: b.limit?.broken ? `${BROKEN_SAYS[b.limit.broken]}.` : undefined
			};
		}
		const item = about.in === 'tracking' ? data.tracking.find((x) => x.habitId === id) : data.resting.find((x) => x.habitId === id);
		if (!item || isLocked(item)) return null;
		const log = locked || ('group' in item && item.group) ? null : openWays(item, about.in === 'tracking' ? 'log-tracker' : 'log-extra');
		const early = 'earlyVariant' in item && item.earlyVariant && !data.past ? item.earlyVariant : null;
		return {
			title: item.name,
			line: about.in === 'tracking' ? numberOf(item as (typeof data.tracking)[number], true) : restMeta(item as Resting),
			act: log ? largeAct(log.act) : undefined,
			ways: [
				...together('Other ways to log it', [
				...(early ? [{ label: 'multiVariant' in item && item.multiVariant ? `Start early: ${early.name}` : 'Start early', action: '?/early', fields: { habit: item.habitId, variant: early.id }, submit: startedEarly }] : []),
				...(log?.ways ?? [])
				]),
				'-',
				...(rowSays ? [saysWay] : []),
				openPage(item)
			],
			says: []
		};
	});
	/** A folded list is open on a phone: its key says so, where a wider screen's says it is folded. */
	const unfolded = (k: string) => folded(`open:${k}`);
	const unfold = (k: string) => fold(`open:${k}`);
	/** The page's own two sheets: what can be added, and how Today shows. */
	let addSheet = $state<AddSheet>();
	let daySheet = $state<Sheet>();
	/** The day's note, asked for from +: written in a sheet of its own. What is typed there is what the page shows. */
	let noteSheet = $state<Sheet>();
	let noteOpen = $state(false);
	let typedNote = $state<{ day: string; text: string } | null>(null);
	const noteNow = $derived(typedNote?.day === data.today ? typedNote.text : (data.dayNote ?? ''));
	const noted = (text: string) => {
		if (text !== noteNow) typedNote = { day: data.today, text };
	};
	const noteName = $derived(data.past ? 'Note for this day' : 'Note for today');
	/** In the press itself: an iPhone opens its keyboard for a box that takes the focus there, and not a moment later. */
	function writeNote() {
		noteSheet?.show();
		flushSync();
		document.querySelector<HTMLElement>('.sheet .daynote textarea')?.focus();
		if (data.dayNoteOff) void addDayNote();
	}
	const adds = $derived<Way[]>([
		{ label: 'Habit', href: '/habits/new' },
		{ label: 'Task in the Library', href: '/library/new' },
		...(data.canBackfill ? [{ label: 'Log a past day', href: dayHref(addDays(data.now, -1)) }] : []),
		...(!locked && (data.dayNote !== null || data.dayNoteOff) ? [{ label: noteName, onselect: writeNote }] : [])
	]);
	const dayWays = $derived<(Way | '-')[]>([
		{ label: strip ? 'Hide the days' : 'Another day', onselect: () => ((strip = !strip), window.scrollTo({ top: 0 })) },
		{ label: 'Look ahead', href: '/ahead' },
		{ label: 'Focus timer', onselect: () => openFocus() },
		...(shownBuild.length + breakingShown.length + trackingShown.length > 1 ? [{ label: 'Arrange', onselect: () => arrange(true) }] : []),
		...privateWays(privacyOf?.())
	]);

	const triggerLine = (t: { kind: string; label: string; percent: number }) =>
		t.kind === 'feeling'
			? `${t.percent}% when ${t.label}`
			: t.kind === 'place'
				? `${t.percent}% at ${t.label}`
				: t.kind === 'with'
					? `${t.percent}% ${/^alone$/i.test(t.label) ? 'alone' : `with ${t.label}`}`
					: `${t.percent}% ${t.label}`;
</script>

<svelte:head><title>{data.past ? wholeDay(data.today) : title} · ittracks</title></svelte:head>

<!-- No second state: Today keeps its own ⋯ and, under the title, the date (which opens the days block) and the count. -->
{#snippet dayLine()}
	<span class="today-line">
		{#if wide.current || phone.current}<span class="date">{dateLabel}</span>{:else}<button type="button" class="date" aria-expanded={strip} aria-controls="today-strip" onclick={() => (strip = !strip)}>{dateLabel} <span class="chev" aria-hidden="true">›</span></button>{/if}
		<!-- No habits yet: a line toward the box below, in place of a count of nothing. Nothing due: no count either. -->
		{#if noHabits}<span class="today-empty">{emptyLine}</span>{:else if dueLeaves.length || (besideTodos && !phone.current)}<span class="num">{#if dueLeaves.length}{countText}{/if}{#if besideTodos && !phone.current}{dueLeaves.length ? ' · ' : ''}<button type="button" class="link" aria-label={openTodos ? `${openTodos} to-do${openTodos === 1 ? '' : 's'} for today: go to your To-dos` : 'Go to your To-dos'} onclick={toTodos}>{openTodos ? `${openTodos} to-do${openTodos === 1 ? '' : 's'}` : 'To-dos'}</button>{/if}</span>{/if}
		{#if narrowed}<span class="today-shows">Shows {words[0].shown}</span>{/if}
	</span>
{/snippet}
<TitleLine {title} hint={dayLine} state={phone.current ? { label: 'Arrange', pressed: arranging, onchange: arrange, hint: 'Drag ⠿ to move a habit. Habits keeps the same order.' } : undefined}>
	{#snippet actions()}
		{#if phone.current}
			<button type="button" class="icon-button" aria-label="Add" aria-haspopup="dialog" bind:this={writeButton} onclick={() => addSheet?.show()}
				><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14" /></svg></button
			>
			<button type="button" class="icon-button" aria-label="More on {title}" aria-haspopup="dialog" onclick={() => daySheet?.show()}
				><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" aria-hidden="true"><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" /></svg></button
			>
		{:else}
		{#if todos}<button type="button" class="button write" aria-label="Add a to-do" aria-expanded={writing} bind:this={writeButton} onclick={() => (writing = !writing)}
				><svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M8 3v10M3 8h10" /></svg></button
			>{/if}
		{#if todayMore.length}<MenuButton class="button" label="More on Today" items={todayMore} />{/if}
		{/if}
	{/snippet}
</TitleLine>

{#snippet sentenceOf()}
	<ViewSentence bind:this={sentenceBar} page="today" bind:views bind:current={kept} {words} starters={STARTERS('today')} reset={fromTemplate(views.template).defaults.today} say={(s) => sentence(wordsOf(s, wordsCtx))} />
{/snippet}

{#if phone.current}
	<AddSheet todo={todos ? { today: data.now, reminds: !!data.reminds } : null} items={adds} bind:this={addSheet} />
	<Sheet title={noteName} bind:this={noteSheet} bind:open={noteOpen}>
		{#if noteOpen}<DayNote part date={data.today} text={noteNow} onwrite={noted} />{/if}
		{#if dayNoteWhy}<p class="error">{dayNoteWhy}</p>{/if}
		<button type="button" class="sheet-act" onclick={() => noteSheet?.close()}>Done</button>
	</Sheet>
	{#if aboutNow}
		{@const a = aboutNow}
		<LogSheet title={a.title} line={a.line} note={a.note} act={a.act} ways={a.ways} bind:this={aboutSheet}>
			{#if a.item && a.fills}<div class="sheet-fill">{@render fillNumber(a.item, a.fills, true)}</div>{/if}
			{#if a.warn}<div class="sheet-says"><p class="warn">{a.warn}</p></div>{/if}
			{#if a.item}{@render raising(a.item, true)}{/if}
			{#if a.says.length}<SheetPart name="What {a.title} says" named={false}><div class="sheet-says">{#each a.says as line, i (i)}<p class="meta">{line}</p>{/each}</div></SheetPart>{/if}
		</LogSheet>
	{/if}
	{#if rowSays}
		{@const s = rowSays}
		<Sheet title="What {s.item.name} says" bind:this={saysSheet}>
			{#if s.lines.length}
				<SheetPart name="Its lines" note="On every habit in this view: under the name in open rows, else in the sheet.">
					<SheetTicks label="Its lines" options={s.lines.map((l) => ({ value: l.k, label: LINE_SAID[l.k][0].toUpperCase() + LINE_SAID[l.k].slice(1), note: l.text }))} on={s.lines.map((l) => l.k).filter((k) => !view.hide.includes(k))} onturn={flipLine} />
				</SheetPart>
			{/if}
			{#if s.number}
				{@const ways = s.number.items.filter((w) => w !== '-')}
				{@const own = ways.filter((w) => !w.href)}
				<SheetPart name="Its number" note="Only for {s.item.name}, in every view.">
					<SheetPick label="Its number" options={own.map((w, i) => ({ value: i, label: w.label, note: w.value }))} value={own.findIndex((w) => w.checked)} onpick={(i) => own[i].onselect?.()} />
					{#each ways.filter((w) => w.href) as w (w.href)}<a class="button" href={w.href}>{w.label}</a>{/each}
				</SheetPart>
			{/if}
		</Sheet>
	{/if}
{/if}

{#if writing}
	<div class="today-write"><TodoBox today={data.now} reminds={data.reminds} onclose={(back) => ((writing = false), back && writeButton?.focus())} /></div>
{/if}

{#if strip && !wide.current}
	<div class="today-strip" id="today-strip">{@render days()}</div>
{/if}

{#snippet days()}
	<!-- Today as the server counts a day (a skip is neither done nor due), with what was just pressed. -->
	<!-- On a past day the counts are the server's: what is pressed here counts for the day shown, not today. -->
	<DaysBlock {...data.block} chosen={data.past ? data.today : null} todayCount={data.past ? null : statusCount(dueLeaves.map((b) => statusOf(b.occurrence!)))} href={(d) => (d > data.now ? aheadHref(d, data.now) : d !== data.today ? dayHref(d) : null)} onused={() => retire('days')} slotOpen={gripped && wide.current} />
{/snippet}

<!-- A past day is Today with a date: this band says which day what you log counts for, and the way on and back. -->
{#if data.past}
	<div class="notice day-band" role="status" data-tone="day">
		<span class="notice-text">{locked ? 'This day is further back than Settings allow logging, so it can only be looked at.' : `What you log here counts for ${wholeDay(data.today)}.`}</span>
		<span class="notice-acts">
			<a class="quiet" href={dayHref(prevDay)} aria-label="Go to {wholeDay(prevDay)}">‹ {weekdayShort(prevDay)}</a>
			{#if nextDay < data.now}<a class="quiet" href={dayHref(nextDay)} aria-label="Go to {wholeDay(nextDay)}">{weekdayShort(nextDay)} ›</a>{/if}
			{#if locked}<a class="quiet" href="/settings#past">Change in Settings</a>{/if}
			<a class="quiet" href="/">Back to today</a>
		</span>
	</div>
{/if}

<!-- The desktop app's first run: nothing to set up, and the way to bring data from a server. -->
{#if data.firstRun}
	<div class="notice" role="note">
		<span class="notice-text">Your habits stay on this computer. Already use ittracks on a server? Bring your data: download it there under Settings → Data, then restore it here.</span>
		<span class="notice-acts"
			><a class="quiet" href="/settings?g=data#restore">Bring your data</a>
			<form method="POST" action="?/firstRunDone" use:enhance><button class="quiet">Got it</button></form></span
		>
	</div>
{/if}

{#if data.oldLevels?.length}<OldLevels habits={data.oldLevels} today={data.now} />{/if}

{#if data.askDay}
	<div class="notice" role="note">
		<span class="notice-text">It is past midnight. Is it still {yesterdayName} for you? What you log now counts for that day then.{#if problem} <span class="error">{problem}</span>{/if}</span>
		<span class="notice-acts"><button type="button" class="quiet" onclick={() => startDay('04:00')}>Yes, until 04:00</button><button type="button" class="quiet" onclick={() => startDay('00:00')}>No, days start at midnight</button></span>
	</div>
{/if}

{#if notDue}
	<div class="notice" role="status">
		<span class="notice-text">{notDue.text}</span>
		<span class="notice-acts">{#if notDue.habit}<a class="quiet" href="/q/{notDue.habit}?go=1&extra=1" data-sveltekit-preload-data="false" onclick={() => (notDue = null)}>Log it anyway</a>{/if}<button type="button" class="quiet" onclick={() => (notDue = null)}>Close</button></span>
	</div>
{/if}

{#if data.unlogged.length && nudgeHiddenFor !== yesterday}
	<div class="notice nudge" role="status">
		<span class="notice-text"
			>Yesterday {data.unlogged.length === 1 ? 'one habit was' : `${data.unlogged.length} habits were`} not logged: {data.unlogged
				.slice(0, 3)
				.join(', ')}{data.unlogged.length > 3 ? ' and more' : ''}. Did you do {data.unlogged.length === 1 ? 'it' : 'them'}?</span
		>
		<span class="notice-acts"><a class="quiet" href={dayHref(yesterday)}>Log yesterday</a><button type="button" class="quiet" onclick={hideNudge} aria-label="Hide this until tomorrow">Hide</button></span>
	</div>
{/if}

{#if noHabits}
	<Start areas={data.areas} />
	{#if todos?.length}<TodoCard {todos} done={data.todosDone} today={data.now} reminds={data.reminds} folded={folded('todos')} onfold={() => fold('todos')} later={folded('todos-later')} onlater={() => fold('todos-later')} />{/if}
{:else}
	{#if phone.current}
		<Sheet {title} bind:this={daySheet}>
			{@render sentenceOf()}
			<WayGroups items={dayWays} onpick={() => daySheet?.close()} />
		</Sheet>
		<Hint id={[...(dueNow ? ['phone-row' as const] : []), 'phone-view', ...(savedToday ? [] : ['phone-keep' as const])]} when={!data.past && !arranging} />
	{:else}
		{@render sentenceOf()}
		<Tour id="views-today" when={tourWhen} />
		<Hint id={hintIds} when={!touring} />
	{/if}

	<div class="page-cols" onanimationend={landed}>
		<div class="today-day">
			{#if view.first && breakingShown.length}{@render breaking()}{/if}
			<!-- Beside Breaking, the day takes a heading of the same kind, so both columns start alike (TS.11). -->
			<!-- On a phone it is under Breaking when that comes first, where nothing else would part the two lists. -->
			{#if (phone.current ? view.first && breakingShown.length : wide.current && !view.first) && groups.length && !groups[0].label}<GroupHeading title={data.past ? 'Due that day' : 'Due today'} slotOpen={gripped} foldColumn />{/if}
			{#if allDone}<p class="all-done">{besideTodos ? 'Every habit' : 'Everything'} due {data.past ? 'that day' : 'today'} is done.</p>{/if}
			{#if data.past && !data.build.length}<p class="empty-range">Nothing was due that day.</p>{/if}
			{#if !data.past && !data.build.length}<EmptyState kind="range" text={nextUp ? `Nothing is due today. Next: ${nextUp.name}, ${dueWhen(nextUp.nextDue!)}.` : 'Nothing is due today.'} />{/if}
			{#if nothingShown}<EmptyState kind="filtered" text="Nothing {data.past ? 'that day' : 'today'} shows for “{words[0].shown ?? 'this view'}”." onclear={() => sentenceBar?.change({ ...kept, fits: false, status: 'all', direction: 'all', areas: [], identity: null }, 'now shows everything', 'Everything')} />{/if}
			{#if tl && phone.current}
				<!-- By time on a phone: each row says its time, so the day is a card of what is past and one of what is ahead,
				     the Now line between them. -->
				{#if tl.past.length}<div class="card day-list">{#each tl.past as s (s.key)}{@render habitList(s.items, s.label ?? 'Any time', s, false, true)}{/each}</div>{/if}
				{#if !data.past}<p class="now-line"><span class="num">{now}</span><span class="now">Now</span></p>{/if}
				{@const rest = [...(tl.anyTime ? [tl.anyTime] : []), ...tl.ahead, ...(doneSlot ? [doneSlot] : [])]}
				{#if rest.length}<div class="card day-list">{#each rest as s (s.key)}{@render habitList(s.items, s.label ?? 'Any time', s, s === doneSlot, true)}{/each}</div>{/if}
			{:else if tl}
				<!-- By time: each time once, in the gutter, and a Now line between what is past and what is ahead. A past day is
				     over, so it has none: all of it is past. -->
				<ol class="timeline" aria-label="{title} by time">
					{#each tl.past as s (s.key)}{@render slot(s)}{/each}
					{#if !data.past}<li class="now-line"><span class="when num">{now}</span><span class="now">Now</span></li>{/if}
					{#if tl.anyTime}{@render slot(tl.anyTime)}{/if}
					{#each tl.ahead as s (s.key)}{@render slot(s)}{/each}
					<!-- Done at the end: on the timeline's column too, under its own word. -->
					{#if doneSlot}{@render slot(doneSlot)}{/if}
				</ol>
			{:else}
				{#each groups as g (g.key)}
					{@const a = view.group === 'area' ? areaOf(g.key) : undefined}
					{#if g.label}
						<GroupHeading title={a?.name ?? g.label} icon={a?.icon} color={g.color} folded={folded(`group:${g.key}`)} onfold={() => fold(`group:${g.key}`)} />
					{/if}
					{#if !g.label || !folded(`group:${g.key}`)}{@render habitList(g.items, g.label || (data.past ? wholeDay(data.today) : 'Today'), undefined, false)}{/if}
				{/each}
			{/if}
			{@render timeLine()}
			{#if doneFold && !phone.current}
				<GroupHeading title="Done" slotOpen={gripped} count={String(leavesIn(doneFold).length)} folded={folded('done')} onfold={() => fold('done')} />
				{#if !folded('done')}{@render habitList(doneFold.items, data.past ? 'Done that day' : 'Done today', doneFold, true)}{/if}
			{/if}
		</div>
		<div class="today-side">
			{#if phone.current}
				{@render foldedLists()}
			{:else}
			{#if wide.current}
				{@render days()}
			{/if}
			{#if todosHere && todos}<TodoCard {todos} done={data.todosDone} today={data.now} reminds={data.reminds} folded={folded('todos')} onfold={() => fold('todos')} later={folded('todos-later')} onlater={() => fold('todos-later')} slotOpen={gripped} />{/if}
			{#if !view.first && breakingShown.length}{@render breaking()}{/if}
			{#if trackingShown.length}
				<!-- Trackers keep what you log: never due or missed, so they sit beside the day, not in it. -->
				<GroupHeading title="Tracking" slotOpen={gripped} count={String(trackingShown.length)} folded={folded('tracking')} onfold={() => fold('tracking')} />
				{#if !folded('tracking')}{@render trackingSection()}{/if}
			{/if}
			{#if later && view.direction === 'all' && !view.fits}
				<section class="later" aria-label="Later and not today">
					{@render prepSection()}
					{#if data.paused.length}<h3 class="card-title later-head">Paused</h3>{@render pausedSection()}{/if}
					{#if data.resting.length}<h3 class="card-title later-head">{data.past ? 'Not logged that day' : 'Not due today'}</h3>{@render restingSection()}{/if}
					{#if data.later.length}<h3 class="card-title later-head">Started later</h3>{@render laterSection()}{/if}
				</section>
			{/if}
			{/if}
		</div>
	</div>
{/if}

{#if data.habitCount > 0 && data.habitCount < 3}
	<section class="ob-sec" aria-label="Another habit"><Box question="What else do you want to track?" areas={data.areas} /></section>
{/if}

<!-- A phone: what isn't for now, a line each in one card (FoldLine). A day with none of them has no card. -->
{#snippet foldedLists()}
	{@const rest = later && view.direction === 'all' && !view.fits}
	{@const todosLeft = todosHere && todos ? todos.filter((t) => isNow(t, data.now) && !t.doneOn).length : 0}
	{@const hasTodos = todosHere && !!todos && (todos.length > 0 || data.todosDone.length > 0)}
	{#if hasTodos || (!view.first && breakingShown.length) || trackingShown.length || rest || doneFold}
		<div class="fold-lines">
			{#if hasTodos && todos}<FoldLine title="To-dos" count={todosLeft} open={unfolded('todos')} onfold={() => unfold('todos')}><TodoCard {todos} done={data.todosDone} today={data.now} reminds={data.reminds} bare later={folded('todos-later')} onlater={() => fold('todos-later')} /></FoldLine>{/if}
			{#if !view.first && breakingShown.length}<FoldLine title={limiting ? 'Breaking and limiting' : 'Breaking'} count={breakingShown.length} open={unfolded('breaking')} onfold={() => unfold('breaking')}>{@render breakingSection()}</FoldLine>{/if}
			{#if trackingShown.length}<FoldLine title="Tracking" count={trackingShown.length} open={unfolded('tracking')} onfold={() => unfold('tracking')}>{@render trackingSection()}</FoldLine>{/if}
			{#if rest}
				{#if data.prep.length && !hidden('prep')}<FoldLine title="Prepare for tomorrow" count={data.prep.length} open={unfolded('prep')} onfold={() => unfold('prep')}>{@render prepList()}</FoldLine>{/if}
				{#if data.resting.length}<FoldLine title={data.past ? 'Not logged that day' : 'Not due today'} count={data.resting.length} open={unfolded('resting')} onfold={() => unfold('resting')}>{@render restingSection()}</FoldLine>{/if}
				{#if data.paused.length}<FoldLine title="Paused" count={data.paused.length} open={unfolded('paused')} onfold={() => unfold('paused')}>{@render pausedSection()}</FoldLine>{/if}
				{#if data.later.length}<FoldLine title="Started later" count={data.later.length} open={unfolded('later')} onfold={() => unfold('later')}>{@render laterSection()}</FoldLine>{/if}
			{/if}
			{#if doneFold}<FoldLine title="Done" count={leavesIn(doneFold).length} open={unfolded('done')} onfold={() => unfold('done')}>{@render habitList(doneFold.items, data.past ? 'Done that day' : 'Done today', doneFold, true)}</FoldLine>{/if}
		</div>
	{/if}
{/snippet}

<!-- On a phone a list's rows stand in one card (day-list.css); inside a row's own shelf they are part of it. -->
{#snippet inCard(list: Snippet, inside = false)}
	{#if phone.current && !inside}<div class="card day-list">{@render list()}</div>{:else}{@render list()}{/if}
{/snippet}

<!-- A row's name on a phone: the whole row is its box, and it opens the row's sheet. -->
{#snippet aboutName(item: { habitId: string; name: string }, list: Where)}
	<button type="button" class="name" aria-haspopup="dialog" data-private={decodes(item.habitId)} onclick={() => openAbout(list, item.habitId)}>{item.name}</button>
{/snippet}

{#snippet breaking()}
	<GroupHeading title={limiting ? 'Breaking and limiting' : 'Breaking'} slotOpen={gripped} foldColumn />
	{@render breakingSection()}
{/snippet}

<!-- A row's ›, after its name: it opens the row until the page is left (TS.4). A habit's and a tracker's always shows,
     since an open row holds its lines' Hide and Show and its Number; a group's or routine's only when opening it changes
     the row (opens); a Breaking row's only while the row says less than all, or while this view hides a line it has. -->
{#snippet fold1(id: string, name: string, always: boolean)}
	{#if always || opened.has(id) || rankOf(id) < 3}
		<button type="button" class="fold row-fold" aria-expanded={opened.has(id)} aria-label="{opened.has(id) ? 'Less' : 'More'} about {spoken(name)}" onclick={() => (opened.has(id) ? opened.delete(id) : (opened.add(id), retire('views-open-row')))}><span class="chev" aria-hidden="true">›</span></button>
	{/if}
{/snippet}

<!-- An open row's Number: the habit's own number instead of the view's, a ruled word as the sentence's are. A number
     picked on the habit's Stats tab stands in for the view's while it has one, with the way to its Stats tab to pick
     another there. -->
{#snippet numberWord(item: { habitId: string; name: string }, tracker: boolean)}
	{@const n = numberMenu(item.habitId, views.today.headlineFor[item.habitId], tracker ? 'last' : view.num, data.headlines[item.habitId], (v) => setHeadline(item, v))}
	<p class="meta">
		<span>Number</span>
		<span class="number-word"
			><MenuButton class="word-button" label="Number on {calledAs(item)}: {n.shown}" menuLabel="Number on {calledAs(item)}" items={n.items}
				>{#snippet trigger()}<span class="shown">{n.shown}</span>{/snippet}</MenuButton
			></span
		>
	</p>
{/snippet}

{#snippet slot(s: Slot<Item>)}
	<li class="slot">
		<span class="when num">{s.label ?? 'Any time'}</span>
		<div class="slot-rows">{@render habitList(s.items, s.label ?? 'Any time', s, s === doneSlot)}</div>
	</li>
{/snippet}

<!-- landed: Done and the timeline's Done slot lie on the ground, 8 apart; the day's other lists and slots float, 16 apart
     (EL.5, EL.6). A shelf takes it from its holder's list and keeps its own gap (ListRow). -->
{#snippet habitList(items: Item[], name: string, s: Slot<Item> | undefined, landed: boolean, inside = false)}
	<!-- By time, a group whose habits stand at several times is in each of those slots: past its first, it is only a
	     heading for the habits there ("continued"), with its count, time and controls kept to its first slot. -->
	{@const continued = (b: Item) => !!s && !!b.group && !!homeSlot.get(b.habitId) && homeSlot.get(b.habitId) !== s.key}
	{#snippet list()}<EditableList
		{landed}
		{items}
		key={(b) => b.habitId}
		label={(b) => b.name}
		rowCard
		holder={(b) => !!b.group && kidsOf(b.habitId).length > 0}
		itemClass={(b) => [isDone(b) && statusOf(b.occurrence!) === 'skipped' ? 'skipped' : isDone(b) && !counting(b) ? 'done' : '', just.has(b.habitId) ? 'just-done' : '', landing.has(b.habitId) ? 'landing' : '', !phone.current && b.afterHabitId && view.group !== 'area' && (!s || s.items.some((x) => x.habitId === b.afterHabitId)) ? 'stacked' : '', b.habitId === upNext || (b.group && holdsUpNext(s, b.habitId)) ? 'up-next' : ''].join(' ')}
		ariaLabel={name}
		canDrop={(m) => sameSide(sunk, m)}
		onmove={gripped ? (m, order, text) => reorderHabits(m.key, order, text) : undefined}
	>
		{#snippet row(item)}{#if phone.current && continued(item)}{@render aboutName(item, 'day')}<p class="meta-line">continued</p>{:else if phone.current}{@render shortRow(item)}{:else if continued(item)}<a class="name" href="/habits/{item.habitId}/chain" data-private={decodes(item.habitId)}>{item.name}</a><p class="meta-line">continued</p>{:else}{@render habitRow(item)}{/if}{/snippet}
		{#snippet actions(item)}{#if phone.current}{@const c = continued(item) ? null : circleOf(item)}{#if c}<LogCircle name={calledAs(item)} {...c} />{/if}{:else if !continued(item)}{@render verb(item)}{/if}{/snippet}
		{#snippet lines(item)}{#if phone.current && !continued(item)}{@render shortLines(item)}{@render dayRowNote(item)}{:else if !continued(item)}{@render habitLines(item)}{/if}{/snippet}
		{#snippet children(item)}{@render habitList(kidsIn(s, item.habitId), `Inside ${calledAs(item)}`, undefined, landed, true)}{/snippet}
	</EditableList>{/snippet}
	{@render inCard(list, inside)}
{/snippet}

<!-- A row on a phone: its name and one line. What the wider row says under it is in its sheet (aboutNow). -->
{#snippet shortRow(item: Item)}
	{@const st = item.group ? groupNow(item).status : statusOf(item.occurrence!)}
	{@const risk = item.atRisk && st === 'due' && !isLocked(item)}
	{@const said = item.group && !item.group.routine ? ended(item) : null}
	{@const line = [said, just.get(item.habitId)?.words, shortMeta(item)].filter(Boolean).join(' · ')}
	{#if isLocked(item)}{@render lockedName(item)}{:else}{@render aboutName(item, 'day')}{/if}
	{@const raise = item.progression && featureOn('progression') && !view.hide.includes('progression') && st === 'due'}
	{#if item.habitId === upNext || raise}<span class="tags">{#if item.habitId === upNext}<StatusTag status="upNext" />{/if}{#if raise}<span class="tag">Raise?</span>{/if}</span>{/if}
	{#if line || risk}<p class="meta-line">{#if risk}<span class="warn">Missed last time</span>{line ? ' · ' : ''}{/if}{line}</p>{/if}
{/snippet}

<!-- Under it, as much as the view's rows say: nothing on names only and short rows, as a wider screen's. -->
{#snippet shortLines(item: Item)}
	{#each rowLines(item, item.group ? groupNow(item).status : statusOf(item.occurrence!)) as l (l.k)}<p class="row-line meta">{l.text}</p>{/each}
{/snippet}

<!-- A private habit while they are hidden, in any of Today's lists: the lock, then its scramble in pixel type (app.css).
     It is the way in: a tap asks for the passcode over the page (PrivateLock), which shows them all. -->
{#snippet lockedName(item: { name: string })}
	<button type="button" class="name private-name" aria-haspopup="dialog" aria-label="Private habit: show it" onclick={askPasscode}
		><svg class="lock-mark" width="14" height="14" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><rect x="3" y="7" width="10" height="7" rx="1.5" /><path d="M5.5 7V5a2.5 2.5 0 0 1 5 0v2" /></svg
		>{item.name}</button
	>
{/snippet}

{#snippet habitRow(item: Item)}
	{@const o = item.occurrence!}
	{@const st = item.group ? groupNow(item).status : statusOf(o)}
	{@const done = ended(item)}
	{#if isLocked(item)}
		{@render lockedName(item)}
	{:else}
		<a class="name" href="/habits/{item.habitId}/chain" data-private={decodes(item.habitId)}>{item.name}</a>
	{/if}
	{#if opens(item, st)}{@render fold1(item.habitId, item.name, true)}{/if}
	{#if item.habitId === upNext || (item.progression && featureOn('progression') && !view.hide.includes('progression') && !shows(item.habitId, 'progression') && st === 'due')}
		<span class="tags">{#if item.habitId === upNext}<StatusTag status="upNext" />{/if}{#if item.progression && featureOn('progression') && !view.hide.includes('progression') && !shows(item.habitId, 'progression') && st === 'due'}<span class="tag">Raise?</span>{/if}</span>
	{/if}
	<!-- A finished row's control says Done (or Skipped); a group, done through the habits inside it, says it here. -->
	{@const said = item.group && !item.group.routine ? done : null}
	{@const line = [said, done ? just.get(item.habitId)?.words : null, meta(item)].filter(Boolean).join(' · ')}
	{#if line}
		<p class="meta-line">{#if said}<span class="mark" aria-hidden="true">{st === 'skipped' ? '↷' : '✓'}</span> {/if}{line}</p>
	{/if}
{/snippet}

<!-- What hangs under a row's name and meta: its own line in the card, so the verb centres on the name and meta. -->
{#snippet habitLines(item: Item)}
	{@const st = item.group ? groupNow(item).status : statusOf(item.occurrence!)}
	{@const open = opened.has(item.habitId)}
	{@const lines = rowLines(item, st)}
	{#if item.atRisk && st === 'due'}<p class="row-line warn meta">You missed last time. Don't miss twice{item.levels ? ': even the Minimum counts' : ''}.</p>{/if}
	{#if open && (lines.length || !item.group)}
		<!-- Open: each kind of line with Hide or Show (a hidden one struck), then the Number. Each changes this view, with Undo. -->
		<div class="row-line open-lines">
			{#each lines as l (l.k)}
				{@const off = view.hide.includes(l.k)}
				<p class="meta" class:line-off={off}>
					<span>{l.text}</span><button type="button" class="quiet" aria-label="{off ? 'Show' : 'Hide'} {LINE_SAID[l.k]} in this view" onclick={() => flipLine(l.k)}>{off ? 'Show' : 'Hide'}</button>
				</p>
			{/each}
			{#if !item.group}{@render numberWord(item, false)}{/if}
		</div>
	{:else}
		{#each lines as l (l.k)}<p class="row-line meta">{l.text}</p>{/each}
	{/if}
	{@render raising(item, open)}
	{@render dayRowNote(item)}
{/snippet}

<!-- Its targets hit often enough: what raising them would change, and the answer. -->
{#snippet raising(item: Item, open: boolean)}
	{@const st = item.group ? groupNow(item).status : statusOf(item.occurrence!)}
	{#if item.progression && st === 'due' && (phone.current ? featureOn('progression') && !view.hide.includes('progression') : listed(item.habitId, 'progression'))}
		{@const p = item.progression}
		{@const off = view.hide.includes('progression')}
		<!-- A row opened with › answers it too while this view hides the line. -->
		<RaiseAsk name={item.name} said="You've hit your targets {p.hits} times in a row. Raise them by {p.by}{p.unit === 'percent' ? '%' : p.by === 1 ? ' step' : ' steps'}?" changes={p.changes} {off} answers={!off || open} busy={answering.has(item.habitId)} onraise={(slots) => answer('raise', item, slots)} onno={() => answer('notYet', item)}>
			{#snippet more()}
				{#if open && !phone.current}<button type="button" class="quiet" aria-label="{off ? 'Show' : 'Hide'} {LINE_SAID.progression} in this view" onclick={() => flipLine('progression')}>{off ? 'Show' : 'Hide'}</button>{/if}
			{/snippet}
		</RaiseAsk>
	{/if}
{/snippet}

{#snippet dayRowNote(item: Item)}
	{#if asking && asking.id === item.occurrence?.id && isOpen(statusOf(item.occurrence))}
		<div class="row-line">{#key asking}<EarlyAsk name={calledAs(item)} {...asking} onno={() => notYet(item)} />{/key}</div>
	{/if}
	{#if data.past && !item.group && item.occurrence}
		<!-- A past day's note, opened from the row's ⋯ (Add a note…): it keeps itself, and the day stays as it is. -->
		{@const id = item.occurrence.id}
		{#if noting === id}
			<div class="row-line day-row-note" data-note={id}>
				<SavedNote
					text={noteOf(id)}
					bind:value={notesNow[id]}
					url="/log/{id}?/note"
					fields={[['occurrence', id]]}
					label="Note on {item.name}"
					what="{item.name}: note"
					rows={2}
					placeholder="{ex('logNote', item.habitId)} Markdown works."
				>
					{#snippet foot()}<button type="button" class="quiet" aria-label="Close the note on {item.name}" onclick={() => closeNote(item.habitId)}>Close</button>{/snippet}
				</SavedNote>
			</div>
		{:else if noteOf(id).trim()}
			<p class="row-line meta">Note: {plainText(noteOf(id).trim().split('\n')[0])}</p>
		{/if}
	{/if}
{/snippet}

<!-- A past day's number between − and +, typed or stepped, sent once (fill). -->
{#snippet fillNumber(item: Item, st: string, large: boolean)}
	{@const p = fillOf(item, st)}
	{#if p}{#key item.occurrence!.id}<AmountStepper name={calledAs(item)} value={p.value || null} step={stepBy(p)} unit={p.unit} {large} read={readerFor(p.unit, units())} onset={(to) => fill(item, to)} />{/key}{/if}
{/snippet}

{#snippet verb(item: Item)}
	{@const o = item.occurrence!}
	{@const st = item.group ? groupNow(item).status : statusOf(o)}
	{#if item.group && !item.group.routine}
		<!-- A group is done through the habits inside it. -->
	{:else if locked && isOpen(st)}
		<!-- A day only looked at: what it came to, in the control's place, as a logged row says Done. -->
		<LogControl name={calledAs(item)} done={{ word: 'Missed', said: 'Missed', skipped: true, mark: '–' }} />
	{:else if fillOf(item, st)}
		{#snippet filling()}{@render fillNumber(item, st, false)}{/snippet}
		<LogControl name={calledAs(item)} number={filling} ways={isOpen(st) ? withTimer(item, waysOf(item).ways) : doneWays(item, st)} />
	{:else if isOpen(st)}
		{@const w = waysOf(item)}
		{#if w.waits}
			<!-- Nothing to log until its next time: how far the day is, with the ways in ⋯. -->
			<LogControl name={calledAs(item)} done={{ word: w.act.label, said: momentsText(timesOf(item), null), skipped: true, mark: '✓' }} ways={withTimer(item, w.ways)} />
		{:else}
		<LogControl name={calledAs(item)} act={w.act} ways={withTimer(item, w.ways)} primary={item.habitId === upNext} />
		{/if}
	{:else if counting(item)}
		<LogControl name={calledAs(item)} act={stepOf(item)!} ways={doneWays(item, st)} />
	{:else}
		<!-- Logged: the control says what it came to, its ⋯ holds Open the log (Add a note… for a habit with nothing to fill in),
		     Undo, and on a log of today with values, Clear the log; for the hold, Undo stands in for ⋯. One Undo at a time:
		     the band's while its line is this one, else the row's (after a reload too). A routine done only through the habits
		     inside it has nothing of its own to undo; offline, nothing until it syncs. -->
		{@const ways = doneWays(item, st)}
		<LogControl name={calledAs(item)} done={{ word: doneWord(item, st), said: ended(item) ?? doneWord(item, st), skipped: st === 'skipped' }} undo={pending[o.id] ? undefined : just.get(item.habitId)?.undo} ways={st === 'done' ? withTimer(item, ways) : ways} />
	{/if}
{/snippet}

{#snippet timeLine()}
	{#if data.past && view.fits}
		<p class="muted meta fits-line">What fits now is for today, so this day shows everything.</p>
	{:else if timeHidden.size}
		<p class="muted meta fits-line">
			Showing what fits {currentPart}. <button class="link" onclick={() => (showAll = true)}>Show all ({timeHidden.size} more)</button>
		</p>
	{:else if showAll && view.fits}
		<p class="muted meta fits-line"><button class="link" onclick={() => (showAll = false)}>Only show what fits now</button></p>
	{/if}
{/snippet}

{#snippet breakingSection()}
	<Hint id="log-resisted" when={sideHint === 'log-resisted'} />
	{@render inCard(breakingList)}
{/snippet}

{#snippet breakingList()}
	<EditableList items={breakingShown} key={(b) => b.habitId} label={calledAs} rowCard ariaLabel={limiting ? 'Limits' : 'Breaking'} onmove={gripped ? (m, order, text) => reorderHabits(m.key, order, text) : undefined}>
		{#snippet row(b)}
			{#if isLocked(b)}
				<!-- Hidden: its scramble and Resisted, nothing of its days, slips or limit (withhold.ts lockedBreakRow). -->
				{@render lockedName(b)}
				<p class="meta-line">Private</p>
			{:else if phone.current}
				{@render aboutName(b, 'breaking')}
				<p class="meta-line">{#if b.limit?.broken}<span class="warn">{BROKEN_SAYS[b.limit.broken]}</span> · {/if}{breakMeta(b, rankOf(b.habitId) >= 3)}</p>
			{:else}
				<a class="name" href="/habits/{b.habitId}/chain" data-private={decodes(b.habitId)}>{b.name}</a>
				{@render fold1(b.habitId, b.name, breakLines(b).some((l) => view.hide.includes(l.k)))}
				<p class="meta-line">{breakMeta(b, rankOf(b.habitId) >= 3)}</p>
			{/if}
		{/snippet}
		{#snippet lines(b)}
			{#if !isLocked(b)}
				{@const kinds = breakLines(b)}
				{@const open = opened.has(b.habitId)}
				<!-- On a phone's short rows these are in its sheet, and a broken limit is said in the line above. -->
				{#if !phone.current || rankOf(b.habitId) >= 2}
					{#if b.limit?.broken && !phone.current}<p class="row-line warn meta">{BROKEN_SAYS[b.limit.broken]}.</p>{/if}
					{#if b.limit?.next && rankOf(b.habitId) >= 2}<p class="row-line meta">{b.limit.next.max} from {shortDate(b.limit.next.date)}</p>{/if}
					{#if open && kinds.length}
						<!-- Open: its plan, reframe line and identities, each with Hide or Show (a hidden one struck), as a habit's open row. -->
						<div class="row-line open-lines">
							{#each kinds as l (l.k)}
								{@const off = view.hide.includes(l.k)}
								<p class="meta" class:line-off={off}>
									<span>{l.text}</span><button type="button" class="quiet" aria-label="{off ? 'Show' : 'Hide'} {LINE_SAID[l.k]} in this view" onclick={() => flipLine(l.k)}>{off ? 'Show' : 'Hide'}</button>
								</p>
							{/each}
						</div>
					{:else}
						{#each kinds.filter((l) => l.k !== 'identities' && l.k !== 'reward' && shows(b.habitId, l.k)) as l (l.k)}<p class="row-line meta">{l.text}</p>{/each}
						<!-- What slips cost goes with the Cost feature, not Rewards: only the view's jars and savings hide it. -->
						{#if costLine(b) && !view.hide.includes('reward') && rankOf(b.habitId) >= 3}<p class="row-line meta">{costLine(b)}</p>{/if}
					{/if}
				{/if}
				{#if form?.habit === b.habitId && form?.error}<p class="row-line error meta">{form.error}</p>{/if}
				{#if !phone.current || rankOf(b.habitId) >= 3}
					{#if b.top.length && rankOf(b.habitId) >= 3}<p class="row-line meta">Most slips: {b.top.slice(0, 2).map(triggerLine).join(' · ')}</p>{/if}
					{#if !open && b.identities.length && shows(b.habitId, 'identities')}<p class="row-line meta">{b.identities.join(' · ')}</p>{/if}
				{/if}
				{#if listOpen === b.habitId}
					{@const day = breakDay(b.habitId)}
					<!-- The day's slips and resisted cravings, from ⋯: each changed or removed where it stands, with Undo. -->
					<div class="row-line open-lines" role="group" aria-label="{b.name}, {data.past ? 'that day' : 'today'}">
						{#each day.slips as sl (sl.id)}
							<p class="meta">
								<span>{b.limit ? 'Logged' : 'Slip'}: {slipText(sl)}</span>
								<span class="l-cluster"
									><button type="button" class="quiet" aria-label="Change the {b.limit ? 'log' : 'slip'}{sl.time ? ` at ${sl.time}` : ''} of {b.name}" onclick={() => openSlip(b, sl)}>Change</button
									><button type="button" class="quiet" aria-label="Remove the {b.limit ? 'log' : 'slip'}{sl.time ? ` at ${sl.time}` : ''} of {b.name}" onclick={() => dropSlip(b, sl)}>Remove</button></span
								>
							</p>
						{/each}
						{#each day.cravings as c (c.id)}
							<p class="meta">
								<span>Resisted{c.time ? ` at ${c.time}` : ''}</span>
								<button type="button" class="quiet" aria-label="Remove the craving resisted{c.time ? ` at ${c.time}` : ''} for {b.name}" onclick={() => dropCraving(b, c)}>Remove</button>
							</p>
						{/each}
						{#if !day.slips.length && !day.cravings.length}<p class="meta"><span>Nothing logged {data.past ? 'that day' : 'today'} any more.</span></p>{/if}
					</div>
				{/if}
				{#if earlierOpen === b.habitId}
					<!-- An urge let pass a while ago: when it was, on the day shown or another. -->
					<div class="row-line">
						<form method="POST" action="?/craving" class="stack slip" use:enhance={resisted(b.name, b.habitId)}>
							<input type="hidden" name="habit" value={b.habitId} />
							<div class="row">
								<label class="grow">Date <input name="date" type="date" value={data.today} min={b.startDate} max={data.now} required /></label>
								<label>Time <input class="w-time" name="time" type="time" /></label>
							</div>
							<div class="l-cluster">
								<button>Count it as resisted</button>
								<button type="button" class="quiet" onclick={() => closeEarlier(b.habitId)}>Close</button>
							</div>
						</form>
					</div>
				{/if}
				{#if slipOpen === b.habitId}
					{@const day = breakDay(b.habitId)}
					<div class="row-line">
						{#key slipEdit?.id}
							<form
								method="POST"
								action="?/slip"
								class="stack slip"
								tabindex="-1"
								aria-label="{slipEdit ? 'Change' : 'Log'} {b.limit ? 'one' : 'a slip'}: {b.name}"
								use:enhance={({ formData }) => {
									// Something past Count, Date and Time filled in: the hint about them has done its work.
									const told = ['place', 'withWhom', 'feeling', 'notes'].some((k) => String(formData.get(k) ?? '').trim());
									return async ({ result, update }) => {
										if (result.type === 'success') closeSlip();
										await update({ reset: false });
										// After the update, which puts focus on the page: it waits on the row's name.
										if (result.type === 'success') await keepFocus(nameOf(b.habitId));
										if (result.type !== 'success' || !result.data?.slipped) return;
										retireHint('log-resisted');
										if (told) retireHint('log-slip-details');
										const sl = result.data.slipped as { id: string; habit: string };
										const was = result.data.replaced as Record<string, unknown> | undefined;
										if (was) showToast(`Changed a ${b.limit ? 'log' : 'slip'} of ${sl.habit}.`, undoWith('/?/reslip', { slip: JSON.stringify(was), drop: sl.id }));
										else showToast(b.limit ? `Logged one for ${sl.habit}.` : `Slip logged for ${sl.habit}.`, undoWith('/?/unslip', { id: sl.id }));
									};
								}}
							>
								<Hint id="log-slip-details" when={sideHint === 'log-slip-details'} />
								{#if b.slipMeans}<p class="meta muted">Counts as {b.limit ? 'one' : 'a slip'}: {b.slipMeans}</p>{/if}
								<input type="hidden" name="habit" value={b.habitId} />
								{#if slipEdit}<input type="hidden" name="replaces" value={slipEdit.id} />{/if}
								<div class="row">
									<label>Count <input class="w-num" name="count" type="number" min="1" max="1000" step="1" value={slipEdit?.count ?? 1} required /></label>
									<label class="grow">Date <input name="date" type="date" bind:value={slipDate} min={b.startDate} max={data.now} required /></label>
									<label>Time <input class="w-time" name="time" type="time" value={slipEdit ? (slipEdit.time ?? '') : data.past ? '' : nowTime()} /></label>
								</div>
								<!-- The two days a slip is most often logged for, one press each. -->
								<div class="chips" role="group" aria-label="Date of the {b.limit ? 'log' : 'slip'}">
									{#each [[data.now, 'Today'], [addDays(data.now, -1), 'Yesterday']] as [d, word] (d)}
										{#if d >= b.startDate}<button type="button" class="toggle" aria-pressed={slipDate === d} onclick={() => (slipDate = d)}>{word}</button>{/if}
									{/each}
								</div>
								<div>
									<input type="hidden" name="feeling" value={feeling} />
									{#if b.triggers.length}
										<span class="muted meta">How were you feeling? (optional)</span>
										<div class="chips">
											{#each b.triggers as t (t.id)}
												<button type="button" class="toggle" aria-pressed={feeling === t.id} onclick={() => (feeling = feeling === t.id ? '' : t.id)}>{t.name}</button>
											{/each}
										</div>
									{:else}
										<p class="muted meta">No feelings to pick yet. <a href="/habits/{b.habitId}#line-feelings">Add feelings to {b.name}</a> to see which ones come up most.</p>
									{/if}
								</div>
								<div class="row">
									<label class="grow">Where <input name="place" list="places-{b.habitId}" value={slipEdit?.place ?? ''} placeholder="Such as {ex('slipPlace', b.habitId).toLowerCase()}" /></label>
									<label class="grow">With <input name="withWhom" list="with-{b.habitId}" value={slipEdit?.withWhom ?? ''} placeholder="Such as {ex('slipWith', b.habitId)}" /></label>
								</div>
								<datalist id="places-{b.habitId}">
									{#each b.places as p (p)}<option value={p}></option>{/each}
								</datalist>
								<datalist id="with-{b.habitId}">
									{#each day.with as w (w)}<option value={w}></option>{/each}
								</datalist>
								{#if slipNote}
									<NoteBox name="notes" label="Note" rows={2} value={slipEdit?.notes ?? ''} placeholder="{ex('slipNote', b.habitId)} Markdown works." />
								{/if}
								<div class="l-cluster">
									<button>{slipEdit ? 'Save the change' : b.limit ? 'Log' : 'Log slip'}</button>
									{#if !slipNote}<button type="button" class="quiet" onclick={() => (slipNote = true)}>Add a note</button>{/if}
									<button type="button" class="quiet" onclick={() => closeSlip(b.habitId)}>Close</button>
								</div>
							</form>
						{/key}
					</div>
				{/if}
			{/if}
		{/snippet}
		{#snippet actions(b)}
			{#if phone.current}<LogCircle name={calledAs(b)} act={resistedWay(b)} />{:else}
			<!-- Hidden: Resisted counts at once; a slip asks for the passcode under the title first, then logs as usual. -->
			<LogControl
				name={calledAs(b)}
				act={resistedWay(b)}
				ways={isLocked(b) ? [{ label: limitedOf(b) ? 'Log one…' : 'Log a slip…', onselect: () => askPasscodeFor(() => openSlipOf(b.habitId)) }] : breakWays(b)}
			/>{/if}
		{/snippet}
	</EditableList>
{/snippet}

{#snippet prepSection()}
	{#if data.prep.length && !hidden('prep')}
		<h3 class="card-title later-head">Prepare for tomorrow</h3>
		{@render prepList()}
	{/if}
{/snippet}

{#snippet prepList()}
	<ul class="list">
		{#each data.prep as p (p.habitId)}
			<li class="card">
				<strong>{p.name}</strong>
				<p class="meta-line">For {dueWhen(p.date)}</p>
				{#each p.items as it (it.item)}
					<form method="POST" action="?/prep" use:enhance={() => async ({ update }) => update({ reset: false })}>
						<input type="hidden" name="habit" value={p.habitId} />
						<input type="hidden" name="item" value={it.item} />
						<!-- Checkbox's tick: a change posts the box's own state, so what is sent is what is shown. No reset: it would
						     untick the box until the reload lands. -->
						<label class="check"><input type="checkbox" class="tick" name="done" value="true" checked={it.done} onchange={(e) => e.currentTarget.form?.requestSubmit()} /> {it.item}</label>
					</form>
				{/each}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet pausedSection()}
	{@render inCard(pausedList)}
{/snippet}

{#snippet pausedList()}
	<EditableList class="floats-low" items={pausedShown} key={(x) => x.habitId} label={calledAs} rowCard ariaLabel="Paused" onmove={gripped ? (m, order, text) => reorderHabits(m.key, order, text) : undefined}>
		{#snippet row(item)}
			{#if isLocked(item)}
				{@render lockedName(item)}
				<p class="meta-line">Paused until {shortDate(item.pausedUntil!)} · Private</p>
			{:else}
				<span class="name" data-private={decodes(item.habitId)}>{item.name}</span>
				<p class="meta-line">Paused until {shortDate(item.pausedUntil!)}. Streak is safe.</p>
			{/if}
		{/snippet}
		{#snippet actions(item)}
			{#if data.past && !locked && !item.group}{@render openOn(item, 'log-extra')}{/if}
			<a class="quiet" href="/habits/{item.habitId}#pause" aria-label="Change the pause of {calledAs(item)}">Change</a>
		{/snippet}
	</EditableList>
{/snippet}

{#snippet trackingSection()}
	<Hint id="log-tracker" when={sideHint === 'log-tracker'} />
	{@render inCard(trackingList)}
{/snippet}

{#snippet trackingList()}
	<EditableList items={trackingShown} key={(x) => x.habitId} label={calledAs} rowCard ariaLabel="Tracking" onmove={gripped ? (m, order, text) => reorderHabits(m.key, order, text) : undefined}>
		{#snippet row(item)}
			{#if isLocked(item)}
				{@render lockedName(item)}
				<p class="meta-line">Private</p>
			{:else}
				{#if phone.current}{@render aboutName(item, 'tracking')}{:else}
				<span class="name" data-private={decodes(item.habitId)}>{item.name}</span>
				{@render fold1(item.habitId, item.name, true)}{/if}
				{@const last = headlineOf(item, true)}
				{#if last}<p class="meta-line">{last}</p>{/if}
			{/if}
		{/snippet}
		{#snippet lines(item)}
			{#if opened.has(item.habitId) && !isLocked(item)}<div class="row-line open-lines">{@render numberWord(item, true)}</div>{/if}
		{/snippet}
		{#snippet actions(item)}
			{#if !locked}{#if phone.current}<LogCircle name={calledAs(item)} act={openWays(item, 'log-tracker').act} />{:else}{@render openOn(item, 'log-tracker')}{/if}{/if}
		{/snippet}
	</EditableList>
{/snippet}

{#snippet restingSection()}
	<Hint id="log-extra" when={sideHint === 'log-extra'} />
	{@render inCard(restingList)}
{/snippet}

{#snippet restingList()}
	<EditableList class="floats-low" items={restingShown} key={(x) => x.habitId} label={calledAs} rowCard ariaLabel={data.past ? 'Not logged that day' : 'Not due today'} onmove={gripped ? (m, order, text) => reorderHabits(m.key, order, text) : undefined}>
		{#snippet row(item)}
			{#if isLocked(item)}
				{@render lockedName(item)}
				<p class="meta-line">Private</p>
			{:else}
				{#if phone.current}{@render aboutName(item, 'resting')}{:else}<span class="name" data-private={decodes(item.habitId)}>{item.name}</span>{/if}
				{#if item.nextDue || item.ended || item.streak}<p class="meta-line">{restMeta(item)}</p>{/if}
			{/if}
		{/snippet}
		{#snippet actions(item)}
			{#if !data.past && item.earlyVariant && !phone.current}
				<form method="POST" action="?/early" use:enhance={startedEarly}>
					<input type="hidden" name="habit" value={item.habitId} />
					<input type="hidden" name="variant" value={item.earlyVariant.id} />
					<button class="quiet" aria-label="Start early: {item.multiVariant ? item.earlyVariant.name : item.name}">Start early</button>
				</form>
			{/if}
			<!-- Logged anyway, today too: an extra day, kept and shown, which counts as a day done as any log does. -->
			{#if !locked && !item.group && !phone.current}{@render openOn(item, 'log-extra')}{/if}
		{/snippet}
	</EditableList>
{/snippet}

<!-- A log on a day a habit has none (openWays). -->
{#snippet openOn(item: { habitId: string; name: string; locked?: boolean; plain?: boolean }, hint: 'log-extra' | 'log-tracker')}
	{@const w = openWays(item, hint)}
	<LogControl name="{calledAs(item)}{data.past ? `, ${weekdayAndDate(data.today)}` : ''}" act={w.act} ways={w.ways} />
{/snippet}

{#snippet laterSection()}
	{@render inCard(laterList)}
{/snippet}

{#snippet laterList()}
	<EditableList class="floats-low" items={data.later} key={(x) => x.habitId} label={calledAs} rowCard ariaLabel="Started later">
		{#snippet row(item)}
			{#if isLocked(item)}{@render lockedName(item)}{:else}<span class="name" data-private={decodes(item.habitId)}>{item.name}</span>{/if}
			<p class="meta-line">Set up after this day{isLocked(item) ? ' · Private' : ''}</p>
		{/snippet}
		{#snippet actions(item)}
			{#if !locked}
				<form method="POST" action="?/startFrom" use:enhance>
					<input type="hidden" name="habit" value={item.habitId} />
					<input type="hidden" name="date" value={data.today} />
					<button class="quiet" aria-label="Start {calledAs(item)} from {title}">Start from this day</button>
				</form>
			{/if}
		{/snippet}
	</EditableList>
{/snippet}

<!-- On a phone the day note stands here once it has words. + writes them, in a sheet. -->
{#if data.dayNote !== null}{#if !phone.current}<DayNote date={data.today} text={data.dayNote} />{:else if data.dayNote.trim() || typedNote?.day === data.today}<DayNote date={data.today} text={noteNow} rests={noteOpen} onwrite={noted} />{/if}
{:else if data.dayNoteOff && !locked && !phone.current}
	<!-- The day note is off: one quiet way to turn it on, here where it would be. -->
	<p class="meta day-note-way"><button type="button" class="link" onclick={addDayNote}>Add a day note</button>{#if dayNoteWhy} <span class="error">{dayNoteWhy}</span>{/if}</p>
{/if}

{#if form?.error && !form?.habit}<p class="error">{form.error}</p>{/if}

<style>
	/* A hidden private habit's name, the way in: a button drawn as the name it stands for, with a name link's hover. */
	.private-name {
		display: block;
		padding: 0;
		border: none;
		background: none;
		color: inherit;
		text-align: start;
	}
	@media (hover: hover) {
		.private-name:hover {
			text-decoration: underline;
			text-underline-offset: 3px;
		}
	}
	/* A hidden private habit's lock, before its scramble: muted, as the meta line is. */
	.lock-mark {
		display: inline-block;
		margin-inline-end: var(--space-tight);
		vertical-align: -1px;
		color: var(--ink-muted);
	}
	.nudge {
		margin-bottom: var(--space-group);
	}
	:global(.elist > li.stacked) {
		margin-inline-start: var(--space-indent);
	}
	.slip {
		margin-top: var(--space-group);
	}
	/* A whole date shows, its year too: on a phone the time goes to the next line rather than cut it. */
	.slip .grow {
		min-width: 9.5rem;
	}
	/* A slip's Change and Remove stay together at the line's end, as one verb does. */
	.open-lines > p > .l-cluster {
		flex: none;
	}
	/* Words on the ground stand over the floats' shadows (EL.3): the day note's way, the all-done line, the end lists'
	   headings, the timeline's times and its Now line, and the fits line. */
	.day-note-way {
		position: relative;
		z-index: 1;
		margin-top: var(--space-group);
	}
	.grow,
	.card strong {
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* Under the title: the date, which opens the days block, and the one count (TS.5). */
	.today-line {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-inline);
	}
	.today-line .date {
		min-height: var(--target-min);
		align-content: center;
		padding: 0;
		border: 0;
		background: none;
		color: inherit;
		font: inherit;
		cursor: pointer;
	}
	.today-line .chev {
		display: inline-block;
		color: var(--ink);
		transition: rotate var(--duration-quick);
	}
	.today-line .date[aria-expanded='true'] .chev {
		rotate: 90deg;
	}
	.today-line .num {
		color: var(--ink);
	}
	.today-shows {
		flex-basis: 100%;
	}
	.today-empty {
		overflow-wrap: anywhere;
	}
	.today-strip,
	.today-write {
		margin-block-end: var(--space-group);
	}
	.write {
		inline-size: var(--control-md);
		block-size: var(--control-md);
		padding: 0;
		justify-content: center;
	}
	/* PageFrame's .page-cols: one column on a phone; from 64rem Breaking and the end line stand beside the day (TS.11). On
	   a phone the side column comes under the day, a section below it. */
	.today-side:not(:empty) {
		margin-block-start: var(--space-section);
	}
	@media (min-width: 64rem) {
		.today-side:not(:empty) {
			margin-block-start: 0;
		}
	}
	.all-done {
		position: relative;
		z-index: 1;
		margin: var(--space-group) 0;
		font-weight: 600;
	}
	.fits-line {
		position: relative;
		z-index: 1;
	}
	/* A row's ›: Disclosure's fold on the name line, right after the name, so the leading slot stays the grip's (TS.4). A
	   24px box with the chevron in its middle; under a coarse pointer it grows to 44px tall, never wider, so it takes no
	   taps from the name beside it. The ::before is Disclosure's focus ring, so the growth is the ::after. */
	.row-fold {
		--fold-w: max(var(--target-min), var(--space-inline));
		position: relative;
		flex: none;
		width: var(--fold-w);
		min-height: var(--target-min);
		justify-content: center;
		color: var(--ink-muted);
		cursor: pointer;
	}
	/* The name leaves room for the › (its box and the gap before it), so the › never takes a flex line of its own: a long
	   name wraps within that width, and the › stays on its first line. */
	.name:has(+ .row-fold) {
		max-width: calc(100% - var(--target-min) - var(--space-inline));
	}
	@media (pointer: coarse) {
		.row-fold::after {
			content: '';
			position: absolute;
			inset-inline: 0;
			inset-block: calc((100% - var(--target-touch)) / 2);
		}
	}
	/* An open row's lines and its Number: one inset under the meta, each line's verb at its end (TS.9). On a shelf (a row
	   inside a group), which is sunken already, the inset is raised instead. */
	.open-lines {
		display: flex;
		flex-direction: column;
		gap: var(--space-tight);
		margin-block-start: var(--space-inline);
		padding: var(--space-inline) var(--space-group);
		border-radius: var(--radius-inset);
		background: var(--surface-sunken);
	}
	:global(.shelf) .open-lines {
		background: var(--surface-raised);
	}
	/* A past day's note under its row: on its own line, the inset's distance below the name and meta. */
	.day-row-note {
		margin-block-start: var(--space-inline);
	}
	.open-lines > p {
		display: flex;
		align-items: center;
		justify-content: space-between;
		gap: var(--space-inline);
		margin: 0;
	}
	/* A narrow row (a phone) wraps the line's words, never its verb's. */
	.open-lines > p > .quiet {
		flex: none;
		margin-inline-end: calc(-1 * var(--space-tight)); /* the verb's words on the inset's edge, as a row's verb on its card's */
	}
	/* Under a coarse pointer a verb's hit area is its line and half the gap each side, not Button's 44px: the lines are
	   28px apart, so a taller area would take taps inside the next line's verb (as the sentence's ruled words do). */
	@media (pointer: coarse) {
		.open-lines > p > .quiet::before,
		.number-word > :global(.word-button)::before {
			inset-block: calc(-1 * var(--space-tight) / 2);
		}
	}
	/* The Number word: ruled, as the sentence's words are (ViewSentence); its menu hangs from it. */
	.number-word {
		position: relative;
		display: inline-flex;
	}
	.number-word :global(.word-button) {
		min-height: var(--target-min);
		padding: 0;
		border: 0;
		background: none;
		color: var(--ink);
		font: inherit;
		cursor: pointer;
	}
	.number-word :global(.shown) {
		border-bottom: 1px dashed var(--line-control);
	}
	@media (hover: hover) {
		.number-word :global(.word-button:hover .shown) {
			border-bottom-color: var(--ink);
		}
	}
	/* Each list at the end has its heading, on the cards' name column, so its cards never run into the next list's. */
	.later-head {
		position: relative;
		z-index: 1;
		margin: var(--space-section) 0 var(--space-inline);
		padding-inline: var(--space-group);
	}
	/* By time: each time once, in a gutter on its rows' first line, and a Now line between what is past and what is ahead. */
	.timeline {
		list-style: none;
		margin: 0;
		padding: 0;
		display: grid;
		grid-template-columns: max-content minmax(0, 1fr);
		column-gap: var(--space-group);
		row-gap: var(--space-group); /* the slots float 16 apart, as rows do (EL.6) */
	}
	.timeline > li {
		grid-column: 1 / -1;
		display: grid;
		grid-template-columns: subgrid;
		align-items: start;
	}
	/* On its first row's name line: below the card's edge and padding, in the name's line height (the body's). */
	.timeline .when {
		position: relative;
		z-index: 1;
		padding-block-start: var(--space-group);
		font-size: var(--font-size-meta);
		text-align: end;
		color: var(--ink-muted);
	}
	.timeline > .now-line {
		position: relative;
		z-index: 1;
		align-items: center;
		padding-block: var(--space-inline);
	}
	.timeline .now-line > span {
		padding-block-start: 0;
		color: var(--ink);
		font-weight: 600;
	}
	.now-line .now {
		font-size: var(--font-size-meta);
		display: flex;
		align-items: center;
		gap: var(--space-inline);
	}
	.now-line .now::after {
		content: '';
		flex: 1;
		border-block-start: var(--chosen-width) solid var(--line-chosen);
	}
	/* On a phone it parts two cards, its time on the rows' name column. */
	.today-day > .now-line {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		margin: 0;
		padding-block: var(--space-inline);
		padding-inline-start: var(--space-group);
		font-size: var(--font-size-meta);
		font-weight: 600;
	}
	.today-day > .now-line > .now {
		flex: 1;
	}
	/* A phone keeps the cards' width: the time goes over its rows, on their name column. */
	@media (max-width: 28rem) {
		.timeline {
			grid-template-columns: minmax(0, 1fr);
		}
		.timeline .when {
			padding-block-start: 0;
			padding-inline-start: var(--space-group);
			text-align: start;
		}
		.timeline > .now-line {
			display: flex;
			align-items: center;
			gap: var(--space-inline);
		}
		.now-line .now {
			flex: 1;
		}
	}
	/* A kind of line this view hides, in an open row: struck. In the inset (sunken, where nothing muted sits) the words stay
	   ink; on the card a notice's are muted too (RaiseAsk). */
	.line-off > span {
		text-decoration: line-through;
	}
	@media (prefers-reduced-motion: reduce) {
		.today-line .chev {
			transition: none;
		}
	}
</style>
