<script lang="ts">
	import { ex } from '#lib/turn.svelte.ts';
	import { enhance } from '#lib/enhance.ts';
	import { afterNavigate, beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { onMount, tick, untrack, type ComponentProps } from 'svelte';
	import { online } from 'svelte/reactivity/window';
	import { isLoopback, online as reachable } from '#lib/reachability.ts';
	import Timer from './Timer.svelte';
	import { focus as timer, focusOn as focusTimerOn, LOGGED_EVENT, type Logged as FocusLogged } from '#lib/focus/focus.svelte.ts';
	import Place from '#lib/log/Place.svelte';
	import PlaceRow from '#lib/log/PlaceRow.svelte';
	import RestLine from '#lib/log/RestLine.svelte';
	import SetEntry from '#lib/log/SetEntry.svelte';
	import SetMarks from '#lib/log/SetMarks.svelte';
	import SetTable from '#lib/log/SetTable.svelte';
	import EditPlaces, { type EditPlace } from '#lib/log/EditPlaces.svelte';
	import Guide from '#lib/log/Guide.svelte';
	import SetFields from '#lib/log/SetFields.svelte';
	import { countOf, heldField, nextOpen, RESTS, secondsOf, startText, valueOf, type GuidePlace, type LogGuide, type Offer, type Step } from '#lib/log/guide.ts';
	import { clockText, inOrder, slotIn, toCount, withoutSlot, withSlot, withTask, type Plan } from '#lib/log/plan.ts';
	import { circuitsOf, roundWords, type Circuit } from '#lib/log/circuit.ts';
	import { numbersAt, placesAt, setsAt } from '#lib/engine/levels.ts';
	import { momentWord } from '#lib/engine/moments.ts';
	import { listTimes } from '#lib/detail/times.ts';
	import type { Level } from '#lib/engine/streak.ts';
	import { moveDayKeys } from '#lib/log/day-keys.ts';
	import {
		cap, cellsOf, cursor, follow, lastText, leadOf, oneMore, ownRows, partOf, partsStarted, restarted, rowMark, rowName, rowsBySet, rowsText, rowText, setAround, valueText,
		type Cursor, type Field, type LogField, type RowState
	} from '#lib/log/run.ts';
	import { listed, matesOf, pauseBetween, pulled, supersetWith, tie, untie, type TurnPlace, type Turns } from '#lib/log/turns.ts';
	import { turnHere, turnIn, turnOf, withTurn, type Turn } from '#lib/set-turn.ts';
	import { parentPath } from '#lib/engine/parts.ts';
	import { KIND, kindIn, kindNamed, kindOf, partName, partners, seatsOf, setsIn, withoutKind, type KindId } from '#lib/set-kind.ts';
	import Choice from '#lib/ui/Choice.svelte';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetTicks from '#lib/ui/SheetTicks.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import NumberField from '#lib/ui/NumberField.svelte';
	import { endRest, startRest } from '#lib/rest.svelte.ts';
	import { defaultStep } from '#lib/task-types.ts';
	import { units } from '#lib/units-here.ts';
	import { unitFor } from '#lib/stats/format.ts';
	import { effectiveUnit, TIME_BASE } from '#lib/units.ts';
	import { readerFor } from '#lib/time-text.ts';
	import { readNumber } from '#lib/number-text.ts';
	import { enqueue, outbox, save, sendAhead } from '#lib/outbox.svelte.ts';
	import { trip } from '#lib/queueable.ts';
	import { waitingSwaps } from '#lib/queue.ts';
	import { answerHere, keptAs as keptUndo, postAction, runAction, showError, showToast, undoHere, undoWith } from '#lib/toast.svelte.ts';
	import { inSentence } from '#lib/echo.ts';
	import { lastNotes, NOTE, noteOf, quoted, withNote } from '#lib/row-note.ts';
	import { FAILURE, failedOf, withFailure } from '#lib/to-failure.ts';
	import { differs, revOf, type LogContent } from '#lib/logrev.ts';
	import { besides, carryOver, doneBefore, doneLine, fromDraft, keptText, loggedAt, notedDraft, placeKey, setsToDo, startedLog, swapGroups, swapText, usedText, waitingText, withBase, withWaiting, type Logged } from '#lib/log/places.ts';
	import SwapSheet from '#lib/log/SwapSheet.svelte';
	import NoteBox from '#lib/NoteBox.svelte';
	import EarlyAsk from '#lib/log/EarlyAsk.svelte';
	import SavedNote from '#lib/log/SavedNote.svelte';
	import { isEarly, type AsksEarly } from '#lib/engine/day.ts';
	import Markdown from '#lib/Markdown.svelte';
	import { starterFor, untouched } from '#lib/journal.ts';
	import { saveSetting } from '#lib/settings/save.ts';
	import { hasLog, holdsValue, isSuggestion, keepsSuggestions, onlySuggested, setByHand, type PlaceStart } from '#lib/prefill.ts';
	import { clockAt, clockKey, stopClock } from '#lib/log/clocks.svelte.ts';
	import { withMinutes } from '#lib/log/timer.ts';
	import { addParts, fitParts, mostTime, partsTotal, splitOf, SPLIT, type Parts } from '#lib/parts.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import Tour from '#lib/ui/Tour.svelte';
	import { hintNow, type HintId } from '#lib/hints.ts';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';

	import type { ActionData, PageData } from './$types';
	import { backLabel } from '#lib/back.ts';
	import { readPhone } from '#lib/wide.ts';

	/** `onagain` opens the log anew from what the server has. */
	let { data, form, onagain }: { data: Extract<PageData, { routine: null }>; form: ActionData; onagain: () => void } = $props();

	type Values = Record<string, unknown>;
	/** One place in the log: a Slot's Task, or a Task inside it (see engine/parts.ts). */
	interface ItemState {
		sets: RowState[];
		summary: Values;
		/** The tick of a Yes or no Task, or of a step (no fields and nothing inside). */
		tick?: boolean;
		/** Answered by one tap (a station of a round, a place's circle on a phone): its values count, also those only suggested (or, false, none do). */
		kept?: boolean;
		/** Once-per-log fields set by hand: logged, even when the value is the suggested one (see src/lib/prefill.ts). */
		own?: string[];
	}
	type Item = (typeof data.items)[number];
	type Metric = NonNullable<Item['task']>['metrics'][number];

	/** A Task whose fields and last time this page holds, so a swap to it can show at once, also offline. */
	const onDevice = (id: string) => data.alts[id] ?? data.items.find((x) => x.depth === 0 && x.kids === 0 && x.task?.id === id);
	/** A Task a swap can't reach now: offline, and its fields aren't on this device ("Needs a connection"). Never on the server. */
	const away = (id: string) => !isLoopback() && online.current === false && !onDevice(id)?.task;
	/** Swaps that wait to be sent (made offline), by Slot: shown at once, until they sync. */
	const offlinePicks = $derived(waitingSwaps(outbox.items, `/log/${data.occurrence.id}?/swap`));
	/** Every place in the plan: the server's, with a swap made offline in place of its Slot's Task (and its parts). */
	const allItems = $derived(withWaiting(data.items, offlinePicks, onDevice, data.orphans.map((e) => ({ taskId: e.taskId, path: e.path ?? null, values: e.values }))));
	/** The level logged at. Its plan picks the places shown, their sets and numbers (see engine/levels.ts). */
	let level = $state<Level>(untrack(() => (data.levels ? data.occurrence.level : 'target')));
	/** Change the plan is open: it shows every place of the plan, whatever the level. */
	let changing = $state(false);
	/** The places the level holds: all of them, except at a Minimum the plan gives numbers or sets of its own. */
	const inLevel = $derived(placesAt(allItems, level, (it) => isYesNo(it)));
	/** A place out of the level stays while it holds something: what was logged there is never hidden. */
	const holds = (it: (typeof allItems)[number]) => {
		const s = places[placeKey(it)];
		return it.saved.length > 0 || (!!s && (s.sets.some((x) => x.done) || !!s.tick || !!s.kept || !!s.own?.length));
	};
	/** Done several times a day (engine/moments.ts): the Slots of the times that wait, until all of them are asked for. */
	let allTimes = $state(false);
	const waiting = $derived(new Set(allTimes ? [] : data.times.filter((t) => !t.shown).flatMap((t) => t.slotIds)));
	/** The times with nothing of them in the log here: "20:00". */
	const waitingTimes = $derived(changing ? [] : data.times.filter((t) => t.slotIds.some((s) => waiting.has(s)) && !items.some((it) => t.slotIds.includes(it.slotId))).map((t) => momentWord(t.clock)));
	/** What stands over a place: its time where that changes, and its round. */
	const momentOf = (it: Item) => data.times.find((t) => t.slotIds.includes(it.slotId));
	const overPlace = (it: Item, i: number) => [data.times.length && momentOf(it) && (!i || momentOf(items[i - 1]) !== momentOf(it)) ? momentWord(momentOf(it)!.clock) : '', it.roundHead ?? ''].filter(Boolean).join(' · ');
	/** The places in the log: the level's, in the plan's order. */
	const items = $derived(changing ? allItems : allItems.filter((it) => (inLevel.has(it.path) && !waiting.has(it.slotId)) || holds(it)));
	/** Places of the plan the level leaves out, at the top: "7 Tasks aren't in the Minimum." */
	const leftOut = $derived(changing ? 0 : allItems.filter((it) => it.depth === 0 && !inLevel.has(it.path) && !items.includes(it)).length);
	// A swap that leaves the outbox reached the server (or was refused there): the Slot shows what the server holds
	// now, which this page loads again, as a page save that sends it first doesn't.
	let waited: Record<string, string> = {};
	$effect(() => {
		const now = offlinePicks;
		if (Object.keys(waited).some((s) => !(s in now))) void refreshAll();
		waited = now;
	});
	/**
	 * What a Task swapped in starts from when it has no last time of its own: the values the Task it replaced still
	 * had to do, where name and unit match. By Slot; read when its place starts.
	 */
	let carried = $state.raw<Record<string, { id: string; from: string; fields: Metric[]; rows: Values[]; turn: Turn | null }>>({});

	const isSummary = (v: Values) => v._summary === true;
	/** Last time's rows of a place. */
	const rowsBefore = (it: Item) => it.previous.filter((v) => !isSummary(v));
	/** A Yes or no tick: an Entry that only says it was done. */
	const isTick = (v: Values) => v.done === true && Object.keys(v).length === 1;
	/** A Yes or no Task or a step: nothing to fill in and nothing inside, so it gets one tick box. */
	const isYesNo = (it: Item) => !!it.task && !it.task.metrics.length && it.kids === 0;
	/** Quick log (from a shortcut or link): only the fields marked for quick logs. */
	const quickMode = $derived(page.url.searchParams.has('quick'));
	/** Not finished yet: due today, or a past day that was missed, skipped or never logged. */
	const isOpen = $derived(data.occurrence.status !== 'done' && data.canLog);
	/** A finished log: it can always be corrected, and saves as you do. */
	const correcting = $derived(data.occurrence.status === 'done');
	const stage = $derived<'run' | 'correct' | 'read'>(isOpen ? 'run' : correcting ? 'correct' : 'read');

	/**
	 * Where a field's starting value comes from, per its log setting. A tick box always
	 * starts unticked: a tick says you did it this time, so it is never copied. One that starts
	 * from last time starts from the target instead when the target now asks more than last
	 * time did (raised since, or a new phase), so a raise reaches the log, and whenever the last time was on another
	 * Variant that asked something else: a taper's next phase starts at its own dose, not the last one's.
	 */
	function prefillValue(m: Metric, it: Item, last: unknown): unknown {
		const target = it.targets[m.id];
		// Parts say what this log's time went to: a Choice that picks several starts with none.
		if (m.prefill === 'blank' || m.type === 'checkbox' || (m.type === 'choice' && m.several)) return undefined;
		// A Minimum or Stretch that gives the field a number of its own starts from it: that is the plan for this level.
		const own = level === 'minimum' ? it.minTargets[m.id] : level === 'stretch' ? it.stretchTargets[m.id] : undefined;
		if (own !== undefined) return own;
		if (m.prefill === 'target') return target ?? last;
		if (target !== undefined && it.lastPlan && it.lastPlan[m.id] !== target) return target;
		if (typeof last === 'number' && typeof target === 'number' && (m.better === 'less' ? target < last : target > last)) return target;
		return last ?? target;
	}

	const isLong = (m: Metric) => m.type === 'text' && m.long;
	/** A change to the plan or a Task that got no answer: what failed, and that nothing changed. */
	const NO_ANSWER = 'Not saved: the server didn’t answer, so nothing changed. Try again once you’re connected.';
	/** Long text fields that are still empty start with their prompt and starter text (never last time's text). */
	function withStarters(summary: Values, t: NonNullable<Item['task']>): Values {
		for (const m of t.metrics) {
			if (!isLong(m) || m.repeats) continue;
			const v = summary[m.id];
			if (typeof v === 'string' && v.trim()) continue;
			const start = starterFor(m, data.occurrence.date);
			if (start) summary[m.id] = start;
		}
		return summary;
	}

	/** The planned sets and values for a Slot, before anything is logged: a prefill from last time. */
	function planned(it: Item): ItemState {
		const t = it.task;
		if (!t) return { sets: [], summary: {} };
		const repeating = t.metrics.filter((m) => m.repeats);
		const single = t.metrics.filter((m) => !m.repeats);
		// Last time's drops are offered at their set, not planned.
		const prev = setsIn(rowsBefore(it));
		const prevSummary = it.previous.find(isSummary) ?? {};
		const count = repeating.length ? plannedCount(it, level) : 0;
		// Never done: from the values the Task it replaced still had to do.
		const from = prev.length ? prev : carriedTo(it).rows;
		// Swapped in, it stands in the superset the other one stood in.
		const c = untrack(() => carried[it.slotId]);
		const turn = c && !it.depth && c.id !== t.id ? c.turn : null;
		const sets = Array.from({ length: count }, (_, i) => ({
			done: false,
			values: withTurn(Object.fromEntries(
				repeating
					.map((m) => [m.id, prefillValue(m, it, (from[i] ?? from.at(-1))?.[m.id])] as const)
					.filter(([, v]) => v !== undefined)
			), turn)
		}));
		const summary = Object.fromEntries(
			single.map((m) => [m.id, prefillValue(m, it, prevSummary[m.id])] as const).filter(([, v]) => v !== undefined)
		) as Values;
		// A Yes or no Task or a step starts unticked like any tick box: you tick the ones you did.
		return { sets, summary: withStarters(summary, t), tick: false };
	}

	/**
	 * The rows a place plans at a level: the level's sets, else the Target's, else as many as last time. Swapped in after
	 * sets were done with another Task: only the sets still to do. Read when the place starts.
	 */
	function plannedCount(it: Item, l: Level): number {
		const before = untrack(() => setsBefore(it));
		return setsToDo(setsAt(it, l) ?? (setsIn(rowsBefore(it)).length || 1), before);
	}

	/** What carries over to a place from the Task its Slot had before a swap (see `carried`), and from which Task. */
	function carriedTo(it: Item): { from: string; rows: Values[]; ids: string[] } {
		const c = untrack(() => carried[it.slotId]);
		const t = it.task;
		if (!c || !t || it.depth || c.id === t.id || it.previous.some((v) => !isSummary(v))) return { from: '', rows: [], ids: [] };
		return { from: c.from, ...carryOver(c.fields, c.rows, t.metrics.filter((m) => m.repeats)) };
	}

	/**
	 * Build the editable state for a place. A finished log shows what was saved. A log
	 * that is still due shows the saved (ticked) sets first, then the planned sets not
	 * logged yet, so leaving half way through a workout loses nothing.
	 */
	function initial(it: Item): ItemState {
		const t = it.task;
		if (!t) return { sets: [], summary: {} };
		// Sets are Entries with per-set fields; a Yes or no tick is not a set.
		const perSet = t.metrics.some((m) => m.repeats);
		const savedSets = perSet ? it.saved.filter((v) => !isSummary(v) && !isTick(v)) : [];
		const savedSummary = it.saved.find(isSummary) ?? {};
		// Not finished: due today, or a past day that was missed, skipped or never logged.
		const due = data.occurrence.status !== 'done';
		if (due && !it.saved.length) return planned(it);
		const sets = savedSets.map((values) => ({ done: true, values: { ...values } }));
		// What is left of a superset stays one.
		const turn = turnHere(savedSets);
		if (due) sets.push(...planned(it).sets.slice(ownRows(sets).length).map((x) => (turn ? { ...x, values: withTurn(x.values, turn) } : x)));
		return {
			sets,
			// Still open: fields not saved yet show their suggestion again (it is saved only once touched or confirmed).
			summary: due ? { ...planned(it).summary, ...savedSummary } : { ...savedSummary },
			tick: isYesNo(it) && it.saved.some((v) => v.done === true)
		};
	}

	// A draft or timer kept under an id this day had before moves to the id it has now.
	untrack(() => {
		try {
			moveDayKeys(localStorage, data.occurrence.formerIds, data.occurrence.id);
		} catch {
			// No storage (the server's render, or blocked): nothing to move.
		}
	});
	const DRAFT = untrack(() => `log-draft:${data.occurrence.id}`);
	interface Draft {
		/** By place; drafts from before this are a list. */
		log: Record<string, ItemState> | ItemState[];
		notes: string;
		level: 'minimum' | 'target' | 'stretch';
		synced: boolean;
		/** The versions it grew from (see `bases`); drafts from before this have none. */
		bases?: string[];
		/** See `held`; drafts from before this have none. */
		held?: Record<string, Logged[]>;
	}
	const readDraft = (): Draft | null => {
		try {
			return JSON.parse(localStorage.getItem(DRAFT) ?? 'null');
		} catch {
			return null;
		}
	};

	/**
	 * What each place had logged when it was last shown, by place, so it is saved with the log when a
	 * swap, Pick another or a reload takes the place away before that reached the server: a past day
	 * reaches it only on Finish. Kept with the draft.
	 */
	let held = $state.raw<Record<string, Logged[]>>({});
	/** What is being logged, by place. A place that goes keeps its values here, in case it comes back. */
	const places = $state<Record<string, ItemState>>(untrack(() => Object.fromEntries(allItems.map((it) => [placeKey(it), initial(it)]))));
	/** The prefill, to show which values differ from it. */
	const startOf = (it: Item): ItemState => (data.occurrence.status === 'done' ? initial(it) : { ...initial(it), sets: planned(it).sets });
	let base = $state.raw<Record<string, ItemState>>(untrack(() => Object.fromEntries(allItems.map((it) => [placeKey(it), startOf(it)]))));
	// A place that comes into the log (a swap, a reroll, a part added) starts as the log does.
	$effect.pre(() => {
		const fresh = allItems.filter((it) => untrack(() => !places[placeKey(it)]));
		untrack(() => {
			for (const it of fresh) {
				const s = initial(it);
				base = { ...base, [placeKey(it)]: startOf(it) };
				places[placeKey(it)] = s;
			}
		});
	});
	/** The same, in the order the log shows them. */
	const log = $derived(items.map((it) => places[placeKey(it)] ?? initial(it)));
	const baseOf = (i: number): ItemState | undefined => base[placeKey(items[i])];
	let notes = $state(untrack(() => data.occurrence.notes));
	let problem = $state('');
	const levelNames = { minimum: 'Minimum', target: 'Target', stretch: 'Stretch' } as const;
	/** The number a field aims for at the chosen level (see engine/levels.ts). */
	function targetAt(it: Item, id: string): number | undefined {
		return numbersAt(it, level)[id];
	}
	// ----- Autosave: every change is kept on this device at once, and on the server shortly after -----
	let saveTimer: ReturnType<typeof setTimeout> | undefined;
	/** The autosave sent and not answered yet. */
	let onTheWay: ReturnType<typeof save> | undefined;
	let saveState = $state<'idle' | 'saving' | 'saved' | 'local' | 'refused'>('idle');
	let refusedWhy = $state('');
	/**
	 * The versions of this log that this one grew from: what the server had when it was loaded, and
	 * what was sent since and not answered yet. The server refuses a save made from any other.
	 */
	let bases = $state.raw<string[]>(untrack(() => [data.rev]));
	/** The log as another device left it, and what was being saved when that came out. */
	let theirs = $state.raw<(LogContent & { rev: string; from: 'autosave' | 'finish' }) | null>(null);
	const snapshot = $derived(JSON.stringify({ log, notes, level }));
	let primed = false;

	onMount(() => {
		// Restore work that never reached the server (a reload while offline, a crash).
		const d = readDraft();
		// Also what is planned and not logged yet, such as a weight carried to the sets still to do,
		// as long as the server's log is still the one this draft grew from.
		if (d && data.occurrence.status !== 'done' && (!d.synced || d.bases?.includes(data.rev))) {
			Object.assign(places, fromDraft(d.log, allItems));
			if (data.levels) level = d.level;
			held = d.held ?? {};
			// Not what is on the server now: if that changed since, the save says so.
			if (d.bases?.length) bases = d.bases;
			const noteBase = data.noteBase;
			if (noteBase) {
				// A past day not finished keeps its note on the server: the draft's only while it is the newer one.
				const back = notedDraft({ notes: d.notes, bases }, { rev: data.rev, notes: data.occurrence.notes }, (text) => revOf({ ...noteBase, notes: text }));
				notes = back.notes;
				bases = back.bases;
			} else notes = d.notes;
		}
		restoreOffer();
		return () => clearTimeout(saveTimer);
	});

	$effect(() => {
		void snapshot;
		if (!primed) {
			primed = true;
			return;
		}
		untrack(() => {
			if (!isOpen && !correcting) return;
			// A finished log the focus timer added to: the field shows what the server holds already, so nothing is sent.
			if (mirrored) return void (mirrored = false);
			// A finished log saves as it is corrected; there is nothing to finish, so no draft of it.
			if (isOpen) writeDraft(false);
			// A past day is saved on Finish only, so leaving it half done doesn't leave a partial log.
			if (data.past && isOpen) return;
			clearTimeout(saveTimer);
			saveTimer = setTimeout(autosave, 1500);
		});
	});

	function writeDraft(synced: boolean) {
		held = { ...held, ...Object.fromEntries(items.map((it, i) => [placeKey(it), entriesAt(it, i, false)])) };
		try {
			localStorage.setItem(DRAFT, JSON.stringify({ log: $state.snapshot(places), notes, level, synced, bases, held }));
		} catch {
			/* storage blocked */
		}
	}
	const hasDraft = () => {
		try {
			return localStorage.getItem(DRAFT) !== null;
		} catch {
			return false;
		}
	};
	const clearDraft = () => {
		try {
			localStorage.removeItem(DRAFT);
		} catch {
			/* storage blocked */
		}
	};
	const saveUrl = () => `/log/${data.occurrence.id}?/save`;

	async function autosave() {
		saveTimer = undefined;
		const sent = snapshot;
		saveState = 'saving';
		// Correcting: what counts is worked out again, so it is finished again with what it holds now.
		const gaps = correcting ? missing() : [];
		if (gaps.length) {
			saveState = 'refused';
			refusedWhy = `Fill in ${gaps.join(', ')}.`;
			return { kind: 'refused' as const, why: refusedWhy };
		}
		const body = payload(correcting, true);
		const mine = sending(body);
		const going = save(saveUrl(), [['payload', body]], data.habitName);
		onTheWay = going;
		const a = await going;
		if (onTheWay === going) onTheWay = undefined;
		// The server holds exactly this now; what was sent after it may be there next.
		if (a.kind === 'saved') {
			bases = bases.slice(bases.indexOf(mine));
			theirs = null;
			if (correcting) reachedLevel(JSON.parse(body) as LogContent, a.data, snapshot === sent);
		}
		if (a.kind === 'refused' && a.stale) changedElsewhere(a.stale, 'autosave');
		// Changed while it was being sent: the next save, on its way or waiting to go, says how that went. With none
		// coming (the change was the server's answer itself), this one does, so "Saving…" never stays.
		if (snapshot !== sent && (saveTimer !== undefined || onTheWay !== undefined)) return a;
		if (a.kind === 'saved' && isOpen) writeDraft(true);
		if (a.kind === 'saved' && correcting) offerUndo();
		refusedWhy = a.kind === 'refused' ? a.why : '';
		saveState = a.kind === 'later' ? 'local' : a.kind;
		return a;
	}

	/**
	 * A finished log is at the level its values reach, which the server works out: the picker follows it, and the next
	 * save grows from the log at that level. `still`: nothing changed here since it was sent, so nothing is sent for it.
	 */
	function reachedLevel(sent: LogContent, answer: Record<string, unknown> | undefined, still: boolean) {
		const now = answer?.level as Level | undefined;
		if (!data.levels || !now || now === sent.level) return;
		bases = withBase(bases, revOf({ ...sent, level: now }));
		if (level !== sent.level) return;
		mirrored = still;
		level = now;
	}

	/** What is being sent may be on the server before its answer is here: later saves may grow from it. */
	function sending(body: string): string {
		const rev = revOf(JSON.parse(body) as LogContent);
		bases = withBase(bases, rev);
		if (isOpen) writeDraft(false);
		return rev;
	}

	/**
	 * A past day's note keeps itself (?/note) while the rest waits for Finish: the version of the log each note sent
	 * leaves on the server is one Finish may grow from, so finishing after a note is never taken for another device's change.
	 * It goes in the draft too, so a reload or coming back later still knows it. A draft cleared (Finish, Same as last
	 * time) stays gone: a note sent as the page leaves after it doesn't bring it back.
	 */
	function noteSent(text: string) {
		if (!data.noteBase) return;
		bases = withBase(bases, revOf({ ...data.noteBase, notes: text }));
		if (isOpen && hasDraft()) writeDraft(false);
	}
	/** What the day stays while only its note is kept. */
	const keptAs = $derived(data.occurrence.status === 'skipped' ? 'skipped' : data.occurrence.status === 'missed' ? 'missed' : 'open');

	function changedElsewhere(now: unknown, from: 'autosave' | 'finish') {
		clearTimeout(saveTimer);
		saveTimer = undefined;
		theirs = { ...(now as LogContent & { rev: string }), from };
	}
	const taskName = (id: string) => items.find((it) => it.task?.id === id)?.task?.name ?? 'another Task';
	const changed = $derived(theirs ? differs(JSON.parse(payload(false, true)) as LogContent, theirs, taskName) : []);

	/** Save this one over what the other device left. */
	async function keepMine() {
		if (!theirs) return;
		const { rev, from } = theirs;
		bases = [rev];
		theirs = null;
		if (from === 'finish') {
			await tick(); // the form holds the payload
			finishForm?.requestSubmit();
		} else await autosave();
	}
	/** Show what the other device left. This one is kept aside, so it can be had back. */
	const ASIDE = untrack(() => `log-aside:${data.occurrence.id}`);
	function useTheirs() {
		try {
			localStorage.setItem(ASIDE, JSON.stringify({ log: $state.snapshot(places), notes, level }));
		} catch {
			/* storage blocked: there is nothing to have back */
		}
		clearDraft();
		theirs = null;
		location.reload();
	}
	function restoreOffer() {
		let d: Pick<Draft, 'log' | 'notes' | 'level'> | null = null;
		try {
			d = JSON.parse(localStorage.getItem(ASIDE) ?? 'null');
			localStorage.removeItem(ASIDE);
		} catch {
			/* storage blocked */
		}
		if (!d) return;
		const mine = d;
		showToast('Showing what the other device saved.', () => {
			if (!mounted) {
				// Kept for the next time it is opened, which offers it again.
				localStorage.setItem(ASIDE, JSON.stringify(mine));
				return 'Open the log to bring yours back.';
			}
			Object.assign(places, fromDraft(mine.log, allItems));
			notes = mine.notes;
			if (data.levels) level = mine.level;
		});
	}

	// Leaving before the autosave ran (Back right after a tick): save first, then go, so the
	// page you land on already shows it.
	beforeNavigate((nav) => {
		if (saveTimer === undefined) return;
		clearTimeout(saveTimer);
		// Leaving the app (or Back to a page loaded on its own): the page goes away, so send
		// the save in a request that outlives it.
		if (nav.willUnload || !nav.to) {
			saveTimer = undefined;
			const body = new FormData();
			const sent = payload(false, true);
			sending(sent);
			body.set('payload', sent);
			void fetch(saveUrl(), { method: 'POST', body, keepalive: true, headers: { 'x-sveltekit-action': 'true' } }).catch(() => {});
			return;
		}
		// The browser's own Back can't wait; the save still goes out.
		if (nav.type === 'popstate') return void autosave();
		nav.cancel();
		const to = nav.to.url;
		autosave().finally(() => goto(to));
	});
	/** Stop a pending autosave, for actions that save the log another way. */
	const dropAutosave = () => {
		clearTimeout(saveTimer);
		saveTimer = undefined;
	};
	/**
	 * Save the log as it is here, after a save on its way, before an action that takes a place out of
	 * it (a swap, Pick another, out of the plan), so the server holds what was logged there. Always,
	 * not only with a save pending: one may have waited, been refused, or a draft come back unsaved.
	 * A past day is saved on Finish only: it is kept on this device, with what each place holds.
	 */
	async function saveFirst() {
		if (data.past) {
			writeDraft(false);
			return { kind: 'saved' as const };
		}
		await onTheWay;
		dropAutosave();
		return autosave();
	}

	/**
	 * What each place started with: its suggested values (last time's, or targets) and what was saved.
	 * A finished log suggests nothing: it shows only what was saved, so whatever is typed into it is a log.
	 */
	const starts = $derived<PlaceStart[]>(
		items.map((it) => ({ prefill: correcting ? {} : planned(it).summary, saved: it.saved.find(isSummary) ?? {}, savedAny: it.saved.length > 0 }))
	);
	/** A once-per-log field set by hand. */
	function setOnce(i: number, id: string, v: unknown) {
		setByHand(log[i], id, v);
		// Taken back by its circle, a place counts again once something is typed in it. A station waits for its tick.
		if (log[i].kept === false && !stationIn.has(i)) log[i].kept = undefined;
	}
	/**
	 * A level chip brings that level's plan (see engine/levels.ts): its places, and at each place still to log its sets
	 * and numbers. Only rows not done come or go, and a count changed by hand stays. A number the level gives a field
	 * goes where nothing was typed or ticked; a number typed or saved here stays. A finished log takes no numbers from
	 * it: all it shows is what was logged.
	 */
	function pickLevel(l: Level) {
		const was = level;
		level = l;
		if (was === l || stage === 'read') return;
		for (const it of allItems) {
			const key = placeKey(it);
			const s = places[key];
			if (!s || !it.task) continue;
			if (it.task.metrics.some((m) => m.repeats)) {
				const from = plannedCount(it, was);
				const to = plannedCount(it, l);
				if (ownRows(s.sets).length === from && to !== from) s.sets = toCount(s.sets, to);
			}
			const numbers = numbersAt(it, l);
			const saved = it.saved.find(isSummary) ?? {};
			for (const m of it.task.metrics) {
				if (numbers[m.id] === undefined) continue;
				if (m.repeats) {
					for (const x of ownRows(s.sets)) if (!x.done && !x.own?.includes(m.id)) x.values[m.id] = numbers[m.id];
				} else if (isOpen && !s.own?.includes(m.id) && !(m.id in saved)) s.summary[m.id] = numbers[m.id];
			}
			startParts(it);
			// What the level suggests is the start now: what differs from it reads as changed.
			if (isOpen) base = { ...base, [key]: startOf(it) };
		}
	}
	// ----- A Choice that picks several (lib/parts.ts): each option picked, with the minutes spent on it -----
	/** A Task's one time field logged once per log, which the parts of a Choice that picks several share out. */
	function timeOf(it: Item): Metric | null {
		const ts = it.task?.metrics.filter((m) => m.type === 'duration' && !m.repeats) ?? [];
		return ts.length === 1 ? ts[0] : null;
	}
	/** The parts picked at a place: those it holds, and its one value unless that is only a suggestion. */
	function partsHere(i: number, m: Metric): Parts {
		const s = log[i].summary;
		const p = { ...(splitOf(s)[m.id] ?? {}) };
		const one = s[m.id];
		if (typeof one === 'string' && one && !(one in p) && !isPrefill(i, m.id)) p[one] = 0;
		return p;
	}
	/**
	 * The parts as they are now: the Choice keeps the one with the most time as its value, and the time field holds at
	 * least them all (what it holds beyond them is not split).
	 */
	function setParts(i: number, m: Metric, p: Parts) {
		const s = log[i].summary;
		setOnce(i, SPLIT, { ...splitOf(s), [m.id]: p });
		setOnce(i, m.id, mostTime(p, s[m.id], (m.choices ?? []).map((c) => c.id)));
		const t = timeOf(items[i]);
		const sum = partsTotal(p);
		if (t && sum > 0 && (typeof s[t.id] !== 'number' || isPrefill(i, t.id) || (s[t.id] as number) < sum)) setOnce(i, t.id, sum);
	}
	function togglePart(i: number, m: Metric, id: string) {
		const p = partsHere(i, m);
		if (id in p) delete p[id];
		else p[id] = 0;
		setParts(i, m, p);
	}
	const setPart = (i: number, m: Metric, id: string, v: number | null) => setParts(i, m, { ...partsHere(i, m), [id]: Math.max(0, v ?? 0) });
	/** The least a time field takes: the parts beside it of each Choice that picks several. */
	function partsFloor(i: number, m: Metric): number {
		const it = items[i];
		if (timeOf(it)?.id !== m.id) return 0;
		return Math.max(0, ...(it.task?.metrics ?? []).filter((x) => x.type === 'choice' && x.several).map((x) => partsTotal(partsHere(i, x))));
	}
	function setTime(i: number, m: Metric, v: number | null) {
		const least = partsFloor(i, m);
		if (least > 0 && (v === null || v < least)) said = `${m.name} can't go below its parts: ${least} ${m.unit || 'min'}.`;
		setOnce(i, m.id, least > 0 && (v === null || v < least) ? least : v);
	}
	/** What a minute is in a time field's own unit, and its target in minutes, for its timer. */
	const perMinute = (m: Metric) => (units().convertible(TIME_BASE, effectiveUnit(m)) ? units().convert(1, TIME_BASE, effectiveUnit(m)) : 1);
	const targetMinutes = (it: Item, m: Metric) => {
		const t = targetAt(it, m.id);
		return typeof t === 'number' ? Math.round((t / perMinute(m)) * 10) / 10 : null;
	};
	/** Stop every timer of this log, or of one place of it, and put its time in, as Stop does. Whether any ran. */
	function stopClocks(only?: number): boolean {
		let any = false;
		items.forEach((it, i) => {
			if (only !== undefined && only !== i) return;
			for (const m of it.task?.metrics ?? []) {
				if (m.type !== 'duration' || m.repeats) continue;
				const minutes = stopClock(clockKey(data.occurrence.id, m.id), targetMinutes(it, m));
				if (minutes === null) continue;
				const now = log[i].summary[m.id];
				setOnce(i, m.id, withMinutes(isPrefill(i, m.id) || typeof now !== 'number' ? 0 : now, minutes, perMinute(m)));
				any = true;
			}
		});
		return any;
	}
	const notSplitHere = (i: number, m: Metric, t: Metric) => {
		const v = log[i].summary[t.id];
		return Math.max(0, Math.round(((typeof v === 'number' ? v : 0) - partsTotal(partsHere(i, m))) * 1000) / 1000);
	};

	/** A chip that only shows a suggestion is picked by a tap; one picked by hand is unpicked. */
	const pickChip = (i: number, id: string, choice: string) =>
		setOnce(i, id, log[i].summary[id] === choice && !isSuggestion(log[i], starts[i], id) ? null : choice);
	/** Finish was answered "Yes" for places that still show only suggested values: they are kept. */
	let suggestionsConfirmed = $state(false);

	/**
	 * What gets saved. Only ticked sets: a planned set nobody ticked was not done (Finish asks
	 * first, see untickedSets). Every set counts as done on a quick log, since only some
	 * fields are shown there. A suggested value (last time's, or the target) nobody touched is
	 * not saved as you go, and on Finish only as src/lib/prefill.ts says.
	 */
	function payload(finish: boolean, stay = false) {
		const entries = items.flatMap((it, i) => entriesAt(it, i, finish));
		// Values for places this log no longer shows go back as they were.
		entries.push(...elsewhere());
		return JSON.stringify({ finish, stay, notes, entries, level, variant: data.occurrence.variantId, back: data.back, bases });
	}
	/**
	 * What the log holds besides the places of its plan: a Slot's Task before a swap, a part removed. A place the level
	 * leaves out holds nothing (else it shows), so nothing it held before is sent again.
	 */
	function elsewhere() {
		return besides(held, allItems, data.orphans.map((e) => ({ taskId: e.taskId, path: e.path ?? null, values: e.values })));
	}
	/**
	 * Sets done here with another Task before its Slot was swapped, at this place only: the parts of a Task with parts
	 * swapped away get a done line each but leave the new Task its sets. Hoisted: the places start with it.
	 */
	function setsBefore(it: Item) {
		return doneBefore(elsewhere().filter((e) => e.path === it.path), it).reduce((n, d) => n + d.sets, 0);
	}
	/** Done here with another Task before its Slot was swapped, a line each: "Bench press · 2 sets done". */
	const doneLines = (it: Item) =>
		doneBefore(elsewhere(), it).map(({ taskId, sets }) => {
			const t = data.library.find((l) => l.id === taskId) ?? data.orphanTasks[taskId];
			return doneLine(t?.name ?? 'Another Task', sets, t?.rowOne ?? 'set', t?.rowMany ?? 'sets');
		});
	/** What gets saved at a place. Each value says where it sits, so the same Task in two places keeps its own. */
	function entriesAt(it: Item, i: number, finish: boolean): Logged[] {
		const path = it.path;
		const t = it.task;
		if (!t) return [];
		const entries: Logged[] = [];
		const s = log[i];
		const repeatingIds = t.metrics.filter((m) => m.repeats).map((m) => m.id);
		const counts = (set: { done: boolean; values: Values }) => set.done || (quickMode && finish);
		const sets = repeatingIds.length ? s.sets.filter(counts) : [];
		for (const set of sets) {
			entries.push({
				taskId: t.id,
				path,
				values: withNote(withFailure({ ...kindIn(set.values), ...turnIn(set.values), ...Object.fromEntries(repeatingIds.map((id) => [id, set.values[id] ?? null])) }, failedOf(set.values)), noteOf(set.values))
			});
		}
		// A long text field that still holds only its starter text counts as not written.
		const longs = new Map(t.metrics.filter(isLong).map((m) => [m.id, m]));
		const keep = stationIn.has(i) ? !!s.kept : (quickMode && finish) || keepsSuggestions(log, starts, i, { finish, confirmed: suggestionsConfirmed, each: rowsHere });
		const filled = Object.entries(s.kept === false ? {} : s.summary).filter(
			([k, v]) =>
				v !== '' &&
				v !== null &&
				v !== undefined &&
				!(longs.has(k) && untouched(longs.get(k)!, v, data.occurrence.date)) &&
				(keep || !isSuggestion(s, starts[i], k))
		);
		if (filled.length) entries.push({ taskId: t.id, path, values: { ...Object.fromEntries(filled), _summary: true } });
		if (s.tick && isYesNo(it)) entries.push({ taskId: t.id, path, values: { done: true } });
		return entries;
	}

	const empty = (v: unknown) => v === undefined || v === null || v === '' || v === false;

	/** Planned sets with values in them that nobody ticked, which Finish would leave out. */
	function untickedSets(): number {
		if (quickMode || !isOpen) return 0;
		let n = 0;
		items.forEach((it, i) => {
			if (stationIn.has(i)) return;
			if (circuits.has(i)) n += rowsAt(i).filter((x) => !x.done).length;
			const ids = it.task?.metrics.filter((m) => m.repeats).map((m) => m.id) ?? [];
			n += log[i]?.sets.filter((set) => !set.done && (ids.some((id) => !empty(set.values[id])) || noteOf(set.values))).length ?? 0;
		});
		return n;
	}
	/** Places that still show only suggested values while others have a log (a session left half way), by name. */
	function suggestedPlaces(): string[] {
		if (quickMode || !isOpen) return [];
		return onlySuggested(log, starts).filter((i) => !stationIn.has(i)).map((i) => {
			const it = items[i];
			const round = [...it.path.matchAll(/#(\d+)/g)].at(-1)?.[1];
			return `${it.task?.name ?? 'Task'}${round ? ` (round ${round})` : ''}`;
		});
	}
	let finishForm = $state<HTMLFormElement>();
	/** A Finish hours ahead of the habit's time, held until its question is answered (EarlyAsk); once it is, not asked again here. */
	let asking = $state.raw<{ asks: AsksEarly; now: string; yes: { onselect: () => void } } | null>(null);
	let saidEarly = false;
	/** True when the habit asks before a log this early: `go` then waits for the answer. */
	function heldEarly(go: () => void): boolean {
		const now = new Date().toTimeString().slice(0, 5);
		if (saidEarly || !isOpen || !isEarly(data.early, now)) return false;
		const onselect = () => {
			saidEarly = true;
			asking = null;
			go();
		};
		asking = { asks: data.early, now, yes: { onselect } };
		return true;
	}
	const unticked = $derived(untickedSets());
	const suggested = $derived(suggestionsConfirmed ? [] : suggestedPlaces());
	/** Required fields that are still empty: where each is (its place, field and row) and its name. */
	function gapsAt(): { i: number; id: string; set: number | null; name: string }[] {
		const out: { i: number; id: string; set: number | null; name: string }[] = [];
		items.forEach((it, i) => {
			const t = it.task;
			if (!t || (stationIn.has(i) && !answered(i))) return;
			for (const m of t.metrics.filter((x) => x.required)) {
				const row = m.repeats ? log[i].sets.findIndex((s) => (s.done || quickMode) && empty(s.values[m.id])) : -1;
				const bad = m.repeats
					? row >= 0 || !log[i].sets.length
					: isLong(m)
						? untouched(m, log[i].summary[m.id], data.occurrence.date)
						: empty(log[i].summary[m.id]);
				if (bad) out.push({ i, id: m.id, set: m.repeats ? Math.max(0, row) : null, name: `${t.name}: ${m.name}` });
			}
		});
		return out;
	}
	/** Required fields that are still empty, by name. */
	const missing = (): string[] => gapsAt().map((g) => g.name);
	/** Finish was refused for an empty field: open its place (and row) and put the cursor in it. */
	async function showMissing() {
		const gap = gapsAt()[0];
		if (!gap) return;
		const key = placeKey(items[gap.i]);
		if (sheetOf[key]) openSheet(gap.i, gap.set);
		else if (isPlace(gap.i)) openRow(gap.i, gap.set);
		await tick();
		const box = document.querySelector(`[data-place="${CSS.escape(key)}"]`);
		const field =
			box?.querySelector<HTMLElement>(`[data-field="${CSS.escape(gap.id)}"] :is(input:not([type='checkbox']), select, textarea, input)`) ??
			box?.querySelector<HTMLElement>(`[data-field="${CSS.escape(gap.id)}"] .toggle`) ??
			box?.querySelector<HTMLElement>('input:not([disabled]), select:not([disabled]), textarea');
		field?.scrollIntoView({ block: 'center' });
		field?.focus({ preventScroll: true });
	}

	// ----- Running the log: one open row; Done is the only thing that logs a set -----

	let at = $state<Cursor | null>(null);
	/** The place you are in. */
	let here = $state<string | null>(null);
	/** The row that was just logged, for a moment: one press logs one set. */
	let logged = $state<Cursor | null>(null);
	let said = $state('');
	const LOGGED_MS = 1000;

	const repeatingOf = (it: Item) => shownMetrics(it.task?.metrics.filter((m) => m.repeats) ?? []);
	const inRows = (it: Item) => repeatingOf(it).length > 0;
	/** Tasks whose parts repeat: one place each, with its rounds as rows and its parts as their stations. */
	const circuits = $derived(quickMode ? new Map<number, Circuit>() : circuitsOf(items.map((it) => ({ path: it.path, kids: it.kids, inRows: inRows(it) }))));
	const stationIn = $derived(new Set([...circuits.values()].flatMap((c) => c.rounds.flat())));
	/** A station is done: its tick, its sets, or a value you gave or left as it was with its tick. */
	function answered(j: number): boolean {
		const s = log[j];
		if (isYesNo(items[j])) return !!s.tick;
		return inRows(items[j]) ? s.sets.length > 0 && s.sets.every((x) => x.done) : (s.kept ?? hasLog(s, starts[j]));
	}
	const isPlace = (i: number) => !stationIn.has(i) && (inRows(items[i]) || circuits.has(i));
	const phone = readPhone();
	const onPhone = $derived(phone.current && !quickMode);
	/** Its places are cards and rows. One place with a few fields and nothing beside it stands on the page itself. */
	const rowsHere = $derived(onPhone && !(items.length === 1 && !isPlace(0) && !!items[0].task?.metrics.length));
	const rowsAt = (i: number): RowState[] => circuits.get(i)?.rounds.map((r) => ({ done: r.every(answered), values: {} })) ?? log[i].sets;
	const wordsAt = (i: number) => {
		const t = items[i].task!;
		return circuits.has(i) ? roundWords(t) : { one: t.rowOne, many: t.rowMany };
	};
	/** What a station holds, in words. */
	const stationText = (j: number) =>
		[rowsText(repeatingOf(items[j]) as Field[], log[j].sets), ...(items[j].task?.metrics ?? []).filter((m) => !m.repeats && !isLong(m)).map((m) => valueText(m as Field, log[j].summary[m.id]))].filter(Boolean).join(' · ');
	function markStation(j: number, on: boolean) {
		const s = places[placeKey(items[j])];
		if (isYesNo(items[j])) s.tick = on;
		for (const x of s.sets) x.done = on;
		// Its once-only values go with its tick, beside its rows too.
		if (items[j].task?.metrics.some((m) => !m.repeats)) s.kept = on;
	}
	/** One press for a whole round. A number changed in it goes on to the rounds still to do. */
	function markRound(c: Circuit, r: number, on: boolean) {
		c.rounds[r].forEach((j, station) => {
			// What a station was answered with already stays as it is.
			if (on !== answered(j)) markStation(j, on);
			if (!on) return;
			const keys = c.rounds.map((x) => placeKey(items[x[station]]));
			places[keys[r]].sets.forEach((_, k) => {
				const rows = keys.map((key) => places[key].sets[k]);
				const start = keys.map((key) => base[key]?.sets[k]);
				if (rows.some((x) => !x) || start.some((x) => !x)) return;
				follow(rows, start as RowState[], r, metricsOf(items[j])).forEach((x, n) => (places[keys[n]].sets[k] = x));
			});
		});
	}
	const runPlaces = $derived(items.flatMap((it, i) => (isPlace(i) ? [{ key: placeKey(it), sets: rowsAt(i), i }] : [])));
	/** The same with whose turn each row is, for the order they are done in (src/lib/log/turns.ts). */
	const turnPlaces = $derived(runPlaces.map(({ key, sets, i }): TurnPlace => ({ key, rows: sets.map((x, k) => ({ done: x.done, part: partOf(sets, k), lead: leadOf(sets, k), turn: turnOf(x.values) })), rest: ownRest(items[i]) })));
	/** Come back to in the middle of a round, it goes on with the one whose turn it is. */
	const due = $derived(here === null && stage === 'run' ? nextOpen(turnPlaces, null) : null);
	const row = $derived(stage === 'run' ? cursor(runPlaces, at ?? (due && { key: due.key, set: due.row }), here) : at);
	const setsLeft = $derived(runPlaces.some((p) => p.sets.some((x) => !x.done)));
	/** Sets done before a swap are still this log's: a swap never takes them off the count, and Finish saves them. */
	const doneElsewhere = $derived(items.reduce((n, it) => n + setsBefore(it), 0));
	const setsDone = $derived(doneElsewhere + runPlaces.reduce((n, p) => n + ownRows(p.sets).filter((x) => x.done).length, 0));
	const setsAll = $derived(doneElsewhere + runPlaces.reduce((n, p) => n + ownRows(p.sets).length, 0));
	/** The Tasks' own word for their rows, when they share one. */
	const shared = (words: string[], or: string) => (new Set(words).size === 1 ? words[0] : or);
	const oneWord = $derived(shared(runPlaces.map((p) => wordsAt(p.i).one), 'row'));
	const allWords = $derived(shared(runPlaces.map((p) => wordsAt(p.i).many), 'rows'));

	function show(key: string) {
		tick().then(() => document.querySelector(`[data-place="${CSS.escape(key)}"] .lg-open`)?.scrollIntoView({ block: 'nearest' }));
	}
	function openRow(i: number, set: number | null) {
		const key = placeKey(items[i]);
		here = key;
		at = set === null ? null : { key, set };
		if (set !== null) show(key);
	}
	function unfold(i: number) {
		const rows = rowsAt(i);
		const left = rows.some((x) => !x.done) && stage === 'run';
		openRow(i, left ? null : rows.length - 1);
		show(placeKey(items[i]));
	}
	const metricsOf = (it: Item) => repeatingOf(it) as Field[];
	const fieldsOf = (it: Item): LogField[] => repeatingOf(it).map((m) => ({ ...m, step: stepOf(m) }));
	/** "set 2", "set 2, drop". */
	const nameAt = (i: number, k: number) => rowName(rowsAt(i), k, wordsAt(i).one);

	// ----- What is no set of its own: a drop straight on from one, a few more after a short pause, a warm-up before them (src/lib/set-kind.ts) -----

	/** The weight of a row, which a drop makes lighter: its first plain number that is no time, unless less of it is better. */
	const loadOf = (it: Item) => repeatingOf(it).find((m) => m.type === 'number' && m.better !== 'less' && !units().isTime(effectiveUnit(m)));
	/** For what is done in sets: rows called that, or something times a count. A row of a meal or a lap has no drops. */
	const takesParts = (it: Item) => !!it.task && inRows(it) && (it.task.rowOne.toLowerCase() === 'set' || repeatingOf(it).some((m) => m.times));
	/** What is no set of its own and still to do starts anew from the one it belongs to, as after its weight changed. */
	function startParts(it: Item) {
		const s = places[placeKey(it)];
		if (s?.sets.some((x) => !x.done && kindOf(x.values))) s.sets = partsStarted(s.sets, rowsBefore(it), fieldsOf(it), loadOf(it)?.id);
	}
	const withPart = (rows: RowState[], k: number, id: KindId): RowState[] => [...rows.slice(0, k + 1), { done: false, values: { [KIND]: id } }, ...rows.slice(k + 1)];
	/** Put after row `k`, on the same set: the row it is now. */
	function addPart(i: number, k: number, id: KindId): number {
		places[placeKey(items[i])].sets = withPart(log[i].sets, k, id);
		startParts(items[i]);
		return k + 1;
	}
	function takePart(i: number, k: number) {
		const key = placeKey(items[i]);
		if (at?.key === key && at.set >= k) at = at.set > k ? { key, set: at.set - 1 } : null;
		return log[i].sets.splice(k, 1)[0];
	}
	/** The drop a row offers, and whether one follows it already; none where it went on from there. */
	function offerAt(i: number, k: number): Offer | null {
		const it = items[i];
		const rows = log[i].sets;
		if (stage === 'read' || circuits.has(i) || !takesParts(it) || !rows[k] || leadOf(rows, k)) return null;
		const next = partOf(rows, k + 1);
		// What is only held for a time has nothing to take off.
		if (!next && !repeatingOf(it).some((m) => isNumeric(m) && m.type !== 'duration' && !units().isTime(effectiveUnit(m)))) return null;
		if (next && rows[k + 1].done) return null;
		const load = loadOf(it);
		const to = (rows: RowState[]) => (load && kindOf(rows[k + 1].values)!.load < 1 ? valueText(load as Field, rows[k + 1].values[load.id]) : '');
		if (next) return { label: to(rows) ? `Drop to ${to(rows)}` : next.next, on: true, mark: next.mark };
		const drop = kindNamed('drop')!;
		const then = withPart(rows, k, 'drop');
		// Last time this set had one: it says to what, and is left alone or pressed.
		const again = partners(then.map((x) => x.values), rowsBefore(it))[k + 1] >= 0 && to(partsStarted(then, rowsBefore(it), fieldsOf(it), load?.id));
		return { label: again ? `Drop to ${again}` : partOf(rows, k)?.id === drop.id ? drop.again : drop.add, on: false, mark: drop.mark };
	}
	/** The drop button of a row: one follows it now, at the row this gives, or no more. */
	function pressMore(i: number, k: number): number | null {
		if (!partOf(log[i].sets, k + 1)) return addPart(i, k, 'drop');
		takePart(i, k + 1);
		return null;
	}
	/** In the list, a drop asked for once its set is done is what comes now. */
	function moreHere(i: number, k: number, id?: KindId) {
		const done = log[i].sets[k].done;
		const added = id ? addPart(i, k, id) : pressMore(i, k);
		if (!done || added === null) return;
		openRow(i, added);
		if (stage === 'run' && !data.past) rests(i, k, nameAt(i, added));
	}
	/** Whether a row is the first set: warm-ups come before that. */
	const first = (rows: RowState[], k: number) => ownRows(rows)[0] === rows[k];
	/** In a ⋯, about a row: how it went and what it was. */
	function wentWays(i: number, k: number): Way[] {
		const rows = log[i].sets;
		if (circuits.has(i) || !takesParts(items[i]) || !rows[k]) return [];
		const { done, values } = rows[k];
		const value = cap(nameAt(i, k));
		if (leadOf(rows, k)) return done ? [{ label: `Count it as a ${wordsAt(i).one}`, value, onselect: () => setLead(i, k, null) }] : [];
		return [
			{ label: failedOf(values) ? 'Not to failure' : 'To failure', value, onselect: () => setFailed(i, k, !failedOf(values)) },
			...(done && first(rows, k) && !partOf(rows, k + 1) ? [{ label: 'It was a warm-up', value, onselect: () => setLead(i, k, 'warmup') }] : [])
		];
	}
	/** The rarer things that can stand before it or follow it, and one that is no set of its own taken away. */
	function partWays(i: number, k: number): Way[] {
		const rows = log[i].sets;
		if (circuits.has(i) || !takesParts(items[i]) || !rows[k]) return [];
		const pause = kindNamed('pause')!;
		const lead = leadOf(rows, k);
		const mine = partOf(rows, k) ?? lead;
		return [
			...(!rows[k].done && first(rows, k) ? [leadWay(i, k)] : []),
			...(lead || partOf(rows, k + 1) ? [] : [{ label: pause.add, value: `${pause.rest} s`, onselect: () => moreHere(i, k, 'pause') }]),
			...(mine ? [{ label: `Remove this ${mine.one}`, onselect: () => removePart(i, k) }] : [])
		];
	}
	/** A warm-up before the first set, with what it starts at. */
	function leadWay(i: number, k: number): Way {
		const it = items[i];
		const rows = log[i].sets;
		const kind = kindNamed('warmup')!;
		const then = partsStarted([...rows.slice(0, k), { done: false, values: { [KIND]: kind.id } }, ...rows.slice(k)], rowsBefore(it), fieldsOf(it), loadOf(it)?.id);
		return {
			label: rows.some((_, j) => leadOf(rows, j)) ? kind.again : kind.add,
			value: rowText(metricsOf(it), then[k].values),
			onselect: () => {
				places[placeKey(it)].sets = then;
				openRow(i, k);
			}
		};
	}
	/** A set that is done was a warm-up, or one that was is a set: the log goes on asking for as many sets. */
	function setLead(i: number, k: number, id: KindId | null) {
		const key = placeKey(items[i]);
		const n = ownRows(log[i].sets).length;
		const name = nameAt(i, k);
		const x = log[i].sets[k];
		x.values = id ? { ...withFailure(withTurn(withoutKind(x.values), null), false), [KIND]: id } : withoutKind(x.values);
		if (stage === 'run') {
			places[key].sets = restarted(toCount(log[i].sets, n), baseOf(i)?.sets ?? [], metricsOf(items[i]));
			startParts(items[i]);
		}
		said = id ? `${cap(name)} was a ${kindNamed(id)!.one}.` : `The ${name} counts as ${nameAt(i, k)}.`;
	}
	/** How a row went: it logs nothing and moves nothing. */
	function setFailed(i: number, k: number, on: boolean) {
		const x = log[i].sets[k];
		x.values = withFailure(x.values, on);
		x.own = [...(x.own ?? []).filter((id) => id !== FAILURE), ...(on ? [FAILURE] : [])];
		said = `${cap(nameAt(i, k))}${on ? '' : ' not'} to failure.`;
	}
	function removePart(i: number, k: number) {
		const name = nameAt(i, k);
		const rows = log[i].sets.length;
		const gone = $state.snapshot(takePart(i, k)) as RowState;
		showToast(`Removed ${name}${gone.done ? ', done,' : ''} of ${inSentence(items[i].task?.name ?? '')}, for this log.`, undoAt({ place: placeKey(items[i]), row: gone, rows, at: k }, 'Open the log to put it back.'));
	}
	// ----- Done in turns with another: a set of each, straight on, and the rest after all of them (src/lib/set-turn.ts) -----

	const turnAt = (key: string) => turnHere((places[key]?.sets ?? []).map((x) => x.values));
	/** The places one takes turns with, itself among them, in their order; none where it stands alone. */
	const matesAt = (i: number): number[] => matesOf(turnPlaces, placeKey(items[i])).map((p) => items.findIndex((it) => placeKey(it) === p.key));
	const nameOfAt = (i: number) => items[i].task?.name ?? '';
	/** "Superset with One-arm row". */
	const turnText = (i: number) => supersetWith(matesAt(i).filter((j) => j !== i).map(nameOfAt));
	/** For what is done in sets, with one still to do. */
	const canTurn = (i: number) => stage === 'run' && !quickMode && isPlace(i) && !circuits.has(i) && takesParts(items[i]) && ownRows(log[i].sets).some((x) => !x.done);
	/** What is still to do goes by these turns; what is done stays as it was done. */
	function setTurns(next: Turns) {
		for (const [key, turn] of Object.entries(next)) {
			for (const x of ownRows(places[key].sets)) {
				const now = turnOf(x.values);
				if (!x.done && (now?.group !== turn?.group || now?.nth !== turn?.nth)) x.values = withTurn(x.values, turn);
			}
		}
	}
	const turnsNow = (): Turns => Object.fromEntries(items.flatMap((it, i) => (canTurn(i) ? [[placeKey(it), turnAt(placeKey(it))]] : [])));
	function pair(i: number, others: number[]) {
		const taken = Object.values(places).flatMap((p) => p.sets.flatMap((x) => turnOf(x.values)?.group ?? []));
		setTurns(tie(turnsNow(), placeKey(items[i]), others.map((j) => placeKey(items[j])), taken));
		said = `${nameOfAt(i)}: ${turnText(i)}.`;
	}
	function unpair(i: number) {
		setTurns(untie(turnsNow(), placeKey(items[i])));
		said = `${nameOfAt(i)} is no superset any more.`;
	}
	/** Those it was done in turns with last time that can be again: in the same log, and not in turns with others now. */
	function matesBefore(i: number): number[] {
		const was = (j: number) => turnHere(rowsBefore(items[j]));
		const group = was(i)?.group;
		if (!group || !items[i].previousIn) return [];
		return items.flatMap((it, j) => (j !== i && it.previousIn === items[i].previousIn && was(j)?.group === group && canTurn(j) && !matesAt(j).length ? [j] : [])).sort((a, b) => was(a)!.nth - was(b)!.nth);
	}
	/** Which one it is picked for, by place: the sheet that asks with whom. */
	let pairing = $state<string | null>(null);
	let pairSheet = $state<Sheet>();
	const pairFor = $derived(pairing === null ? -1 : items.findIndex((it) => placeKey(it) === pairing));
	async function askPair(i: number) {
		pairing = placeKey(items[i]);
		await tick();
		pairSheet?.show();
	}
	/** The others there are today, with what each has done. */
	const pairOthers = $derived.by(() => {
		if (pairFor < 0) return [];
		return items.flatMap((_, j) => {
			if (j === pairFor || !canTurn(j)) return [];
			const rows = ownRows(log[j].sets);
			return [{ value: j, label: nameOfAt(j), note: `${rows.filter((x) => x.done).length} of ${rows.length}` }];
		});
	});
	/** In its ⋯: with whom, the one of last time in one tap, and no more of it. `shut` closes what the ⋯ stands in, which moves with its place. */
	function turnWays(i: number, shut: (then: () => void) => () => void = (then) => then): Way[] {
		if (!canTurn(i) || !items.some((_, j) => j !== i && canTurn(j))) return [];
		const ask = shut(() => void askPair(i));
		const mates = matesAt(i).filter((j) => j !== i);
		if (mates.length) return [{ label: 'Superset with…', value: listed(mates.map(nameOfAt)), onselect: ask }, { label: 'No superset any more', onselect: shut(() => unpair(i)) }];
		const before = matesBefore(i);
		if (!before.length) return [{ label: 'Superset with…', onselect: ask }];
		return [{ label: supersetWith(before.map(nameOfAt)), value: 'As last time', onselect: shut(() => pair(i, before)) }, { label: 'Superset with another…', onselect: ask }];
	}

	/** The pause after a row: what hangs on it and comes next has its own, in a superset it comes after a set of each, else it is the Task's. */
	function pauseAfter(i: number, set: number): { seconds: number; name: string } | null {
		const rows = rowsAt(i);
		const key = placeKey(items[i]);
		const from = { key, row: set };
		if (partOf(rows, set + 1) && !rows[set + 1].done) return pauseBetween(turnPlaces, from, { key, row: set + 1 });
		// The next of its superset, or whatever comes after.
		return pauseBetween(turnPlaces, from, nextOpen(matesOf(turnPlaces, key), from) ?? { key: '', row: 0 });
	}
	/** The Task's own rest after each of its rows. */
	function ownRest(it: Item): TurnPlace['rest'] {
		const t = it.task;
		return t?.restTimerEnabled ? { seconds: t.restTimerSeconds, name: t.betweenName } : null;
	}
	/** Starts it, or ends one that runs where a drop or the next of a superset goes straight on. */
	function rests(i: number, set: number, next: string) {
		const pause = pauseAfter(i, set);
		if (pause) startRest(pause.seconds, next, `/log/${data.occurrence.id}`, pause.name);
		// Straight on, or its short pause is over: a rest started elsewhere goes on.
		else if (partOf(rowsAt(i), set) || partOf(rowsAt(i), set + 1) || matesAt(i).length) endRest();
	}

	/** One row done, its changed numbers going on to the rows after it. What comes next is the caller's. */
	function logRow(i: number, set: number) {
		retireHint(phone.current ? 'phone-log' : 'log-rows');
		const it = items[i];
		const c = circuits.get(i);
		if (c) return markRound(c, set, true);
		// A drop is done straight after its set, so that is done too.
		for (let k = setAround(log[i].sets, set)[0]; k <= set; k++) log[i].sets[k].done = true;
		places[placeKey(it)].sets = follow(log[i].sets, baseOf(i)?.sets ?? [], set, metricsOf(it));
		startParts(it);
	}
	function doneRow(i: number, set: number, keyboard: boolean) {
		const it = items[i];
		const key = placeKey(it);
		logRow(i, set);
		logged = { key, set };
		setTimeout(() => {
			if (logged?.key === key && logged.set === set) logged = null;
		}, LOGGED_MS);
		here = key;
		// What hangs on this set comes before anything left out over it.
		const straight = partOf(rowsAt(i), set + 1) && !rowsAt(i)[set + 1].done;
		const turn = straight ? null : nextOpen(matesOf(turnPlaces, key), { key, row: set });
		at = straight ? { key, set: set + 1 } : turn && { key: turn.key, set: turn.row };
		const next = cursor(runPlaces, at, key);
		// The last one stays open, so nothing that ends the log ever comes under the thumb.
		if (!next) at = { key, set };
		const toAt = next ? items.findIndex((x) => placeKey(x) === next.key) : -1;
		const to = toAt < 0 ? undefined : items[toAt];
		const toName = to ? nameAt(toAt, next!.set) : '';
		const nextName = to ? `${next!.key === key ? '' : `${to.task?.name}, `}${toName}` : '';
		if (next && !data.past && stage === 'run') rests(i, set, `${toName} of ${to?.task?.name}`);
		else endRest();
		// What the next set plans ("60 kg × 8"); nothing when it plans nothing yet (an auto-filled Task's first time).
		const planText = !next || circuits.has(toAt) ? '' : rowText(metricsOf(to!), places[next.key].sets[next.set].values);
		const nextText = planText ? `, ${planText}` : '';
		said = `Logged ${nameAt(i, set)}.${next ? ` Next: ${nextName}${nextText}.` : ` All ${allWords} are done.`}`;
		if (next && next.key !== key) {
			here = next.key;
			show(next.key);
			if (keyboard) tick().then(() => document.querySelector<HTMLElement>(`[data-place="${CSS.escape(next.key)}"] .lg-act`)?.focus());
		}
	}
	function tickRow(i: number, set: number, on: boolean) {
		const key = placeKey(items[i]);
		const c = circuits.get(i);
		if (on) {
			logRow(i, set);
			if (stage === 'run' && !data.past) rests(i, set, items[i].task?.name ?? '');
		} else {
			if (c) markRound(c, set, false);
			// And what was done straight after it goes with it.
			else for (let k = set; k <= setAround(log[i].sets, set)[1]; k++) log[i].sets[k].done = false;
			endRest();
			here = key;
			at = { key, set };
		}
		said = `${cap(nameAt(i, set))} ${on ? 'done' : 'not done'}.`;
	}
	/** Changing a number never logs it. */
	function setValue(i: number, set: number, id: string, v: unknown) {
		const x = log[i].sets[set];
		x.values[id] = v;
		if (!x.own?.includes(id)) x.own = [...(x.own ?? []), id];
		// Stepping the row keeps it open, also once it is the only one left.
		if (stage === 'run') at = { key: placeKey(items[i]), set };
		if (x.done) places[placeKey(items[i])].sets = follow(log[i].sets, baseOf(i)?.sets ?? [], set, metricsOf(items[i]));
		startParts(items[i]);
	}
	/** What is written on a row says how it went: it logs nothing and moves nothing. */
	function noteRow(i: number, set: number, text: string) {
		const x = log[i].sets[set];
		x.values[NOTE] = text;
		if (!x.own?.includes(NOTE)) x.own = [...(x.own ?? []), NOTE];
	}
	/** What was written on a place's rows last time, for each that is there now. */
	const notesBefore = (it: Item, i: number) => lastNotes(rowsBefore(it), log[i].sets.map((x) => x.values));
	/** The stations whose fields are open. */
	let stationOpen = $state<Record<string, boolean>>({});
	function setStation(j: number, set: number, id: string, v: unknown) {
		const x = places[placeKey(items[j])].sets[set];
		x.values[id] = v;
		if (!x.own?.includes(id)) x.own = [...(x.own ?? []), id];
	}
	function addSet(i: number) {
		log[i].sets.push(oneMore(log[i].sets));
	}
	function removeSet(i: number) {
		// The last set, with what hangs on it.
		const rows = log[i].sets.length;
		const from = log[i].sets.findLastIndex((_, k) => !leadOf(log[i].sets, k) && !partOf(log[i].sets, k));
		if (from < 0) return;
		const gone = $state.snapshot(log[i].sets.splice(from, setAround(log[i].sets, from)[1] - from + 1)) as RowState[];
		const key = placeKey(items[i]);
		at = null;
		if (gone.length)
			showToast(
				`Removed ${items[i].task?.rowOne} ${ownRows(log[i].sets).length + 1}${gone.some((x) => x.done) ? ', done,' : ''} of ${inSentence(items[i].task?.name ?? '')}, for this log.`,
				undoAt({ place: key, row: gone[0], with: gone.slice(1), rows, at: from }, 'Open the log to put it back.')
			);
	}

	/**
	 * A change at one place that the band can take back in this log while it is open, also after a reload: the row that went
	 * from its end (`with` what hung on it) or from place `at`, which had so many `rows`, or what a field held.
	 */
	type PlaceUndo = { place: string } & ({ row: RowState; with?: RowState[]; at?: number; rows: number } | { field: string; was: number });
	const ANSWERS = untrack(() => `log:${data.occurrence.id}`);
	const undoAt = (change: PlaceUndo, closed: string) => undoHere(ANSWERS, { change: JSON.stringify(change) }, closed);
	onMount(() =>
		answerHere(ANSWERS, async ({ change }) => {
			// The whole correction was taken back on the server (offerUndo): this page shows that log.
			if (!change) {
				dropAutosave();
				await refreshAll();
				onagain();
				return true;
			}
			const u = JSON.parse(change) as PlaceUndo;
			const now = places[u.place];
			if (stage === 'read') return false;
			if (!now || !items.some((it) => placeKey(it) === u.place)) return 'This log has another Task there now.';
			if ('field' in u) setByHand(now, u.field, u.was);
			// Back already, by the Undo of the whole correction.
			else if (now.sets.length < u.rows) now.sets.splice(u.at ?? now.sets.length, 0, u.row, ...(u.with ?? []));
			at = null;
			return true;
		})
	);
	function tickAll() {
		for (const [i, it] of items.entries()) {
			const ids = it.task?.metrics.filter((m) => m.repeats).map((m) => m.id) ?? [];
			if (!stationIn.has(i)) for (const x of log[i].sets) if (ids.some((id) => !empty(x.values[id]))) x.done = true;
		}
		for (const c of circuits.values()) c.rounds.forEach((_, r) => markRound(c, r, true));
		at = null;
		endRest();
	}

	// How the places stand: one open and the others a line each, or all open. Kept per habit, in the account.
	let picked = $state<'current' | 'all' | null>(null);
	const layout = $derived(picked ?? data.logLayouts[data.habitId] ?? 'current');
	async function setLayout(v: 'current' | 'all') {
		if (v === layout) return;
		picked = v === 'all' ? 'all' : 'current';
		const { [data.habitId]: _, ...rest } = data.logLayouts;
		const why = await saveSetting({ logLayouts: v === 'all' ? { ...rest, [data.habitId]: 'all' } : rest }, () => ({ logLayouts: data.logLayouts }), `${inSentence(data.habitName)} shows ${v === 'all' ? 'all of its log open' : 'one open at a time'}.`);
		// Not saved: it stays as picked for this visit, and says so.
		if (why) return showError(why);
		picked = null;
	}
	const skipWays = $derived.by((): Way[] => (stage === 'run' && data.occurrence.status !== 'skipped' ? [{ label: data.past ? `Skip ${dateLabel}` : 'Skip today', onselect: () => void skipHere() }] : []));
	/** In the title line's ⋯: how the places stand, as checked items, then Skip while it is still to log. */
	const layoutWays = $derived.by((): (Way | '-')[] => {
		const layouts: Way[] =
			runPlaces.length > 1 && !quickMode
				? [
						{ label: 'One open at a time', checked: layout === 'current', onselect: () => void setLayout('current') },
						{ label: 'All open', checked: layout === 'all', onselect: () => void setLayout('all') }
					]
				: [];
		return [...layouts, ...leadWays, ...((layouts.length || leadWays.length) && skipWays.length ? ['-' as const] : []), ...skipWays];
	});
	/**
	 * Skip from the log: what is logged here is saved first and kept, then the day is skipped and you go back, where the
	 * band says so with Undo. Offline it waits, in order, as the log's saves do.
	 */
	async function skipHere() {
		const first = await saveFirst();
		if (first.kind === 'refused') return void showError(`${first.why} Nothing was skipped.`);
		endRest();
		const a = await save('/?/skip', [['occurrence', data.occurrence.id]], data.habitName);
		if (a.kind === 'refused') return void showError(`Not skipped: ${a.why}`);
		// A past day's values are kept on this device until Finish: they stay, should the day be opened again.
		if (!data.past) clearDraft();
		const back = data.back;
		if (a.kind === 'later') showToast(`Skipped ${data.habitName}. It will sync when you're back online.`);
		else showToast(`Skipped ${data.habitName}${data.past ? `, ${dateLabel}` : ''}.`, undoWith('/?/undo', { occurrence: data.occurrence.id, clear: '' }), data.occurrence.id);
		await goto(back);
	}

	/** Correcting a finished log: one Undo per visit, back to what it was. It works from any page. */
	const was = untrack(() => ({ payload: data.occurrence.status === 'done' ? payload(true, true) : '', log: structuredClone($state.snapshot(places)), notes: data.occurrence.notes, level: data.occurrence.level, rev: data.rev }));
	let offered = false;
	let mounted = true;
	$effect(() => () => {
		mounted = false;
	});
	function offerUndo() {
		if (offered) return;
		offered = true;
		const { bases: _, ...rest } = JSON.parse(was.payload);
		const undo = undoWith(`/log/${data.occurrence.id}?/save`, { payload: JSON.stringify(rest) });
		showToast(`Changed the log of ${inSentence(data.habitName)}, ${dateLabel}.`, keptUndo(async () => {
			if (mounted) dropAutosave();
			if ((await undo()) !== true) return false;
			offered = false;
			if (!mounted) return true;
			Object.assign(places, structuredClone(was.log));
			notes = was.notes;
			level = was.level;
			bases = [was.rev, revOf(JSON.parse(was.payload) as LogContent)];
			primed = false;
			return true;
		}, ...undo.replay, { here: ANSWERS, fields: {}, none: true }));
	}

	/**
	 * The value is still the prefill (last time or the target), not something logged now. It is
	 * compared with the prefill itself, so an autosave and a reload don't turn it into time logged.
	 */
	const isPrefill = (i: number, id: string) => isOpen && !!starts[i] && isSuggestion(log[i], starts[i], id);

	/** Something is logged already, done before a swap too: Same as last saves it first and fills in only the rest. */
	const started = $derived(startedLog(elsewhere(), items, log));

	const sameAsLast = () => void (heldEarly(() => void copyLast()) || copyLast());
	async function copyLast() {
		// What is ticked here is saved first, so it is kept.
		const pending = saveTimer !== undefined;
		dropAutosave();
		// Refused: filling and finishing the server's copy would lose what is here.
		if ((pending || started) && (await autosave()).kind === 'refused') return;
		if (data.past) return sameAsLastPast();
		const a = await save('/?/same', [['occurrence', data.occurrence.id]], data.habitName);
		if (a.kind === 'refused') {
			if (a.to) return goto(a.to);
			problem = `Not saved. ${a.why}`;
			return;
		}
		clearDraft();
		if (a.kind === 'later') {
			showToast(`Logged ${data.habitName}. It will sync when you're back online.`);
			return goto(data.back);
		}
		goto(`${data.back.startsWith('/log/') ? data.back : '/'}?did=${data.occurrence.id}${started ? '' : '&clear=1'}`);
	}

	/** A past day: copy the last log from before that day, then go back to the day. */
	async function sameAsLastPast() {
		try {
			const res = await postAction('/?/same', { occurrence: data.occurrence.id });
			const r = await res.json();
			if (r.type === 'redirect') return goto(r.location);
			if (r.type !== 'success') throw new Error('refused');
		} catch {
			problem = 'Could not save. Try again.';
			return;
		}
		clearDraft();
		goto(`${data.back}${data.back.includes('?') ? '&' : '?'}did=${data.occurrence.id}`);
	}

	/**
	 * Same as last time, or once something is logged, Fill the rest: that fills numbers, never a tick (sameAsLast on the
	 * server), so with only unticked steps left there is nothing to fill and it isn't offered.
	 */
	const fillable = (it: Item, i: number) => !isYesNo(it) && !it.saved.length && !log[i]?.sets.some((x) => x.done) && !log[i]?.tick;
	const canRepeat = $derived(isOpen && (started ? items.some((it, i) => it.previous.length && fillable(it, i)) : data.canRepeat));

	const dateLabel = $derived(
		new Date(data.occurrence.date + 'T12:00:00').toLocaleDateString(undefined, {
			weekday: 'short',
			day: 'numeric',
			month: 'short'
		})
	);

	/** One day's scope, said one way: "today only", or a past open day's "Tue 18 Nov only". */
	const oneDay = $derived(data.past ? `${dateLabel} only` : 'today only');

	const LIST = new Intl.DateTimeFormat(undefined, { day: 'numeric', month: 'short' });
	const recapOf = (id: string, best = false) => {
		const rc = data.recap[id];
		return rc ? `Last time ${LIST.format(new Date(rc.date + 'T12:00:00'))} · ${rc.text}${best && rc.best ? ` · best ${rc.best}` : ''}` : stage === 'run' ? 'First time' : '';
	};
	const headOf = (it: Item, i: number) => {
		const t = it.task!;
		const c = circuits.get(i);
		if (c) return [insteadOf(it), `${c.rounds.length} ${wordsAt(i).many}`, ...new Set(c.rounds[0].map((j) => items[j].task?.name ?? ''))].filter(Boolean).join(' · ');
		const n = ownRows(log[i].sets).length;
		const targets = repeatingOf(it).flatMap((m) => {
			const v = targetAt(it, m.id);
			return v === undefined ? [] : [`${v} ${m.unit ?? m.name.toLowerCase()}`];
		});
		const rest = t.restTimerEnabled ? `${t.betweenName.toLowerCase()} ${clockText(t.restTimerSeconds)}` : '';
		return [insteadOf(it), looseAt(i), `${n} ${n === 1 ? t.rowOne : t.rowMany}`, ...targets, rest].filter(Boolean).join(' · ');
	};
	const foldedAt = (i: number) => {
		const it = items[i];
		if (quickMode || layout === 'all' || !isPlace(i)) return false;
		return row ? row.key !== placeKey(it) : stage === 'correct' || runPlaces.length > 1;
	};
	// ----- On a phone: every set in sight, a card for each place done in sets (SetTable) and a row for what is one thing to
	// answer (PlaceRow); a circle logs, and a tap on anything else opens the place's sheet, with the large numbers -----

	let sheetOf = $state<Record<string, Sheet | undefined>>({});
	let sheetOpen = $state<Record<string, boolean>>({});
	/** Open a place's sheet: at a row of it, else at the first still to do. */
	function openSheet(i: number, set: number | null = null) {
		if (isPlace(i)) openRow(i, set);
		sheetOf[placeKey(items[i])]?.show();
	}
	/** In a superset that isn't shown together: what each says itself. */
	const looseAt = (i: number) => (tiedAt(i).length ? '' : turnText(i));
	/** Those of a superset that stand in one place of the list: side by side in the plan's tree, at one time of the day. */
	function tiedAt(i: number): number[] {
		const all = matesAt(i);
		const at = (j: number) => items[j];
		const inOne = (j: number) => !at(j).kids && !at(j).roundHead && parentPath(at(j).path) === parentPath(at(i).path) && momentOf(at(j)) === momentOf(at(i));
		return all.every(inOne) ? all : [];
	}
	/** The places as they stand in the list: in the plan's order, those of a superset together where the first of them stands. */
	const standing = $derived.by((): { i: number; head: string; tied: number[] }[] => {
		const seen = new Set<number>();
		return items.flatMap((it, i) => {
			if (seen.has(i)) return [];
			const tied = tiedAt(i);
			return (tied.length ? tied : [i]).map((j, n) => (seen.add(j), { i: j, head: n ? '' : overPlace(it, i), tied }));
		});
	});
	/** Over those of a superset, and what it means while there is one to do. */
	const tiedText = (tied: number[]) => (stage === 'run' && !data.past ? `Superset, the rest comes after ${tied.length > 2 ? 'all of them' : 'both'}` : 'Superset');
	/** A card for each place in sets, one for those of a superset, and one for what stands between two of them. */
	const blocks = $derived.by(() => {
		const out: { head: string; sets: boolean; at: number[]; tied: number[] }[] = [];
		for (const { i, head, tied } of standing) {
			if (stationIn.has(i)) continue;
			const last = out.at(-1);
			if (tied.length && tied[0] !== i) last!.at.push(i);
			else if (!head && last && !last.sets && !isPlace(i)) last.at.push(i);
			else out.push({ head, sets: isPlace(i), at: [i], tied });
		}
		return out;
	});
	const onceOf = (it: Item) => it.task?.metrics.filter((m) => !m.repeats) ?? [];
	/** A place with only once-per-log fields that has something that counts in them. */
	const filled = (i: number) => holdsValue(log[i], starts[i]);
	/** The row its sheet is at: the one open there, else the first still to do, else the last. */
	const openAt = (it: Item, i: number): number => {
		const rows = rowsAt(i);
		const left = rows.findIndex((x) => !x.done);
		return row?.key === placeKey(it) && rows[row.set] ? row.set : left >= 0 ? left : rows.length - 1;
	};
	/** A place is done: all of its sets, its tick, or something that counts in its fields. */
	const did = (i: number) => (isPlace(i) ? rowsAt(i).length > 0 && rowsAt(i).every((x) => x.done) : isYesNo(items[i]) ? !!log[i].tick : filled(i));
	/** How much of the log is done, a set or a place each: what its rows' circles say, added up. */
	const tally = $derived.by(() => {
		let all = doneElsewhere;
		let done = doneElsewhere;
		let sets = true;
		items.forEach((it, i) => {
			if (stationIn.has(i)) return;
			const rows = isPlace(i) ? ownRows(rowsAt(i)) : isYesNo(it) ? [{ done: !!log[i].tick }] : onceOf(it).length ? [{ done: filled(i) }] : [];
			if (rows.length && !isPlace(i)) sets = false;
			all += rows.length;
			done += rows.filter((x) => x.done).length;
		});
		return { all, done, word: sets ? allWords : 'done' };
	});
	/** What its once-per-log fields hold, in words; a long text says only its name. */
	const onceValues = (it: Item, i: number) =>
		log[i].kept === false ? [] : onceOf(it).map((m) => (isLong(m) ? (isPrefill(i, m.id) || empty(log[i].summary[m.id]) ? '' : m.name) : valueText(m as Field, log[i].summary[m.id]))).filter(Boolean);
	/** The line under the name of a place that is one thing to answer: its values, else what there is to fill in. */
	function lineOf(it: Item, i: number): string {
		if (!it.task) return 'Nothing in your Library matches this place';
		if (isYesNo(it)) return '';
		const ms = onceOf(it);
		// It only holds others: how many of them are done.
		if (!ms.length) {
			const end = items.findIndex((x, j) => j > i && x.depth <= it.depth);
			const inside = items.flatMap((_, j) => (j > i && (end < 0 || j < end) && !stationIn.has(j) && (isPlace(j) || isYesNo(items[j]) || onceOf(items[j]).length) ? [j] : []));
			return inside.length ? `${inside.filter((j) => did(j)).length} of ${inside.length} done` : '';
		}
		const timed = ms.some((m) => clockAt(clockKey(data.occurrence.id, m.id)));
		const values = onceValues(it, i);
		return [timed ? 'Timer on' : '', ...(values.length ? values : [ms.map((m) => m.name).join(', ')])].filter(Boolean).join(' · ');
	}
	/** What its circle does: a tick, or the values as they are suggested; full, a tap takes it back. */
	function circleOf(it: Item, i: number): ComponentProps<typeof PlaceRow>['circle'] {
		const live = stage !== 'read';
		const s = log[i];
		if (!it.task) return stage === 'run' ? { act: { label: 'Pick', onselect: () => pickFor(it) } } : undefined;
		if (isYesNo(it)) return { act: live ? { label: 'Done', onselect: () => (s.tick = true) } : undefined, done: s.tick ? { said: 'Done', skipped: false } : undefined, undo: live ? { label: 'Undo', onselect: () => (s.tick = false) } : undefined };
		const ms = onceOf(it);
		if (!ms.length) return undefined;
		if (filled(i)) return { done: { said: 'Logged', skipped: false }, undo: live ? { label: 'Undo', onselect: () => (s.kept = false) } : undefined };
		if (!live) return undefined;
		// Its suggested values in one tap, unless a field that has to be filled in has none.
		const suggests = ms.some((m) => !isLong(m) && !empty(s.summary[m.id])) && !ms.some((m) => m.required && (empty(s.summary[m.id]) || isLong(m)));
		return { act: suggests ? { label: 'Done', onselect: () => ((s.kept = true), retireHint('log-suggestions')) } : { label: 'Log', onselect: () => openSheet(i) } };
	}
	/** The large button of a place that is one thing to answer: what its fields hold counts, suggested or not. */
	function answerWhole(i: number, on: boolean) {
		const s = log[i];
		if (isYesNo(items[i])) s.tick = on;
		else if (onceOf(items[i]).some((m) => !isLong(m) && !empty(s.summary[m.id]))) s.kept = on;
		sheetOf[placeKey(items[i])]?.close();
	}
	/** A place's rows as a table has them; a round says its stations in one box. */
	const tableOf = (it: Item, i: number): ComponentProps<typeof SetTable>['rows'] => {
		const c = circuits.get(i);
		const rows = rowsAt(i);
		const seat = (k: number) => ({ name: nameAt(i, k), mark: rowMark(rows, k), part: !!partOf(rows, k) });
		if (!c) {
			const notes = notesBefore(it, i);
			return rows.map((x, k) => ({ ...seat(k), done: x.done, cells: cellsOf(metricsOf(it), x.values), note: [failedOf(x.values) ? 'To failure' : '', quoted(noteOf(x.values))].filter(Boolean).join(' · ') || (!x.done && notes[k] ? `Last time: ${quoted(notes[k])}` : '') }));
		}
		return rows.map((x, k) => {
			const text = c.rounds[k].map((j) => [items[j].task?.name, stationText(j)].filter(Boolean).join(' ')).join(' · ');
			return { ...seat(k), done: x.done, cells: [{ id: 'round', text, said: text, blank: false }] };
		});
	};
	/** A circle in the table: one set done, or taken back. With nothing in its boxes yet (a first time) it opens the sheet. */
	function tickIn(i: number, set: number, on: boolean) {
		const fields = metricsOf(items[i]);
		if (!on) return tickRow(i, set, false);
		if (!circuits.has(i) && fields.some((m) => m.type !== 'checkbox') && !rowText(fields, log[i].sets[set].values)) return openSheet(i, set);
		doneRow(i, set, false);
	}
	const lastOf = (it: Item) => {
		const text = rowsText(metricsOf(it), rowsBefore(it).map((values) => ({ done: true, values })));
		return text ? `Last ${text}` : '';
	};
	/** Another Task for a place, from its sheet or its circle: the sheet goes first, so focus comes back to the place. */
	function pickFor(it: Item) {
		sheetOf[placeKey(it)]?.close();
		picking = { it, from: document.activeElement as HTMLElement | null };
	}
	/** What its sheet offers under the values: about the open row (how it went only where that is what is asked `about`), then the Task here today, then the Task itself. */
	function waysOf(it: Item, i: number, about = true): (Way | '-')[] {
		const t = it.task;
		const key = placeKey(it);
		const shut = (then: () => void) => () => {
			sheetOf[key]?.close();
			then();
		};
		const rows = isPlace(i) ? rowsAt(i) : [];
		const w = t && isPlace(i) ? wordsAt(i) : { one: '', many: '' };
		const k = rows.length ? openAt(it, i) : -1;
		const own = it.own;
		const swapped = !!own && it.task?.id !== own;
		const plan = own ? nameOf(own) : undefined;
		const sets: Way[] =
			stage === 'read'
				? []
				: [
						...(rows[k]?.done ? [{ label: `Take back ${nameAt(i, k)}`, onselect: () => tickRow(i, k, false) }] : []),
						...turnWays(i, shut),
						...(k >= 0 ? [...(about ? wentWays(i, k) : []), ...partWays(i, k)] : []),
						...(rows.length && !circuits.has(i) ? [{ label: `Remove ${w.one} ${ownRows(rows).length}`, onselect: () => removeSet(i) }] : []),
						...(isPlace(i) && !rows.length ? [{ label: `Add a ${w.one}`, onselect: () => addSet(i) }] : [])
					];
		if (stage !== 'read' && !rows.length && t && !isYesNo(it) && filled(i)) sets.push({ label: 'Take it back', onselect: shut(() => (log[i].kept = false)) });
		const swaps: Way[] =
			stage !== 'run' || it.depth
				? []
				: [
						...(!own && it.open ? [{ label: 'Pick another', onselect: shut(() => void swapTask(it)) }] : []),
						...(swapped && plan && !away(own) ? [{ label: `Back to ${plan}`, value: 'In the plan', onselect: shut(() => void swapTask(it, own)) }] : []),
						{ label: `Swap for ${data.past ? dateLabel : 'today'}…`, onselect: () => pickFor(it) },
						...(swapped && t && keepable(it.slotId) ? [{ label: `Keep ${t.name} in the plan`, onselect: shut(() => void keepOrSay(it.slotId, t.id)) }] : [])
					];
		const itself: Way[] = t
			? [...(t.notes.trim() ? [{ label: howTo === key ? 'Hide how to' : 'How to', onselect: () => (howTo = howTo === key ? null : key) }] : []), { label: 'Open the Task', href: `/library/${t.id}` }]
			: [];
		// What is done to its sets, then what is about the Task itself.
		const task = [...swaps, ...itself];
		return [...sets, ...(task.length > 1 ? [{ label: 'This Task', heading: true }, ...task] : ['-' as const, ...task])];
	}
	/** Done in the sheet: it stays for the next set of this place, and goes after the last. In a superset the next one's opens. */
	function doneIn(i: number, set: number, keyboard: boolean) {
		const key = placeKey(items[i]);
		doneRow(i, set, keyboard);
		const next = row && row.key !== key && matesAt(i).some((j) => placeKey(items[j]) === row.key) ? row : null;
		if (next || rowsAt(i).every((x) => x.done)) sheetOf[key]?.close();
		if (next) sheetOf[next.key]?.show();
	}
	/** The note's box, once asked for or once it holds something; elsewhere it always stands there. */
	let noting = $state(false);
	const noteShown = $derived(!onPhone || noting || !!notes);
	async function writeNote() {
		noting = true;
		await tick();
		const box = document.querySelector<HTMLElement>('.lg-end textarea');
		box?.scrollIntoView({ block: 'center' });
		box?.focus({ preventScroll: true });
	}
	/** In the ⋯ there: the log in one go, the note, and Skip. */
	const phoneWays = $derived.by((): Way[] => [
		...(onPhone && canRepeat ? [{ label: started ? 'Fill the rest as last time and finish' : 'Same as last time', onselect: () => void sameAsLast() }] : []),
		...(rowsHere && stage === 'run' && unticked > 1 ? [{ label: `Tick all ${unticked} ${allWords}`, onselect: tickAll }] : []),
		...(!noteShown && stage !== 'read' ? [{ label: 'Write a note', onselect: () => void writeNote() }] : []),
		...skipWays
	]);
	/** The line under the title there: the plan, the level, and a day that isn't today's or is over. */
	const phoneSaid = $derived(
		[
			'manyVariants' in data && data.manyVariants ? data.variantName : null,
			data.levels ? levelNames[level] : null,
			[data.occurrence.status !== 'due' ? cap(data.occurrence.status) : data.past ? 'For' : '', data.past ? dateLabel : ''].filter(Boolean).join(' '),
			{ idle: null, saving: null, saved: null, local: data.past ? null : 'Saved on this device', refused: 'Not saved' }[saveState]
		]
			.filter(Boolean)
			.join(' · ')
	);
	/** At its end there: when what is here counts, where it isn't as soon as it is ticked. */
	const countsWhen = $derived(!onPhone ? '' : correcting ? 'Saves as you change it.' : data.past && isOpen ? 'Kept on this device, not counted until you finish.' : '');

	// ----- Change the plan: names, order and the plan's numbers, from now on; a row's place, for this log -----

	const canEdit = $derived(stage === 'run' && !data.past && !quickMode && !!data.plan);
	const editing = $derived(canEdit && changing);
	const editPlaces = $derived.by((): EditPlace[] => {
		const out: (EditPlace & { at: number[] })[] = [];
		items.forEach((it, i) => {
			const g = out.find((x) => x.id === it.slotId);
			if (g) return void g.at.push(i);
			out.push({ id: it.slotId, name: it.task?.name ?? 'No matching Task', task: it.task?.id ?? null, replace: null, numbers: [], rows: [], at: [i] });
		});
		for (const g of out) {
			const it = items[g.at[0]];
			const s = slotIn(data.plan ?? [], g.id);
			const t = it.task;
			if (s?.taskId && !s.fillRule) g.replace = nameOf(s.taskId) ?? null;
			if (s && t && (inRows(it) || s.sets)) {
				const n = s.sets ?? ownRows(log[g.at[0]].sets).length;
				const w = inRows(it) || !it.kids ? { one: t.rowOne, many: t.rowMany } : roundWords(t);
				g.numbers.push({ id: '', label: cap(w.many), text: `${n} ${n === 1 ? w.one : w.many}`, kind: 'count' });
			}
			// A Task swapped in for this log has no targets of its own in the plan.
			if (s && t && s.taskId === t.id)
				for (const m of t.metrics.filter((x) => isNumeric(x) && s.targets[x.id] !== undefined))
					g.numbers.push({ id: m.id, label: m.name, text: `${s.targets[m.id]} ${m.unit || (m.type === 'duration' ? 'min' : m.name.toLowerCase())}`, kind: m.type === 'duration' ? 'minutes' : m.type === 'number' ? 'number' : 'count' });
			// The clock between rows is the Task's, everywhere.
			if (t && (inRows(it) || it.kids)) g.numbers.push({ id: 'pause', label: t.betweenName, everywhere: true, text: t.restTimerEnabled ? `${t.betweenName.toLowerCase()} ${clockText(t.restTimerSeconds)}` : `no ${t.betweenName.toLowerCase()}`, kind: 'seconds' });
			// The rounds of a circuit keep their order.
			if (g.at.length === 1 || !g.at.some((i) => items[i].roundHead || items[i].path.includes('#')))
				for (const i of g.at) {
					const x = items[i];
					const sets = rowsBySet(log[i].sets);
					if (x.task && inRows(x) && sets.length > 1)
						g.rows.push({ key: placeKey(x), name: x.task.name, one: x.task.rowOne, many: x.task.rowMany, fields: metricsOf(x), sets, last: sets.map(([row]) => lastText(metricsOf(x), log[i].sets, log[i].sets.indexOf(row), rowsBefore(x))) });
				}
		}
		return out;
	});
	// ----- Lead me through it: the same log one step at a time over the whole screen (Guide), an option of each habit -----

	/** A setting picked and not saved yet; null is Off. */
	let ledNow = $state.raw<LogGuide | null | undefined>();
	const led = $derived(ledNow === undefined ? (data.logGuides[data.habitId] ?? null) : ledNow);
	async function setLed(v: LogGuide | null, words: string) {
		ledNow = v;
		const { [data.habitId]: _, ...others } = data.logGuides;
		const why = await saveSetting({ logGuides: v ? { ...others, [data.habitId]: v } : others }, () => ({ logGuides: data.logGuides }), words);
		// Not saved: it stays as picked for this visit, and says so.
		if (why) return showError(why);
		ledNow = undefined;
	}
	const LEADS = {
		off: { label: 'Off', says: 'The log is the list alone.', saved: 'opens as the list alone' },
		start: { label: 'With Start', says: 'The list, with Start on top: it goes one at a time from there.', saved: 'has Start on top of its log' },
		right: { label: 'Right away', says: 'It opens at the first one to do. The list is one tap away.', saved: 'opens its log at the first one to do' }
	} as const;
	type Lead = keyof typeof LEADS;
	const lead = $derived<Lead>(led?.open ?? 'off');
	const pickLead = (v: Lead) => v !== lead && void setLed(v === 'off' ? null : { open: v, rest: led?.rest ?? 0 }, `${cap(inSentence(data.habitName))} ${LEADS[v].saved}.`);
	const pickRest = (rest: number) => led && rest !== led.rest && void setLed({ ...led, rest }, `${cap(inSentence(data.habitName))} ${rest ? `rests ${clockText(rest)} after each set` : 'goes on without a rest'}.`);
	const restLabel = (rest: number) => (rest ? `${rest} s` : 'No');

	/** The time a set of it is held for, in seconds; none for one that isn't. */
	const holdOf = (it: Item, values: Values): number | null => {
		const m = heldField(repeatingOf(it), units());
		return m ? secondsOf(m, values[m.id], units()) : null;
	};
	/** After each row: the Task's own rest, else the log's. */
	const restAfter = (it: Item) => {
		const t = it.task!;
		if (t.restTimerEnabled) return t.restTimerSeconds > 0 ? { seconds: t.restTimerSeconds, name: t.betweenName } : null;
		return led?.rest ? { seconds: led.rest, name: 'Rest' } : null;
	};
	/** The log as steps: each row of what is done in rows, and what is one thing to answer as one. */
	const guidePlaces = $derived.by((): GuidePlace[] => {
		if (stage !== 'run' || data.past || quickMode || editing) return [];
		return pulled(items.flatMap((it, i): GuidePlace[] => {
			const once = onceOf(it);
			if (!it.task || stationIn.has(i) || !(isPlace(i) ? rowsAt(i).length : isYesNo(it) || once.length)) return [];
			const at = { key: placeKey(it), slot: it.path, name: it.task.name };
			const words = (values: Values) => once.filter((m) => !isLong(m)).map((m) => valueText(m as Field, values[m.id])).filter(Boolean).join(' · ');
			if (!isPlace(i)) return [{ ...at, words: null, rows: [{ done: did(i), text: onceValues(it, i).join(' · '), last: words(prevSummary(i)), hold: null, note: null }], rest: null, once: null }];
			const c = circuits.get(i);
			const previous = rowsBefore(it);
			const fields = metricsOf(it);
			const load = loadOf(it);
			const seats = seatsOf(log[i].sets.map((x) => x.values));
			const notes = c ? [] : notesBefore(it, i);
			const partAt = (x: RowState, k: number) => {
				const kind = seats[k].part?.kind;
				return kind?.hangs ? { mark: kind.mark, name: partName(seats[k]), one: kind.one, rest: kind.rest, to: load && kind.load < 1 ? valueText(load as Field, x.values[load.id]) : '' } : null;
			};
			const leadAt = (k: number) => {
				const kind = seats[k].part?.kind;
				return kind && !kind.hangs ? { mark: kind.mark, name: partName(seats[k]), one: kind.one } : null;
			};
			return [
				{
					...at,
					words: wordsAt(i),
					rows: rowsAt(i).map((x, k) =>
						c
							? { done: x.done, text: c.rounds[k].map(stationText).filter(Boolean).join(' · '), last: '', hold: null, note: null }
							: { done: x.done, text: rowText(fields, x.values), last: lastText(fields, log[i].sets, k, previous), hold: holdOf(it, x.values), note: { text: String(x.values[NOTE] ?? ''), last: notes[k] }, part: partAt(x, k), lead: leadAt(k), failed: failedOf(x.values), more: offerAt(i, k), turn: turnOf(x.values) }
					),
					rest: restAfter(it),
					once: once.length ? { name: once.map((m) => m.name).join(', '), text: onceValues(it, i).join(' · ') } : null
				}
			];
		}));
	});
	const canLead = $derived(countOf(guidePlaces).all > 1);
	const start = $derived(led && canLead && !theirs ? startText(guidePlaces) : null);
	/** On a wider screen the setting stands in the ⋯. */
	const leadWays = $derived.by((): Way[] =>
		canLead
			? [
					{ label: 'Lead me through it', heading: true },
					...(Object.keys(LEADS) as Lead[]).map((v) => ({ label: LEADS[v].label, checked: v === lead, onselect: () => pickLead(v) })),
					...(led ? [{ label: 'Rest after each set', heading: true }, ...RESTS.map((r) => ({ label: restLabel(r), checked: r === led.rest, onselect: () => pickRest(r) }))] : [])
				]
			: []
	);

	let guiding = $state(false);
	function startGuide() {
		problem = '';
		asking = null;
		guiding = true;
	}
	// Opened from anywhere but its own past: back from a Task's page, or by the browser's Back, it stands as it was left.
	afterNavigate(({ from, type }) => {
		if (led?.open !== 'right' || !start || type === 'popstate' || from?.route.id?.includes('/library/')) return;
		startGuide();
	});
	// What asks for an answer stands in the list.
	$effect(() => {
		if (guiding && (problem || asking || theirs || !guidePlaces.length)) guiding = false;
	});
	const guideAt = (s: Step) => items.findIndex((it) => placeKey(it) === s.key);
	/** The list under it stands where it does, so it is there when it closes, and a Task's ⋯ is about that row. */
	function guideStep(s: Step | null) {
		const i = s ? guideAt(s) : -1;
		if (!s || i < 0) return;
		here = s.key;
		at = isPlace(i) ? { key: s.key, set: s.row } : null;
	}
	function guideDone(s: Step, held?: number) {
		const i = guideAt(s);
		if (i < 0) return;
		if (!isPlace(i)) {
			stopClocks(i);
			return answerWhole(i, true);
		}
		logRow(i, s.row);
		// Stopped before its time: that is how it went, not a number picked, so the sets after it keep theirs.
		const m = heldField(repeatingOf(items[i]), units());
		if (held !== undefined && m) log[i].sets[s.row].values[m.id] = valueOf(m, held, units());
	}
	function guideUndo(s: Step) {
		const i = guideAt(s);
		if (i >= 0) isPlace(i) ? tickRow(i, s.row, false) : answerWhole(i, false);
	}
	function guideMore(s: Step): Step | null {
		const row = pressMore(guideAt(s), s.row);
		return row === null ? null : { key: s.key, row };
	}
	/** `was`: in the rest after it, what is asked about how a set went is about the one just done. */
	function guideWays(s: Step, was: Step | null): (Way | '-')[] {
		const i = guideAt(s);
		if (i < 0) return [];
		const j = was ? guideAt(was) : -1;
		const went = j >= 0 && isPlace(j) ? wentWays(j, was!.row) : [];
		return [...went, ...(went.length ? ['-' as const] : []), ...(isPlace(i) && !circuits.has(i) ? [{ label: `Add a ${wordsAt(i).one}`, onselect: () => addSet(i) }] : []), ...waysOf(items[i], i, !was)];
	}
	/** Finish from its end. With something still to fill in, the list says what. */
	async function guideFinish() {
		if (missing().length) guiding = false;
		await tick();
		finishForm?.requestSubmit();
	}
	async function guideNote() {
		guiding = false;
		await tick();
		await writeNote();
	}

	const patch = async (url: string, set: object, was: object) => {
		const res = await fetch(url, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ set, was }) }).catch(() => null);
		return res ? { ok: res.ok, why: res.ok ? '' : String((await res.json().catch(() => ({}))).error ?? '') } : null;
	};
	/**
	 * Change the plan or a Task, say so, and take it back exactly. `local` is what it does to this log. `pick`: today's pick
	 * this change took away, put back before the plan goes back (true) and taken away again if that fails (false).
	 */
	async function edit(url: `/api/${string}`, set: object, was: object, words: string, local?: (back: boolean) => void, pick?: (back: boolean) => Promise<boolean>) {
		const a = await patch(url, set, was);
		if (!a) return void showError(NO_ANSWER, () => void edit(url, set, was, words, local, pick));
		if (!a.ok) {
			showError(a.why || 'Not saved.');
			return void refreshAll();
		}
		local?.(false);
		await refreshAll();
		const undo = async () => {
			// A finished log refuses the pick and keeps its Tasks as logged: the plan still goes back.
			const picked = await pick?.(true);
			const b = await patch(url, was, set);
			if (!b?.ok && picked) await pick!(false);
			if (!b) return false;
			if (!b.ok) return b.why || false;
			if (mounted) local?.(true);
			return true;
		};
		// With today's pick to put back first it is more than one step in order, which only this page can do.
		showToast(words, pick ? undo : keptUndo(undo, { api: url, body: { set: was, was: set }, method: 'PATCH' }));
	}
	const editPlan = (next: Plan, words: string, local?: (back: boolean) => void, pick?: (back: boolean) => Promise<boolean>) =>
		edit(`/api/habits/${data.habitId}`, { variants: next }, { variants: data.plan }, words, local, pick);
	function editOrder(order: string[], moved: string) {
		const name = editPlaces.find((p) => p.id === moved)?.name;
		void editPlan(inOrder(data.plan!, order), `Moved ${inSentence(name ?? '')} to ${order.indexOf(moved) + 1} of ${order.length} in ${inSentence(data.habitName)}, from now on.`);
	}
	function editName(p: EditPlace, name: string) {
		void edit(`/api/tasks/${p.task}`, { name }, { name: p.name }, `Renamed ${inSentence(p.name)} to ${inSentence(name)}, everywhere.`);
	}
	function editNumber(p: EditPlace, id: string, n: number) {
		const i = items.findIndex((it) => it.slotId === p.id);
		const it = items[i];
		const key = placeKey(it);
		const s = slotIn(data.plan!, p.id)!;
		if (id === 'pause') {
			const t = it.task!;
			const was = { restTimerEnabled: t.restTimerEnabled, restTimerSeconds: t.restTimerSeconds };
			const seconds = Math.min(3600, Math.round(n));
			const set = seconds ? { restTimerEnabled: true, restTimerSeconds: seconds } : { restTimerEnabled: false, restTimerSeconds: t.restTimerSeconds };
			if (JSON.stringify(set) === JSON.stringify(was)) return;
			return void edit(`/api/tasks/${t.id}`, set, was, seconds ? `${t.betweenName} after ${t.rowMany} of ${inSentence(p.name)} is ${clockText(seconds)} now, everywhere.` : `No ${t.betweenName.toLowerCase()} after ${t.rowMany} of ${inSentence(p.name)} any more.`);
		}
		if (!id) {
			const count = Math.max(1, Math.round(n));
			const rows = [...(places[key]?.sets ?? [])];
			const w = inRows(it) || !it.kids ? { one: it.task!.rowOne, many: it.task!.rowMany } : roundWords(it.task!);
			const word = count === 1 ? w.one : w.many;
			if (count === ownRows(rows).length && count === s.sets) return;
			return void editPlan(withSlot(data.plan!, p.id, { sets: count }), `Set ${inSentence(p.name)} to ${count} ${word} for ${inSentence(data.habitName)}, from now on.`, (back) => {
				if (inRows(it)) places[key].sets = back ? (ownRows(places[key].sets).length === count ? rows : places[key].sets) : toCount(places[key].sets, count);
				at = null;
			});
		}
		const m = it.task!.metrics.find((x) => x.id === id)!;
		const before = s.targets[id];
		if (n === before) return;
		void editPlan(withSlot(data.plan!, p.id, { targets: { ...s.targets, [id]: n } }), `Set ${inSentence(p.name)} to ${n} ${m.unit || m.name.toLowerCase()} for ${inSentence(data.habitName)}, from now on.`, (back) => {
			// Rows still to do that start from the target follow it, unless their number was changed here.
			if (m.prefill !== 'target') return;
			const [from, to] = back ? [n, before] : [before, n];
			for (const x of ownRows(places[key].sets)) if (!x.done && !x.own?.includes(id) && x.values[id] === from) x.values[id] = to;
			startParts(it);
			if (!m.repeats && places[key].summary[id] === from) places[key].summary[id] = to;
		});
	}
	/** Out of the plan, from now on. A log that has values in it keeps it. */
	function editRemove(p: EditPlace) {
		if (!slotIn(data.plan!, p.id)) return void showToast(`${inSentence(p.name)} is not in the plan any more. This log keeps it.`);
		const here = items.some((it, i) => it.slotId === p.id && hasLog(log[i], starts[i]));
		// What is ticked here is saved first, so the log keeps its place.
		const gone = async () => {
			const first = await saveFirst();
			if (first.kind !== 'saved') return void showError(first.kind === 'refused' ? first.why : NO_ANSWER);
			await editPlan(withoutSlot(data.plan!, p.id), `Took ${inSentence(p.name)} out of ${inSentence(data.habitName)}, from now on.${here ? ' This log keeps it.' : ''}`);
		};
		void gone();
	}
	/** Keep in the plan from ⋯, or Replace… while changing the plan, saying why when it isn't kept (the band's Keep says that itself). */
	async function keepOrSay(slot: string, task: string) {
		const r = await keepInPlan(slot, task);
		if (typeof r === 'string') showError(r);
	}
	function editAdd(task: string) {
		const name = data.library.find((l) => l.id === task)?.name;
		// A new Slot starts with its Task's last time, or one row, and no target: its numbers here set them.
		void editPlan(withTask(data.plan!, data.variantId!, crypto.randomUUID(), task), `Added ${inSentence(name ?? '')} to ${inSentence(data.habitName)}, from now on, with no target yet. Press its numbers to set them.`);
	}
	/** Sets in another order, each with what hangs on it. */
	function editRows(key: string, sets: RowState[][], moved: RowState[]) {
		const before = rowsBySet(places[key].sets).map(([row]) => row);
		const it = items.find((x) => placeKey(x) === key)!;
		places[key].sets = sets.flat();
		at = null;
		showToast(`Moved ${it.task!.rowOne} ${before.indexOf(moved[0]) + 1} of ${inSentence(it.task!.name)} to ${sets.indexOf(moved) + 1} of ${sets.length}, for this log.`, () => {
			if (!mounted) return 'Open the log to move it back.';
			const now = rowsBySet(places[key].sets);
			places[key].sets = [...before.flatMap((row) => now.find((s) => s[0] === row) ?? []), ...now.filter((s) => !before.includes(s[0])).flat()];
			at = null;
		});
	}

	/** The Task swapped in is the one open, and focus goes back to its ⋯, where the swap was made. */
	async function openSwapped(slot: string) {
		const now = items.find((x) => x.slotId === slot && x.depth === 0);
		if (!now) return;
		here = placeKey(now);
		at = null;
		await tick();
		document.querySelector<HTMLElement>(`[data-place="${CSS.escape(here)}"] :is(.lg-more, button.name)`)?.focus();
	}
	/**
	 * Use another Task in a place's Slot for this log, or with none named, pick another for an
	 * auto-filled Slot. What is ticked is saved first, so it is kept; offline both wait, in order.
	 */
	async function swapTask(it: Item, task?: string) {
		if (task && task === it.task?.id) return;
		retireHint('log-swap');
		// Queued, it would say the Task is in use while the card can't show it: nothing is swapped.
		if (task && away(task)) return void showError(`Not swapped: ${inSentence(nameOf(task) ?? 'that Task')} needs a connection.`);
		const first = await saveFirst();
		if (first.kind === 'refused') return void showError(`${first.why} Nothing was swapped.`);
		// What was still to do here, for a Task swapped in that has no last time of its own.
		const was = it.task;
		if (was) carried = { ...carried, [it.slotId]: { id: was.id, from: was.name, fields: was.metrics.filter((m) => m.repeats), rows: ownRows(places[placeKey(it)]?.sets ?? []).filter((x) => !x.done).map((x) => ({ ...x.values })), turn: turnAt(placeKey(it)) } };
		const url: `/${string}` = `/log/${data.occurrence.id}?/swap`;
		const label = data.habitName;
		const a = await save(task ? url : `/log/${data.occurrence.id}?/reroll`, task ? [['slot', it.slotId], ['task', task]] : [['slot', it.slotId]], label);
		if (a.kind === 'refused') return void showError(a.why);
		const how = !task ? 'reroll' : task === it.own ? 'back' : 'swap';
		// Undo swaps back to the Task it showed before (an auto-filled Slot that had none: none again), saving what is
		// ticked first as a swap does.
		const back = was?.id ?? (it.open ? '' : null);
		const undo = back !== null
			? keptUndo(async () => {
					if (mounted) {
						const first = await saveFirst();
						if (first.kind === 'refused') return `${first.why} Nothing was swapped.`;
					}
					const b = await save(url, [['slot', it.slotId], ['task', back]], label);
					if (b.kind === 'refused') return b.why;
					// The place it puts back is the one open again.
					if (mounted) {
						here = placeKey({ path: it.path, task: was });
						at = null;
					}
					return true;
				}, { action: url, fields: { slot: it.slotId, task: back } })
			: undefined;
		// A Task swapped into a fixed Slot can stay there, from now on. Offline, Keep says it isn't saved, with Retry.
		const keep = task && how === 'swap' && keepable(it.slotId) ? { label: 'Keep in the plan', run: () => keepInPlan(it.slotId, task) } : undefined;
		// Offline it waits, and the place shows it at once when this page holds the Task's fields (see `items`).
		if (a.kind === 'later') {
			// Sent and not answered with the Task's fields not here: the card goes on showing the old one until it syncs.
			showToast(waitingText(was?.name ?? null, task ? nameOf(task) : undefined, how, oneDay, !!task && !!onDevice(task)?.task), undo, undefined, keep);
			return void openSwapped(it.slotId);
		}
		await refreshAll();
		const now = items.find((x) => x.slotId === it.slotId && x.depth === 0);
		showToast(swapText(was?.name ?? null, now?.task?.name ?? 'another Task', how, oneDay), undo, undefined, keep);
		await openSwapped(it.slotId);
	}
	/** A fixed Slot of the plan this log can change (today's open log): a Task swapped in there can be kept. */
	function keepable(slot: string) {
		const s = data.plan && slotIn(data.plan, slot);
		return !!s?.taskId && !s.fillRule;
	}
	/**
	 * Keep in the plan: a Task becomes its fixed Slot's own in this Variant, from now on, with the Slot's place and sets,
	 * aiming for what it did here today, else its last time (see aimFor). One plan change: its Undo puts the Slot back
	 * exactly, and today stays on the Task it shows. Offline: "Not saved: the server didn’t answer…" with Retry.
	 */
	async function keepInPlan(slot: string, task: string): Promise<string | void> {
		if (!mounted) return 'Open the log to keep it in the plan.';
		const s = data.plan && slotIn(data.plan, slot);
		if (!s?.taskId || s.fillRule) return 'Not kept: that Slot is not in the plan any more.';
		if (s.taskId === task) return;
		// A swap of this Slot still waiting to be sent goes first: after the plan changed, it would be no pick, and Undo
		// of the keep would put today back on the old Task.
		if (offlinePicks[slot] && !(await sendAhead(`/log/${data.occurrence.id}?/aim`, []))) return void showError(NO_ANSWER, () => void keepInPlan(slot, task));
		const at = items.find((x) => x.slotId === slot && x.depth === 0);
		// The pick an earlier Keep left, which this change takes away: its Undo puts it back, and Keep's Undo still finds it.
		let dropped: string | null = null;
		// With no swap today the place follows the plan and changes too (Replace…): what is ticked is saved first, as Remove does.
		if (at?.task?.id === s.taskId) {
			const first = await saveFirst();
			if (first.kind !== 'saved') return void showError(first.kind === 'refused' ? first.why : NO_ANSWER, first.kind === 'refused' ? undefined : () => void keepInPlan(slot, task));
			// An earlier Keep leaves today's pick on the Task it kept (its Undo needs it), and a pick wins over the plan:
			// back to the Slot's own Task there is no pick, so the plan change reaches today.
			const own = await runAction<{ was: string | null }>(`/log/${data.occurrence.id}?/swap`, { slot, task: s.taskId });
			if (!own.ok) return void showError(own.error ?? NO_ANSWER, () => void keepInPlan(slot, task));
			dropped = own.data?.was ?? null;
		}
		// What it did in this Slot today: in its place, and before a swap took it away.
		const today = loggedAt([...items.flatMap((it, i) => entriesAt(it, i, false)), ...elsewhere()], task, at?.path ?? slot);
		const a = await runAction<{ targets: Record<string, number>; aim: string }>(`/log/${data.occurrence.id}?/aim`, { slot, task, today: JSON.stringify(today) });
		if (!a.ok || !a.data) return void showError(a.error ?? NO_ANSWER, () => void keepInPlan(slot, task));
		// The plan as it stands now: it may have loaded again while that was on its way.
		const plan = data.plan;
		const was = plan && slotIn(plan, slot);
		if (!plan || !was?.taskId || was.fillRule) return 'Not kept: that Slot is not in the plan any more.';
		const variant = plan.find((v) => v.slots.some((x) => x.id === slot))?.name ?? data.variantName ?? '';
		// While the plan still names `task`, the pick differs from it and is kept; once the plan goes back, it is Keep's again.
		const pick = dropped ? (back: boolean) => runAction(`/log/${data.occurrence.id}?/swap`, { slot, task: back ? dropped! : task }).then((r) => r.ok) : undefined;
		await editPlan(withSlot(plan, slot, { taskId: task, targets: a.data.targets, minTargets: {}, stretchTargets: {}, minSets: null, stretchSets: null }), keptText(nameOf(was.taskId) ?? "the plan's Task", nameOf(task) ?? 'another Task', variant, a.data.aim), undefined, pick);
	}
	/** The swap picker, for a place, and what had focus before it, to go back to. `plan`: Replace…, from now on. */
	let picking = $state<{ it: Item; from: HTMLElement | null; plan?: boolean } | null>(null);
	/** + Task… while changing the plan: the Library's picker, and what had focus before it. */
	let adding = $state<{ from: HTMLElement | null } | null>(null);
	const nameOf = (id: string) => data.library.find((l) => l.id === id)?.name ?? data.alts[id]?.task.name;
	const dayText = (date: string) => LIST.format(new Date(date + 'T12:00:00'));
	/** "Instead of Bench press, today only": a fixed Slot whose Task is swapped for this log. */
	const insteadOf = (it: Item) => (it.depth === 0 && it.own && it.task && it.task.id !== it.own ? `Instead of ${nameOf(it.own) ?? 'the plan\'s Task'}, ${oneDay}` : '');
	let howTo = $state<string | null>(null);
	let finishButton = $state<HTMLButtonElement>();
	function goToFinish() {
		finishButton?.scrollIntoView({ block: 'center' });
		finishButton?.focus({ preventScroll: true });
	}
	function menuOf(it: Item): (Way | '-')[] {
		const key = placeKey(it);
		const info: Way[] = [
			...(it.task?.notes.trim() ? [{ label: howTo === key ? 'Hide how to' : 'How to', onselect: () => (howTo = howTo === key ? null : key) }] : []),
			// Its editor, with its last times and charts. Leaving saves the log first.
			...(it.task ? [{ label: 'Open the Task', href: `/library/${it.task.id}` }] : [])
		];
		const swaps = stage === 'run' && it.depth === 0 ? swapWays(it) : [];
		const i = items.indexOf(it);
		const parts = [...turnWays(i), ...(stage !== 'read' && row?.key === key ? [...wentWays(i, row.set), ...partWays(i, row.set)] : [])];
		return [...parts, ...(parts.length && info.length ? ['-' as const] : []), ...info, ...((parts.length || info.length) && swaps.length ? ['-' as const] : []), ...swaps];
	}
	/** The swap's one home: the plan's Task, the one in use (ticked) and up to 2 used here before, then the picker. */
	function swapWays(it: Item): (Way | '-')[] {
		const more: Way = { label: 'Swap for another…', onselect: () => (picking = { it, from: document.activeElement as HTMLElement | null }) };
		// An auto-filled Slot has no Task of its own: it picks again from its Fill rule.
		if (!it.own) return [...(it.open ? [{ label: 'Pick another', onselect: () => void swapTask(it) }] : []), more];
		const own = it.own;
		const now = it.task?.id;
		const plan = nameOf(own);
		return [
			// Offline, a Task whose fields aren't here is left out: Swap for another… lists it as needing a connection.
			...(plan && (now === own || !away(own)) ? [{ label: plan, value: 'In the plan', checked: now === own, onselect: () => void swapTask(it, own) }] : []),
			...(it.task && now !== own ? [{ label: it.task.name, value: cap(oneDay), checked: true }] : []),
			...it.used
				.filter((u) => u.taskId !== now && nameOf(u.taskId) && !away(u.taskId))
				.slice(0, 2)
				.map((u) => ({ label: nameOf(u.taskId)!, value: usedText(u, dayText), checked: false, onselect: () => void swapTask(it, u.taskId) })),
			more,
			// Later in the visit, as the band's Keep in the plan.
			...(it.task && now !== own && keepable(it.slotId) ? ['-' as const, { label: `Keep ${it.task.name} in the plan`, onselect: () => void keepOrSay(it.slotId, now!) }] : [])
		];
	}
	const hint = $derived(
		[
			'manyVariants' in data && data.manyVariants ? data.variantName : null,
			data.past && isOpen ? `for ${dateLabel}` : dateLabel,
			data.occurrence.status !== 'due' ? data.occurrence.status : null,
			setsAll ? `${setsDone} of ${setsAll} ${allWords} done` : null,
			data.past && isOpen
				? 'Kept on this device, not counted until you finish'
				: { idle: correcting ? 'Saves as you change it' : null, saving: 'Saving…', saved: 'Saved', local: 'Saved on this device', refused: 'Not saved' }[saveState]
		]
			.filter(Boolean)
			.join(' · ')
	);

	// ----- Hints: a tour on a first log with rows, then one hint at a time under the title (src/lib/hints/log.ts) -----
	const tourHere = $derived(stage === 'run' && !quickMode && !editing && runPlaces.length > 0);
	const touring = $derived(tourHere && hintNow(seenHints(), ['log-first']) === 'log-first');
	/**
	 * The time field the focus timer adds to: Focus on this under it. Only the log's own field (one top-level Slot with
	 * one time field, progress.ts timeField); a time field in a log of several parts keeps its own timer for now.
	 */
	const focusable = $derived(stage === 'run' && !quickMode && !data.past && !!data.timed);
	const focusField = (it: (typeof items)[number], m: { id: string }) => focusable && it.depth === 0 && it.task?.id === data.timed?.taskId && m.id === data.timed?.metricId;
	const timed = $derived(focusable && items.some((it) => it.task?.metrics.some((m) => focusField(it, m))));
	const timerHere = $derived(!!timer.clock && timer.clock.status !== 'idle' && timer.clock.aim?.occurrence === data.occurrence.id);
	function focusHere(i: number, m: { id: string }) {
		retireHint('log-timer');
		sheetOf[placeKey(items[i])]?.close();
		// Its screen stands under the guide's.
		guiding = false;
		const t = data.timed!;
		const value = typeof log[i].summary[m.id] === 'number' && !isPrefill(i, m.id) ? (log[i].summary[m.id] as number) : t.value;
		focusTimerOn({
			habitId: data.habitId,
			occurrence: data.occurrence.id,
			date: data.occurrence.date,
			name: data.habitName,
			private: !!page.data.privacy?.ids?.includes(data.habitId),
			value,
			target: t.target,
			unit: t.unit,
			parts: t.parts,
			splitBy: t.splitBy
		});
	}
	/**
	 * Minutes the focus timer added to this log (or an Undo took off): the field shows them. Empty or still a suggestion
	 * it takes the server's total; typed in, it gets the minutes on top. The log's version they made is one a save from
	 * here may grow from, so the next autosave isn't taken for another device's change. A finished log with no change of
	 * its own on the way only shows the server's total: saving that would be a correction nobody made.
	 */
	let mirrored = false;
	$effect(() => {
		const heard = (e: Event) => {
			const f = (e as CustomEvent<FocusLogged>).detail;
			if (f.occurrence !== data.occurrence.id) return;
			bases = withBase(bases, f.rev);
			const i = items.findIndex((it) => it.depth === 0 && it.task?.id === f.taskId);
			if (i < 0 || !log[i]) return;
			const now = log[i].summary[f.metricId];
			const quiet = correcting && saveTimer === undefined && onTheWay === undefined;
			const mine = typeof now === 'number' && !isPrefill(i, f.metricId) && !quiet;
			// An Undo that leaves the server nothing leaves this box empty: 0 minutes would be a log of their own.
			const next = mine ? Math.max(0, Math.round((now + f.added) * 1000) / 1000) || (f.value ? 0 : null) : f.added < 0 && !f.value ? null : f.value;
			// Each part's minutes come the same way: onto the parts picked here, or as the server has them.
			// Minutes taken off leave no part with more than what is left, whichever part they went to since.
			const field = f.parts && (Object.keys(f.addedParts ?? {}).length || f.added < 0) ? items[i].task?.metrics.find((x) => x.id === f.parts!.metricId) : undefined;
			if ((next ?? null) === (now ?? null) && !field) return;
			if (next === null && isPrefill(i, f.metricId)) return;
			mirrored = quiet;
			if (field) {
				const parts = quiet ? f.parts!.split : addParts(partsHere(i, field), f.addedParts ?? {});
				setParts(i, field, f.added < 0 && typeof next === 'number' ? fitParts(parts, next) : parts);
			}
			if ((next ?? null) !== (now ?? null)) setOnce(i, f.metricId, next);
		};
		addEventListener(LOGGED_EVENT, heard);
		return () => removeEventListener(LOGGED_EVENT, heard);
	});
	const logHints = $derived.by((): HintId[] => [
		...(stage === 'run' && runPlaces.length > 0 && !setsDone ? (['log-rows'] as const) : []),
		...(isOpen && items.some((it, i) => it.previous.length > 0 || Object.keys(starts[i]?.prefill ?? {}).length > 0) ? (['log-suggestions'] as const) : []),
		...(stage === 'run' && !data.past && items.some((it) => it.depth === 0 && it.own) && data.library.filter((l) => !l.archived).length > 1 ? (['log-swap'] as const) : []),
		...(canEdit ? (['log-plan'] as const) : []),
		...(timed ? (['log-timer'] as const) : [])
	]);

	// ----- Adding to a field that adds up (a day's water, pages): what is typed goes onto the total -----
	function addAmount(i: number, m: Metric, unit: string, form: HTMLFormElement) {
		const box = form.elements.namedItem('add') as HTMLInputElement;
		const time = readerFor(unit, units());
		const n = time ? (time(box.value) ?? NaN) : readNumber(box.value);
		if (!box.value.trim() || !Number.isFinite(n)) return void (said = time ? `Type a time to add to ${m.name}, such as 12:30.` : `Type a number to add to ${m.name}.`);
		const was = log[i].summary[m.id] as number;
		const now = Math.round((was + n) * 1000) / 1000;
		setOnce(i, m.id, m.type === 'number' ? now : Math.max(0, now));
		box.value = '';
		const u = unit ? ` ${unit}` : '';
		showToast(`Added ${n}${u} to ${m.name}: ${log[i].summary[m.id]}${u} now.`, undoAt({ place: placeKey(items[i]), field: m.id, was }, 'Open the log to take it back.'));
	}

	const prevSummary = (i: number) => items[i].previous.find(isSummary) ?? {};
	const num = (v: unknown) => (v === null || v === undefined || v === '' ? '' : String(v));
	const stepOf = (m: Metric) => m.step ?? defaultStep(m.type, m.unit, units());
	const isNumeric = (m: Metric) => m.type === 'number' || m.type === 'count' || m.type === 'duration';
	/** Required fields always show, so a quick log can always be finished. */
	function shownMetrics(ms: Metric[]) {
		return quickMode ? ms.filter((m) => m.quick || m.required) : ms;
	}
</script>

<svelte:head><title>{data.habitName} · ittracks</title></svelte:head>
<svelte:window onkeydown={(e) => e.key === 'Enter' && (e.ctrlKey || e.metaKey) && stage === 'run' && !editing && finishForm?.requestSubmit()} />

<TitleLine
	title={quickMode ? `Quick log: ${data.habitName}` : data.habitName}
	back={{ href: data.back, label: backLabel(data.back) }}
	hint={onPhone ? phoneHint : hint}
	more={onPhone ? phoneWays : layoutWays}
	view={!quickMode && stage !== 'read' && (data.levels || canLead) ? logChoices : undefined}
	state={canEdit
		? {
				label: 'Change the plan',
				pressed: editing,
				onchange: (on) => {
					changing = on;
					if (on) retireHint('log-plan');
				},
				hint: `Changing ${data.variantName}, from now on.${phone.current ? '' : ' Esc also leaves.'}`,
				way: 'hint'
			}
		: undefined}
/>
{#if saveState === 'refused' && !theirs}<p class="error" role="alert">Not saved: {refusedWhy}</p>{/if}
<p class="vh" role="status">{said}</p>

{#if stage === 'read'}
	<div class="notice"><span class="notice-text">This day is further back than Settings allow logging, so it can only be looked at.</span><span class="notice-acts"><a class="quiet" href="/settings#past">Change it in Settings</a></span></div>
{/if}
<!-- One place for what the log screen teaches: its tour on a first log with rows, then one hint at a time. -->
<Tour id="log-first" when={tourHere && !phone.current} />
<Hint id={phone.current ? 'phone-log' : logHints} when={!editing && (phone.current ? stage === 'run' && runPlaces.length > 0 && !setsDone : !touring)} />

{#snippet phoneHint()}<span class="lg-now"><span>{phoneSaid}</span>{#if rowsHere && tally.all}<span class="num">{tally.done} of {tally.all} {tally.word}</span>{/if}</span>{/snippet}

{#snippet levelWords()}{#if data.levels && (data.levels[level] || leftOut)}<p class="meta">{[data.levels[level], leftOut ? `${leftOut} ${leftOut === 1 ? 'Task isn’t' : 'Tasks aren’t'} in the ${levelNames[level]}.` : ''].filter(Boolean).join(' · ')}</p>{/if}{/snippet}

<!-- On a phone the level stands in the ⋯'s sheet: the line under the title says which it is. -->
{#snippet levelChoice()}<Choice label="Level" value={level} options={(['minimum', 'target', 'stretch'] as const).map((value) => ({ value, label: levelNames[value] }))} onpick={pickLevel}>{@render levelWords()}</Choice>{/snippet}
{#snippet restChips()}<div class="chips even" role="group" aria-label="Rest after each set">{#each RESTS as r (r)}<button type="button" class="toggle" aria-pressed={r === led?.rest} aria-label={restLabel(r)} onclick={() => pickRest(r)}><span data-reserve={r || 'No'}>{r || 'No'}</span></button>{/each}</div>{/snippet}
{#snippet logChoices()}
	{#if canLead}
		<Choice label="Lead me through it" value={lead} options={(Object.keys(LEADS) as Lead[]).map((value) => ({ value, label: LEADS[value].label }))} onpick={pickLead}>
			<p class="meta">{LEADS[lead].says}</p>
			{#if led}
				<p class="lg-lead-rest">Rest after each set, in seconds</p>
				{@render restChips()}
				<p class="meta">A Task with a rest of its own keeps it.</p>
			{/if}
		</Choice>
	{/if}
	{#if data.levels}{@render levelChoice()}{/if}
{/snippet}

<!-- `uid`: a word of its own for each drawing of the same fields, as the ids in it stand once in the page. -->
{#snippet onceFields(it: Item, i: number, metrics: Metric[], uid = 'f')}
	{#each metrics as m (m.id)}
		{@const prev = prevSummary(i)[m.id]}
		{@const unit = m.unit || (m.type === 'duration' ? 'min' : '')}
		<div class="field" data-field={m.id}>
			{#if m.type === 'checkbox'}
				<label class="check"><input type="checkbox" class="tick" disabled={stage === 'read'} checked={!!log[i].summary[m.id]} onchange={(e) => setOnce(i, m.id, e.currentTarget.checked)} /> {m.name}{m.required ? ', required' : ''}</label>
			{:else if m.type === 'choice' && m.several}
				{@const p = partsHere(i, m)}
				{@const t = timeOf(it)}
				<span class="label">{m.name} · several{m.required ? ', required' : ''}</span>
				<div class="chips" role="group" aria-label="{m.name}, as many as you like">
					{#each m.choices ?? [] as c (c.id)}
						<button type="button" class="toggle" disabled={stage === 'read'} aria-pressed={c.id in p} onclick={() => togglePart(i, m, c.id)}>{c.name}</button>
					{/each}
				</div>
				{#if t && Object.keys(p).length}
					{@const tu = t.unit || 'min'}
					<div class="lg-parts" role="group" aria-label="{t.name} of each part">
						{#each (m.choices ?? []).filter((c) => c.id in p) as c (c.id)}
							<span class="lg-part-name">{c.name}</span>
							<NumberField
								value={p[c.id]}
								step={stepOf(t)}
								unit={tu}
								label="{c.name}: {t.name} for {it.task?.name}"
								disabled={stage === 'read'}
								min={0}
								read={readerFor(tu, units())}
								onchange={(v) => setPart(i, m, c.id, v)}
							/>
						{/each}
						<span class="lg-part-name">Not split</span><span class="meta num lg-part-rest">{notSplitHere(i, m, t)} {tu}</span>
					</div>
				{/if}
			{:else if m.type === 'choice' && (m.choices?.length ?? 0) <= 7}
				<span class="label">{m.name}{m.required ? ', required' : ''}</span>
				{#if isPrefill(i, m.id)}<span class="meta">{log[i].summary[m.id] === prev ? 'As last time' : 'Target'}. Tap it to keep it.</span>{/if}
				<div class="chips" role="group" aria-label={m.name}>
					{#each m.choices ?? [] as c (c.id)}
						<button type="button" class="toggle" disabled={stage === 'read'} aria-pressed={log[i].summary[m.id] === c.id} onclick={() => pickChip(i, m.id, c.id)}>{c.name}</button>
					{/each}
				</div>
			{:else if m.type === 'choice'}
				<label class="label" for="{uid}-{i}-{m.id}">{m.name}{m.required ? ', required' : ''}</label>
				<select id="{uid}-{i}-{m.id}" disabled={stage === 'read'} value={num(log[i].summary[m.id])} onchange={(e) => setOnce(i, m.id, e.currentTarget.value)}>
					<option value=""></option>
					{#each m.choices ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}
				</select>
			{:else if m.type === 'text' && isLong(m) && stage === 'read'}
				<span class="label">{m.name}</span><Markdown text={num(log[i].summary[m.id])} small />
			{:else if m.type === 'text' && isLong(m)}
				<NoteBox
					label="{m.name}{m.required ? ', required' : ''}"
					placeholder="{ex('logNote', m.id)} Markdown works."
					rows={6}
					bind:value={() => num(log[i].summary[m.id]), (v) => setOnce(i, m.id, v)}
				/>
			{:else if m.type === 'text'}
				<label class="label" for="{uid}-{i}-{m.id}">{m.name}{m.required ? ', required' : ''}</label>
				<input id="{uid}-{i}-{m.id}" disabled={stage === 'read'} value={num(log[i].summary[m.id])} oninput={(e) => setOnce(i, m.id, e.currentTarget.value)} />
			{:else if isNumeric(m)}
				<span class="label">{m.name}{unit ? ` (${unit})` : ''}{m.required ? ', required' : ''}</span>
				<NumberField
					value={log[i].summary[m.id] as number | null}
					step={stepOf(m)}
					{unit}
					label="{m.name} for {it.task?.name}"
					disabled={stage === 'read'}
					caption={[targetAt(it, m.id) !== undefined ? `${data.levels ? levelNames[level] : 'Target'} ${m.better === 'less' ? 'at most ' : ''}${targetAt(it, m.id)}` : '', prev !== undefined && isOpen ? `last time ${prev}` : ''].filter(Boolean).join(' · ')}
					min={m.type === 'number' ? -Infinity : 0}
					read={readerFor(unit, units())}
					onchange={(v) => (m.type === 'duration' ? setTime(i, m, v) : setOnce(i, m.id, v))}
				/>
				<!-- A field that adds up through the day: a number typed here goes onto what it holds, so nobody does the sum. -->
				<!-- Only once something was logged in it earlier that day: a first log just types its number. -->
				{#if m.sameDay === 'add' && stage !== 'read' && typeof (it.saved.find(isSummary) ?? {})[m.id] === 'number' && typeof log[i].summary[m.id] === 'number' && !isPrefill(i, m.id)}
					<form class="l-cluster" onsubmit={(e) => (e.preventDefault(), addAmount(i, m, unit, e.currentTarget))}>
						<label class="meta" for="{uid}-add-{i}-{m.id}">So far {num(log[i].summary[m.id])} {unitFor(Number(log[i].summary[m.id]), unit || m.name.toLowerCase())}. Add</label>
						<input id="{uid}-add-{i}-{m.id}" name="add" class="w-num num" inputmode={readerFor(unit, units()) ? 'text' : 'decimal'} autocomplete="off" enterkeyhint="done" />
						<button type="submit" class="quiet" aria-label="Add to {m.name} for {it.task?.name}">Add</button>
					</form>
				{/if}
				{#if focusField(it, m)}
					<button type="button" class="lg-focus" aria-label="{timerHere ? 'Open the timer' : 'Focus on this'}: {m.name} for {it.task?.name}" onclick={() => focusHere(i, m)}
						><svg width="16" height="16" viewBox="0 0 16 16" aria-hidden="true"
							><circle cx="8" cy="9" r="5.5" fill="none" stroke="currentColor" stroke-width="1.5" /><path d="M8 6.5V9l1.5 1.5M6.5 2h3" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" /></svg
						>{timerHere ? 'Open the timer' : 'Focus on this'}</button
					>
				{:else if m.type === 'duration' && !quickMode && !data.past && stage === 'run'}
					<Timer
						bind:value={() => log[i].summary[m.id] as number | null, (v) => setOnce(i, m.id, v)}
						replace={isPrefill(i, m.id)}
						target={targetMinutes(it, m)}
						perMinute={perMinute(m)}
						storageKey={clockKey(data.occurrence.id, m.id)}
						settingsKey="timer-settings:{m.id}"
						name="{m.name} for {it.task?.name}"
						onstop={() => retireHint('log-timer')}
					/>
				{/if}
			{/if}
		</div>
	{/each}
{/snippet}

{#snippet stations(c: Circuit, k: number, word: string, uid = 'st')}
	<ul class="elist lg-stations" style="--gap: 0px; --depth: 1" aria-label="In {word} {k + 1}">
		{#each c.rounds[k] as j (placeKey(items[j]))}
			{@const x = items[j]}
			{@const t = x.task}
			{@const key = placeKey(x)}
			{@const single = t?.metrics.filter((m) => !m.repeats) ?? []}
			<li class="row lg-row" class:done={answered(j)}>
				<div class="card link">
					<span class="slot"></span>
					<div class="content">
						{#if isYesNo(x)}<label class="lg-tick-label" for="{uid}-{key}">{t?.name}</label>
						{:else}
							<button type="button" class="lg-bare lg-press lg-station" aria-expanded={!!stationOpen[key]} onclick={() => (stationOpen[key] = !stationOpen[key])}
								><span class="lg-press-text"><span class="lg-station-name">{t?.name}</span> <span class="label"><bdi dir="ltr">{stationText(j)}</bdi></span></span></button
							>
						{/if}
					</div>
					<div class="verb"><input id="{uid}-{key}" type="checkbox" class="tick hit" disabled={stage === 'read'} checked={answered(j)} aria-label="{t?.name}, {word} {k + 1}, done" onchange={(e) => markStation(j, e.currentTarget.checked)} /></div>
				</div>
				{#if t && stationOpen[key]}
					<div class="lg-station-fields">
						{#each log[j].sets as row, n (n)}
							<div class="lg-fields lg-regular">
								{#each repeatingOf(x) as m (m.id)}
									<div class="field">
										{#if m.type === 'checkbox'}<label class="check"><input type="checkbox" class="tick" disabled={stage === 'read'} checked={!!row.values[m.id]} onchange={(e) => setStation(j, n, m.id, e.currentTarget.checked)} /> {m.name}</label>
										{:else if m.type === 'choice'}<label class="label" for="{uid}-{key}-{n}-{m.id}">{m.name}</label><select id="{uid}-{key}-{n}-{m.id}" disabled={stage === 'read'} value={num(row.values[m.id])} onchange={(e) => setStation(j, n, m.id, e.currentTarget.value || null)}><option value=""></option>{#each m.choices ?? [] as o (o.id)}<option value={o.id}>{o.name}</option>{/each}</select>
										{:else if isNumeric(m)}<span class="label">{m.name}{m.unit ? ` (${m.unit})` : ''}</span><NumberField value={row.values[m.id] as number | null} step={stepOf(m)} unit={m.unit ?? ''} label="{m.name} for {t.name}, {word} {k + 1}" disabled={stage === 'read'} min={m.type === 'number' ? -Infinity : 0} read={readerFor(effectiveUnit(m), units())} onchange={(v) => setStation(j, n, m.id, v)} />
										{:else}<label class="label" for="{uid}-{key}-{n}-{m.id}">{m.name}</label><input id="{uid}-{key}-{n}-{m.id}" disabled={stage === 'read'} value={num(row.values[m.id])} oninput={(e) => setStation(j, n, m.id, e.currentTarget.value)} />{/if}
									</div>
								{/each}
							</div>
						{/each}
						{#if single.length}{@render onceFields(x, j, single, `${uid}-f`)}{/if}
					</div>
				{/if}
			</li>
		{/each}
	</ul>
{/snippet}

{#snippet extraOf(it: Item)}
	{@const t = it.task}
	{#each doneLines(it) as line}<p class="meta-line">{line}</p>{/each}
	{#if t && howTo === placeKey(it)}<div class="howto"><Markdown text={t.notes} small /></div>{/if}
{/snippet}

{#snippet turnsHead(tied: number[])}
	<p class="lg-turns-head"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M10 13.5a4.5 4.5 0 0 0 6.6.4l2.7-2.7a4.5 4.5 0 0 0-6.4-6.4l-1.2 1.2" /><path d="M14 10.5a4.5 4.5 0 0 0-6.6-.4l-2.7 2.7a4.5 4.5 0 0 0 6.4 6.4l1.2-1.2" /></svg>{tiedText(tied)}</p>
{/snippet}

{#snippet tableFor(it: Item, i: number)}
	<SetTable
		id={placeKey(it)}
		name={it.task?.name ?? ''}
		last={circuits.has(i) ? '' : [looseAt(i), lastOf(it)].filter(Boolean).join(' · ')}
		depth={it.depth}
		rows={tableOf(it, i)}
		words={wordsAt(i)}
		live={stage !== 'read'}
		onopen={(k) => openSheet(i, k)}
		ontick={(k, on) => tickIn(i, k, on)}>{@render sheetFor(it, i)}</SetTable
	>
{/snippet}

<!-- What to log on a phone: a card with every set of a place, and one card for what stands between two of those. -->
{#snippet phonePlaces()}
	<div class="lg-blocks">
		{#each blocks as b (placeKey(items[b.at[0]]))}
			{#if b.head}<h2 class="card-title lg-round">{b.head}</h2>{/if}
			{#if b.sets}
				{#if b.tied.length}
					<section class="card lg-turns" style:--depth={items[b.at[0]].depth} aria-label="Superset of {listed(b.at.map(nameOfAt))}">
						{@render turnsHead(b.tied)}
						{#each b.at as i (placeKey(items[i]))}{@render tableFor(items[i], i)}{/each}
					</section>
				{:else}{@render tableFor(items[b.at[0]], b.at[0])}{/if}
			{:else}
				<div class="card day-list">
					<ul class="elist" aria-label="What to log">
						{#each b.at as i (placeKey(items[i]))}
							{@const it = items[i]}
							<PlaceRow id={placeKey(it)} name={it.task?.name ?? 'No matching Task'} line={lineOf(it, i)} depth={it.depth} circle={circleOf(it, i)} onopen={() => openSheet(i)}>{@render sheetFor(it, i)}</PlaceRow>
						{/each}
					</ul>
				</div>
			{/if}
		{/each}
	</div>
{/snippet}

<!-- Drawn while it is closed too, so a timer in it goes on and Finish finds a box that can't be read. -->
{#snippet sheetFor(it: Item, i: number)}
	{@const key = placeKey(it)}
	{@const k = isPlace(i) ? openAt(it, i) : -1}
	{@const last = !circuits.has(i) && k >= 0 ? lastText(metricsOf(it), log[i].sets, k, rowsBefore(it)) : ''}
	<Sheet
		title={it.task?.name ?? 'No matching Task'}
		line={k >= 0 ? `${cap(nameAt(i, k))}${partOf(rowsAt(i), k) || leadOf(rowsAt(i), k) ? '' : ` of ${ownRows(rowsAt(i)).length}`}${failedOf(rowsAt(i)[k]?.values) ? ' · to failure' : ''}${last ? ` · last ${last}` : ''}` : it.task && !isYesNo(it) ? recapOf(it.task.id, true) : ''}
		note={[insteadOf(it), turnText(i)].filter(Boolean).join(' · ')}
		bind:open={() => !!sheetOpen[key], (v) => (sheetOpen[key] = v)}
		bind:this={sheetOf[key]}>{@render inSheet(it, i, k, !!sheetOpen[key])}</Sheet
	>
{/snippet}

{#snippet inSheet(it: Item, i: number, k: number, open: boolean)}
	{@const t = it.task}
	{@const c = circuits.get(i)}
	{@const single = onceOf(it)}
	{@const ways = waysOf(it, i)}
	{#if t && isPlace(i)}
		{#if stage === 'read'}
			<ul class="lg-told" aria-label={cap(wordsAt(i).many)}>
				{#each rowsAt(i) as x, n (n)}<li><span class="meta">{cap(nameAt(i, n))}</span> <bdi dir="ltr">{(c ? c.rounds[n].map(stationText).filter(Boolean).join(' · ') : rowText(metricsOf(it), x.values)) || '–'}</bdi>{x.done ? ' ✓' : ''}{#if noteOf(x.values)}<br /><span class="meta">{quoted(noteOf(x.values))}</span>{/if}</li>{/each}
			</ul>
		{:else}
			{#if open && stage === 'run'}<RestLine />{/if}
			{#if k >= 0}
				<SheetPart name={cap(wordsAt(i).many)} named={false} blocks>
				<SetMarks rows={rowsAt(i).map((x, n) => ({ done: x.done, mark: (partOf(rowsAt(i), n) ?? leadOf(rowsAt(i), n))?.mark, name: cap(nameAt(i, n)) }))} open={k} words={wordsAt(i)} onopen={(n) => openRow(i, n)} onadd={c ? undefined : () => addSet(i)} />
				<SetEntry
					name={t.name}
					head={false}
					words={wordsAt(i)}
					fields={c ? [] : fieldsOf(it)}
					sets={rowsAt(i)}
					base={c ? [] : (baseOf(i)?.sets ?? [])}
					previous={c ? [] : rowsBefore(it)}
					open={k}
					{stage}
					toFinish={!setsLeft}
					logged={logged?.key === placeKey(it) ? logged.set : null}
					targetOf={(id) => targetAt(it, id)}
					carried={carriedTo(it)}
					onopen={(n) => (n === null && rowsAt(i).every((x) => x.done) ? sheetOf[placeKey(it)]?.close() : openRow(i, n))}
					ondone={(n, keyboard) => doneIn(i, n, keyboard)}
					onvalue={(n, id, v) => setValue(i, n, id, v)}
					onnote={c ? undefined : (n, text) => noteRow(i, n, text)}
					more={offerAt(i, k)}
					onmore={(n) => moreHere(i, n)}
					onfinish={() => (sheetOf[placeKey(it)]?.close(), goToFinish())}
					text={c ? (n) => c.rounds[n].map(stationText).filter(Boolean).join(' · ') : undefined}
					body={c ? stationsHere : undefined}
				/>
				</SheetPart>
				{#snippet stationsHere(n: number)}{@render stations(c!, n, wordsAt(i).one)}{/snippet}
			{/if}
		{/if}
	{/if}
	{#if t && single.length}<SheetPart name={isPlace(i) ? 'Once for all of them' : 'What you did'} named={isPlace(i)} blocks><div class="lg-once">{@render onceFields(it, i, single)}</div></SheetPart>{/if}
	{@render extraOf(it)}
	{#if t && !isPlace(i) && stage !== 'read' && (single.length || isYesNo(it))}
		{#if did(i) && isYesNo(it)}<button type="button" class="sheet-act" onclick={() => answerWhole(i, false)}>Take it back</button>
		{:else}<button type="button" class="sheet-act primary" onclick={() => answerWhole(i, true)}>Done</button>{/if}
	{/if}
	<WayGroups items={ways} />
{/snippet}

<!-- PageFrame's columns: on a wide screen the Tasks take the left column and the level and the log's end (the note,
     what Finish asks, Finish) stand in the side column, so the log uses the frame as Today does; one column below 64rem,
     in this order. -->
<div class="page-cols lg-cols">
{#snippet planHelp()}<p class="meta muted lg-help">Press a number to change it. A time reads 90 s, 2 min or 1:30; 0 or “no” turns a clock off.</p>{/snippet}
<!-- Only when it holds the level: empty, its 16px under the hint line's 8 would be a gap no other screen has. While the
     plan changes, the level hides in place and the plan's help stands in its stead, so the Tasks don't move. -->
{#if phone.current}{#if editing}{@render planHelp()}{/if}
{:else if data.levels && !quickMode}
	<div class="l-cluster lg-top" class:lg-editing={editing}>
		{#if editing}{@render planHelp()}{/if}
		<div class="lg-level" role="group" aria-label="Level">
			<div class="chips">
				{#each ['minimum', 'target', 'stretch'] as const as l (l)}
					<button type="button" class="toggle" aria-pressed={level === l} disabled={stage === 'read'} onclick={() => pickLevel(l)}>{levelNames[l]}</button>
				{/each}
			</div>
			{@render levelWords()}
		</div>
	</div>
{/if}

<div class="lg-main">
{#if editing}
	<EditPlaces places={editPlaces} open={items.find((it) => placeKey(it) === row?.key)?.slotId ?? null} onorder={editOrder} onname={editName} onnumber={editNumber} onrows={editRows} onremove={editRemove} onadd={() => (adding = { from: document.activeElement as HTMLElement | null })} onreplace={(p) => (picking = { it: items.find((x) => x.slotId === p.id && x.depth === 0)!, from: document.activeElement as HTMLElement | null, plan: true })} />
{:else}
{#if start}
	<button type="button" class="lg-start" class:primary={onPhone} onclick={startGuide}
		><svg width="24" height="24" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M7 4.5v15l12.5-7.5z" /></svg><span><b>{start.label}</b><span>{start.line}</span></span></button
	>
{/if}
{#if rowsHere}
{@render phonePlaces()}
{:else}
<ul class="elist lg-page lg-places" aria-label="What to log">
	{#each standing as { i, head, tied } (placeKey(items[i]))}
		{@const it = items[i]}
		{@const t = it.task}
		{@const key = placeKey(it)}
		{@const single = t ? shownMetrics(t.metrics.filter((m) => !m.repeats)) : []}
		{#if stationIn.has(i)}<!-- in its round -->{:else}
		{#if head && !quickMode}<li class="lg-heading"><h2 class="card-title">{head}</h2></li>{/if}
		{#if tied[0] === i}<li class="lg-turns-over">{@render turnsHead(tied)}</li>{/if}
		{#if t && isYesNo(it)}
			<!-- A tick is the whole log of a Yes-or-no Task or a step: a quick log keeps it too, or a checklist would save nothing. -->
			<li class="row lg-row" class:done={log[i].tick} data-place={key} style:margin-inline-start="calc({it.depth} * var(--space-indent))">
				<div class="card">
					<span class="slot"></span>
					<div class="content"><label class="lg-tick-label" for="tick-{i}">{t.name}</label>{#if insteadOf(it)}<p class="meta-line">{insteadOf(it)}</p>{/if}{@render extraOf(it)}</div>
					<div class="verb">
						<input id="tick-{i}" type="checkbox" class="tick hit" disabled={stage === 'read'} bind:checked={log[i].tick} aria-label="{t.name} done" />
						{#if menuOf(it).length && stage === 'run' && !quickMode}<MenuButton class="quiet glyph lg-more" label="More for {t.name}" items={menuOf(it)} />{/if}
					</div>
				</div>
			</li>
		{:else if !t || !quickMode || shownMetrics(t.metrics).length || it.kids > 0}
			<li class="holder lg-place" class:lg-tied={tied.length} class:lg-folded={foldedAt(i)} class:lg-folds={foldedAt(i)} class:done={isPlace(i) && rowsAt(i).length > 0 && rowsAt(i).every((x) => x.done)} data-place={key} style:margin-inline-start="calc({it.depth} * var(--space-indent))">
				{#if t && circuits.has(i)}
					{@const c = circuits.get(i)!}
					<Place
						name={t.name}
						words={wordsAt(i)}
						fields={[]}
						sets={rowsAt(i)}
						base={[]}
						previous={[]}
						head={headOf(it, i)}
						recap={stage === 'run' && !recapOf(t.id).startsWith('First') ? recapOf(t.id) : ''}
						open={row?.key === key ? row.set : null}
						folded={foldedAt(i)}
						{stage}
						toFinish={!setsLeft}
						logged={logged?.key === key ? logged.set : null}
						menu={menuOf(it)}
						targetOf={() => undefined}
						onopen={(k) => openRow(i, k)}
						onunfold={() => unfold(i)}
						ondone={(k, keyboard) => doneRow(i, k, keyboard)}
						ontick={(k, on) => tickRow(i, k, on)}
						onvalue={() => {}}
						onadd={() => {}}
						onremove={() => {}}
						onfinish={goToFinish}
						once={single.length ? onceHere : undefined}
						extra={extraHere}
						text={(k) => c.rounds[k].map(stationText).filter(Boolean).join(' · ')}
						body={stationsHere}
					/>
					{#snippet onceHere()}{@render onceFields(it, i, single)}{/snippet}
					{#snippet extraHere()}{@render extraOf(it)}{/snippet}
					{#snippet stationsHere(k: number)}{@render stations(c, k, wordsAt(i).one)}{/snippet}
				{:else if t && inRows(it) && !quickMode}
					<Place
						name={t.name}
						words={{ one: t.rowOne, many: t.rowMany }}
						fields={fieldsOf(it)}
						sets={log[i].sets}
						base={baseOf(i)?.sets ?? []}
						previous={rowsBefore(it)}
						head={headOf(it, i)}
						recap={recapOf(t.id)}
						open={row?.key === key ? row.set : null}
						folded={foldedAt(i)}
						{stage}
						toFinish={!setsLeft}
						logged={logged?.key === key ? logged.set : null}
						menu={menuOf(it)}
						targetOf={(id) => targetAt(it, id)}
						carried={carriedTo(it)}
						onopen={(k) => openRow(i, k)}
						onunfold={() => unfold(i)}
						ondone={(k, keyboard) => doneRow(i, k, keyboard)}
						ontick={(k, on) => tickRow(i, k, on)}
						onvalue={(k, id, v) => setValue(i, k, id, v)}
						onnote={(k, text) => noteRow(i, k, text)}
						moreOf={(k) => offerAt(i, k)}
						onmore={(k) => moreHere(i, k)}
						onadd={() => addSet(i)}
						onremove={() => removeSet(i)}
						onfinish={goToFinish}
						once={single.length ? onceHere : undefined}
						extra={extraHere}
					/>
					{#snippet onceHere()}{@render onceFields(it, i, single)}{/snippet}
					{#snippet extraHere()}{@render extraOf(it)}{/snippet}
				{:else}
					<div class="card lg-head">
						<span class="slot"></span>
						<div class="content">
							<h2 class="name">{t?.name ?? 'No matching Task'}</h2>
							{#if insteadOf(it)}<p class="meta-line">{insteadOf(it)}</p>{/if}
							{#if !t}<p class="meta-line">Nothing in your <a href="/library">Library</a> matches this place's rules.{#if stage === 'run' && !quickMode && menuOf(it).length} Pick a Task for {oneDay} from ⋯.{/if}</p>{:else if recapOf(t.id)}<p class="meta-line">{recapOf(t.id, true)}</p>{/if}
							{@render extraOf(it)}
						</div>
						{#if menuOf(it).length && stage === 'run' && !quickMode}<div class="verb"><MenuButton class="quiet glyph lg-more" label="More for {t?.name ?? 'this place'}" items={menuOf(it)} /></div>{/if}
					</div>
					{#if t}
						<div class="shelf lg-shelf">
							{#if quickMode && inRows(it)}
								{#each log[i].sets as x, k (k)}
									<div class="lg-once">
										<span class="label">{cap(t.rowOne)} {k + 1}</span>
										<div class="lg-fields">
											{#each repeatingOf(it) as m (m.id)}
												{#if isNumeric(m)}
													<div class="field">
														<span class="label">{m.name}{m.unit ? ` (${m.unit})` : ''}</span>
														<NumberField value={x.values[m.id] as number | null} step={stepOf(m)} unit={m.unit ?? ''} label="{m.name} for {t.name}, {t.rowOne} {k + 1}" min={m.type === 'number' ? -Infinity : 0} read={readerFor(effectiveUnit(m), units())} onchange={(v) => (x.values[m.id] = v)} />
													</div>
												{:else if m.type === 'choice'}
													<label class="field"><span class="label">{m.name}</span>
														<select value={num(x.values[m.id])} onchange={(e) => (x.values[m.id] = e.currentTarget.value)}><option value=""></option>{#each m.choices ?? [] as c (c.id)}<option value={c.id}>{c.name}</option>{/each}</select></label>
												{:else if m.type === 'checkbox'}
													<label class="check"><input type="checkbox" class="tick" checked={!!x.values[m.id]} onchange={(e) => (x.values[m.id] = e.currentTarget.checked)} /> {m.name}</label>
												{:else}
													<label class="field"><span class="label">{m.name}</span><input value={num(x.values[m.id])} oninput={(e) => (x.values[m.id] = e.currentTarget.value)} /></label>
												{/if}
											{/each}
										</div>
									</div>
								{/each}
							{/if}
							{#if single.length}<div class="lg-once">{@render onceFields(it, i, single)}</div>{/if}
						</div>
					{/if}
				{/if}
			</li>
		{/if}
		{/if}
	{/each}
</ul>
{/if}
{/if}

<Sheet title="{pairFor < 0 ? '' : nameOfAt(pairFor)}, superset with" line="One set of each, straight on. The rest comes after {pairFor >= 0 && matesAt(pairFor).length ? 'all of them' : 'both'}." bind:this={pairSheet}>
	{#if pairFor >= 0 && matesAt(pairFor).length}
		<!-- A third can join, and one that is in it leaves it by the same tap. -->
		<section class="card sheet-part"><SheetTicks label="In this superset" options={pairOthers} on={matesAt(pairFor)} onturn={(j, on) => (pairSheet?.close(), on ? pair(pairFor, [j]) : unpair(j))} /></section>
	{:else}<WayGroups items={pairOthers.map((o) => ({ label: o.label, value: o.note, onselect: () => pair(pairFor, [o.value]) }))} onpick={() => pairSheet?.close()} />{/if}
</Sheet>
{#if picking}
	{@const p = picking}
	{@const plan = p.it.own && nameOf(p.it.own)}
	{@const like = plan ? { id: p.it.own!, name: plan } : p.it.task}
	<SwapSheet
		title={p.plan ? `Replace ${plan}` : like ? `Instead of ${like.name}` : 'A Task for this Slot'}
		groups={(query) => swapGroups({ library: data.library, used: p.it.used, like, current: p.plan ? p.it.own : (p.it.task?.id ?? null), query, day: dayText, away: (id) => !p.plan && away(id) })}
		library={data.library}
		onpick={(id) => void (p.plan ? keepOrSay(p.it.slotId, id) : swapTask(p.it, id))}
		onclose={() => {
			// Before it goes: `p` is `picking`, null once that is cleared.
			p.from?.focus();
			picking = null;
		}}
	/>
{/if}

{#if adding}
	{@const a = adding}
	<SwapSheet
		title="Add a Task"
		groups={(query) => swapGroups({ library: data.library, used: [], like: null, current: null, query, day: dayText, away: () => false })}
		library={data.library}
		onpick={editAdd}
		onclose={() => {
			a.from?.focus();
			adding = null;
		}}
	/>
{/if}

</div>

{#if guiding && guidePlaces.length}
	<Guide
		name={data.habitName}
		places={guidePlaces}
		href="/log/{data.occurrence.id}"
		entry={guideEntry}
		extra={guideExtra}
		once={guideOnce}
		ways={guideWays}
		settings={guideSettings}
		onstep={guideStep}
		ondone={guideDone}
		onundo={guideUndo}
		onrownote={(s, text) => guideAt(s) >= 0 && noteRow(guideAt(s), s.row, text)}
		onmore={guideMore}
		onless={(s) => void takePart(guideAt(s), s.row)}
		onfinish={() => void guideFinish()}
		onnote={() => void guideNote()}
		onclose={() => (guiding = false)}
	/>
{/if}
{#snippet guideEntry(s: Step, uid: string)}
	{@const i = guideAt(s)}
	{#if i >= 0}
		{@const it = items[i]}
		{@const c = circuits.get(i)}
		{#if c}{@render stations(c, s.row, wordsAt(i).one, uid)}
		{:else if isPlace(i)}
			{#if log[i].sets[s.row]}
				<SetFields
					name={it.task?.name ?? ''}
					fields={fieldsOf(it)}
					sets={log[i].sets}
					base={baseOf(i)?.sets ?? []}
					words={wordsAt(i)}
					open={s.row}
					empty="–"
					targetOf={(id) => targetAt(it, id)}
					carried={carriedTo(it)}
					onvalue={(k, id, v) => setValue(i, k, id, v)}
					onenter={(e) => (e.target as HTMLElement).blur()}
				/>
			{/if}
		{:else if onceOf(it).length}<div class="lg-once">{@render onceFields(it, i, onceOf(it), uid)}</div>{/if}
	{/if}
{/snippet}
{#snippet guideOnce(s: Step, uid: string)}
	{@const i = guideAt(s)}
	{#if i >= 0}<div class="lg-once">{@render onceFields(items[i], i, onceOf(items[i]), uid)}</div>{/if}
{/snippet}
{#snippet guideExtra(s: Step)}
	{@const i = guideAt(s)}
	{#if i >= 0}
		{@render extraOf(items[i])}
	{/if}
{/snippet}
<!-- In the guide's own sheet, which is a phone's at any width, so not SheetPart's frame of a wide page. -->
{#snippet guideSettings()}<section class="card sheet-part"><h3><span class="sp-name">Rest after each set, in seconds</span></h3><p class="sp-note meta">A Task with a rest of its own keeps it.</p>{@render restChips()}</section>{/snippet}

<!-- With no level, the help ends the plan (the side column's top on a wide screen). -->
{#if editing && !phone.current && !(data.levels && !quickMode)}{@render planHelp()}{/if}

<div class="lg-end" class:lg-editing={editing}>
	{#if items.length === 0}<p class="empty-first">Nothing to log here. Add Tasks to it in <a href="/habits/{data.habitId}">the habit's editor</a>, or finish it as it is.</p>{/if}
	{#if waitingTimes.length && stage === 'run' && !quickMode}
		<div class="notice lg-before">
			<span class="notice-text">{listTimes(waitingTimes)} {waitingTimes.length === 1 ? 'is' : 'are'} still to come: the day stays open for {waitingTimes.length === 1 ? 'it' : 'them'}.</span>
			<span class="notice-acts"><button type="button" class={onPhone ? 'lg-touch' : 'quiet'} onclick={() => (allTimes = true)}>Show {waitingTimes.length === 1 ? 'it' : 'them'} here</button></span>
		</div>
	{/if}
	{#if data.orphanNames.length && !quickMode}
		<p class="notice"><span class="notice-text meta">This log also has values for {data.orphanNames.join(', ')}, which {data.orphanNames.length === 1 ? 'is' : 'are'} no longer in this habit. They are kept.</span></p>
	{/if}
	{#if quickMode}
		<p class="meta">A quick log shows the fields marked for quick logs. <a href="/log/{data.occurrence.id}">Open the full log</a> for the rest: levels, swaps and the note.</p>
	{:else}
		{#if stage === 'read'}{#if notes}<Markdown text={notes} small />{/if}
		{:else if !noteShown}<!-- Write a note, in the ⋯ -->
		{:else if data.noteBase && stage === 'run'}
			<!-- A past day not finished (skipped, missed or open): its note keeps itself, and the day stays as it is until Finish. -->
			<SavedNote
				text={data.occurrence.notes}
				bind:value={notes}
				url="/log/{data.occurrence.id}?/note"
				fields={[['occurrence', data.occurrence.id]]}
				label="Note"
				what="{data.habitName}: note"
				rows={2}
				placeholder="{ex('logNote')} Markdown works."
				onsend={noteSent}
			>
				{#snippet foot()}<span class="meta muted">Saves by itself. The day stays {keptAs} until you finish it.</span>{/snippet}
			</SavedNote>
		{:else}<NoteBox bind:value={notes} label="Note" rows={2} placeholder="{ex('logNote')} Markdown works." />{/if}
	{/if}
	{#if problem}<div class="notice" data-tone="error" role="alert"><span class="notice-text">{problem}</span></div>{/if}
	{#if form?.error}<div class="notice" data-tone="error" role="alert"><span class="notice-text">{form.error}</span></div>{/if}
{#if theirs}
	<section class="card elsewhere" role="alert">
		<p>
			This log changed on another device{changed.length ? `: ${changed.join(', ')} ${changed.length === 1 ? 'is' : 'are'} different there` : ''}. Nothing here is saved over it yet.
		</p>
		<div class="row">
			<button type="button" onclick={keepMine}>Keep mine</button>
			<button type="button" onclick={useTheirs}>Use the other one</button>
		</div>
	</section>
{/if}
	<!-- A phone's rows say it with their circles, and Finish with its count. -->
	{#if stage === 'run' && unticked && !rowsHere}
		<div class="notice lg-before" data-tone={setsDone ? 'warn' : undefined}>
			<span class="notice-text">{!setsDone ? `No ${oneWord} is ticked yet, so Finish would save none.` : unticked === 1 ? `1 planned ${oneWord} isn’t ticked, so it won’t be saved.` : `${unticked} planned ${allWords} aren’t ticked, so they won’t be saved.`}</span>
			<span class="notice-acts"><button type="button" class="quiet" onclick={tickAll}>Tick {unticked === 1 ? 'it' : `all ${unticked}`}</button></span>
		</div>
	{/if}
	{#if stage === 'run' && suggested.length && !rowsHere}
		<div class="notice lg-before" data-tone="warn">
			<span class="notice-text">{suggested.length > 4 ? `${suggested.slice(0, 4).join(', ')} and ${suggested.length - 4} more` : suggested.join(', ')} still {suggested.length === 1 ? 'shows' : 'show'} last time’s values or targets. Nothing is logged there, so it won’t be saved.</span>
			<span class="notice-acts"><button type="button" class="quiet" onclick={() => ((suggestionsConfirmed = true), retireHint('log-suggestions'))}>Keep {suggested.length === 1 ? 'it' : 'them'}</button></span>
		</div>
	{/if}
	{#if countsWhen}<p class="meta">{countsWhen}</p>{/if}
	{#if stage === 'run'}
	<form
		method="POST"
		action="?/save"
		class="lg-form"
		bind:this={finishForm}
		use:enhance={async ({ cancel, controller, formData }) => {
			problem = '';
			// A timer still running gives its time to the log it is in.
			if (stopClocks()) formData.set('payload', payload(true));
			// A box holding text that can't be read ("1o", "-3") holds no number: Finish waits until it is fixed or cleared.
			const unread = document.querySelector<HTMLInputElement>('input.num[aria-invalid="true"]');
			if (unread) {
				problem = `Fix “${unread.getAttribute('aria-label') ?? 'the number'}” or clear it: what it holds can't be read.`;
				cancel();
				sheetOf[unread.closest<HTMLElement>('[data-place]')?.dataset.place ?? '']?.show();
				unread.scrollIntoView({ block: 'center' });
				unread.focus({ preventScroll: true });
				return;
			}
			const gaps = missing();
			if (gaps.length) {
				problem = `Fill in ${gaps.join(', ')}.`;
				cancel();
				void showMissing();
				return;
			}
			if (heldEarly(() => finishForm?.requestSubmit())) return cancel();
			endRest();
			dropAutosave();
			// Offline, or behind what still waits from offline (a swap): it waits too, so it comes after.
			const fields: [string, string][] = [['payload', payload(true, true)]];
			const later = () => {
				clearDraft();
				showToast(`Logged ${data.habitName}. It will sync when you're back online.`);
				goto(data.back);
			};
			if (!reachable() || !(await sendAhead(saveUrl(), []))) {
				cancel();
				enqueue(saveUrl(), fields, data.habitName);
				return later();
			}
			const sent = trip({ url: saveUrl(), fields, label: data.habitName }, controller, later);
			return async ({ result, update }) => {
				if (!sent.answered(result)) return;
				if (result.type === 'failure' && result.data?.stale) return changedElsewhere(result.data.stale, 'finish');
				if (result.type === 'redirect' || result.type === 'success') {
					clearDraft();
					retireHint('log-suggestions');
				}
				await update({ reset: false });
			};
		}}
	>
		<input type="hidden" name="payload" value={payload(true)} />
		<button class="lg-finish" class:primary={rowsHere ? tally.done === tally.all : !setsLeft || quickMode} bind:this={finishButton} aria-keyshortcuts="Control+Enter Meta+Enter" title="Ctrl+Enter">{quickMode || waitingTimes.length ? 'Save' : rowsHere && tally.done < tally.all ? `Finish with ${tally.done} of ${tally.all}` : 'Finish'}</button>
	</form>
	{#if canRepeat && !quickMode && !onPhone}
		<button type="button" class="lg-wide" onclick={sameAsLast}>{started ? 'Fill the rest as last time and finish' : 'Same as last time'}</button>
	{/if}
	{#if asking && isOpen}{#key asking}<EarlyAsk name={data.habitName} {...asking} onno={() => ((asking = null), finishButton?.focus())} />{/key}{/if}
	{/if}
</div>
</div>

<style>
	.elsewhere {
		/* In view wherever you type, without moving what you type in. */
		position: sticky;
		bottom: var(--tabbar-clear);
		z-index: var(--z-heading);
		border-color: var(--danger);
	}
	.elsewhere p {
		margin: 0 0 var(--space-inline);
	}
	p,
	h2 {
		margin: 0;
	}
	/* Focus on this, under the log's time field: a button as wide as its words, its timer mark beside them. */
	.lg-focus {
		justify-self: start;
		align-self: flex-start;
		inline-size: auto;
		display: inline-flex;
		align-items: center;
		gap: var(--space-tight);
		margin-top: var(--space-inline);
	}
	.lg-focus > svg {
		flex: none;
	}
	/* Each part of a Choice that picks several, its minutes beside its name; Not split last, as words. */
	.lg-parts {
		display: grid;
		grid-template-columns: minmax(0, max-content) minmax(0, 1fr);
		align-items: center;
		gap: var(--space-tight) var(--space-group);
		margin-top: var(--space-inline);
	}
	.lg-part-name {
		overflow-wrap: anywhere;
	}
	.lg-part-rest {
		padding-inline: var(--space-inline);
	}
	/* At 200% text on a phone each part's box goes under its name. */
	@media (max-width: 18rem) {
		.lg-parts {
			grid-template-columns: minmax(0, 1fr);
		}
		.lg-part-rest {
			padding-inline: 0;
		}
	}
	/* One column: the blocks stack by their margins, as before PageFrame's grid. */
	.lg-cols {
		display: block;
	}
	/* Two: the Tasks span both rows of the left column; the level, then the log's end, stack at the top of the side.
	   Both columns start on one line, and the side's blocks keep a section apart. */
	@media (min-width: 64rem) {
		.lg-cols {
			display: grid;
			grid-template-rows: auto 1fr;
		}
		.lg-main {
			grid-area: 1 / 1 / span 2;
		}
		.lg-main > :global(:first-child) {
			margin-block-start: 0;
		}
		.lg-top {
			grid-area: 1 / 2;
			margin-block-end: var(--space-section);
		}
		.lg-end {
			grid-area: 2 / 2;
			margin-block-start: 0;
		}
		.lg-cols > .lg-help {
			grid-area: 1 / 2;
			margin-block: 0 var(--space-section);
		}
	}
	.lg-top {
		justify-content: space-between;
		align-items: start;
		margin-block-end: var(--space-group);
	}
	/* The help and the hidden level share one cell, so the block is as tall as the taller of them. */
	.lg-top.lg-editing {
		display: grid;
	}
	.lg-top.lg-editing > :global(*) {
		grid-area: 1 / 1;
	}
	.lg-cols > .lg-help {
		margin-block-start: var(--space-group);
	}
	.lg-end {
		display: grid;
		gap: var(--gap); /* log-screen.css: space-section */
	}
	.lg-form {
		display: grid;
	}
	/* What logs or ends the log, what it asks before Finish (Tick all, Keep them), and the level stay where they are,
	   out of reach while changing the plan. */
	.lg-editing :is(.lg-form, .lg-wide, .lg-before, .lg-level) {
		visibility: hidden;
	}
	.lg-touch {
		min-block-size: var(--target-touch);
	}
	.lg-heading {
		list-style: none;
	}
	.howto {
		flex-basis: 100%;
		margin-block-start: var(--space-inline);
	}
</style>
