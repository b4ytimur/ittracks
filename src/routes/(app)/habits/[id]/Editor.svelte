<script lang="ts" module>
	/**
	 * Habits made on this visit, with what each was made as ('group', 'routine' or ''). The page says "Made …" the first
	 * time it opens one; made anew after that (an Undo, a Save, a cancelled change) it doesn't again, and a routine just
	 * made keeps its rule showing. Written only in the browser.
	 */
	const made: Record<string, string> = {};

	/** By hand on a phone: the kinds, in the words of a line said in the box, each with what it means for a day. */
	const NEW_KINDS: { value: SaidKind; label: string; note: string }[] = [
		{ value: 'do', label: 'Something to do', note: 'Kept on the days you pick' },
		{ value: 'stop', label: 'Something to stop', note: 'Counts the days since a slip' },
		{ value: 'track', label: 'Something to keep track of', note: 'Just a log: nothing is due or missed' }
	];
	/** Every day, with no amount and no time: its page has the rest. */
	const PLAIN_START = { amount: null, unit: null, days: { kind: 'every' as const, every: 1 }, part: null, time: null };
	const NOT_STARTED = 'Not started: the app couldn’t be reached. What you wrote is still here, so press Start tracking again.';
</script>

<script lang="ts">
	import { ex, exList, exLevels, turnNow } from '#lib/turn.svelte.ts';
	import { pick as pickOne } from '#lib/examples.ts';
	import { printHref } from '#lib/print/print.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import Tour from '#lib/ui/Tour.svelte';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import { hintNow, type HintId } from '#lib/hints.ts';
	import { myCurrency } from '#lib/detail/currency.ts';
	import { page } from '$app/state';
	import { deleteHere, goneAt } from '#lib/undelete.ts';
	import { onMount, tick, untrack } from 'svelte';
	import { beforeNavigate, goto, invalidate } from '$app/navigation';
	import type { ActionData, PageData } from './$types';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import SaidSheet from '#lib/detail/SaidSheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import GoesCard from '#lib/detail/GoesCard.svelte';
	import DeviceReminders from '#lib/settings/DeviceReminders.svelte';
	import { noReminder, reminderBody, reminderWords } from '#lib/reminder.ts';
	import { customOrder, everySection, fitsIn, KINDS, LINES_FOR, movedSections, SECTIONS, type Kind, type Section } from '#lib/detail/sections.ts';
	import { saveSetting } from '#lib/settings/save.ts';
	import * as W from '#lib/detail/words.ts';
	import { listTimes, moreTimes, movedTime, offerTime, withoutTime, withTime } from '#lib/detail/times.ts';
	import { cueClock, dayOrder } from '#lib/engine/day.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import MakePasscode from '#lib/private/MakePasscode.svelte';
	import { readPrivacy } from '#lib/private/client.svelte.ts';
	import { PRIVACY } from '#lib/private/shown.ts';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import MenuButton, { type Way } from '#lib/ui/MenuButton.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import SlipForm from '#lib/slip/SlipForm.svelte';
	import { slipCounts, slipTitle, slipWay } from '#lib/slip/slip.ts';
	import { readPhone } from '#lib/wide.ts';
	import RecordTabs from '#lib/detail/RecordTabs.svelte';
	import { dismiss, postAction, runAction, showError, showToast, undoApi, undoThen, undoWith } from '#lib/toast.svelte.ts';
	import { deserialize, type SubmitFunction } from '$app/forms';
	import { enhance } from '#lib/enhance.ts';
	import type { Snippet } from 'svelte';
	import type { HabitForm, PlainScheduleForm, ScheduleForm } from '#lib/forms.ts';
	import type { LogButton } from '#lib/log/usual.ts';
	import { readerFor } from '#lib/time-text.ts';
	import { keepEnter } from '#lib/keep-enter.ts';
	import { units } from '#lib/units-here.ts';
	import { HABIT_CHILDREN, takeAddedElsewhere } from '#lib/child-sets.ts';
	import { knownAfter, ordered } from '#lib/known.ts';
	import OptionList from '#lib/OptionList.svelte';
	import { describeAsks, describeSchedule, lengthText, weekdayNames, weekdaysInARow } from '#lib/describe.ts';
	import FillRuleEditor from './FillRuleEditor.svelte';
	import NoteBox from '#lib/NoteBox.svelte';
	import { limitFrom, limitOn, nextDrop, openOn, sameLimit } from '#lib/engine/limit.ts';
	import { sameSchedule, scheduleStartBy, startMovedBack } from '#lib/engine/unlogged.ts';
	import type { Level } from '#lib/engine/streak.ts';
	import { tidyPhases, variantsIn, type Schedule } from '#lib/engine/schedule.ts';
	import { fitFollow, pairByName } from '#lib/engine/follow.ts';
	import ScheduleFields from '#lib/ui/ScheduleFields.svelte';
	import EditableList from '#lib/ui/EditableList.svelte';
	import InlineText from '#lib/ui/InlineText.svelte';
	import { addPhase, dependsOnLogs, fitVariants, isPlainKind, nextDays, nextVariantName, phaseDates, plainOfKind, removePhase, savedPlain, withTurn, type PhaseRow } from '#lib/ui/schedule.ts';
	import type { Issue } from '#lib/rules/core.ts';
	import { blocked } from '#lib/rules/core.ts';
	import { checkHabit, habitPast, habitRules } from '#lib/rules/habit.ts';
	import { lockedNow } from '#lib/rules/history.ts';
	import AreaChips from '#lib/ui/AreaChips.svelte';
	import Box from '#lib/say/Box.svelte';
	import ByHand from '#lib/detail/ByHand.svelte';
	import NewOnPhone from '#lib/detail/NewOnPhone.svelte';
	import type { Kind as SaidKind } from '#lib/say/read.ts';
	import { startedLine, startSaid, undoStart } from '#lib/say/started.ts';
	import { answerRaise, raiseSaid, type RaiseAnswer } from '#lib/log/raise.ts';
	import RaiseAsk from '#lib/log/RaiseAsk.svelte';
	import type { RaiseLine } from '#lib/engine/progression.ts';

	let {
		data,
		form,
		openLines = [],
		seed = null,
		onreset
	}: {
		data: PageData;
		form: ActionData;
		/** Lines that stand open to begin with. */
		openLines?: string[];
		/** A schedule that was being changed here before, and isn't saved. */
		seed?: ScheduleForm | null;
		/** Start over from what the server has, with these lines open, and focus on the first of `focus` there when it fell. */
		onreset: (open?: string[], seed?: ScheduleForm | null, focus?: string[]) => unknown;
	} = $props();
	/**
	 * On a phone a habit's page starts with how it goes, and all of the habit is folded under it: a part is a line, a line
	 * of it a row, and a tap on a row opens its controls in a sheet. A new habit keeps its lines open where they stand.
	 */
	const phone = readPhone();
	const folded = $derived(phone.current && !data.isNew);
	/** On a phone a new one is given its name and its kind, however it starts, and its page opens for the rest (ByHand). */
	const byHand = $derived(phone.current && data.isNew);
	/** Areas made from the Area line, until the page's data has them. */
	let madeAreas = $state<{ id: string; name: string }[]>([]);

	type Slot = HabitForm['variants'][number]['slots'][number];

	let h = $state<HabitForm>(untrack(() => structuredClone(data.habit)));
	let mode = $state(untrack(() => data.mode));
	let step = $state(0);
	let pinned = $state(untrack(() => data.pinned));
	/** What a tap on a habit to break logs in the app icon's menu. */
	let iconTap = $state(untrack(() => data.iconTap));
	let tasks = $state(untrack(() => [...data.tasks]));
	let metricsByTask = $state(untrack(() => ({ ...data.metrics })));
	/** Tasks that log something per set; a Yes or no Task has no sets to aim for. */
	let repeating = $state(untrack(() => new Set(data.repeating)));
	/** History policies (src/lib/rules/history.ts): build or break is fixed once something is logged. */
	const directionLocked = untrack(() => lockedNow(habitPast, 'direction', data.directionLocked));
	/** One raise by steps, per Slot target: "Weight +2.5 kg", in each field's own step and unit. */
	const raiseLines = $derived.by(() => {
		if (h.progression?.unit !== 'steps') return [];
		const by = h.progression.by;
		const out = new Set<string>();
		for (const v of h.variants)
			for (const s of v.slots)
				for (const m of (s.taskId && metricsByTask[s.taskId]) || [])
					if (s.targets[m.id] !== undefined) out.add(`${m.name} +${Math.round(m.step * by * 1000) / 1000}${m.unit ? ` ${m.unit}` : ''}`);
		return [...out];
	});

	// A build habit always has at least one Variant to put Slots in. A group has none: the habits inside it do.
	$effect(() => {
		if (h.direction === 'build' && h.variants.length === 0 && kind !== 'group') addVariant();
	});

	// ----- Schedule editor state, seeded from the saved Schedule -----
	const s0 = untrack(() => seed ?? data.habit.schedule);
	const savedSchedule = untrack(() => data.habit.schedule);
	const savedStart = untrack(() => data.habit.startDate);
	let kind = $state<ScheduleForm['kind']>(s0?.kind ?? 'interval');
	/** A rotation's turns of Variants the habit no longer has go as it opens, so each turn shows one it has. Its own order stays. */
	const turnsFit = (s: PlainScheduleForm): PlainScheduleForm => (s.kind === 'rotation' ? fitVariants(s, untrack(() => data.habit.variants)) : s);
	/**
	 * The schedule with days of its own (weekdays, N a week, every N days, a rotation). While
	 * phases, a group or following is picked it keeps the last one, which a first phase starts from.
	 */
	let plain = $state<PlainScheduleForm>(
		untrack(() =>
			turnsFit(
				s0 && isPlainKind(s0.kind)
					? (({ rollup: _, ...rest }) => rest)(s0 as PlainScheduleForm & { rollup?: unknown }) as PlainScheduleForm
					: s0?.kind === 'phases'
						? structuredClone(s0.phases[0].schedule)
						: { kind: 'interval', every: 1, start: savedStart, variantId: data.habit.variants[0]?.id ?? '' }
			)
		)
	);
	/** Phases: schedules one after another, from `phasesStart`. */
	let phaseKey = 0;
	let phasesStart = $state(s0?.kind === 'phases' ? s0.start : savedStart);
	let phases = $state<PhaseRow[]>(s0?.kind === 'phases' ? s0.phases.map((p) => ({ ...structuredClone(p), schedule: turnsFit(structuredClone(p.schedule)), key: `p${phaseKey++}` })) : []);
	/** Picking phases for the first time: one week of the schedule set so far, then the same from then on, to change. */
	$effect(() => {
		if (kind === 'phases' && untrack(() => phases.length === 0)) {
			const first = fitVariants($state.snapshot(plain), untrack(() => h.variants));
			phases = addPhase([{ key: `p${phaseKey++}`, length: 1, unit: 'week', schedule: first }], `p${phaseKey++}`, first);
		}
	});
	const phaseRanges = $derived(phaseDates(phasesStart, phases));
	/** A group: done when all (null) or this many habits inside are done; the Minimum, or none. */
	let groupTarget = $state<number | null>(s0?.kind === 'group' ? s0.target : s0 && 'rollup' in s0 ? (s0.rollup?.target ?? null) : null);
	let groupMinimum = $state<number | null>(s0?.kind === 'group' ? s0.minimum : s0 && 'rollup' in s0 ? (s0.rollup?.minimum ?? null) : null);
	/** Following the routine it sits in: only on these of the routine's Variants, or null for all. */
	let followOn = $state<string[] | null>(s0?.kind === 'follow' ? s0.on : null);
	/** The Variant a follower logs on any day `followMap` doesn't pair. */
	let followVariant = $state(s0?.kind === 'follow' ? s0.variantId : (untrack(() => data.habit.variants[0]?.id) ?? ''));
	/** A follower's Variant for each of the routine's Variants (routine Variant id -> this habit's). */
	let followMap = $state<Record<string, string>>(s0?.kind === 'follow' ? ({ ...(s0.map ?? {}) } as Record<string, string>) : {});
	/** Why the group choice can't be saved as it stands, from what is logged or inside. */
	const groupProblem = $derived(
		kind === 'group' && data.ownLogs
			? 'This habit has logs, and a group gets its days from the habits inside it. Make a new habit for the group instead.'
			: kind !== 'group' && s0?.kind === 'group' && data.inside.length
				? 'Move the habits inside this group out of it first.'
				: null
	);

	const firstVariant = $derived(h.variants[0]?.id ?? '');

	// ----- Routines: a habit with its own schedule and habits inside it -----
	/** The habit this one sits in, as the Inside picker lists it. */
	const parent = $derived(data.groups.find((g) => g.id === h.parentId) ?? null);
	/** This habit holds habits and has days of its own: its day is judged from theirs too. */
	const isRoutine = $derived(h.direction === 'build' && data.inside.length > 0 && kind !== 'group');
	/** A tracker keeps what you log; nothing on it is done or missed (engine/scoring.ts). */
	const tracker = $derived(h.direction === 'build' && h.scoring === 'track');
	/** A build habit whose days are judged: what only those have shows on it. */
	const scored = $derived(h.direction === 'build' && !tracker);
	/** Following needs a routine to follow. Leaving it switches to the schedule of its own it had last. */
	$effect(() => {
		if (kind === 'follow' && !parent?.routine) untrack(() => (kind = plain.kind));
	});
	/**
	 * Starting to follow a routine (not the one it already followed when the page opened): its
	 * Variants pair with this habit's of the same name, to change. Pairs already made stay.
	 */
	$effect(() => {
		if (kind !== 'follow' || !parent) return;
		const p = parent;
		untrack(() => {
			const already = s0?.kind === 'follow' && data.habit.parentId === p.id;
			if (!already && !p.variants.some((pv) => pv.id in followMap)) followMap = { ...followMap, ...pairByName(p.variants, h.variants) };
		});
	});
	/** The routine's Variants that bring this habit up, each with the Variant it logs then. */
	const followRows = $derived(
		(parent?.variants ?? [])
			.filter((pv) => !followOn || followOn.includes(pv.id))
			.map((pv) => ({ ...pv, logs: [followMap[pv.id], followVariant].find((id) => id && h.variants.some((v) => v.id === id)) ?? firstVariant }))
	);
	/** The chips narrow: none pressed is any of the routine's Variants (null), and a press picks that one (Exam alone, not Base). */
	function toggleFollowOn(id: string) {
		const all = parent?.variants.map((v) => v.id) ?? [];
		const now = followOn ?? [];
		const next = now.includes(id) ? now.filter((x) => x !== id) : [...now, id];
		followOn = next.length === 0 || next.length === all.length ? null : next;
	}
	/** Just made, and what as: kept for this visit once the page has said it, so a remount or dropping ?added keeps it. */
	const madeAs = $derived(typeof data.justAdded === 'string' ? data.justAdded : (made[data.id] ?? null));
	/**
	 * A habit with days of its own and no Tasks can hold habits: then it is a routine. One made as a routine shows its
	 * rule from the start, before anything is inside it.
	 */
	const canHold = $derived(scored && kind !== 'group' && !h.variants.some((v) => v.slots.length));
	/** Saved as a routine before anything was inside it: its schedule keeps the rule, so it still reads as one after a reload. */
	const savedRoutine = !!s0 && 'rollup' in s0 && !!s0.rollup;
	const ruleShown = $derived(isRoutine || (canHold && (data.make === 'routine' || madeAs === 'routine' || savedRoutine || groupTarget !== null || groupMinimum !== null)));
	/** A routine's rule, kept with its schedule when it isn't the default (all, no Minimum), or while nothing is inside it yet. */
	const routineRule = $derived(ruleShown && (groupTarget !== null || groupMinimum !== null || !isRoutine) ? { rollup: { target: groupTarget, minimum: groupMinimum } } : {});

	/**
	 * A new start date for the habit. The schedule's own start follows: along with it when the
	 * two were the same day and nothing is logged yet (a new plan begins on the day you give),
	 * else back far enough to cover it, by whole cycles, so planned days keep their Variant.
	 * Phases only move along with it: moving them back would move every phase.
	 */
	function setStart(v: string) {
		if (!v) return;
		const old = h.startDate;
		h.startDate = v;
		if (kind === 'phases') {
			if (phasesStart === old && !data.hasLogs) phasesStart = v;
			return;
		}
		if (plain.kind !== 'interval' && plain.kind !== 'rotation') return;
		if (plain.start === old && !data.hasLogs) plain.start = v;
		else if (v < plain.start) plain.start = (scheduleStartBy(plain as Schedule, v) as { start: string }).start;
	}

	/** The Schedule as it will be saved, with only Variants the habit has. A rotation keeps its own order of turns. */
	const schedule = $derived.by((): ScheduleForm | null => {
		if (h.direction === 'break') return null;
		const ids = new Set(h.variants.map((v) => v.id));
		switch (kind) {
			case 'phases':
				return tidyPhases({
					kind,
					start: phasesStart,
					phases: phases.map(({ key: _, ...p }) => ({ ...p, schedule: savedPlain(p.schedule, h.variants) })),
					...routineRule
				});
			case 'group':
				return { kind, target: groupTarget, minimum: groupMinimum };
			case 'follow':
				return fitFollow(
					{ kind, variantId: ids.has(followVariant) ? followVariant : firstVariant, on: followOn, map: followMap, ...routineRule },
					h.variants.map((v) => v.id),
					parent?.variants.map((v) => v.id)
				);
			default:
				return { ...savedPlain(plain, h.variants), ...routineRule };
		}
	});
	/** The routine and this habit each go through Variants on their own, so their days can drift apart. */
	const drifts = $derived(!!parent?.routine && !!parent.rotates && kind !== 'follow' && kind !== 'group' && !!schedule && variantsIn(schedule as Schedule).length > 1);
	/**
	 * A schedule edit on a habit with a past: from today on (the default), or past days too.
	 * Not asked for a habit with no past days yet, or when Started on only moved the
	 * schedule's start back with it: the server keeps no old plan for those.
	 */
	let scheduleApplies = $state<'today' | 'past'>('today');
	const scheduleEdited = $derived(
		!data.isNew && !!savedSchedule && !sameSchedule(savedSchedule, schedule) && savedStart < data.today && !startMovedBack(savedSchedule, schedule, savedStart, h.startDate)
	);

	// ----- Cue, stacking, levels, streak, identity, if-then -----
	let afterMode = $state<'none' | 'habit' | 'text'>(
		untrack(() => (h.cue.afterHabitId ? 'habit' : h.cue.afterText ? 'text' : 'none'))
	);
	const buildHabits = $derived(data.habits.filter((x) => x.direction === 'build'));
	const cue = $derived({
		time: h.cue.time || null,
		place: h.cue.place?.trim() || null,
		afterHabitId: afterMode === 'habit' ? h.cue.afterHabitId || null : null,
		afterText: afterMode === 'text' ? h.cue.afterText?.trim() || null : null,
		range: h.cue.range || null,
		askEarly: h.cue.time || h.cue.range ? h.cue.askEarly || null : null
	});
	const intention = $derived.by(() => {
		const anchor = cue.afterHabitId
			? data.habits.find((x) => x.id === cue.afterHabitId)?.name
			: cue.afterText;
		if (!anchor && !cue.time && !cue.place && !cue.range && !more.length) return '';
		// Habit names are nouns as often as verbs ("Gym", "Spanish"), so the name leads.
		const place = cue.place && (/^(in|at|on|by|near|under|inside|outside)\s/i.test(cue.place) ? cue.place : `at ${cue.place}`);
		const times = several(full);
		const when = times.length ? `at ${listTimes(times)}` : cue.time ? `at ${cue.time}` : cue.range ? `in the ${cue.range.toLowerCase()}` : null;
		const parts = [anchor ? `after ${anchor}` : null, when, place].filter(Boolean);
		return `${h.name.trim() || 'This habit'}: ${parts.join(', ')}.`;
	});

	function setRule(kind: HabitForm['streakRule']['kind']) {
		h.streakRule =
			kind === 'grace'
				? { kind, misses: 1, period: 'week' }
				: kind === 'consistency'
					? { kind, days: 30 }
					: { kind };
	}

	let identities = $state(untrack(() => [...data.identities]));
	let newIdentity = $state('');
	let identityError = $state('');
	function toggleIdentity(id: string) {
		h.identityIds = h.identityIds.includes(id)
			? h.identityIds.filter((x) => x !== id)
			: [...h.identityIds, id];
	}
	async function createIdentity() {
		identityError = '';
		const body = new FormData();
		body.set('statement', newIdentity);
		const res = await fetch('?/identity', {
			method: 'POST',
			body,
			headers: { 'x-sveltekit-action': 'true' }
		}).catch(() => null);
		if (!res) return void (identityError = 'The identity wasn’t added: the server didn’t answer. Try again.');
		const r = deserialize(await res.text());
		if (r.type === 'success' && r.data) {
			const { identityId, statement } = r.data as { identityId: string; statement: string };
			identities.push({ id: identityId, statement });
			h.identityIds = [...h.identityIds, identityId];
			newIdentity = '';
		} else identityError = (r.type === 'failure' && (r.data as { error?: string } | undefined)?.error) || 'The identity wasn’t added. Try again in a moment.';
	}

	function setTarget(map: Record<string, number>, metricId: string, value: string) {
		if (value === '') delete map[metricId];
		else map[metricId] = Number(value);
	}
	/** Time targets that couldn't be read, by box, until they are fixed. */
	let badTimes = $state<Record<string, boolean>>({});
	/** A time target as typed ("37:30", "1:02:30", "37.5"), read when the box is left; text that isn't a time changes nothing. */
	function setTime(map: Record<string, number>, metricId: string, value: string, read: (t: string) => number | null, box: string) {
		const n = value.trim() === '' ? null : read(value);
		badTimes[box] = value.trim() !== '' && (n === null || n < 0);
		if (value.trim() === '') delete map[metricId];
		else if (!badTimes[box]) map[metricId] = n!;
	}

	// Steps for the day before: each said once, in order, 20 at most.
	let prepProblem = $state('');
	function addPrep(name = '') {
		const t = name.trim().slice(0, 120);
		prepProblem = !t ? '' : h.prep.includes(t) ? `${t} is a step already.` : h.prep.length >= 20 ? 'The day before holds 20 steps at most.' : '';
		if (t && !prepProblem) h.prep = [...h.prep, t];
	}
	function renamePrep(was: string, name: string) {
		const t = name.trim().slice(0, 120);
		if (!t || t === was) return;
		if (h.prep.includes(t)) return void (prepProblem = `${t} is a step already, so ${was} keeps its words.`);
		prepProblem = '';
		h.prep = h.prep.map((x) => (x === was ? t : x));
	}
	const hasTargets = $derived(h.variants.some((v) => v.slots.some((s) => Object.keys(s.targets).length)));
	const numOrNull = (v: string) => (v === '' ? null : Number(v));

	/** "Limit today: 10. Drops to 9 on Fri 27 Nov." A changed limit applies from today, or with a week (limitFrom). */
	const limitPreview = $derived.by(() => {
		if (!h.limit) return '';
		// The account's today, which follows its day start and timezone; not this device's date.
		const today = data.today;
		const saved = data.habit.limit;
		const unchanged = saved && sameLimit(saved, h.limit);
		const from = unchanged ? saved.start : limitFrom(saved, h.limit, today);
		const l = { ...h.limit, start: from };
		const later = from > today;
		const per = later ? 'from ' : l.period === 'week' ? 'this week' : 'today';
		const next = nextDrop(l, later ? from : today);
		const when = (d: string) =>
			new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
		const first = later ? from : today;
		return `Limit ${per}${later ? when(from) : ''}: ${l.period === 'day' && !openOn(l, first) ? 'none, it isn’t one of its days' : limitOn(l, first)}.${next ? ` Drops to ${next.max} on ${when(next.date)}.` : ''}${unchanged || later ? '' : ` Changes apply from ${from < today ? 'this week' : 'today'}.`}`;
	});

	/** The Variants as they are saved: a Slot with neither a Task nor a fill rule waits here until it has one. */
	const filled = $derived(h.variants.map((v) => ({ ...v, slots: v.slots.filter((x) => x.taskId || x.fillRule) })));
	// ----- Conflict rules (src/lib/rules): what is blocked right now, and why -----
	const ruleForm = $derived({ ...h, variants: filled, schedule, cue } as HabitForm);
	const ruleCheck = $derived(checkHabit(ruleForm));
	const timeBlock = $derived(blocked(habitRules, ruleForm, 'cue.time', {}));
	const rangeBlock = $derived(blocked(habitRules, ruleForm, 'cue.range', {}));
	let deviceProblem = $state('');
	const remindBlock = $derived(blocked(habitRules, ruleForm, 'remind', {}));
	const uniq = (xs: string[]) => [...new Set(xs)];

	const payload = $derived(
		JSON.stringify({
			...h,
			variants: filled,
			schedule,
			cue,
			pinned,
			// Made as a group or routine: its page opens ready to put habits inside.
			make: data.make,
			scheduleApplies: scheduleEdited ? scheduleApplies : 'today'
		})
	);

	// ----- Schedule presets: one tap fills the schedule editor -----
	type Preset = 'daily' | 'weekdays' | 'mwf' | 'three' | 'ab';
	const PRESETS: { value: Preset; label: string }[] = [
		{ value: 'daily', label: 'Every day' },
		{ value: 'weekdays', label: 'Weekdays' },
		{ value: 'mwf', label: 'Mon, Wed, Fri' },
		{ value: 'three', label: '3 times a week' },
		{ value: 'ab', label: 'A/B with 1 rest day' }
	];
	function applyPreset(p: Preset) {
		const v = h.variants[0]?.id;
		if (!v) return;
		const days = (ds: number[]) => Object.fromEntries(ds.map((d) => [String(d), v]));
		if (p === 'daily' && presetOn === 'daily') return;
		if (p === 'daily') plain = { kind: 'weekly', days: days([0, 1, 2, 3, 4, 5, 6]) };
		else if (p === 'weekdays') plain = { kind: 'weekly', days: days([0, 1, 2, 3, 4]) };
		else if (p === 'mwf') plain = { kind: 'weekly', days: days([0, 2, 4]) };
		else if (p === 'three') plain = { kind: 'frequency', times: 3, period: 'week', variantId: v };
		else {
			if (h.variants.length < 2) {
				byDays = true;
				addVariant();
			}
			// A rotation through every Variant, 1 rest day after each, waiting when a day is missed.
			plain = plainOfKind('rotation', $state.snapshot(plain), h.variants, h.startDate);
		}
		kind = plain.kind;
	}
	const presetOn = $derived.by((): Preset | null => {
		if (kind !== plain.kind) return null;
		// A new habit starts every day, as every 1 day.
		if (plain.kind === 'interval' && plain.every === 1) return 'daily';
		if (plain.kind === 'frequency' && plain.times === 3 && plain.period === 'week') return 'three';
		if (plain.kind === 'rotation' && plain.step === 'variant' && h.variants.length === 2) return 'ab';
		if (plain.kind !== 'weekly') return null;
		const days = Object.keys(plain.days).filter((d) => plain.kind === 'weekly' && plain.days[d]).sort().join('');
		return days === '0123456' ? 'daily' : days === '01234' ? 'weekdays' : days === '024' ? 'mwf' : null;
	});

	/** The preset that says exactly what the days are, for the one picker a phone has: "1 rest day" only where it is one. */
	const presetSaid = $derived(presetOn === 'ab' && plain.kind === 'rotation' && (plain.order.length !== 2 || plain.order.some((t) => t.restDays !== 1)) ? null : presetOn);

	// Features switched off in Settings stay out of the editor unless this habit already uses them.
	const off = (f: string) => data.hidden.includes(f as never);

	// ----- New Task without leaving the editor -----
	let newTaskFor = $state<string | null>(null);
	/** On a phone: the Slot whose Task is being swapped for another, its list open. */
	let pickingFor = $state<string | null>(null);
	let newTaskName = $state('');
	let newTaskType = $state(untrack(() => data.types[0]?.key ?? 'count'));
	let newTaskError = $state('');
	async function createTask(s: Slot) {
		newTaskError = '';
		if (!newTaskName.trim()) return void (newTaskError = 'Name the Task first.');
		const made = await makeTask(newTaskName, newTaskType);
		if ('error' in made) return void (newTaskError = made.error);
		s.taskId = made.id;
		s.fillRule = null;
		newTaskFor = null;
		newTaskName = '';
		tick().then(() => document.getElementById(`slot-task-${s.id}`)?.focus());
	}
	/** A new Task in the Library, known to the editor at once. */
	async function makeTask(name: string, type: string): Promise<{ id: string } | { error: string }> {
		const body = new FormData();
		body.set('name', name);
		body.set('type', type);
		body.set('areaId', h.areaId ?? '');
		const res = await fetch('?/quickTask', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' } }).catch(() => null);
		if (!res) return { error: 'The Task wasn’t made: the server didn’t answer. Try again.' };
		const r = deserialize(await res.text());
		if (r.type === 'success' && r.data?.newTask) {
			const t = r.data.newTask as { id: string; name: string; repeats: boolean; metrics: { id: string; name: string; unit: string; step: number; less?: boolean }[] };
			tasks = [...tasks, { id: t.id, name: t.name }].sort((a, b) => a.name.localeCompare(b.name));
			metricsByTask = { ...metricsByTask, [t.id]: t.metrics };
			if (t.repeats) repeating = new Set([...repeating, t.id]);
			madeHere.add(t.id);
			return { id: t.id };
		}
		return { error: (r.type === 'failure' && (r.data as { taskError?: string } | undefined)?.taskError) || 'The Task wasn’t made. Try again in a moment.' };
	}
	/** Not making a Task after all: a Slot made only for it goes too, so no empty one is left. */
	function cancelTask(s: Slot, slots: Slot[]) {
		newTaskFor = null;
		newTaskError = '';
		if (!s.taskId && !s.fillRule) slots.splice(slots.indexOf(s), 1);
	}

	/** Every Variant's name, the archived ones too, so a new one gets one of its own. */
	const variantNames = () => [...h.variants, ...archivedVariants].map((v) => v.name);
	function duplicateVariant(vi: number) {
		const v = h.variants[vi];
		const letter = nextVariantName(variantNames());
		const id = crypto.randomUUID();
		h.variants.splice(vi + 1, 0, {
			id,
			name: `${v.name} copy`.slice(0, 120) || letter,
			slots: v.slots.map((x) => ({ ...structuredClone($state.snapshot(x)), id: crypto.randomUUID() }))
		});
		joinRotation(id);
	}
	/**
	 * A rotation has its own order of turns, apart from the Variant list. A Variant added to the habit takes a turn at
	 * the end of the habit's own rotation (a phase's rotation keeps the turns it has); one removed leaves every order.
	 */
	const joinRotation = (id: string) => untrack(() => (plain = withTurn($state.snapshot(plain), id)));
	function leaveRotations() {
		if (plain.kind === 'rotation') plain = fitVariants($state.snapshot(plain), h.variants);
		for (const p of phases) if (p.schedule.kind === 'rotation') p.schedule = fitVariants($state.snapshot(p.schedule), h.variants);
	}

	/**
	 * Save without reloading the page. A refused save (a conflict, a missing field) keeps
	 * everything typed in, new habit or not, and brings the reason into view.
	 */
	const keepOnError: SubmitFunction = () => async ({ result, update }) => {
		await update({ reset: false });
		if (result.type !== 'failure') return;
		await tick();
		document.querySelector('#habit-form .save-error')?.scrollIntoView({ block: 'center', behavior: 'smooth' });
	};

	/** Step by step: a habit to build or track is what, its days, when and where; one to break is what, instead, its limit. */
	const guidedSteps = $derived(h.direction === 'break' ? ['What', 'Instead', 'Limit and cost', 'Check'] : ['What', 'Days', 'When and where', 'Check']);
	const canNext = $derived(step === 0 ? !!h.name.trim() : true);
	let stepList = $state<HTMLElement>();
	let nameBox = $state<HTMLInputElement>();
	/** Next was pressed before the habit had a name: the step says so, and the name box takes focus. */
	let nameFirst = $state(false);
	/**
	 * Go to a step of the guided setup. Focus moves to the step's place in the list of steps (aria-current), so the
	 * change is heard and the page shows the step from its top. Ahead of a name it stays and says why.
	 */
	async function goStep(to: number) {
		if (to > step && !canNext) {
			nameFirst = true;
			nameBox?.focus();
			return;
		}
		step = to;
		await tick();
		stepList?.querySelector<HTMLElement>('[aria-current="step"]')?.focus();
	}
	const shortDate = (d: string) =>
		new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

	/** Archived Variants, with those archived on this visit. */
	let archivedVariants = $state(untrack(() => data.archivedVariants));
	const usedVariant = (id: string) => data.usedVariants.includes(id);
	function removeVariant(v: HabitForm['variants'][number]) {
		if (usedVariant(v.id)) archivedVariants.push($state.snapshot(v) as typeof v);
		h.variants = h.variants.filter((x) => x.id !== v.id);
		leaveRotations();
	}
	function bringBack(v: HabitForm['variants'][number]) {
		archivedVariants = archivedVariants.filter((x) => x.id !== v.id);
		h.variants.push($state.snapshot(v) as typeof v);
		joinRotation(v.id);
	}

	function addVariant() {
		const id = crypto.randomUUID();
		h.variants.push({ id, name: nextVariantName(variantNames()), slots: [] });
		joinRotation(id);
	}

	/** Slots whose numbers are open. One just added is. */
	let openSlots = $state<Record<string, boolean>>({});
	const slotName = (x: Slot) => (x.fillRule ? 'Auto-filled' : (tasks.find((t) => t.id === x.taskId)?.name ?? 'Pick a Task'));
	const slotWords = (x: Slot) =>
		[
			more.length ? (x.time ?? ownTime ?? 'any time') : '',
			x.sets ? `${x.sets} ${x.taskId && !repeating.has(x.taskId) ? 'rounds' : 'sets'}` : '',
			...((x.taskId && metricsByTask[x.taskId]) || []).filter((m) => x.targets[m.id] !== undefined).map((m) => `${x.targets[m.id]} ${m.unit || m.name.toLowerCase()}`),
			h.levels.enabled && x.fromLevel ? (FROM_LEVELS.find((f) => f.value === x.fromLevel)?.label ?? '') : ''
		]
			.filter(Boolean)
			.join(' · ');

	/** With Levels, a Slot's sets go in its table, a number per level: only for a Task that logs something per set. */
	/** The days a Task is part of, lowest level first (engine/levels.ts): none goes by its Minimum numbers. */
	const FROM_LEVELS: { value: Level | null; label: string; says: string }[] = [
		{ value: null, label: 'By its numbers', says: 'On a Minimum day when it has a Minimum number or sets, or when no Task has one. Always on Target and Stretch days.' },
		{ value: 'minimum', label: 'Every day', says: 'Part of the Minimum too: at its Minimum numbers, or else its Target’s.' },
		{ value: 'target', label: 'Target and Stretch', says: 'A Minimum day leaves it out.' },
		{ value: 'stretch', label: 'Stretch only', says: 'An extra: only a Stretch day has it.' }
	];
	/** A Minimum day holds it, as far as its own mark says: one marked from Target or Stretch has no Minimum numbers. */
	const onMinimumDay = (x: Slot) => x.fromLevel !== 'target' && x.fromLevel !== 'stretch';
	function fromLevel(x: Slot, v: Level | null) {
		x.fromLevel = v;
		if (!onMinimumDay(x)) (x.minTargets = {}), (x.minSets = null);
	}
	const levelSets = (x: Slot) => h.levels.enabled && scored && !x.fillRule && !!x.taskId && repeating.has(x.taskId) && !!metricsByTask[x.taskId]?.length;

	/** A Slot with a box of its own for its sets, or its rounds. */
	const asksSets = (x: Slot) => (!x.taskId || repeating.has(x.taskId) ? !levelSets(x) : data.withParts.includes(x.taskId));

	/** From this many Tasks in the Library, a Slot's picker has a box to find one by name. */
	const FIND_FROM = 12;
	/** What is typed in each Slot's find box. */
	let taskFind = $state<Record<string, string>>({});
	const found = (name: string, q: string | undefined) => !q?.trim() || name.toLowerCase().includes(q.trim().toLowerCase());
	/** Tasks this habit already uses in its other Slots: picked first again. */
	const tasksHere = (s: Slot) => {
		const ids = new Set(h.variants.flatMap((v) => v.slots.filter((x) => x !== s && x.taskId).map((x) => x.taskId!)));
		return tasks.filter((t) => ids.has(t.id));
	};
	/** The first open Slot with numbers and no target yet: the one place its hint stands. */
	const targetHintAt = $derived(h.variants.flatMap((v) => v.slots).find((x) => openSlots[x.id] && x.taskId && metricsByTask[x.taskId]?.length && !Object.keys(x.targets).length)?.id ?? null);
	/** With an empty Library, + New Task makes a Slot and asks for the Task's name at once. */
	function newTaskSlot(slots: Slot[]) {
		addSlot(slots, false);
		newTaskFor = slots.at(-1)!.id;
		newTaskName = '';
		tick().then(() => document.getElementById(`new-task-${newTaskFor}`)?.focus());
	}
	/** A new Slot starts with no Task picked, its picker in focus: none is chosen for you. */
	function addSlot(slots: Slot[], open: boolean) {
		const id = crypto.randomUUID();
		openSlots[id] = true;
		if (!open) tick().then(() => document.getElementById(`slot-task-${id}`)?.focus());
		slots.push({
			id,
			taskId: null,
			fillRule: open ? { must: {}, mustNot: {}, prefer: [] } : null,
			sets: null,
			targets: {},
			minTargets: {},
			stretchTargets: {},
			minSets: null,
			stretchSets: null,
			fromLevel: null,
			time: null
		});
	}

	// ----- Several times a day (src/lib/detail/times.ts): further times are copies of its Slots, with that time on them -----
	/** The habit's own time: its cue's, or the start of its part of the day. */
	const ownTime = $derived(cueClock(cue, data.ranges));
	const more = $derived(scored && kind !== 'group' && !isRoutine ? moreTimes(h.variants, ownTime, data.dayStart) : []);
	/** All of them, in the day's order; one for most habits. */
	const allTimes = (f: Pick<HabitForm, 'cue' | 'variants'>): string[] => {
		const own = cueClock(f.cue, data.ranges);
		const rest = moreTimes(f.variants, own, data.dayStart);
		return own && f.variants.some((v) => !v.slots.length || v.slots.some((s) => !s.time || s.time === own)) ? [own, ...rest].sort((a, b) => dayOrder(a, data.dayStart) - dayOrder(b, data.dayStart)) : rest;
	};
	/** Its Slots changed from When: one change, saved with that line. */
	let byTimes = $state(false);
	let timeProblem = $state('');
	/** A Task with nothing to fill in, named like the habit: what a habit without Tasks ticks at each time. */
	const plainTask = (name: string) => tasks.find((t) => t.name.toLowerCase() === name.trim().toLowerCase() && !metricsByTask[t.id]?.length && !repeating.has(t.id) && !data.withParts.includes(t.id));
	async function addTime() {
		timeProblem = '';
		let id: string | null = null;
		if (filled.some((v) => !v.slots.length)) {
			if (!h.name.trim()) return void (timeProblem = 'Name the habit first: each time gets a Task by its name to tick.');
			const made = plainTask(h.name) ?? (await makeTask(h.name, 'check'));
			if ('error' in made) return void (timeProblem = made.error);
			id = made.id;
		}
		byTimes = !data.isNew;
		const first = (): Slot => ({ id: crypto.randomUUID(), taskId: id, fillRule: null, sets: null, targets: {}, minTargets: {}, stretchTargets: {}, minSets: null, stretchSets: null, fromLevel: null, time: null });
		const time = offerTime([ownTime, ...more].filter((t): t is string => !!t), data.dayStart);
		h.variants = withTime($state.snapshot(filled) as HabitForm['variants'], time, ownTime, () => crypto.randomUUID(), first, data.dayStart);
		void tick().then(() => document.querySelector<HTMLElement>(`[data-time="${time}"] input`)?.focus());
	}
	/** Once the box is left: while it is typed in, every digit is a time of its own. */
	function moveTime(from: string, box: HTMLInputElement) {
		const to = box.value;
		timeProblem = to && to !== from && [ownTime, ...more].includes(to) ? `${to} is one of its times already.` : '';
		if (!to || to === from || timeProblem) return void (box.value = from);
		byTimes = !data.isNew;
		h.variants = movedTime($state.snapshot(h.variants) as HabitForm['variants'], from, to, ownTime, data.dayStart);
	}
	function dropTime(time: string) {
		timeProblem = '';
		byTimes = !data.isNew;
		h.variants = withoutTime($state.snapshot(h.variants) as HabitForm['variants'], time);
		void tick().then(() => document.querySelector<HTMLElement>('[data-add-time]')?.focus());
	}

	// ----- Lines: each saves by itself; what would rewrite past days waits for its own Save -----

	type Key = keyof HabitForm;
	interface Line {
		label: string;
		fields: Key[];
		/** It rewrites past days, so it waits. */
		held?: boolean;
		/** What saving it does to days that are past. */
		effect?: string;
	}
	const JUDGED = 'Past days are judged again by it. What you logged stays.';
	const LINES: Record<string, Line> = $derived({
		name: { label: 'Name', fields: ['name'] },
		// A tracker's days are when it asks: nothing is due or missed on them.
		days: { label: tracker ? 'Asks' : 'Days', fields: ['schedule'], held: true },
		started: { label: h.direction === 'break' ? 'Counting from' : 'Started', fields: ['startDate', 'schedule'], held: true, effect: 'Days from here on count. What you logged stays.' },
		when: { label: 'When and where', fields: byTimes ? ['cue', 'variants'] : ['cue'] },
		remind: { label: 'Reminder', fields: ['remind', 'reminder'] },
		limit: { label: 'Limit', fields: ['limit'], held: true, effect: 'It applies from today, a lower one a week from the next Monday. The days before keep the limit they had.' },
		instead: { label: 'Instead', fields: ['ifThen'] },
		what: { label: 'What you do', fields: ['variants'] },
		levels: { label: 'Levels', fields: ['levels'], held: true, effect: JUDGED },
		streak: { label: 'Streak', fields: ['streakRule', 'minimumCounts', 'unlogged'], held: true, effect: JUDGED },
		quick: { label: 'Today’s button', fields: ['logButton'] },
		raise: { label: 'Raise targets', fields: ['progression'] },
		means: { label: 'What counts as a slip', fields: ['slipMeans'] },
		feelings: { label: 'Feelings', fields: ['triggers'] },
		cost: { label: 'Cost', fields: ['cost'] },
		identity: { label: 'Identity', fields: ['identityIds'] },
		treat: { label: 'Treat', fields: ['bundle'] },
		reward: { label: 'Celebrate and jar', fields: ['reward'] },
		prep: { label: 'The day before', fields: ['prep'] },
		reframe: { label: 'Reframe', fields: ['reframe'] },
		notes: { label: 'Notes', fields: ['notes'] },
		area: { label: 'Area', fields: ['areaId'] },
		private: { label: 'Private', fields: ['private'] },
		inside: { label: 'Inside', fields: ['parentId', 'schedule'], held: true, effect: 'From today on. The days before keep where it was.' },
		kind: { label: 'Kind', fields: ['direction', 'scoring'], held: true, effect: 'What only the other kind has goes. What you logged stays.' }
	});
	const full = $derived({ ...h, variants: filled, schedule, cue } as HabitForm);
	/** The account has a passcode for private habits; one made here keeps its recovery phrase in view until the page goes. */
	const privacyOf = readPrivacy();
	const passcode = $derived(!!privacyOf?.().passcode);
	let madePasscode = $state(false);
	const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v ?? null));
	/** What the server has, as this page writes it and as the server does. */
	let base = $state.raw(untrack(() => ({ ...(copy($state.snapshot(full)) as HabitForm), ...(seed ? { schedule: copy(data.habit.schedule) } : {}) })));
	/** Put inside a group or routine, with past days: from today on (the default), or its past days too. */
	let moveApplies = $state<'today' | 'past'>('today');
	const movedIn = $derived(!data.isNew && !!h.parentId && h.parentId !== base.parentId && savedStart < data.today);
	/** What counting its past days there too comes to. */
	const movedPast = $derived(`Its days from ${shortDate(savedStart)} count in ${parent?.name}.${parent && !parent.routine && parent.startDate > savedStart ? ` ${parent.name}'s Started on moves back to ${shortDate(savedStart)}.` : ''}`);
	/** Which days a line's change is for. */
	const appliesOf = (id: string): 'today' | 'past' =>
		id === 'inside' && movedIn ? moveApplies : id === 'days' || id === 'started' || id === 'inside' ? (scheduleEdited ? scheduleApplies : 'today') : 'today';
	let onServer = $state.raw(untrack(() => copy(data.habit)));
	const changedKey = (k: Key) => ordered(full[k]) !== ordered(base[k]);
	const edited = $derived(Object.fromEntries(Object.entries(LINES).map(([id, l]) => [id, l.fields.some(changedKey)])));
	/** A preset of Days made a second Variant: the two are one change. */
	let byDays = $state(false);
	/** The fields a line saves: a schedule names Variants, so one never goes without the other it needs. */
	function keysOf(id: string): Key[] {
		const ids = (f: HabitForm) => f.variants.map((v) => v.id).join();
		const others: Key[] =
			id === 'what' && ids(full) !== ids(base) ? ['schedule'] : id === 'days' && byDays ? ['variants'] : id === 'kind' ? ['variants', 'schedule', 'limit', 'cost', 'triggers', 'parentId', 'levels', 'streakRule', 'minimumCounts', 'unlogged', 'logButton', 'progression', 'reward'] : [];
		return [...LINES[id].fields, ...others].filter(changedKey);
	}
	/** Two lines that share a field: the one that was opened for it holds it. */
	const holds = (id: string) => !data.isNew && !!LINES[id].held && edited[id] && !(id !== 'days' && LINES[id].fields.every((k) => !changedKey(k) || k === 'schedule') && edited.days);

	// A new habit opens with what it is, what kind, and its days standing open.
	// Made from a Task, What you do stands open too, with the Task in its first Slot to set a target on.
	let opened = $state<Record<string, boolean>>(untrack(() => Object.fromEntries((data.isNew ? ['name', 'kind', 'days', ...(data.fromTask ? ['what'] : []), ...openLines] : openLines).map((k) => [k, true]))));
	let added = $state<Record<string, boolean>>({});
	let problems = $state<Record<string, string>>({});
	let saving = $state<Record<string, boolean>>({});
	let elsewhere = $state<{ id: string; moved: Partial<HabitForm> } | null>(null);
	const timers = new Map<string, ReturnType<typeof setTimeout>>();
	/** One entry in the band per line and visit, with the value the visit began with. */
	const said = new Map<string, { entry: number; was: Partial<HabitForm> }>();

	/** Its own, read once: an Undo in the band is pressed on other pages too, where `data` is theirs. */
	const HABIT = untrack(() => data.id);
	async function send(id: string, body: object): Promise<{ status: number; r: { form?: HabitForm; before?: HabitForm; undo?: string; error?: string; moved?: Partial<HabitForm>; said?: string } } | null> {
		const res = await fetch(`/api/habits/${HABIT}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => null);
		if (!res) return null;
		return { status: res.status, r: await res.json().catch(() => ({})) };
	}
	const pick = (f: HabitForm, keys: Key[]) => Object.fromEntries(keys.map((k) => [k, copy(f[k])])) as Partial<HabitForm>;

	/** Each line's save under way, so a step that starts from what is saved can wait for it. */
	const underway = new Map<string, Promise<unknown>>();
	/** Save a line's change. True when the server has the line as it is here: saved now, or nothing to save. */
	async function saveLine(id: string, applies: 'today' | 'past' = 'today'): Promise<boolean> {
		const l = LINES[id];
		const keys = keysOf(id);
		clearTimeout(timers.get(id));
		timers.delete(id);
		if (!keys.length) return true;
		// One at a time per line; the one under way looks again when it is done.
		if (saving[id]) {
			if (!l.held) wait(id);
			return false;
		}
		saving[id] = true;
		const set = pick(full, keys);
		const was = pick(onServer, keys);
		const gone = keys.includes('variants') && base.variants.some((v) => !set.variants!.some((x) => x.id === v.id));
		const keep = !!l.held || gone;
		const sending = send(id, { set, was, applies, keep });
		underway.set(id, sending);
		const a = await sending;
		underway.delete(id);
		saving[id] = false;
		if (!a) {
			problems[id] = 'Not saved: the server didn’t answer. It is tried again when you change something here.';
			return false;
		}
		if (a.status === 409 && a.r.moved) {
			elsewhere = { id, moved: a.r.moved };
			return false;
		}
		if (!a.r.form || !a.r.before) {
			problems[id] = a.r.error ?? 'Not saved.';
			return false;
		}
		problems[id] = '';
		base = { ...base, ...set };
		onServer = knownAfter(onServer, set, { before: a.r.before, form: a.r.form }, HABIT_CHILDREN);
		keepTheirs(a.r.form, set);
		tell(id, keys, was, a.r.undo, a.r.said);
		if (keys.includes('private')) void invalidate(PRIVACY);
		if (l.held) {
			byDays = false;
			retireHint('habit-held');
			keepOtherHeld(id);
			flush();
			// Its Save goes with the old page: focus goes to the line it saved.
			onreset(Object.keys(opened).filter((k) => opened[k] && k !== id), null, [`#line-${id} button`, '#habit-name']);
			return true;
		}
		if (id === 'when' && !changedKey('variants')) byTimes = false;
		// Changed while it was being saved.
		if (!l.held && keys.some(changedKey)) {
			wait(id);
			return false;
		}
		return true;
	}
	/** Variants and Slots added elsewhere since this page loaded, which the server kept: shown here too, so the next change sends them on. */
	function keepTheirs(server: HabitForm, set: Partial<HabitForm>) {
		const mine = $state.snapshot(h) as HabitForm;
		const shown = takeAddedElsewhere(mine, server, [base, set], HABIT_CHILDREN);
		if (!shown) return;
		h.variants = shown.variants;
		base = takeAddedElsewhere(base, server, [mine, set], HABIT_CHILDREN) ?? base;
	}
	/** What the band says a line's save changed: "Renamed to Gym." for the name alone, else "Changed Gym: Days." */
	const changedWords = (id: string, keys: Key[], name: string) => (keys.length === 1 && keys[0] === 'name' ? `Renamed to ${name}.` : `Changed ${name}: ${LINES[id].label}.`);
	/** The band says what changed, with its way back. It works from any page. */
	function tell(id: string, keys: Key[], was: Partial<HabitForm>, undo?: string, also?: string) {
		const l = LINES[id];
		const name = full.name;
		if (undo) {
			// `also`: another habit the change moved too (a routine started where this one is).
			// After it, before the band reloads the page itself: two reloads at once would show the older one.
			showToast(`${changedWords(id, keys, name)}${also ? ` ${also}` : ''}`, undoThen(undoApi('/api/undo', { id: undo }, { says: { 409: `${name} changed again since, so it is left as it is.` } }), () => onreset()));
			return;
		}
		const first = said.get(id);
		if (first) dismiss(first.entry);
		const back = { ...was, ...(first?.was ?? {}) };
		const now = pick(onServer, Object.keys(back) as Key[]);
		// A new Area counts from today on, so Stats keep its past days where they were; asked here, past days too.
		const areaMoved = id === 'area' && savedStart < data.today && back.areaId !== undefined && back.areaId !== onServer.areaId;
		const text = `${areaMoved ? `Changed ${name}: ${l.label}, from today on.` : changedWords(id, keys, name)}${also ? ` ${also}` : ''}`;
		const revert = undoApi(`/api/habits/${HABIT}`, { set: back, was: now }, { method: 'PATCH', says: { 409: `${l.label} changed again since, so it is left as it is.` } });
		const entry = showToast(
			text,
			undoThen(revert, async () => {
				said.delete(id);
				await onreset(Object.keys(opened).filter((k) => opened[k]));
			}),
			undefined,
			areaMoved ? { label: 'Past days too', run: areaPastToo } : undefined
		);
		said.set(id, { entry, was: back });
	}
	/** The new Area counts on the habit's past days too, with an Undo back to from today on. */
	async function areaPastToo() {
		const areaId = onServer.areaId;
		const a = await send('area', { set: { areaId }, was: { areaId }, applies: 'past', keep: true });
		if (!a?.r.form) return a?.r.error ?? false;
		// Past days are in this Area now too: a next change compares with it, not with the Area before (and offers Past days too again).
		said.delete('area');
		const where = data.areas.find((x) => x.id === areaId)?.name;
		const undo = a.r.undo;
		showToast(
			`${full.name} counts ${where ? `in ${where}` : 'in no Area'} on its past days too.`,
			undo ? undoApi('/api/undo', { id: undo }) : undefined
		);
	}
	function wait(id: string) {
		clearTimeout(timers.get(id));
		timers.set(id, setTimeout(() => saveLine(id), 800));
	}
	/**
	 * Raise targets now: what is being changed in What you do and Raise targets is saved first, so the raise starts from
	 * it. A save under way is waited for. When either line isn't saved, nothing is raised, and its line stays as typed.
	 */
	let raising = $state(false);
	/** The Tasks a raise now would change, asked about while there are several. */
	let raisePick = $state<RaiseLine[] | null>(null);
	// A target or a step changed since: the list says what isn't so any more.
	$effect(() => {
		void [JSON.stringify(h.variants), JSON.stringify(h.progression)];
		untrack(() => (raisePick = null));
	});
	async function raiseNow(slots: string[] | null = null) {
		if (raising) return;
		raising = true;
		for (const id of ['what', 'raise']) {
			await underway.get(id);
			if (await saveLine(id)) continue;
			raising = false;
			if (folded) openLine(id);
			else opened[id] = true;
			const why = elsewhere?.id === id ? 'Choose which to keep in the notice.' : problems[id] ? 'Its line says why.' : 'Try again once it is saved.';
			return void showError(`Targets aren’t raised: ${LINES[id].label} isn’t saved, and the raise starts from it. ${why}`, () => void raiseNow());
		}
		const r = await runAction<{ raised?: string[]; left?: number; undo: string; pick?: RaiseLine[] }>('?/raiseNow', (slots ?? []).map((s): [string, string] => ['slot', s]));
		raising = false;
		if (!r.ok || !r.data) return void showError(r.error ?? 'Targets aren’t raised: the app can’t be reached. Try again.', () => void raiseNow(slots));
		// Several Tasks: which of them, first.
		raisePick = r.data.pick ?? null;
		if (raisePick) return;
		const { raised, left, undo } = r.data;
		const name = h.name;
		await startOver('[data-raise-now]', '#line-raise .fold');
		showToast(raiseSaid('raise', name, { lines: raised, left }), undoThen(undoApi('/api/undo', { id: undo }, { says: { 409: `${name} changed again since, so its targets are left as they are.` } }), () => onreset()));
	}
	/** Today's suggestion, answered here: Raise or Not yet, as on Today, with Undo; the page starts over from what is saved. */
	let answering = $state(false);
	async function answerHere(a: RaiseAnswer, slots: string[] | null = null) {
		if (answering) return;
		answering = true;
		await answerRaise(a, { id: data.id, name: h.name }, () => startOver('[data-raise-now]', '#line-raise .fold'), slots);
		answering = false;
	}
	/** Lines just added with a starting value nobody typed yet (+ Cost's 1): not saved until they are. */
	let untouched = $state<Record<string, boolean>>({});
	$effect(() => {
		if (data.isNew) return;
		const ids = Object.keys(LINES).filter((id) => !LINES[id].held && edited[id] && !untouched[id] && !(id === 'what' && (byDays || byTimes)));
		void ordered(ids.map((id) => pick(full, LINES[id].fields)));
		untrack(() => ids.forEach(wait));
	});
	const flush = () => [...timers.keys()].forEach((id) => void saveLine(id));
	beforeNavigate(flush);
	/**
	 * Tasks made here (+ New Task…) for a new habit: left without saving, the ones nothing uses go again (the server
	 * checks), so abandoned editors leave no "Unused" Tasks behind. A saved habit uses them, so they stay.
	 */
	const madeHere = new Set<string>();
	function dropMade() {
		if (!data.isNew || !madeHere.size) return;
		const body = new FormData();
		for (const id of madeHere) body.append('id', id);
		madeHere.clear();
		void fetch('?/dropTasks', { method: 'POST', body, headers: { 'x-sveltekit-action': 'true' }, keepalive: true }).catch(() => undefined);
	}
	beforeNavigate(dropMade);
	$effect(() => {
		addEventListener('pagehide', dropMade);
		return () => removeEventListener('pagehide', dropMade);
	});
	/**
	 * Start over from what is saved, after an action that changed more than a line (archive, a pause, a habit put
	 * inside, a raise): each line's change waiting to be saved is sent first, so the page made anew has it and no save
	 * of the old page lands after it. The control pressed goes with the old page, so focus goes to the first of `focus`.
	 */
	async function startOver(...focus: string[]) {
		for (let i = 0; i < 3 && (timers.size || underway.size); i++) {
			flush();
			await Promise.all(underway.values());
		}
		for (const t of timers.values()) clearTimeout(t);
		timers.clear();
		await onreset(Object.keys(opened).filter((k) => opened[k]), null, focus);
	}

	// A held change is kept on this device until it is saved or cancelled.
	const HELD = untrack(() => `habit-held:${data.id}`);
	const heldIds = $derived(data.isNew ? [] : Object.keys(LINES).filter((id) => holds(id)));
	let cameBack = $state('');
	let watching = false;
	/**
	 * A held line was saved and the page starts over: another line still waiting keeps what was typed in it, through the
	 * same store a reload uses. Only its fields the saved line didn't change (Save inside keeps a typed Started date).
	 */
	function keepOtherHeld(saved: string) {
		const done = new Set<string>(LINES[saved].fields);
		const ids = heldIds.filter((x) => x !== saved);
		const keys = [...new Set(ids.flatMap((x) => LINES[x].fields))].filter((k) => !done.has(k)) as Key[];
		watching = false;
		try {
			if (ids.length && keys.length) localStorage.setItem(HELD, JSON.stringify({ at: Date.now(), ids, set: pick(full, keys), was: pick(base, keys) }));
			else localStorage.removeItem(HELD);
		} catch {
			/* storage blocked */
		}
	}
	function forgetHeld() {
		watching = false;
		try {
			localStorage.removeItem(HELD);
		} catch {
			/* storage blocked */
		}
	}
	$effect(() => {
		const keys = [...new Set(heldIds.flatMap((id) => LINES[id].fields))];
		const now = JSON.stringify({ at: Date.now(), ids: heldIds, set: pick(full, keys), was: pick(base, keys) });
		if (!watching || data.isNew) return;
		try {
			if (heldIds.length) localStorage.setItem(HELD, now);
			else localStorage.removeItem(HELD);
		} catch {
			/* storage blocked */
		}
	});
	onMount(() => {
		try {
			// On a phone the part it is in opens, and its row says it isn't saved: no sheet comes up by itself.
			const back = (ids: string[]) => (folded ? [...new Set(ids.map((id) => partKey(partOf(id) ?? 'when')))] : ids);
			const d = JSON.parse(localStorage.getItem(HELD) ?? 'null') as { at: number; ids: string[]; set: Partial<HabitForm>; was: Partial<HabitForm> } | null;
			// Only over the values it was made from.
			if (d && Object.keys(d.was).every((k) => ordered(d.was[k as Key]) === ordered(base[k as Key]))) {
				// The schedule's controls are made from it, so the page starts over with it once.
				if (d.set.schedule && !seed) return void onreset(back(d.ids), d.set.schedule);
				const { schedule: _, ...rest } = d.set;
				Object.assign(h, rest);
				for (const id of back(d.ids)) opened[id] = true;
				// Kept a moment ago, as another line was saved: nothing came back from another visit.
				if (Date.now() - d.at > 60_000) cameBack = new Date(d.at).toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
			}
		} catch {
			/* storage blocked */
		}
		watching = true;
	});
	function cancelLine(id: string) {
		if (holds(id)) retireHint('habit-held');
		if (LINES[id].fields.includes('schedule')) {
			// The schedule's own controls start over with the page.
			forgetHeld();
			onreset(Object.keys(opened).filter((k) => opened[k] && !(folded && k === id)), null, folded ? [`#line-${id} button`] : []);
			return;
		}
		if (folded) opened[id] = false;
		Object.assign(h, pick(base, LINES[id].fields));
		problems[id] = '';
	}
	/** Show what the other device saved, or save this one over it. */
	function showTheirs() {
		forgetHeld();
		onreset(elsewhere ? [elsewhere.id] : []);
	}
	function keepMine() {
		if (!elsewhere) return;
		const { id, moved } = elsewhere;
		onServer = { ...onServer, ...moved };
		elsewhere = null;
		void saveLine(id, scheduleApplies);
	}

	// What each line says, now and as it was.
	const nameOf = (id: string | null) => data.habits.find((x) => x.id === id)?.name;
	/** One number to reach on every Variant (glasses of water): the usual button adds a step (amountTarget in engine/progress.ts). */
	const oneNumber = (f: HabitForm) => {
		const slotted = f.variants.filter((v) => v.slots.length);
		const amount = (x: Slot) => !!x.taskId && !repeating.has(x.taskId) && !data.withParts.includes(x.taskId) && (metricsByTask[x.taskId] ?? []).filter((m) => (x.targets[m.id] ?? 0) > 0).length === 1;
		return slotted.length > 0 && slotted.every((v) => v.slots.length === 1 && amount(v.slots[0]));
	};
	/**
	 * The buttons Today can show for it (src/lib/log/usual.ts), in its words: the usual first (Log, or a step for one number
	 * to reach, where Log is a pick of its own), Minimum only with Levels.
	 */
	const buttonWays = (f: HabitForm): { value: LogButton | null; label: string; says: string }[] => several(f).length ? [
		{ value: null, label: 'Done (the usual)', says: 'Logs the time it is now in one tap.' },
		{ value: 'log', label: 'Log', says: 'Opens the log, with all its times.' },
		...((f.levels.enabled && !off('levels')) || f.logButton === 'minimum' ? [{ value: 'minimum' as const, label: 'Minimum', says: 'Logs the Minimum’s plan for the time it is now.' }] : [])
	] : [
		oneNumber(f) ? { value: null, label: 'A step (the usual)', says: 'Adds a step toward the number.' } : { value: null, label: 'Log (the usual)', says: 'Opens the log, to fill in set by set.' },
		...(oneNumber(f) || f.logButton === 'log' ? [{ value: 'log' as const, label: 'Log', says: 'Opens the log, to fill in set by set.' }] : []),
		{ value: 'same', label: 'Same as last', says: 'Copies the last log in one tap. Log until there is one.' },
		...((f.levels.enabled && !off('levels')) || f.logButton === 'minimum' ? [{ value: 'minimum' as const, label: 'Minimum', says: 'Logs the Minimum’s plan in one tap.' }] : []),
		{ value: 'target', label: 'Done', says: f.levels.enabled ? 'Logs the Target’s plan in one tap.' : 'Logs the whole plan in one tap.' }
	];
	const buttonWords = (f: HabitForm) => {
		const w = buttonWays(f).find((x) => x.value === f.logButton) ?? buttonWays(f)[0];
		return `${w.label}: ${w.says.charAt(0).toLowerCase()}${w.says.slice(1)}`;
	};
	/** Its times when it has more than one, for its words. */
	const several = (f: HabitForm) => {
		const times = f.direction === 'build' && f.scoring !== 'track' ? allTimes(f) : [];
		return times.length > 1 ? times : [];
	};
	const say = (f: HabitForm): Record<string, string> => ({
		name: f.name,
		days: W.sentence(describeSchedule(f.schedule, parent ?? undefined, f.variants)),
		started: shortDate(f.startDate),
		when: W.cueWords(f.cue, f.cue.afterHabitId ? nameOf(f.cue.afterHabitId) : undefined, several(f)),
		limit: W.limitWords(f.limit),
		instead: W.insteadWords(f.ifThen, f.ifThen.habitId ? nameOf(f.ifThen.habitId) : undefined),
		levels: W.levelWords(f.levels),
		streak: W.streakWords(f, { group: f.schedule?.kind === 'group', build: f.direction === 'build' }),
		quick: buttonWords(f),
		raise: W.raiseWords(f.progression),
		means: f.slipMeans || 'Not said yet.',
		feelings: W.listWords(f.triggers.map((x) => x.name), 'None.'),
		cost: W.costWords(f.cost),
		identity: W.listWords(f.identityIds.map((id) => identities.find((x) => x.id === id)?.statement ?? '')),
		treat: W.treatWords(f.bundle),
		reward: [W.celebrateWords(f.reward), W.jarWords(f.reward.jar)].filter(Boolean).join(' '),
		prep: W.listWords(f.prep),
		remind: reminderWords({ ...f, times: several(f) }),
		reframe: f.reframe,
		notes: W.noteWords(f.notes),
		area: [...data.areas, ...madeAreas].find((a) => a.id === f.areaId)?.name ?? 'None.',
		inside: (f.direction === 'build' && data.groups.find((g) => g.id === f.parentId)?.name) || 'Nothing: it stands on its own.',
		private: f.private
			? passcode
				? 'Hidden on every page until your passcode is given, and kept from keys without private access.'
				: 'Kept from apps and AI assistants whose key has no private access.'
			: 'Apps and AI assistants with a key can see it.',
		kind: f.direction === 'break' ? 'Break: something to stop.' : f.scoring === 'track' ? 'Track: something to keep a log of.' : 'Build: something to do.'
	});
	const now = $derived(say(full));
	const before = $derived(say(base));

	// ----- Rule problems stand by the line they are about -----
	const LINE_OF: Record<string, string> = {
		schedule: 'days',
		startDate: 'started',
		cue: 'when',
		remind: 'remind',
		reminder: 'remind',
		limit: 'limit',
		ifThen: 'instead',
		slipMeans: 'means',
		levels: 'levels',
		streakRule: 'streak',
		minimumCounts: 'streak',
		unlogged: 'streak',
		logButton: 'quick',
		progression: 'raise',
		cost: 'cost',
		bundle: 'treat',
		reward: 'reward',
		parentId: 'inside',
		direction: 'kind',
		scoring: 'kind',
		variants: 'what'
	};
	const lineOf = (i: Issue) => LINE_OF[i.path.split('.')[0]] ?? '';
	/** A line's problems: what stops a save, then what is probably a mistake. */
	const issuesOf = (id: string) => ({
		errors: uniq(ruleCheck.errors.filter((i) => lineOf(i) === id).map((i) => i.reason)),
		warnings: uniq(ruleCheck.warnings.filter((i) => lineOf(i) === id).map((i) => i.reason))
	});
	/** Where a line's problems show: in it while it is open (What you do always), at the end otherwise. */
	const besideIt = (id: string) => (id === 'what' ? sections.includes('what') && (!folded || !!opened[partKey('what')]) : !!opened[id]);

	// ----- Hints: each stands by its thing, until that is used or Got it is pressed -----
	const numbered = $derived(h.variants.some((v) => v.slots.some((x) => x.taskId && metricsByTask[x.taskId]?.length)));
	const hasMinimums = $derived(h.variants.some((v) => v.slots.some((x) => Object.keys(x.minTargets).length || x.minSets != null)));
	// One retire at a time: the others stand only while their thing is missing, so they go without one.
	$effect(() => {
		if (hasTargets) retireHint('habit-targets');
	});
	// A line opened by hand: how lines work is known.
	const anyOpened = $derived(Object.entries(opened).some(([k, v]) => v && k !== 'name' && k !== 'days' && k !== 'kind'));
	$effect(() => {
		if (anyOpened && data.isNew) retireHint('habit-lines');
	});
	/** The days bring up only one of several Variants. */
	const variantsIdle = $derived(h.variants.length > 1 && !!schedule && kind !== 'group' && variantsIn(schedule as Schedule).length < 2);
	/** Its hint stands at the top of What you do now, so the targets' hint further down waits (one hint per section). */
	const variantsHintShows = $derived(variantsIdle && hintNow(seenHints(), ['habit-variants-days']) !== null);
	/** A hint stands in the days already (the guided step's, or a held change's), so a rotation's order waits with its own. */
	const daysHintShows = $derived(
		(mode === 'guided' && step === 1 && hintNow(seenHints(), ['habit-guided-days']) !== null) || (heldIds[0] === 'days' && hintNow(seenHints(), ['habit-held']) !== null)
	);

	// ----- The days ahead, as the schedule stands -----
	const dayWords = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { weekday: 'short', day: 'numeric', month: 'short' });
	const ahead = $derived.by(() => {
		if (!build) return null;
		const from = h.startDate > data.today ? h.startDate : data.today;
		// One that waits for a log goes on from what was done (pastDays), not from its start.
		const days = nextDays(schedule, from, 3, 62, !data.isNew && data.hasLogs && dependsOnLogs(schedule) ? data.pastDays : []);
		if (!days) return null;
		if (!days.length) return tracker ? 'It asks on no day in the next two months.' : 'Nothing comes up in the next two months.';
		const name = (id: string) => (h.variants.length > 1 ? ` (${h.variants.find((v) => v.id === id)?.name ?? ''})` : '');
		return `${tracker ? 'Asks next' : 'Next due'}: ${days.map((d) => (d.date === data.today ? 'today' : dayWords(d.date)) + name(d.variantId)).join(' · ')}.`;
	});

	const isGroupKind = $derived(kind === 'group');
	const build = $derived(h.direction === 'build');
	/** Lines that show only while they hold something, or were just added. */
	const optional: Record<string, { on: boolean; can: boolean; clear: () => void; word: string }> = $derived({
		when: { on: !!now.when, can: build, clear: () => ((h.cue = { time: null, place: null, afterHabitId: null, afterText: null, range: null, askEarly: null }), (afterMode = 'none'), h.reminder?.time || (h.remind = false)), word: 'When and where' },
		remind: { on: h.remind || base.remind, can: build && !isGroupKind, clear: () => (h.remind = false), word: 'Reminder' },
		instead: { on: !!now.instead, can: !build && !off('ifThen'), clear: () => (h.ifThen = { when: '', then: '', habitId: null }), word: 'Instead' },
		levels: { on: scored && (h.levels.enabled || base.levels.enabled), can: scored && !isGroupKind && !off('levels'), clear: () => (h.levels.enabled = false), word: 'Levels' },
		streak: { on: scored && (base.streakRule.kind !== 'neverTwice' || base.unlogged === 'ignore' || !base.minimumCounts || edited.streak), can: scored, clear: () => ((h.streakRule = { kind: 'neverTwice' }), (h.unlogged = 'missed'), (h.minimumCounts = true)), word: 'Streak and days you don’t log' },
		quick: { on: scored && (h.logButton !== null || base.logButton !== null), can: scored && !isGroupKind && h.variants.some((v) => v.slots.length), clear: () => (h.logButton = null), word: 'Today’s button' },
		raise: { on: scored && !!h.progression, can: scored && hasTargets && !off('progression'), clear: () => (h.progression = null), word: 'Raise targets' },
		cost: { on: !!h.cost, can: !build && !off('cost'), clear: () => (h.cost = null), word: 'Cost' },
		identity: { on: h.identityIds.length > 0, can: !off('identities'), clear: () => (h.identityIds = []), word: 'Identity' },
		treat: { on: !!h.bundle.reward, can: build && !off('rewards'), clear: () => (h.bundle = { reward: '', strict: false }), word: 'Treat' },
		reward: { on: h.reward.celebrate || !!h.reward.jar, can: build && !off('rewards'), clear: () => (h.reward = { celebrate: false, message: '', jar: null }), word: 'Celebrate and jar' },
		prep: { on: h.prep.length > 0, can: build && !off('prep'), clear: () => ((h.prep = []), (prepProblem = '')), word: 'The day before' },
		reframe: { on: !!h.reframe, can: !off('reframe'), clear: () => (h.reframe = ''), word: 'Reframe' },
		notes: { on: !!h.notes, can: true, clear: () => (h.notes = ''), word: 'Notes' },
		inside: { on: !!h.parentId || !!base.parentId, can: scored && data.groups.length > 0, clear: () => (h.parentId = null), word: 'Inside a group or routine' },
		private: { on: h.private || base.private, can: true, clear: () => (h.private = false), word: 'Private' }
	});
	const shows = (id: string) => optional[id].on || (added[id] && (optional[id].can || optional[id].on)) || ((data.isNew || (folded && madeAs !== null)) && !!data.newLines[pageKind]?.includes(id) && optional[id].can);
	// The sections under the first card, in the order this kind of habit has them. That order is yours, so their headings
	// carry the grip whenever more than one shows; Reset section order is in the title line's ⋯ while it isn't as it came.
	const pageKind = $derived<Kind>(!build ? 'break' : isGroupKind ? 'group' : tracker ? 'track' : 'build');
	/** The order a move just made, shown at once while it saves, so the next arrow key moves on from it; it goes back if not saved. */
	let moving = $state.raw<Section[] | null>(null);
	const order = $derived(moving ?? everySection(data.detail[pageKind]));
	const sections = $derived(
		order.filter(
			(x) =>
				({
					what: build && !isGroupKind,
					counts: build && ['levels', 'streak', 'quick', 'raise'].some(shows),
					slip: !build,
					keeps: ['identity', 'treat', 'reward', 'prep', 'reframe'].some(shows),
					about: true
				})[x]
		)
	);
	const sectionTitle = (x: Section) => (x === 'what' && h.variants.length > 1 ? 'Variants' : SECTIONS[x]);
	const everyOne = $derived(`on every ${KINDS[pageKind]}`);
	async function arrange(next: Section[] | undefined, said: string) {
		const kinds = { ...data.detail };
		if (next) kinds[pageKind] = next;
		else delete kinds[pageKind];
		const why = await saveSetting({ detail: kinds }, () => ({ detail: data.detail }), said);
		if (why) showError(why);
	}
	async function moveSection(x: Section, shown: Section[]) {
		const mine = (moving = movedSections(order, shown));
		retireHint('habit-sections');
		await arrange(mine, `Moved ${sectionTitle(x)} to ${shown.indexOf(x) + 1} of ${shown.length}, ${everyOne}.`);
		if (moving === mine) moving = null; // a later move still saving keeps its own
	}
	async function resetSections() {
		await arrange(undefined, `Reset the order of sections, ${everyOne}.`);
		// A new habit's ⋯ held only this and goes with it: the focus goes to the first section's grip (or the name when
		// one section shows and has no grip), never the page.
		if (document.activeElement === document.body) (document.querySelector<HTMLElement>('.elist.sections .handle') ?? document.getElementById('habit-name'))?.focus();
	}
	// Which lines every new one of this kind starts with.
	const FEATURE: Partial<Record<string, Parameters<typeof off>[0]>> = { levels: 'levels', raise: 'progression', cost: 'cost', identity: 'identities', treat: 'rewards', reward: 'rewards', prep: 'prep', reframe: 'reframe', instead: 'ifThen' };
	const startLines = $derived(LINES_FOR[pageKind].filter((id) => !FEATURE[id] || !off(FEATURE[id]!)));
	async function startWith(id: string) {
		const now = data.newLines[pageKind] ?? [];
		const on = !now.includes(id);
		const next = { ...data.newLines, [pageKind]: on ? [...now, id] : now.filter((x) => x !== id) };
		const why = await saveSetting({ newLines: next }, () => ({ newLines: data.newLines }), on ? `Every new ${KINDS[pageKind]} starts with ${optional[id].word}.` : `A new ${KINDS[pageKind]} no longer starts with ${optional[id].word}.`);
		if (why) showError(why);
		else retireHint('habit-start-with');
	}
	const toAdd = $derived(Object.keys(optional).filter((id) => optional[id].can && !shows(id)));
	let morePills = $state(false);
	/** What each + adds, in a line: said under the row for the one pointed at or in focus, and read with it. */
	const ADDS: Record<string, string> = {
		when: 'a time, a place, or something it comes after, so it is easier to start.',
		remind: 'a notification at its time, offering Done.',
		instead: 'what you will do instead when the urge comes.',
		levels: 'an easy Minimum, your Target and a Stretch, each said in words.',
		streak: 'how misses count, and what a day you don’t log counts as.',
		quick: 'Done on Today logs your targets in one tap.',
		raise: 'Today suggests raising your targets once you keep reaching them.',
		cost: 'what a slip costs, so Today can show what staying clear saves.',
		identity: 'who this habit makes you; the Identities page shows what stands for each.',
		treat: 'something you enjoy that goes with this habit, or comes after it.',
		reward: 'a message when it is done, and a jar that fills toward a reward.',
		prep: 'steps shown on Today the day before it is due.',
		reframe: 'a line to see on its card.',
		notes: 'your own notes, in Markdown.',
		inside: 'it counts in a group or routine too, and shows inside it on Today.',
		private: 'its name, logs and notes stay out of sight.'
	};
	const turn = untrack(turnNow);
	/** Under the + row while no + is pointed at or in focus: what the buttons do, said a different way each turn, and
	 *  true on a phone, where nothing is pointed at. */
	const ROW_SAYS = ['Each + adds a line to this habit. Add only what helps.', 'Add more to this habit: each + adds one line.', 'Add only what helps: each + adds one line to this habit.'];
	let pillAt = $state<string | null>(null);
	/** Pills used on a new habit for lines it doesn't start with: On every new habit could have them. */
	let addedHere = $state(0);
	function add(id: string) {
		if (data.isNew && !data.newLines[pageKind]?.includes(id)) addedHere++;
		pillAt = null;
		added[id] = true;
		if (folded) openLine(id);
		else opened[id] = true;
		if (id === 'levels') h.levels.enabled = true;
		if (id === 'raise') h.progression ??= { after: 6, by: 5, unit: 'percent' };
		if (id === 'cost' && !h.cost) {
			h.cost = { amount: 1, unit: myCurrency(), perDay: null };
			// Its 1 is a start, not a cost: saved once the amount is typed.
			untouched.cost = true;
		}
		if (id === 'reward' && !h.reward.celebrate && !h.reward.jar) h.reward.celebrate = true;
		tick().then(() => {
			const el = document.getElementById(`line-${id}`);
			el?.scrollIntoView({ block: 'nearest' });
			[...(el?.querySelectorAll<HTMLElement>('.su-body input, .su-body select, .su-body textarea, .su-body button') ?? [])].find((x) => !x.closest('.ob-hint'))?.focus();
		});
	}
	function remove(id: string) {
		optional[id].clear();
		if (!LINES[id].held || data.isNew) {
			added[id] = false;
			opened[id] = false;
		}
	}
	/** What the step-by-step Check says comes next, for this kind of habit. */
	const nextHint = $derived<HintId>(!build ? 'habit-next-break' : isGroupKind ? 'habit-next-group' : tracker ? 'habit-next-track' : 'habit-next-build');
	/** Under the + row: why Raise targets isn't there, or that a line can be on every new one. One at a time. */
	const addRowHints = $derived<HintId[]>([
		...(scored && !isGroupKind && numbered && !hasTargets && !off('progression') && !shows('raise') ? (['habit-raise-target'] as const) : []),
		...(data.isNew && addedHere > 0 && !Object.values(data.newLines).some((l) => l?.length) ? (['habit-start-with'] as const) : [])
	]);
	/** Just made, said once at the top of its page: the first time it opens, until Got it. */
	let addedSeen = $state(untrack(() => data.id in made));
	$effect(() => {
		const as = data.justAdded;
		if (typeof as !== 'string' || data.id in made) return;
		made[data.id] = as;
		// A reload doesn't say it again.
		const u = new URL(page.url.href);
		u.searchParams.delete('added');
		void goto(u, { shallow: true, replace: true });
	});
	/** Habits the start page can copy: inside a group or routine, only the ones that can sit in it. */
	const copyable = $derived(parent ? data.habits.filter((x) => fitsIn(x.kind, parent)) : data.habits);
	/** What the start page keeps for the way chosen: the Area, and the habit it goes inside. */
	const carried = $derived(`${data.habit.areaId ? `&area=${data.habit.areaId}` : ''}${data.habit.parentId ? `&parent=${data.habit.parentId}` : ''}${data.fromTask ? `&task=${data.fromTask.id}` : ''}`);
	/**
	 * By hand: the kinds a new one can be. A copy, a group or routine and a habit inside one have theirs already; a Task is
	 * never logged by something to stop.
	 */
	const newKinds = $derived(data.copiedFrom || data.make || parent ? [] : NEW_KINDS.filter((k) => !data.fromTask || k.value !== 'stop'));
	const newKind = $derived<SaidKind>(!build ? 'stop' : tracker ? 'track' : 'do');
	function pickKind(k: SaidKind) {
		h.direction = k === 'stop' ? 'break' : 'build';
		h.scoring = k === 'track' ? 'track' : 'habit';
	}
	/**
	 * Start it, open its page and say so in the band. With nothing but its name and kind it starts as one said in a line
	 * does, so something to keep track of has its field to log. One that holds something already is saved whole.
	 */
	async function startByHand(): Promise<string> {
		const name = h.name.trim();
		const kind = newKind;
		// Read now: once the page is its own, `data` is that one's.
		const { make } = data;
		let id: string | undefined;
		let says: string;
		let undo: Parameters<typeof undoThen>[0];
		if (newKinds.length && !data.fromTask) {
			const r = await startSaid({ name, ...PLAIN_START, stop: kind === 'stop', track: kind === 'track', areaId: h.areaId });
			if ('error' in r) return r.error || NOT_STARTED;
			id = r.habit;
			says = startedLine(r, kind);
			undo = undoStart(r);
		} else {
			const r = await postAction('?/save', { payload }).then(async (x) => deserialize(await x.text())).catch(() => null);
			if (r?.type !== 'redirect') return String((r?.type === 'failure' && (r.data as { error?: string } | undefined)?.error) || NOT_STARTED);
			id = /^\/habits\/([\w-]+)/.exec(r.location)?.[1];
			if (!id) return NOT_STARTED;
			says = `Made ${name}.`;
			undo = undoWith(`/habits/${id}?/delete`, {});
		}
		await goto(`/habits/${id}?added=${make ?? ''}`, { refreshAll: true });
		showToast(
			says,
			undoThen(undo, () => (page.url.pathname === `/habits/${id}` ? goto('/habits') : undefined)),
			undefined,
			// A group or routine is empty still: on to the first habit in it.
			make ? { label: 'New habit inside', run: () => goto(`/habits/new?parent=${id}`) } : undefined
		);
		return '';
	}
	/** The step-by-step Check: what kind of habit it is, and what it logs. */
	const checkKind = $derived(!build ? 'A habit to break' : isGroupKind ? 'A group' : tracker ? 'A tracker' : parent ? `Inside ${parent.name}` : 'A habit to build');
	const checkTasks = $derived(
		filled
			.map((v) => {
				const names = v.slots.map((x) => (x.fillRule ? 'an auto-filled Task' : (tasks.find((t) => t.id === x.taskId)?.name ?? ''))).filter(Boolean).join(', ');
				return names && filled.length > 1 ? `${v.name}: ${names}` : names;
			})
			.filter(Boolean)
			.join('; ')
	);

	/**
	 * Keep as a template, from ⋯: kept in one press as the Share page starts (no questions), said in the band with the Undo
	 * that takes it out of your templates again, and opened in the Gallery.
	 */
	const keepSubmit: SubmitFunction = () => async ({ result, update }) => {
		const name = h.name;
		if (result.type === 'failure') return void showError(`${name} isn’t kept as a template: ${String((result.data as { error?: string } | undefined)?.error ?? 'it couldn’t be made into one')}.`);
		if (result.type === 'error') return void showError(`${name} isn’t kept as a template: ittracks can’t be reached. Try again.`);
		if (result.type === 'redirect') {
			const at = result.location.split('?')[0];
			const back = `/habits/${data.id}`;
			showToast(`Kept ${name} in your templates.`, async () => {
				const r = await runAction(`${at}?/delete`, {});
				if (!r.ok) return r.error ?? false;
				if (page.url.pathname === at) await goto(back);
				return true;
			});
		}
		await update();
	};
	// Only where the sections show (the full editor): the step-by-step new habit has none to reset.
	const resetOrder = $derived<Way[]>(mode === 'full' && customOrder(data.detail[pageKind]) ? [{ label: 'Reset section order', onselect: () => void resetSections() }] : []);
	/** A pause under way or still to come, said under the title. */
	const pauseAhead = $derived(data.pauses.find((p) => p.end >= data.today));
	const pauseWords = $derived(!pauseAhead ? '' : pauseAhead.start <= data.today ? `Paused until ${shortDate(pauseAhead.end)}` : `Paused from ${shortDate(pauseAhead.start)}`);
	let pausing = $state<Sheet>();
	let linking = $state<Sheet>();
	/** A slip, logged from the ⋯: the form Today has too. */
	let slipSheet = $state<Sheet>();
	let slipOpen = $state(false);
	const menu = $derived<(Way | '-')[]>(
		data.isNew
			? resetOrder
			: [
					// On a phone what isn't one of the habit's lines has its sheet here.
					...(folded
						? [
								{ label: 'Rename', onselect: () => (opened.name = true) },
								...(build ? [{ label: pauseAhead ? 'Pauses' : 'Pause', value: pauseWords || undefined, onselect: () => pausing?.show() }] : []),
								...(!build || !isGroupKind ? [{ label: 'App icon and quick link', onselect: () => linking?.show() }] : []),
								'-' as const
							]
						: []),
					{ label: 'Duplicate', href: `/habits/new?from=${data.id}` },
					{ label: 'A page to print', value: 'What was logged, by day, for dates you choose.', href: printHref({ habits: [data.id] }) },
					...(s0?.kind !== 'group' || data.inside.some((x) => !x.archived)
						? [
								{ label: 'Share as a template', href: `/habits/${data.id}/share` },
								{ label: 'Keep as a template', value: 'In your templates, in the Gallery', action: `/habits/${data.id}/share?/keep`, fields: {}, submit: keepSubmit }
							]
						: []),
					...resetOrder,
					'-' as const,
					data.archived ? { label: 'Unarchive', onselect: () => void archive(false) } : { label: 'Archive', onselect: () => void archive(true) },
					{ label: 'Delete', onselect: () => deleteHere('habit', data.id, h.name, '/habits') }
				]
	);
	async function setPinned(v: boolean) {
		pinned = v;
		const a = await send('pinned', { set: {}, was: {}, pinned: v });
		if (!a || a.status >= 400) {
			pinned = !v;
			showError(v ? `${h.name} isn’t in the app icon’s menu: that wasn’t saved. Try again.` : `${h.name} is still in the app icon’s menu: that wasn’t saved. Try again.`);
		}
	}
	async function tapLogs(v: typeof iconTap) {
		const was = iconTap;
		iconTap = v;
		const a = await send('pinned', { set: {}, was: {}, iconTap: v });
		if (!a || a.status >= 400) {
			iconTap = was;
			showError(`A tap on ${h.name} logs what it did: that wasn’t saved. Try again.`);
		}
	}
	/** Archive or unarchive here, at once, with Undo in the band. The page stays, saying it is archived. */
	async function archive(to: boolean) {
		const r = await runAction(to ? '/habits?/archive' : '/habits?/unarchive', { id: HABIT });
		if (!r.ok) return void showError(r.error ?? `${h.name} wasn’t ${to ? 'archived' : 'unarchived'}: the server didn’t answer. Try again.`);
		showToast(to ? `Archived ${h.name}. Its logs are kept.` : `${h.name} is back on Today.`, undoWith(to ? '/habits?/unarchive' : '/habits?/archive', { id: HABIT }));
		await startOver('.titlebar [aria-haspopup]');
	}

	// ----- On a phone: the parts of the page as folded lines, each with what it comes to -----
	type Part = 'when' | Section;
	/** The lines in each part that show now, in their order. What you do has its Tasks instead. */
	const linesIn = $derived<Record<Part, string[]>>({
		when: [build ? 'days' : 'limit', ...['when', 'remind', 'instead'].filter(shows)],
		what: [],
		counts: ['levels', 'streak', 'quick', 'raise'].filter(shows),
		slip: ['means', 'feelings', ...['cost'].filter(shows)],
		keeps: ['identity', 'treat', 'reward', 'prep', 'reframe'].filter(shows),
		about: [...(shows('notes') ? ['notes'] : []), 'area', ...['private', 'inside'].filter(shows), 'started', 'kind']
	});
	const partTitle = (p: Part) => (p === 'when' ? (build ? 'When' : 'Quit or cut down') : sectionTitle(p));
	const partOf = (id: string) => (Object.keys(linesIn) as Part[]).find((p) => linesIn[p].includes(id));
	/** Open parts stand among the open lines, so they come back with them when the page starts over. */
	const partKey = (p: Part) => `part-${p}`;
	/** What a folded part comes to, in a line. A change in it that isn't saved says so first. */
	function brief(p: Part): string {
		const waits = heldIds.find((id) => linesIn[p].includes(id));
		if (waits) return `${LINES[waits].label}: not saved`;
		if (p === 'when') return whenWords;
		if (p === 'what') {
			if (isRoutine) return 'The habits inside it';
			if (h.variants.length > 1) return W.briefWords(h.variants.map((v) => v.name), { names: true });
			const slots = h.variants[0]?.slots ?? [];
			return slots.length === 1 ? [slotName(slots[0]), slotWords(slots[0])].filter(Boolean).join(' · ') : W.briefWords(uniq(slots.map(slotName)), { names: true }) || 'Nothing to fill in';
		}
		if (p === 'about') return h.areaId ? `${W.bare(now.area)} · since ${now.started}` : `Since ${now.started}`;
		return W.briefWords(linesIn[p].map((id) => LINES[id].label));
	}
	/** Open a line in its sheet, and the part it stands in under it. */
	function openLine(id: string) {
		const p = partOf(id);
		if (p) opened[partKey(p)] = true;
		opened[id] = true;
	}
	/** The parts and their Tasks can be dragged: entered from the ⋯. */
	let arranging = $state(false);
	let adding = $state<Sheet>();
	/** Its days and its time of the day, or its limit: "Monday to Saturday · 07:30". */
	const whenWords = $derived(build ? [weekdaysInARow(schedule) || W.bare(now.days), several(full).length ? listTimes(several(full)) : (cue.time ?? cue.range)].filter(Boolean).join(' · ') : W.bare(now.limit));
	/** Under the title: that, a pause, and that something waits for its Save. */
	const phoneHint = $derived([whenWords, pauseWords, heldIds.length ? 'A change isn’t saved yet' : ''].filter(Boolean).join(' · '));
	/** What Add a line offers: the lines this habit doesn't have, each with what it does. */
	const addWays = $derived<(Way | '-')[]>([
		...toAdd.map((id) => ({ label: optional[id].word, value: ADDS[id] ? ADDS[id].charAt(0).toUpperCase() + ADDS[id].slice(1) : undefined, onselect: () => add(id) })),
		...(build && !isGroupKind && !isRoutine
			? [
					...(data.tags.length ? [{ label: 'Auto-filled Task', value: 'A Slot that picks a Task by its tags each time.', onselect: () => addTaskHere(h.variants[0].slots, true) }] : []),
					{ label: 'Another Variant', value: `A version with Tasks of its own, such as ${ex('variantPair')}.`, onselect: () => (addVariant(), (opened[partKey('what')] = true)) }
				]
			: [])
	]);
	/** A Task's own row opens in a sheet, as a line does. */
	const slotKey = (x: { id: string }) => `slot-${x.id}`;
	/** Its row goes with it, so focus goes to the line of its part. */
	function dropSlot(v: HabitForm['variants'][number], s: Slot) {
		opened[slotKey(s)] = false;
		v.slots = v.slots.filter((x) => x !== s);
		void tick().then(() => document.querySelector<HTMLElement>(`section[aria-label="${partTitle('what')}"] .fold-line`)?.focus());
	}
	function addTaskHere(slots: Slot[], open: boolean) {
		opened[partKey('what')] = true;
		if (tasks.length || open) addSlot(slots, open);
		else newTaskSlot(slots);
		opened[slotKey(slots.at(-1)!)] = true;
	}

	// ----- Habits inside a group or routine, put there from its page: at once, with Undo -----
	let toPut = $state(untrack(() => data.movable?.[0]?.id ?? ''));
	/** Put habits inside was asked for on a habit that holds none yet. */
	let holding = $state(false);
	async function putInside() {
		const m = data.movable.find((x) => x.id === toPut);
		if (!m) return;
		const r = await runAction('/habits?/move', { id: m.id, parent: HABIT });
		if (!r.ok) return void showError(r.error ?? `${m.name} wasn’t moved: the server didn’t answer. Try again.`);
		retireHint('habit-holds');
		// A habit with past days: the move counts from today on, or, asked here, from its start (as the Habits page's grip).
		const past = m.startDate < data.today;
		showToast(
			`Put ${m.name} inside ${h.name}${past ? ', from today on' : ''}.`,
			undoWith('/habits?/move', { id: m.id, parent: m.parentId ?? '' }),
			undefined,
			past ? { label: 'Past days too', run: () => putPastToo(m) } : undefined
		);
		await startOver('[data-put-inside] select', '[data-put-inside] a');
	}
	/** The move counts on the habit's past days too, with an Undo back to from today on. */
	async function putPastToo(m: { id: string; name: string }) {
		const r = await runAction<{ undo: string | null; groupStart: string | null }>('/habits?/move', { id: m.id, parent: HABIT, applies: 'past' });
		if (!r.ok) return r.error ?? false;
		const undo = r.data?.undo;
		const start = r.data?.groupStart ? ` ${h.name} now starts ${shortDate(r.data.groupStart)}.` : '';
		showToast(`${m.name} counts in ${h.name} on its past days too.${start}`, undo ? undoApi('/api/undo', { id: undo }) : undefined);
	}

	// ----- Pauses: at once, with Undo -----
	const dayAfter = (d: string, n: number) => new Date(Date.parse(`${d}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
	let pauseFrom = $state(untrack(() => data.today));
	let pauseTo = $state(untrack(() => data.today));
	let pauseNote = $state('');
	let pauseProblem = $state('');
	const PAUSE_PRESETS = $derived([
		{ label: 'Today', from: data.today, to: data.today },
		{ label: 'Next 7 days', from: data.today, to: dayAfter(data.today, 6) },
		{ label: 'Last 7 days', from: dayAfter(data.today, -6), to: data.today }
	]);
	const pauseSaid = (p: { start: string; end: string; note: string | null }) => `${p.start === p.end ? shortDate(p.start) : `${shortDate(p.start)} to ${shortDate(p.end)}`}${p.note ? `, ${p.note}` : ''}`;
	async function addPause() {
		pauseProblem = !pauseFrom || !pauseTo || pauseTo < pauseFrom ? 'Pick a start and an end date, the end not before the start.' : '';
		if (pauseProblem) return;
		const p = { start: pauseFrom, end: pauseTo, note: pauseNote.trim() };
		const r = await runAction<{ paused: string }>(`/habits/${HABIT}?/pause`, p);
		if (!r.ok) return void (pauseProblem = r.error ?? 'The pause wasn’t saved: the server didn’t answer. Try again.');
		pauseNote = '';
		showToast(`Paused ${h.name}, ${pauseSaid(p)}.`, undoWith(`/habits/${HABIT}?/unpause`, { id: r.data!.paused }));
		pausing?.close();
		await startOver('#pause form button', '.titlebar [aria-haspopup]');
	}
	async function removePause(p: { id: string; start: string; end: string; note: string | null }) {
		const r = await runAction(`/habits/${HABIT}?/unpause`, { id: p.id });
		if (!r.ok) return void (pauseProblem = r.error ?? 'The pause wasn’t removed: the server didn’t answer. Try again.');
		pauseProblem = '';
		showToast(`Removed the pause, ${pauseSaid(p)}. Its days count again.`, undoWith(`/habits/${HABIT}?/pause`, { start: p.start, end: p.end, note: p.note ?? '' }));
		pausing?.close();
		await startOver('#pause [data-unpause]', '#pause form button', '.titlebar [aria-haspopup]');
	}
</script>

<svelte:head><title>{data.isNew ? 'New habit' : h.name} · ittracks</title></svelte:head>

<!-- A target's box: a time unit takes 37:30 or 1:02:30, read when the box is left; any other takes a number. -->
{#snippet targetBox(map: Record<string, number>, m: { id: string; name: string; unit: string }, word: string, slot: string)}
	{@const time = readerFor(m.unit, units())}
	{@const box = `${slot}:${word}:${m.id}`}
	{#if time}
		<input type="text" inputmode="text" autocomplete="off" value={map[m.id] ?? ''} aria-invalid={badTimes[box] ?? false}
			onchange={(e) => setTime(map, m.id, e.currentTarget.value, time, box)} aria-label="{m.name} {word}, a time such as 37:30" />
	{:else}
		<input type="number" step="any" inputmode="decimal" value={map[m.id] ?? ''} oninput={(e) => setTarget(map, m.id, e.currentTarget.value)} aria-label="{m.name} {word}" />
	{/if}
{/snippet}

<!-- A level's sets: empty asks for the Target's. -->
{#snippet setsBox(x: Slot, key: 'sets' | 'minSets' | 'stretchSets', word: string)}
	<input
		type="number"
		min={key === 'sets' ? 0 : 1}
		max="50"
		inputmode="numeric"
		value={x[key] ?? ''}
		placeholder={key === 'sets' ? '' : String(x.sets ?? '')}
		oninput={(e) => (x[key] = e.currentTarget.value ? Number(e.currentTarget.value) : null)}
		aria-label="{word} sets"
	/>
{/snippet}

<!-- One Slot, piece by piece: a new Task made for it, its sets or rounds, the levels it is part of, and its targets. -->
{#snippet slotNewTask(s: Slot, v: HabitForm['variants'][number])}
	{#snippet nameBox(word: string)}
		<label
			>{word} <input
				id="new-task-{s.id}"
				bind:value={newTaskName}
				placeholder={ex('task')}
				maxlength="120"
				onkeydown={(e) => {
					// Enter makes the Task here, never saves the whole habit; Esc lets it go.
					if (e.key === 'Enter') (e.preventDefault(), void createTask(s));
					else if (e.key === 'Escape') (e.preventDefault(), cancelTask(s, v.slots));
				}}
			/></label
		>
	{/snippet}
	{#snippet makeIt()}
		<div class="row">
			<button type="button" onclick={() => createTask(s)}>Make it and use it</button>
			<button type="button" onclick={() => cancelTask(s, v.slots)}>Cancel</button>
		</div>
		{#if newTaskError}<p class="error" role="alert">{newTaskError}</p>{/if}
	{/snippet}
	{#if newTaskFor === s.id && phone.current}
		<SheetPart name="New Task">{@render nameBox('Its name')}</SheetPart>
		<SheetPart name="What you log each time">
			<SheetPick label="What you log each time" bind:value={newTaskType} options={data.types.map((x) => ({ value: x.key, label: x.name, note: x.description }))} />
			{@render makeIt()}
		</SheetPart>
	{:else if newTaskFor === s.id}
		<div class="card stack newtask">
			{@render nameBox('New Task name')}
			<div class="chips">
				{#each data.types as type (type.key)}
					<button type="button" class="toggle" aria-pressed={newTaskType === type.key} onclick={() => (newTaskType = type.key)}>{type.name}</button>
				{/each}
			</div>
			<p class="muted meta">{data.types.find((x) => x.key === newTaskType)?.description}</p>
			{@render makeIt()}
		</div>
	{/if}
{/snippet}
{#snippet slotSets(s: Slot)}
	{#if s.taskId && !repeating.has(s.taskId) && data.withParts.includes(s.taskId)}
		<label
			>Rounds
			<input
				class="w-num"
				type="number"
				min="0"
				max="50"
				value={s.sets ?? ''}
				oninput={(e) => (s.sets = e.currentTarget.value ? Number(e.currentTarget.value) : null)}
			/>
		</label>
	{:else if (!s.taskId || repeating.has(s.taskId)) && !levelSets(s)}
		<label
			>Target sets
			<input
				class="w-num"
				type="number"
				min="0"
				max="50"
				value={s.sets ?? ''}
				oninput={(e) => (s.sets = e.currentTarget.value ? Number(e.currentTarget.value) : null)}
			/>
		</label>
	{/if}
{/snippet}
{#snippet slotTargets(s: Slot)}
	<!-- A tracker has no goal to aim for (rule T2). -->
	{#if scored && !s.fillRule && s.taskId && metricsByTask[s.taskId]?.length}
		<!-- One hint in What you do at a time: this one waits while the Variants' hint stands at its top. -->
		<Hint id="habit-targets" when={s.id === targetHintAt && !variantsHintShows} />
		<table class="targets">
			<thead>
				<tr>
					<th></th>
					{#if h.levels.enabled}<th>Minimum</th>{/if}
					<th>Target</th>
					{#if h.levels.enabled}<th>Stretch</th>{/if}
				</tr>
			</thead>
			<tbody>
				<!-- With Levels, sets are a row of the table: each level can ask for its own number of sets. -->
				{#if levelSets(s)}
					<tr>
						<td>Sets</td>
						<td>{#if onMinimumDay(s)}{@render setsBox(s, 'minSets', 'Minimum')}{:else}<span class="muted" aria-label="Not on a Minimum day">–</span>{/if}</td>
						<td>{@render setsBox(s, 'sets', 'Target')}</td>
						<td>{@render setsBox(s, 'stretchSets', 'Stretch')}</td>
					</tr>
				{/if}
				{#each metricsByTask[s.taskId] as m (m.id)}
					<tr>
						<td>{m.name}{m.unit ? ` (${m.unit})` : ''}{m.less ? ', at most' : ''}</td>
						{#if h.levels.enabled}<td>{#if onMinimumDay(s)}{@render targetBox(s.minTargets, m, 'minimum', s.id)}{:else}<span class="muted" aria-label="Not on a Minimum day">–</span>{/if}</td>{/if}
						<td>{@render targetBox(s.targets, m, 'target', s.id)}</td>
						{#if h.levels.enabled}<td>{@render targetBox(s.stretchTargets, m, 'stretch', s.id)}</td>{/if}
					</tr>
				{/each}
			</tbody>
		</table>
		{#if Object.entries(badTimes).some(([k, v]) => v && k.startsWith(`${s.id}:`))}
			<p class="error meta" role="alert">Type a time such as 37:30, 1:02:30 or 37.5. The target keeps its last time until then.</p>
		{/if}
		{#if metricsByTask[s.taskId].some((m) => m.less)}
			<p class="meta muted">Less is better for a field marked “at most”: a day at or under its target is done.{h.levels.enabled ? ' Its Minimum is the most that still counts, its Stretch the least.' : ''}</p>
		{/if}
	{/if}
{/snippet}

<!-- Which of the habit's times it is for, once there are several (engine/moments.ts). -->
{#snippet slotTime(s: Slot)}
	{#if more.length}
		{@const now = s.time === ownTime ? null : (s.time ?? null)}
		{@const times = [{ value: null, label: ownTime ?? 'Any time' }, ...more.map((t) => ({ value: t as string | null, label: t }))]}
		{#if phone.current}
			<SheetPart name="At what time"><SheetPick label="At what time" value={now} onpick={(t) => (s.time = t)} options={times} /></SheetPart>
		{:else}
			<div class="chips" role="group" aria-label="At what time">
				{#each times as t (t.value ?? '')}<button type="button" class="toggle" aria-pressed={now === t.value} onclick={() => (s.time = t.value)}>{t.label}</button>{/each}
			</div>
		{/if}
	{/if}
{/snippet}

<!-- All of it where it stands: its Task or its rule first. -->
{#snippet slotBody(s: Slot, v: HabitForm['variants'][number])}
	{#if s.fillRule}
		<FillRuleEditor bind:rule={s.fillRule} tags={data.tags} tasks={data.taskTags ?? []} />
	{:else}
		{@const mine = tasksHere(s)}
		{@const rest = tasks.filter((t) => !mine.some((m) => m.id === t.id) && (t.id === s.taskId || found(t.name, taskFind[s.id])))}
		{#if tasks.length > FIND_FROM}
			<!-- Enter here narrows the list; it never saves the whole habit. -->
			<label>Find a Task <input type="search" value={taskFind[s.id] ?? ''} oninput={(e) => (taskFind[s.id] = e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), document.getElementById(`slot-task-${s.id}`)?.focus())} placeholder={ex('taskSearch')} /></label>
		{/if}
		<label
			>Task
			<select
				id="slot-task-{s.id}"
				value={s.taskId ?? ''}
				onchange={(e) => {
					if (e.currentTarget.value === '__new') {
						newTaskFor = s.id;
						newTaskName = taskFind[s.id]?.trim() ?? '';
						e.currentTarget.value = s.taskId ?? '';
					} else s.taskId = e.currentTarget.value || null;
				}}
			>
				<option value="" disabled>Pick a Task</option>
				{#if mine.length}
					<optgroup label="In this habit">{#each mine as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</optgroup>
					{#if rest.length}<optgroup label="Library">{#each rest as t (t.id)}<option value={t.id}>{t.name}</option>{/each}</optgroup>{/if}
				{:else}
					{#each rest as t (t.id)}<option value={t.id}>{t.name}</option>{/each}
				{/if}
				<option value="__new">+ New Task…</option>
			</select>
		</label>
		{#if !s.taskId && newTaskFor !== s.id}<p class="meta muted">{taskFind[s.id]?.trim() && !rest.length ? 'No Task by that name: pick + New Task to make it. ' : ''}This Slot is kept once a Task is picked.</p>{/if}
	{/if}
	{@render slotNewTask(s, v)}
	{@render slotTime(s)}
	{@render slotSets(s)}
	<!-- With Levels, which days the Task is part of (engine/levels.ts): a short day leaves some out, a Stretch day adds extras. -->
	{#if h.levels.enabled && scored}
		<div class="chips" role="group" aria-label="Days it is part of" aria-describedby="from-{s.id}">
			{#each FROM_LEVELS as w (w.value ?? 'auto')}
				<button type="button" class="toggle" aria-pressed={(s.fromLevel ?? null) === w.value} onclick={() => fromLevel(s, w.value)}>{w.label}</button>
			{/each}
		</div>
		<p class="field-hint meta" id="from-{s.id}">{FROM_LEVELS.find((w) => w.value === (s.fromLevel ?? null))?.says}</p>
	{/if}
	{@render slotTargets(s)}
{/snippet}

<!-- In a phone's sheet: what is changed most first, and what the Slot holds last, with the way to take it out. -->
{#snippet slotSheet(s: Slot, v: HabitForm['variants'][number])}
	{@const where = h.variants.length > 1 ? v.name : 'this habit'}
	{#if s.fillRule}
		<FillRuleEditor bind:rule={s.fillRule} tags={data.tags} tasks={data.taskTags ?? []} />
	{:else if !s.taskId || pickingFor === s.id}
		{@const mine = tasksHere(s)}
		{@const all = [...mine, ...tasks.filter((t) => !mine.some((m) => m.id === t.id))]}
		{@const hits = all.filter((t) => found(t.name, taskFind[s.id]))}
		{#if newTaskFor === s.id}{@render slotNewTask(s, v)}
		{:else}
			<SheetPart name="Which Task" note={s.taskId ? '' : 'It is kept once a Task is picked.'}>
				{#if tasks.length > FIND_FROM}<input type="search" aria-label="Find a Task" placeholder="Find a Task, such as {ex('taskSearch')}" value={taskFind[s.id] ?? ''} oninput={(e) => (taskFind[s.id] = e.currentTarget.value)} onkeydown={(e) => e.key === 'Enter' && e.preventDefault()} />{/if}
				<SheetPick label="Task" value={s.taskId} onpick={(id) => ((s.taskId = id), (pickingFor = null), (taskFind[s.id] = ''))} options={hits.slice(0, FIND_FROM).map((t) => ({ value: t.id, label: t.name, note: mine.some((m) => m.id === t.id) ? 'in this habit' : undefined }))} />
				{#if hits.length > FIND_FROM}<p class="meta">{hits.length - FIND_FROM} more: type a part of the name to find them.</p>
				{:else if !hits.length}<p class="meta">No Task by that name yet.</p>{/if}
				<button type="button" onclick={() => ((newTaskFor = s.id), (newTaskName = taskFind[s.id]?.trim() ?? ''))}>+ New Task</button>
			</SheetPart>
		{/if}
	{/if}
	{#if s.fillRule || s.taskId}
		{#if s.fillRule || asksSets(s) || (scored && metricsByTask[s.taskId ?? '']?.length)}
			<SheetPart name="How much" note={scored && !s.fillRule && metricsByTask[s.taskId ?? '']?.length ? 'An empty box sets no target.' : ''}>
				{@render slotSets(s)}
				{@render slotTargets(s)}
			</SheetPart>
		{/if}
		{@render slotTime(s)}
		{#if h.levels.enabled && scored}
			<SheetPart name="On which days"><SheetPick label="On which days" value={s.fromLevel ?? null} onpick={(w) => fromLevel(s, w)} options={FROM_LEVELS.map((w) => ({ value: w.value, label: w.label, note: w.says }))} /></SheetPart>
		{/if}
	{/if}
	<SheetPart name={s.fillRule ? 'This Slot' : 'This Task'}>
		<div class="ways">
			{#if s.taskId && pickingFor !== s.id}<button type="button" onclick={() => (pickingFor = s.id)}>Use another Task</button>{/if}
			<button type="button" onclick={() => dropSlot(v, s)}>Take it out of {where}</button>
		</div>
	</SheetPart>
{/snippet}

{#snippet whatYouDo()}
	{#if h.variants.length > 1}<p class="meta lead">Each Variant is a version of this habit, such as {ex('variantPair')}. Its Tasks and targets are its own.</p>{/if}
	<Hint id="habit-variants-days" when={variantsIdle} />
	<EditableList
		items={h.variants}
		key={(v) => v.id}
		label={(v) => v.name || 'Variant'}
		layout="bare"
		ariaLabel="Variants"
		onmove={h.variants.length > 1 ? (_, order) => (h.variants = order.map((k) => h.variants.find((v) => v.id === k)!)) : undefined}
	>
		{#snippet row(v, ctx)}
			<!-- With a head card it is a holder, and floats as one unit; one Variant has no card, only its name line, and stays flat. -->
			<div class="holder variant">
				{#if h.variants.length > 1}
					<div class="card">
						<div class="slot">{#if ctx.grip}{@render ctx.grip()}{/if}</div>
						<div class="content"><input class="grow" aria-label="Name of the Variant" bind:value={v.name} required maxlength="120" /></div>
						<div class="verb">
							<MenuButton class="quiet glyph" label="More for {v.name}" items={[{ label: 'Duplicate', onselect: () => duplicateVariant(h.variants.indexOf(v)) }, { label: usedVariant(v.id) ? 'Archive' : 'Remove', value: usedVariant(v.id) ? 'Past days keep it.' : undefined, onselect: () => removeVariant(v) }]} />
						</div>
					</div>
				{/if}
				<div class="shelf">
					<EditableList
						items={v.slots}
						key={(x) => x.id}
						label={(x) => slotName(x)}
						layout="bare"
						ariaLabel="Tasks{h.variants.length > 1 ? ` of ${v.name}` : ''}"
						onmove={v.slots.length ? (_, order) => (v.slots = order.map((k) => v.slots.find((x) => x.id === k)!)) : undefined}
					>
						{#snippet row(s, sctx)}
							<div class="su-slot">
								<div class="su-slot-head">
									<span class="slot">{#if sctx.grip}{@render sctx.grip()}{/if}</span>
									<strong class="grow">{slotName(s)}</strong>
									<button type="button" class="quiet" aria-expanded={!!openSlots[s.id]} aria-label="{openSlots[s.id] ? 'Close' : 'Change'} {slotName(s)}" onclick={() => (openSlots[s.id] = !openSlots[s.id])}>{openSlots[s.id] ? 'Close' : 'Change'}</button>
									<button type="button" class="quiet" aria-label="Remove {slotName(s)}" onclick={() => (v.slots = v.slots.filter((x) => x !== s))}>Remove</button>
								</div>
								{#if !openSlots[s.id]}
									{#if slotWords(s)}<p class="meta su-slot-words">{slotWords(s)}</p>{/if}
								{:else}
									<div class="stack su-slot-body">{@render slotBody(s, v)}</div>
								{/if}
							</div>
						{/snippet}
					</EditableList>
					<div class="su-slot-add">
			{#if isRoutine}
				<p class="muted meta">Its Tasks are the habits inside it, so it has none of its own for now.</p>
			{:else}
			<div class="row">
				{#if tasks.length}
					<button type="button" onclick={() => addSlot(v.slots, false)}>+ Task</button>
				{:else}
					<button type="button" onclick={() => newTaskSlot(v.slots)}>+ New Task</button>
				{/if}
				<!-- An auto-filled Slot picks by tags, so it waits for tags in the Library. -->
				{#if data.tags.length}<button type="button" onclick={() => addSlot(v.slots, true)}>+ Auto-filled</button>{/if}
			</div>
			{#if !data.tags.length && v === h.variants[0]}
				<p class="muted meta">Auto-filled Slots pick a Task by its tags each time: add tags to Tasks in the <a href="/library">Library</a> to use them.</p>
			{/if}
			{/if}
			{#if !v.slots.length && !isRoutine}
				<p class="muted meta">No Tasks means there's nothing to fill in: you just tick it off.</p>
			{/if}
					</div>
				</div>
			</div>
		{/snippet}
	</EditableList>
	<button type="button" class:after-floats={h.variants.length > 1} onclick={addVariant}>{h.variants.length > 1 ? '+ Variant' : '+ Another Variant (for A/B plans)'}</button>
	{#each archivedVariants as v (v.id)}
		<p class="meta muted archived">{v.name} is archived. <button type="button" class="quiet" aria-label="Bring back {v.name}" onclick={() => bringBack(v)}>Bring back</button></p>
	{/each}
{/snippet}

<!-- When a day of a group or a routine is done: how many of the habits inside, and what still counts at the Minimum. -->
{#snippet doneWhen()}
	<SheetPart name="Done when" control wide="label">
		<select
			value={groupTarget === null ? 'all' : 'some'}
			onchange={(e) => (groupTarget = e.currentTarget.value === 'all' ? null : Math.max(1, Math.min(groupMinimum !== null ? groupMinimum + 1 : 2, 100)))}
		>
			<option value="all">Every habit inside that is due is done</option>
			<option value="some">A number of them are done</option>
		</select>
		{#snippet after()}
			{#if groupTarget !== null}
				<label>How many <input class="w-num" type="number" min="1" max="100" bind:value={groupTarget} /></label>
			{/if}
			<label style="color: var(--ink)"
				><input type="checkbox" checked={groupMinimum !== null} onchange={(e) => (groupMinimum = e.currentTarget.checked ? 1 : null)} /> A day with fewer done still counts at the Minimum</label
			>
			{#if groupMinimum !== null}
				<label>Habits for the Minimum <input class="w-num" type="number" min="1" max="100" bind:value={groupMinimum} /></label>
			{/if}
		{/snippet}
	</SheetPart>
{/snippet}

{#snippet schedulePart()}
	{#if kind !== 'group' && !phone.current}
	<div class="chips" role="group" aria-label="Quick schedules">
		{#each PRESETS as q (q.value)}<button type="button" class="toggle" aria-pressed={presetOn === q.value} onclick={() => applyPreset(q.value)}>{q.label}</button>{/each}
	</div>
	{/if}
	<ScheduleFields
		bind:value={plain}
		bind:kind
		variants={h.variants}
		start={h.startDate}
		hint={!daysHintShows}
		quick={kind === 'group' ? [] : PRESETS}
		quickOn={presetSaid}
		onquick={(q) => applyPreset(q as Preset)}
		more={[
			{ value: 'phases', label: 'In phases: one schedule after another' },
			{ value: 'group', label: 'From the habits inside it (a group)' },
			...(parent?.routine ? [{ value: 'follow', label: `Whenever ${parent.name} is due` }] : [])
		]}
	/>
	{#if groupProblem}<p class="error meta">{groupProblem}</p>{/if}
	{#if drifts && parent}
		<p class="muted meta">
			{parent.name} goes through its own Variants too, so the two can drift apart. To keep them in step, pick "Whenever {parent.name} is due" and choose
			this habit's Variant for each of {parent.name}'s.
		</p>
	{/if}

	{#if ahead && !folded}<p class="meta">{ahead}</p>{/if}

	{#if kind === 'phases'}
		<SheetPart name="Phases">
		<p class="muted meta">
			Each phase runs its own schedule from its first day, then the next one takes over. Use a Variant per phase to change the targets, such as
			{ex('phasePlan')}.
		</p>
		<label>Phases start on <input class="w-text" type="date" bind:value={phasesStart} /></label>
		<EditableList
			items={phases}
			key={(p) => p.key}
			label={(p) => `Phase ${phases.indexOf(p) + 1}`}
			layout="block"
			ariaLabel="Phases"
			onmove={(_, order) => (phases = order.map((k) => phases.find((p) => p.key === k)!))}
			onremove={(p) => (phases = removePhase(phases, p.key))}
			onadd={() => (phases = addPhase($state.snapshot(phases), `p${phaseKey++}`, $state.snapshot(plain)))}
			addLabel="phase"
		>
			{#snippet title(p)}
				{@const i = phases.indexOf(p)}
				{@const r = phaseRanges[i]}
				<strong>Phase {i + 1}</strong>
				<span class="muted meta"
					>{r?.from ? (r.to ? `${shortDate(r.from)} to ${shortDate(r.to)}` : `from ${shortDate(r.from)} on`) : 'never comes: a phase before it has no end'}</span
				>
			{/snippet}
			{#snippet row(p)}
				<div class="stack">
					<div class="row">
						{#if p.length !== null}
							<label>For <input class="w-num" type="number" min="1" max="520" bind:value={p.length} aria-label="Phase length" /></label>
						{/if}
						<label class="grow"
							>{p.length === null ? 'Runs' : 'Unit'}
							<select
								value={p.length === null ? 'end' : p.unit}
								onchange={(e) => {
									const v = e.currentTarget.value;
									if (v === 'end') p.length = null;
									else {
										p.unit = v as 'day' | 'week';
										p.length ??= 1;
									}
								}}
							>
								<option value="day">days</option>
								<option value="week">weeks</option>
								<option value="end">from then on, with no end</option>
							</select>
						</label>
					</div>
					<ScheduleFields bind:value={p.schedule} variants={h.variants} start={phasesStart} inPhase showStart={false} label="Schedule in this phase" />
				</div>
			{/snippet}
		</EditableList>
		{#if phases.length && phases.at(-1)?.length !== null}
			{@const last = phases.at(-1)!}
			<p class="muted meta">
				After the last phase ({lengthText(last.length!, last.unit)}) nothing is due. Pick "from then on" on it to keep going.
			</p>
		{/if}
		</SheetPart>
	{:else if kind === 'group'}
		<p class="muted meta">
			A group has no Tasks of its own. It is due on days a habit inside it is due, and its streak counts the days enough of them were done.
			{#if s0 && s0.kind !== 'group' && data.inside.length}Saved this way, this routine becomes a group: no Start or Done of its own, and each habit inside keeps
				days of its own.{/if}
		</p>
		{@render doneWhen()}
		<SheetPart name="Habits inside it">
		<p class="muted meta">
			{#if data.inside.length}
				Inside: {@render insideNames()}.
			{:else}
				Nothing inside yet.
			{/if}
			On a day only some are due, "a number" means that many of the ones due.
		</p>
		{@render insideManage()}
		</SheetPart>
	{:else if kind === 'follow' && parent}
		<p class="muted meta">
			Due on {parent.name}'s days{followOn ? ', with the Variants picked here' : ''}. On Today it shows inside {parent.name}, and marking
			{parent.name} done marks this done too.
		</p>
		{#if parent.variants.length > 1}
			<SheetPart name="Only when {parent.name} is on" note={followOn ? '' : 'Any of these now.'}>
				{#if !phone.current}<span class="muted meta">Only when {parent.name} is on{followOn ? '' : ': any of these now'}</span>{/if}
				<div class="chips" role="group" aria-label="Only when {parent.name} is on">
					{#each parent.variants as pv (pv.id)}
						<button type="button" class="toggle" aria-pressed={!!followOn?.includes(pv.id)} onclick={() => toggleFollowOn(pv.id)}>{pv.name}</button>
					{/each}
				</div>
			</SheetPart>
		{/if}
		{#if h.variants.length > 1 && parent.variants.length > 1}
			<SheetPart name="Variant on each of {parent.name}'s Variants" wide="group">
				{#each followRows as row (row.id)}
					<label
						>{row.name}
						<select value={row.logs} onchange={(e) => (followMap = { ...followMap, [row.id]: e.currentTarget.value })}>
							{#each h.variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
						</select>
					</label>
				{/each}
				{#if !followOn}
					<label
						>Any other day
						<select bind:value={followVariant}>
							{#each h.variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
						</select>
					</label>
				{/if}
				<p class="muted meta">
					The two go through their Variants together: whenever {parent.name} is on one of these, this habit logs the Variant picked for it.
				</p>
			</SheetPart>
		{/if}
	{/if}

	{#if ruleShown}
		<SheetPart name="On its days, judged from the habits inside" wide="group">
			{@render doneWhen()}
			<p class="muted meta">
				{#if data.inside.length}
					Inside: {@render insideNames()}. Done on Today marks the ones due done; a day none of them is due, you tick it off like any habit.
				{:else}
					This counts once habits are inside. Done on Today then marks the ones due done.
				{/if}
			</p>
			{@render insideManage()}
		</SheetPart>
	{:else if canHold && !data.isNew}
		<Hint id="habit-holds" when={!data.groups.some((g) => !g.routine || g.holds > 0)} />
		<SheetPart name="Habits inside it">
			{#if holding}
				{@render insideManage()}
			{:else}
				<p class="meta muted"><button type="button" class="link" onclick={() => (holding = true)}>Put habits inside this one</button> to make it a routine.</p>
			{/if}
		</SheetPart>
	{/if}

	{#if kind === 'follow' && h.variants.length > 1 && (parent?.variants.length ?? 0) < 2}
		<SheetPart name="Variant" control wide="label">
			<select bind:value={followVariant}>
				{#each h.variants as v (v.id)}<option value={v.id}>{v.name}</option>{/each}
			</select>
		</SheetPart>
	{/if}
{/snippet}

{#snippet insideNames()}
	{#each data.inside as x, i (x.id)}{i ? ', ' : ''}<a href="/habits/{x.id}">{x.name}</a>{x.archived ? ' (archived)' : ''}{/each}
{/snippet}

{#snippet insideManage()}
	{#if data.isNew}
		<p class="muted meta">Habits go inside once it is saved: its page then has + New habit inside, and Put inside.</p>
	{:else}
		<div class="row" data-put-inside>
			{#if data.movable.length}
				<label class="grow"
					>A habit to put inside
					<select bind:value={toPut}>
						{#each data.movable as m (m.id)}<option value={m.id}>{m.name}{m.in ? ` (now in ${m.in})` : ''}</option>{/each}
					</select>
				</label>
				<button type="button" onclick={putInside}>Put inside</button>
			{/if}
			<a class="button" href="/habits/new?parent={data.id}">+ New habit inside</a>
		</div>
	{/if}
{/snippet}

{#snippet cuePart()}
	<SheetPart name="When">
	<div class="row">
		<label
			>Time
			<input class="w-time" type="time" value={h.cue.time ?? ''} disabled={!!timeBlock}
				oninput={(e) => (h.cue.time = e.currentTarget.value || null)} />
		</label>
		{#if data.ranges.length}
			<label class="grow"
				>Or part of the day
				<select value={h.cue.range ?? ''} disabled={!!rangeBlock} onchange={(e) => (h.cue.range = e.currentTarget.value || null)}>
					<option value="">Any</option>
					{#each data.ranges as r (r.name)}<option value={r.name}>{r.name} ({r.start}–{r.end})</option>{/each}
				</select>
			</label>
		{/if}
	</div>
	{#if timeBlock}
		<p class="blocked">{timeBlock.reason}. <button type="button" class="link" onclick={() => (h.cue.range = null)}>Use a time instead</button></p>
	{:else if rangeBlock && data.ranges.length}
		<p class="blocked">{rangeBlock.reason}. <button type="button" class="link" onclick={() => (h.cue.time = null)}>Use a part of the day instead</button></p>
	{:else if !data.ranges.length && !more.length}
		<!-- Parts of the day are the account's own: none yet, so the way to them. -->
		<p class="meta muted">A part of the day, such as {ex('part').toLowerCase()}, can stand in for a time once you set parts of the day in <a href="/settings#parts">Settings</a>.</p>
	{/if}
	{#each more as t (t)}
		<div class={phone.current ? 'sp-line' : 'row'} data-time={t}>
			<label>And at <input class="w-time" type="time" value={t} onblur={(e) => moveTime(t, e.currentTarget)} onkeydown={(e) => e.key === 'Enter' && e.currentTarget.blur()} /></label>
			<button type="button" class={phone.current ? 'icon-button' : 'quiet'} aria-label="Remove {t}" onclick={() => dropTime(t)}>{#if phone.current}<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg>{:else}Remove{/if}</button>
		</div>
	{/each}
	{#if more.length || (ownTime && scored && !isGroupKind && !isRoutine)}
		<div class="row"><button type="button" data-add-time onclick={addTime}>+ Another time</button></div>
		{#if more.length}<p class="meta muted">Done logs the time it is now. What each time holds is under What you do.</p>{/if}
	{/if}
	{#if timeProblem}<p class="error meta" role="alert">{timeProblem}</p>{/if}
	</SheetPart>
	{#if h.cue.time || h.cue.range}
		<SheetPart name="Logged before its time">
			<label class="check"
				><input type="checkbox" class="pick" checked={!!h.cue.askEarly} onchange={(e) => (h.cue.askEarly = e.currentTarget.checked ? 2 : null)} /> Ask before I log it early</label
			>
			{#if h.cue.askEarly}
				<label>More than this many hours early <input class="w-num" type="number" min="1" max="12" bind:value={h.cue.askEarly} /></label>
			{/if}
		</SheetPart>
	{/if}
	<SheetPart name="Where" control wide="label"><input value={h.cue.place ?? ''} oninput={(e) => (h.cue.place = e.currentTarget.value)} placeholder={ex('place')} /></SheetPart>
	<SheetPart name="After" control wide="label" after={afterWhat}>
		<select bind:value={afterMode}>
			<option value="none">Nothing in particular</option>
			{#if buildHabits.length}<option value="habit">Another habit</option>{/if}
			<option value="text">Something else I do</option>
		</select>
	</SheetPart>
	{#if intention && !folded}<p class="intention">{intention}</p>{/if}
{/snippet}
{#snippet afterWhat()}
	{#if afterMode === 'habit'}
		<select
			value={h.cue.afterHabitId ?? ''}
			onchange={(e) => (h.cue.afterHabitId = e.currentTarget.value || null)}
			aria-label="Habit to stack after"
		>
			<option value="">Pick a habit</option>
			{#each buildHabits as b (b.id)}<option value={b.id}>{b.name}</option>{/each}
		</select>
	{:else if afterMode === 'text'}
		<input value={h.cue.afterText ?? ''} oninput={(e) => (h.cue.afterText = e.currentTarget.value)}
			placeholder={ex('after')} aria-label="What this comes after" />
	{/if}
{/snippet}

{#snippet remindPart()}
	{@const r = h.reminder ?? noReminder()}
	{@const change = (v: Partial<typeof r>) => (h.reminder = { ...r, ...v })}
	{#snippet remindMe()}
		<label class="check"
			><input type="checkbox" class="pick" bind:checked={h.remind} disabled={!!remindBlock && !h.remind} /> Remind me {r.time ? `at ${r.time}` : more.length ? `at ${listTimes(allTimes(h))}` : h.cue.time ? `at ${h.cue.time}` : h.cue.range ? `when the ${h.cue.range.toLowerCase()} starts` : ''}</label
		>
		{#if remindBlock && !h.remind}<p class="meta muted">{data.ranges.length ? remindBlock.reason : 'Set a time under When and where first'}, or give it a time of its own here.</p>{/if}
	{/snippet}
	{#snippet ownTime()}<label>Time of its own <input class="w-time" type="time" value={r.time ?? ''} onchange={(e) => change({ time: e.currentTarget.value || null })} /></label>{/snippet}
	<!-- What it says unless it is told otherwise: its time, its place and the Minimum, as the notification has them. -->
	{#snippet says()}<input value={r.text} maxlength="120" placeholder={reminderBody({ ...full, reminder: { ...r, text: '' } }) || 'Its name, and nothing more'} oninput={(e) => change({ text: e.currentTarget.value })} />{/snippet}
	{#snippet offers()}
		{#if h.levels.enabled}<label class="check"><input type="checkbox" class="pick" checked={r.minimum} onchange={(e) => change({ minimum: e.currentTarget.checked })} /> Minimum</label>{/if}
		<label class="check"><input type="checkbox" class="pick" checked={r.snooze} onchange={(e) => change({ snooze: e.currentTarget.checked })} /> Snooze 30 min</label>
	{/snippet}
	{#if phone.current}
		<SheetPart name="Reminder" named={false}>
			{@render remindMe()}
			{@render ownTime()}
			<p class="sp-note meta">Without a time it follows When and where.</p>
		</SheetPart>
		<SheetPart name="What it says" control>{@render says()}</SheetPart>
		<SheetPart name="Buttons on it" note="Done is always there.">{@render offers()}</SheetPart>
	{:else}
		{@render remindMe()}
		<div class="row">
			{@render ownTime()}
			<label class="grow">What it says {@render says()}</label>
		</div>
		<p class="meta muted">Without a time it follows When and where. The notification offers Done{h.levels.enabled ? ', and what is ticked here' : ', and Snooze if you like'}.</p>
		{@render offers()}
	{/if}
	<SheetPart name="On this phone">
		<DeviceReminders device={data.device} bind:problem={deviceProblem} />
		{#if deviceProblem}<p class="error meta" role="alert">{deviceProblem}</p>{/if}
	</SheetPart>
{/snippet}

{#snippet identityPart()}
	{#if !phone.current}<p class="muted">Who does this habit make you? Identities shows what stands for each.</p>{/if}
	{#if identities.length}
		<SheetPart name="Who does this habit make you?" note="Identities shows what stands for each.">
			{#if phone.current}
				<div class="ways" role="group" aria-label="Who does this habit make you?">
					{#each identities as i (i.id)}
						<label><input class="vh" type="checkbox" checked={h.identityIds.includes(i.id)} onchange={() => toggleIdentity(i.id)} /><span class="menu-label">{i.statement}</span><span class="menu-check" aria-hidden="true">✓</span></label>
					{/each}
				</div>
			{:else}
				<div class="chips">
					{#each identities as i (i.id)}
						<button type="button" class="toggle" aria-pressed={h.identityIds.includes(i.id)} onclick={() => toggleIdentity(i.id)}
							>{i.statement}</button
						>
					{/each}
				</div>
			{/if}
		</SheetPart>
	{/if}
	<SheetPart name={identities.length ? 'Someone new' : 'Who does this habit make you?'}>
	<div class="row">
		<input class="grow" bind:value={newIdentity} placeholder={ex('identity')} aria-label="New identity"
			onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), newIdentity.trim() && createIdentity())} />
		<button type="button" onclick={createIdentity} disabled={!newIdentity.trim()}>Add</button>
	</div>
	{#if identityError}<p class="error">{identityError}</p>{/if}
	</SheetPart>
{/snippet}

{#snippet typePart()}
	{@const type = h.direction === 'break' ? 'break' : h.scoring === 'track' ? 'track' : 'build'}
	<!-- A tracker is judged by nothing, so it can't be a group, hold habits or sit in one (rules T1, checkLinks). -->
	{@const noTrack = isGroupKind ? 'A group is judged by the habits inside it, so it can’t be a tracker' : isRoutine ? 'It holds habits, and a tracker counts nothing for them' : h.parentId ? 'Take it out of its group or routine first' : ''}
	<SheetPart name="Kind" named={false} wide="group">
		<SheetPick
			label="Kind"
			value={type}
			onpick={(t) => ((h.direction = t === 'break' ? 'break' : 'build'), (h.scoring = t === 'track' ? 'track' : 'habit'))}
			options={[
				{ value: 'build', label: 'Build', note: 'something to do', blocked: !!directionLocked && h.direction !== 'build' },
				{ value: 'track', label: 'Track', note: 'just keep a log, nothing done or missed', blocked: (!!directionLocked && h.direction !== 'build') || (!!noTrack && type !== 'track') },
				{ value: 'break', label: 'Break', note: 'something to stop, with a slip counter', blocked: !!directionLocked && h.direction !== 'break' }
			]}
		/>
		{#if directionLocked}<p class="muted meta" style="margin: var(--space-tight) 0 0">{directionLocked}: <a href="/habits/new?from={data.id}&direction={h.direction === 'break' ? 'build' : 'break'}">a copy to {h.direction === 'break' ? 'build' : 'break'}</a>.</p>{/if}
		{#if noTrack && type !== 'track' && type !== 'break'}<p class="muted meta" style="margin: var(--space-tight) 0 0">Track: {noTrack.charAt(0).toLowerCase() + noTrack.slice(1)}.</p>{/if}
		{#if type === 'break' && parent}<p class="muted meta" style="margin: var(--space-tight) 0 0">A habit to break can’t sit inside another habit yet, so this one stands on its own, outside {parent.name}.</p>{/if}
	</SheetPart>
{/snippet}

{#snippet areaPart()}
	{#if phone.current}
		<SheetPart name="Area" named={false}><AreaChips rows={phone.current} areas={data.areas} bind:value={h.areaId} onadd={(a) => (madeAreas = [...madeAreas, a])} icons /></SheetPart>
	{:else}
	<div>
		<span class="muted meta">Area</span>
		<AreaChips areas={data.areas} bind:value={h.areaId} onadd={(a) => (madeAreas = [...madeAreas, a])} icons />
	</div>
	{/if}
{/snippet}

{#snippet insidePart()}
	{#if h.direction === 'build' && (data.groups.length || h.parentId)}
		{@const groupsOnly = data.groups.filter((g) => !g.routine)}
		<!-- A group is judged, never marked, so it can't sit in a routine (whose Done marks what is inside). -->
		{@const routines = kind === 'group' ? [] : data.groups.filter((g) => g.routine && g.holds)}
		<!-- A habit with days and no Tasks of its own becomes a routine once something is inside it. -->
		{@const could = kind === 'group' ? [] : data.groups.filter((g) => g.routine && !g.holds)}
		{@const holdsWord = (g: { holds: number; archived: boolean }) => `${g.holds ? `, holds ${g.holds}` : ''}${g.archived ? ' (archived)' : ''}`}
		<SheetPart name="Inside" named={false} control wide="label" after={insideMeans}>
			<select bind:value={h.parentId}>
				<option value={null}>Not inside another habit</option>
				{#if groupsOnly.length}
					<optgroup label="Groups">
						{#each groupsOnly as g (g.id)}<option value={g.id}>{g.name}{holdsWord(g)}</option>{/each}
					</optgroup>
				{/if}
				{#if routines.length}
					<optgroup label="Routines">
						{#each routines as g (g.id)}<option value={g.id}>{g.name}{holdsWord(g)}</option>{/each}
					</optgroup>
				{/if}
				{#if could.length}
					<optgroup label="Habits with no Tasks, to make a routine">
						{#each could as g (g.id)}<option value={g.id}>{g.name}{holdsWord(g)}</option>{/each}
					</optgroup>
				{/if}
			</select>
		</SheetPart>
	{/if}
{/snippet}
{#snippet insideMeans()}
		{#if parent}
			<p class="muted meta" style="margin-top: calc(-1 * var(--space-tight))">
				{#if parent.routine}
					On Today it shows inside {parent.name}, and {parent.name}'s days count it. Under How often it can follow {parent.name}'s days.
				{:else}
					On Today it shows inside its group, and the group's days count it.
				{/if}
			</p>
		{/if}
{/snippet}

{#snippet insteadPart()}
	<SheetPart name="When the urge comes">
	<p class="meta">Decide now what you'll do when the urge comes, so you have something to do instead.</p>
	<div class="row">
		<label class="grow">If I <input bind:value={h.ifThen.when} placeholder={ex('urge')} /></label>
		<label class="grow">then I will <input bind:value={h.ifThen.then} placeholder={ex('instead')} /></label>
	</div>
	</SheetPart>
	{#if buildHabits.length}
		<SheetPart name="Or do one of your habits instead" control wide="label">
			<select
				value={h.ifThen.habitId ?? ''}
				onchange={(e) => (h.ifThen.habitId = e.currentTarget.value || null)}
			>
				<option value="">None</option>
				{#each buildHabits as b (b.id)}<option value={b.id}>{b.name}</option>{/each}
			</select>
		</SheetPart>
	{/if}
{/snippet}

{#snippet meansPart()}
	<SheetPart name="What counts as a slip" named={false} control wide="label">
		<input bind:value={h.slipMeans} maxlength="200" placeholder="Such as {ex('slipMeans').toLowerCase()}" aria-describedby="means-hint" />
		{#snippet after()}<p class="field-hint meta" id="means-hint">In your words, so a slip is the same thing every time. The slip form shows it, and so does an assistant’s read.</p>{/snippet}
	</SheetPart>
{/snippet}
{#snippet feelingsPart()}
	<SheetPart name="Feelings" named={false}>
	<p class="meta">Feelings you can pick when you log a slip. Over time Today shows which ones come up most.</p>
	<OptionList
		bind:options={h.triggers}
		used={(id) => data.usedFeelings.includes(id)}
		label="Feeling"
		addLabel="Add feeling"
		placeholder="Such as {ex('feeling')}"
		usedTitle="Past slips were logged with it: they keep it, and a rename shows there too"
	/>
	</SheetPart>
{/snippet}

{#snippet costPart()}
	{#if h.cost}
		<SheetPart name="Cost" named={false}>
		<div class="row" oninput={() => (untouched.cost = false)}>
			<label>Cost per slip <input class="w-num" type="number" min="0" step="any" bind:value={h.cost.amount} /></label>
			<label>Unit <input class="w-text" bind:value={h.cost.unit} placeholder="{exList('unitFree')}" /></label>
			<label class="grow"
				>Slips a day before you started
				<input type="number" min="0" step="any" value={h.cost.perDay ?? ''}
					oninput={(e) => h.cost && (h.cost.perDay = numOrNull(e.currentTarget.value))} placeholder={phone.current ? ex('slipsADay') : `optional, such as ${ex('slipsADay')}`} />
			</label>
		</div>
		</SheetPart>
	{/if}
{/snippet}

{#snippet limitPart()}
	<SheetPart name="Limit" named={false}>
	<p class="meta">{h.limit ? `Log each one as it happens; the counter shows how many ${h.limit.period === 'week' ? 'weeks' : 'days'} in a row you stayed within the limit.` : 'The habit shows the days since your last slip. To cut down instead of quitting, set a limit.'}</p>
	<label style="color: var(--ink)"
		><input
			type="checkbox"
			checked={!!h.limit}
			onchange={(e) =>
				(h.limit = e.currentTarget.checked
					? { max: 3, period: 'day', taper: null, days: null, hours: null, start: h.startDate }
					: null)}
		/> Allow up to a limit; the counter tracks days within it</label
	>
	{#if h.limit}
		<div class="row">
			<label>Up to <input class="w-num" type="number" min="0" max="1000" bind:value={h.limit.max} /></label>
			<label class="grow"
				>Per
				<select bind:value={h.limit.period}>
					<option value="day">day</option>
					<option value="week">week</option>
				</select>
			</label>
		</div>
	{/if}
	</SheetPart>
	{#if h.limit}
		<SheetPart name="Days and hours">
		<label style="color: var(--ink)"
			><input type="checkbox" checked={!!h.limit.days} onchange={(e) => h.limit && (h.limit.days = e.currentTarget.checked ? [5, 6] : null)} /> Only on some days</label
		>
		{#if h.limit.days}
			<div class="chips week" role="group" aria-label="Days any are allowed on">
				{#each weekdayNames as day, d (day)}
					<button type="button" class="toggle" aria-pressed={h.limit.days.includes(d)} onclick={() => h.limit?.days && (h.limit.days = h.limit.days.includes(d) ? h.limit.days.filter((x) => x !== d) : [...h.limit.days, d].sort())}>{day}</button>
				{/each}
			</div>
			<p class="muted meta">On the other days none are allowed.</p>
		{/if}
		<label style="color: var(--ink)"
			><input type="checkbox" checked={!!h.limit.hours} onchange={(e) => h.limit && (h.limit.hours = e.currentTarget.checked ? { from: null, to: '22:00' } : null)} /> Only at some hours</label
		>
		{#if h.limit.hours}
			<div class="row">
				<label>From <input class="w-time" type="time" value={h.limit.hours.from ?? ''} onchange={(e) => h.limit?.hours && (h.limit.hours.from = e.currentTarget.value || null)} /></label>
				<label>Until <input class="w-time" type="time" value={h.limit.hours.to ?? ''} onchange={(e) => h.limit?.hours && (h.limit.hours.to = e.currentTarget.value || null)} /></label>
			</div>
			<p class="muted meta">Leave one empty for the start or the end of the day.</p>
		{/if}
		</SheetPart>
		<SheetPart name="Less over time">
		<label style="color: var(--ink)"
			><input
				type="checkbox"
				checked={!!h.limit.taper}
				onchange={(e) => h.limit && (h.limit.taper = e.currentTarget.checked ? { by: 1, every: 'week', floor: 0 } : null)}
			/> Lower the limit over time</label
		>
		{#if h.limit.taper}
			<div class="row">
				<label>By <input class="w-num" type="number" min="1" max="100" bind:value={h.limit.taper.by} /></label>
				<label class="grow"
					>Every
					<select bind:value={h.limit.taper.every}>
						<option value="week">week</option>
						<option value="month">month</option>
					</select>
				</label>
				<label>Down to <input class="w-num" type="number" min="0" max="1000" bind:value={h.limit.taper.floor} /></label>
			</div>
		{/if}
		{#if limitPreview}<p class="muted meta">{limitPreview}</p>{/if}
		</SheetPart>
	{/if}
{/snippet}

{#snippet startField()}
	<SheetPart name={h.direction === 'break' ? 'Counting from' : 'Started on'} named={false} control wide="label">
		<input type="date" value={h.startDate} onchange={(e) => (h.direction === 'break' ? e.currentTarget.value && (h.startDate = e.currentTarget.value) : setStart(e.currentTarget.value))} required />
		{#snippet after()}
			<p class="meta">
				Days from here on can be logged. {h.startDate > data.today ? 'Nothing is due before then.' : scored && h.startDate < data.today && h.startDate !== savedStart ? 'Due days you leave unlogged count as missed, unless you change that under Streak.' : ''}
			</p>
		{/snippet}
	</SheetPart>
{/snippet}

{#snippet appliesQuestion()}
	{#if scheduleEdited && phone.current}
		<p class="sp-name">For which days</p>
		<SheetPick label="Which days this change is for" bind:value={scheduleApplies} options={[{ value: 'today', label: 'From today on', note: 'Earlier days keep the plan they had.' }, { value: 'past', label: 'To past days too', note: 'Missed days are counted again. Everything you logged stays.' }]} />
	{:else if scheduleEdited}
		<div class="stack" role="radiogroup" aria-label="Which days this change is for">
			<label class="check"><input type="radio" class="choice" bind:group={scheduleApplies} value="today" /> <span>From today on <span class="meta">Earlier days keep the plan they had.</span></span></label>
			<label class="check"><input type="radio" class="choice" bind:group={scheduleApplies} value="past" /> <span>To past days too <span class="meta">Missed days are counted again. Everything you logged stays.</span></span></label>
		</div>
	{/if}
{/snippet}

{#snippet moveQuestion()}
	{#if movedIn && phone.current}
		<p class="sp-name">Which days count in {parent?.name}</p>
		<SheetPick label="Which days it counts in {parent?.name}" bind:value={moveApplies} options={[{ value: 'today', label: 'From today on', note: 'The days before keep where it was.' }, { value: 'past', label: 'Past days too', note: movedPast }]} />
	{:else if movedIn}
		<div class="stack" role="radiogroup" aria-label="Which days it counts in {parent?.name}">
			<label class="check"><input type="radio" class="choice" bind:group={moveApplies} value="today" /> <span>From today on <span class="meta">The days before keep where it was.</span></span></label>
			<label class="check"
				><input type="radio" class="choice" bind:group={moveApplies} value="past" />
				<span>Past days too <span class="meta">{movedPast}</span></span></label
			>
		</div>
	{/if}
{/snippet}

{#snippet levelsPart()}
			<SheetPart name="Levels" named={false}>
				<label style="color: var(--ink)"
					><input type="checkbox" bind:checked={h.levels.enabled} /> Use levels: a two-minute Minimum, your Target, and a Stretch</label
				>
			</SheetPart>
			{#if h.levels.enabled}
				<SheetPart name="What each one is, in your words">
				<label>Minimum <input bind:value={h.levels.minimum} placeholder={exLevels()[0]} /></label>
				<label>Target <input bind:value={h.levels.target} placeholder={exLevels()[1]} /></label>
				<label>Stretch <input bind:value={h.levels.stretch} placeholder={exLevels()[2]} /></label>
				<Hint id="habit-levels-numbers" when={numbered && !hasMinimums} />
				<p class="muted meta">Set sets and numbers for each level per Task under What you do. The Minimum is the Tasks you give a Minimum to; with none anywhere, it is the whole plan. Whether a Minimum day counts is under Streak.</p>
				</SheetPart>
			{/if}
{/snippet}

{#snippet streakNumbers()}
			{#if h.streakRule.kind === 'grace'}
				<div class="row">
					<label>Misses <input class="w-num" type="number" min="1" max="15" bind:value={h.streakRule.misses} /></label>
					<label class="grow"
						>Per
						<select bind:value={h.streakRule.period}>
							<option value="week">week</option>
							<option value="month">month</option>
						</select>
					</label>
				</div>
			{:else if h.streakRule.kind === 'consistency'}
				<label>Over the last N days <input class="w-num" type="number" min="7" max="365" bind:value={h.streakRule.days} /></label>
			{/if}
{/snippet}
{#snippet streakPart()}
			<SheetPart name="How the streak counts" control wide="label" after={streakNumbers}>
				<select value={h.streakRule.kind} onchange={(e) => setRule(e.currentTarget.value as HabitForm['streakRule']['kind'])}>
					<option value="neverTwice">Never miss twice: one miss is forgiven</option>
					<option value="strict">Strict: any miss resets it</option>
					<option value="grace">Grace days: a few misses allowed</option>
					<option value="consistency">Consistency: % done, no streak</option>
				</select>
			</SheetPart>
			{#if h.direction === 'build' && (kind !== 'group' || groupMinimum !== null)}
				{@const short = ex('shortOf')}
				<SheetPart name="A day that falls short of the target" wide="group">
					<SheetPick
						label="A day that falls short of the target"
						bind:value={h.minimumCounts}
						options={[
							{ value: true, label: kind === 'group' ? `Counts once ${groupMinimum} inside are done` : h.levels.enabled ? 'Counts once it reaches the Minimum' : 'Counts once anything is logged' },
							{ value: false, label: 'Only the full target counts' }
						]}
					/>
					<p class="muted meta" style="margin: var(--space-tight) 0 0" hidden={kind === 'group'}>
						{h.minimumCounts
							? h.levels.enabled
								? `Doing the Minimum ${h.streakRule.kind === 'consistency' ? 'counts as a done day' : 'keeps the streak alive'}. Less than that is a miss once the day is over.`
								: `${short.charAt(0).toUpperCase()}${short.slice(1)} is a done day, shown as “Done · ${short}”.`
							: `Good when every part matters: ${short} is a miss once the day is over, shown as “Missed · ${short}”.`}
						What you logged always stays in History and Stats.
					</p>
				</SheetPart>
			{/if}
			{#if kind !== 'group'}
			<SheetPart name="Days you don't log" wide="group">
				<SheetPick
					label="Days you don't log"
					bind:value={h.unlogged}
					options={[
						{ value: 'missed', label: 'Count as missed once the day is over' },
						{ value: 'ignore', label: "Don't count them", note: 'only what you log counts' }
					]}
				/>
				<p class="muted meta" style="margin: var(--space-tight) 0 0">
					{h.unlogged === 'ignore'
						? 'A day you forget leaves your streak and consistency as they were. Logging it later still counts.'
						: 'Streaks, consistency, the chain and Stats treat a forgotten day as a miss. Log or skip it later to change that.'}
				</p>
			</SheetPart>
			{/if}
{/snippet}

{#snippet treatPart()}
		<SheetPart name="Pair with" control wide="label">
			<input bind:value={h.bundle.reward} placeholder={ex('reward')} />
			{#snippet after()}
				{#if h.bundle.reward}
					<label style="color: var(--ink)"
						><input type="checkbox" bind:checked={h.bundle.strict} /> Save it as a treat for after the habit is done</label
					>
				{/if}
			{/snippet}
		</SheetPart>
{/snippet}

{#snippet prepPart()}
		<SheetPart name="The day before" named={false}>
		<p class="muted">Steps that make tomorrow easier. They show on Today the day before this habit is due, in this order.</p>
		<!-- Drag a step by its grip, press its name to reword it; the slot at the end takes a new one. -->
		<EditableList
			items={h.prep}
			key={(p) => p}
			label={(p) => p}
			rowCard
			slotOpen
			ariaLabel="Steps the day before"
			onmove={(_, order) => (h.prep = order)}
			onremove={(p) => (h.prep = h.prep.filter((x) => x !== p))}
			onadd={(name) => addPrep(name)}
			addLabel="Add a step"
			addPlaceholder={ex('prep')}
		>
			{#snippet row(p)}
				<span class="name"><InlineText editing value={p} label="Reword {p}" maxlength={120} onsave={(v) => renamePrep(p, v)} /></span>
			{/snippet}
		</EditableList>
		{#if prepProblem}<p class="error meta" role="alert">{prepProblem}</p>{/if}
		</SheetPart>
{/snippet}

{#snippet rewardPart()}
		<SheetPart name="Celebrate">
		<label style="color: var(--ink)"
			><input type="checkbox" bind:checked={h.reward.celebrate} /> Celebrate when I finish</label
		>
		{#if h.reward.celebrate}
			<label>Message <input bind:value={h.reward.message} placeholder={ex('cheer')} /></label>
		{/if}
		</SheetPart>
		<!-- A jar fills when a day is done, and a tracker's days never are (rule T2). -->
		{#if !tracker || !phone.current}
		<SheetPart name="A jar">
		<label style="color: var(--ink)" hidden={tracker}
			><input
				type="checkbox"
				checked={!!h.reward.jar}
				onchange={(e) => (h.reward.jar = e.currentTarget.checked ? { amount: 2, unit: myCurrency(), goal: '' } : null)}
			/> Fill a jar toward a reward</label
		>
		{#if h.reward.jar && !tracker}
			<div class="row">
				<label>Each time, add <input class="w-num" type="number" min="0" step="any" bind:value={h.reward.jar.amount} /></label>
				<label>Unit <input class="w-text" bind:value={h.reward.jar.unit} placeholder="{exList('unitFree', 2)}" /></label>
				<label class="grow">Saving for <input bind:value={h.reward.jar.goal} placeholder={ex('treat')} /></label>
			</div>
			<p class="muted meta">A pretend jar that fills up as you go. Treat yourself when it's full.</p>
		{/if}
		</SheetPart>
		{/if}
{/snippet}

{#snippet raisePart()}
			{#if h.progression}
				<SheetPart name="Raise targets" named={false}>
				{#if phone.current}
					<label>Times in a row at target <input class="w-num" type="number" min="2" max="60" bind:value={h.progression.after} /></label>
					<label>Raise by <input class="w-num" type="number" min="0" step="any" bind:value={h.progression.by} /></label>
					<label>In <select bind:value={h.progression.unit}><option value="percent">%</option><option value="steps">steps</option></select></label>
				{:else}
				<div class="row">
					<label>After hitting them <input class="w-num" type="number" min="2" max="60" bind:value={h.progression.after} /></label>
					<span style="padding-bottom: calc((var(--control-md) - 1lh) / 2)">times in a row, raise by</span>
					<label><input class="w-num" type="number" min="0" step="any" bind:value={h.progression.by} aria-label="Raise by" /></label>
					<label
						><select class="w-num" bind:value={h.progression.unit} aria-label="Raise unit">
							<option value="percent">%</option>
							<option value="steps">steps</option>
						</select></label
					>
				</div>
				{/if}
				{#if h.progression.unit === 'steps'}
					<p class="muted meta">
						A step is each field's own +/− step, in its own unit{raiseLines.length ? `: ${raiseLines.join(', ')}` : ''}. Change a step in the Task's “When logging”.
					</p>
				{/if}
				<p class="muted meta">ittracks only suggests it. Nothing changes until you accept.</p>
				</SheetPart>
				{#if !data.isNew && base.progression && hasTargets}
					<SheetPart name="Without waiting">
					<div class="l-cluster">
						<button type="button" data-raise-now aria-disabled={raising} onclick={() => void raiseNow()}>{raising ? 'Raising…' : 'Raise targets now'}</button>
						<span class="meta muted">One raise by {h.progression.by}{h.progression.unit === 'percent' ? '%' : h.progression.by === 1 ? ' step' : ' steps'}, without waiting for a suggestion.</span>
					</div>
					{#if raisePick}
						<RaiseAsk name={h.name} said="Which targets?" changes={raisePick} choosing busy={raising} no="Cancel" onraise={(slots) => void raiseNow(slots ?? raisePick!.flatMap((c) => c.slots))} onno={() => ((raisePick = null), void tick().then(() => document.querySelector<HTMLElement>('[data-raise-now]')?.focus()))} />
					{/if}
					</SheetPart>
				{/if}
			{/if}
{/snippet}

{#snippet reframePart()}
	<SheetPart name="A line to see on the card" control wide="label">
		<input bind:value={h.reframe} placeholder={h.direction === 'break' ? ex('reframeBreak') : ex('reframeBuild')} />
	</SheetPart>
{/snippet}

{#snippet line(id: string, body: Snippet, o: { lead?: boolean; question?: Snippet; effect?: string; row?: boolean; title?: string } = {})}
	{@const l = LINES[id]}
	{#snippet ask()}
		<Hint id="habit-held" when={heldIds[0] === id} />
		{@render o.question?.()}
	{/snippet}
	{@const Line = folded ? SaidSheet : SaidLine}
	<Line
		{id}
		label={l.label}
		words={now[id] || 'Nothing yet.'}
		{...folded ? { row: o.row ?? true, title: o.title, line: id === 'days' ? (ahead ?? '') : id === 'when' ? (intention ?? '') : '' } : { lead: o.lead }}
		bind:open={() => !!opened[id], (v) => (opened[id] = v)}
		held={holds(id)}
		was={before[id]}
		effect={o.effect ?? l.effect ?? ''}
		saving={saving[id]}
		problem={problems[id]}
		onsave={() => saveLine(id, appliesOf(id))}
		oncancel={() => cancelLine(id)}
		onremove={optional[id] ? () => remove(id) : undefined}
		question={ask}
	>
		{@render body()}
		{@render issueLines(id)}
	</Line>
{/snippet}

{#snippet issueLines(id: string)}
	{@const is = issuesOf(id)}
	{#each is.errors as reason (reason)}<p class="error meta">{reason}</p>{/each}
	{#each is.warnings as reason (reason)}<p class="meta">Heads up: {reason}</p>{/each}
{/snippet}

<!-- Its Tasks on a phone: a row each, opened in a sheet; with several Variants, under the name of each. -->
{#snippet whatOnPhone()}
	<EditableList items={h.variants} key={(v) => v.id} label={(v) => v.name || 'Variant'} layout="bare" ariaLabel="Variants" onmove={arranging && h.variants.length > 1 ? (_, order) => (h.variants = order.map((k) => h.variants.find((v) => v.id === k)!)) : undefined}>
		{#snippet row(v, ctx)}
			<div class="su-rows">
				{#if h.variants.length > 1}
					<div class="su-variant">
						{#if ctx.grip}{@render ctx.grip()}{/if}
						<strong>{v.name}</strong>
						<button type="button" class="icon-button" aria-label="Change {v.name}" aria-haspopup="dialog" onclick={() => (opened[slotKey(v)] = true)}><svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.75" stroke-linecap="round" aria-hidden="true"><path d="M5.5 12h.01M12 12h.01M18.5 12h.01" /></svg></button>
					</div>
					<SaidSheet id="variant-{v.id}" label={v.name} words="" title="Variant" row={false} bind:open={() => !!opened[slotKey(v)], (on) => (opened[slotKey(v)] = on)} >
						<SheetPart name="Its name" control><input bind:value={v.name} required maxlength="120" /></SheetPart>
						<SheetPart name="This Variant">
							<div class="ways ways-told">
								<button type="button" onclick={() => ((opened[slotKey(v)] = false), duplicateVariant(h.variants.indexOf(v)))}><span class="menu-label">Duplicate it</span><span class="menu-note meta">Its Tasks and targets too.</span></button>
								<button type="button" onclick={() => ((opened[slotKey(v)] = false), removeVariant(v))}><span class="menu-label">{usedVariant(v.id) ? 'Archive it' : 'Remove it'}</span><span class="menu-note meta">{usedVariant(v.id) ? 'Past days keep it.' : 'No day has it yet.'}</span></button>
							</div>
						</SheetPart>
					</SaidSheet>
				{/if}
				<EditableList items={v.slots} key={(x) => x.id} label={(x) => slotName(x)} layout="bare" ariaLabel="Tasks{h.variants.length > 1 ? ` of ${v.name}` : ''}" onmove={arranging && v.slots.length > 1 ? (_, order) => (v.slots = order.map((k) => v.slots.find((x) => x.id === k)!)) : undefined}>
					{#snippet row(s, sctx)}
						<div class="su-moved">
							{#if sctx.grip}{@render sctx.grip()}{/if}
							<SaidSheet id="slot-{s.id}" label={slotName(s)} words={slotWords(s) || (s.taskId || s.fillRule ? 'No target' : 'Kept once a Task is picked')} bind:open={() => !!opened[slotKey(s)], (on) => ((opened[slotKey(s)] = on), (pickingFor = null))} line={h.variants.length > 1 ? `In ${v.name}` : ''}>
								{@render slotSheet(s, v)}
							</SaidSheet>
						</div>
					{/snippet}
				</EditableList>
				<div class="su-foot">
					{#if isRoutine}<p class="muted meta">Its Tasks are the habits inside it: {@render insideNames()}.</p>
					{:else}
						<button type="button" onclick={() => addTaskHere(v.slots, false)}>+ Task</button>
						{#if !v.slots.length}<p class="muted meta">No Tasks: you just tick it off.</p>{/if}
					{/if}
				</div>
			</div>
		{/snippet}
	</EditableList>
	{#each archivedVariants as v (v.id)}
		<p class="meta muted su-foot">{v.name} is archived. <button type="button" class="quiet" aria-label="Bring back {v.name}" onclick={() => bringBack(v)}>Bring back</button></p>
	{/each}
	{@render issueLines('what')}
	{#if problems.what}<p class="error meta" role="alert">{problems.what}</p>{/if}
{/snippet}

{#snippet whatSection()}
	{@render whatYouDo()}
	{@render issueLines('what')}
	{#if problems.what}<p class="error meta" role="alert">{problems.what}</p>{/if}
{/snippet}
{#snippet raiseAsk()}
	{#if data.raise && shows('raise') && !off('progression')}
		{@const p = data.raise}
		<!-- What Today asks of this habit now, answered here too. -->
		<div class="raise-now-ask"><RaiseAsk name={h.name} said="Today suggests raising the targets: they were hit {p.hits} times in a row. Raise them by {p.by}{p.unit === 'percent' ? '%' : p.by === 1 ? ' step' : ' steps'}?" changes={p.changes} busy={answering} onraise={(slots) => void answerHere('raise', slots)} onno={() => void answerHere('notYet')} /></div>
	{/if}
{/snippet}
{#snippet countsSection()}
	<div class="card su-lines">
		{#if shows('levels')}{@render line('levels', levelsPart)}{/if}
		{#if shows('streak')}{@render line('streak', streakPart)}{/if}
		{#if shows('quick')}{@render line('quick', quickPart)}{/if}
		{#if shows('raise')}{@render line('raise', raisePart)}{/if}
	</div>
	{@render raiseAsk()}
{/snippet}
{#snippet slipSection()}
	<div class="card su-lines">
		{@render line('means', meansPart)}
		{@render line('feelings', feelingsPart)}
		{#if shows('cost')}{@render line('cost', costPart)}{/if}
	</div>
{/snippet}
{#snippet keepsSection()}
	<div class="card su-lines">
		{#if shows('identity')}{@render line('identity', identityPart)}{/if}
		{#if shows('treat')}{@render line('treat', treatPart)}{/if}
		{#if shows('reward')}{@render line('reward', rewardPart)}{/if}
		{#if shows('prep')}{@render line('prep', prepPart)}{/if}
		{#if shows('reframe')}{@render line('reframe', reframePart)}{/if}
	</div>
{/snippet}
{#snippet aboutSection()}
	<div class="card su-lines">
		{#if shows('notes')}{@render line('notes', notesPart)}{/if}
		{@render line('area', areaPart)}
		{#if shows('private')}{@render line('private', privatePart)}{/if}
		{#if shows('inside')}{@render line('inside', insidePart, { question: moveQuestion, effect: movedIn && moveApplies === 'past' ? `Its past days count in ${parent?.name} too.` : undefined })}{/if}
		{@render line('started', startField, { question: appliesQuestion })}
		{#if !data.isNew}{@render line('kind', typePart)}{/if}
	</div>
{/snippet}

{#snippet startToggles()}
	<div class="chips">{#each startLines as id (id)}<button type="button" class="toggle" aria-pressed={!!data.newLines[pageKind]?.includes(id)} onclick={() => startWith(id)}>{optional[id].word}</button>{/each}</div>
	<p class="meta muted">These lines are there from the start on every {KINDS[pageKind]} you make. The rest come with their + button.</p>
{/snippet}

{#snippet lines()}
	<div class="card su-lines">
		{@render line('name', namePart, { lead: true })}
		<!-- The first choice about a new habit: what kind it is. -->
		{#if data.isNew}{@render line('kind', typePart)}{/if}
		{#if build}
			{@render line('days', schedulePart, { question: appliesQuestion })}
		{:else}
			{@render line('limit', limitPart)}
		{/if}
		{#if shows('when')}{@render line('when', cuePart)}{/if}
		{#if shows('remind')}{@render line('remind', remindPart)}{/if}
		{#if shows('instead')}{@render line('instead', insteadPart)}{/if}
	</div>

	<Hint id="habit-sections" when={!data.isNew && sections.length > 1 && !customOrder(data.detail[pageKind]) && seenHints().includes('habit-page')} />
	<EditableList items={sections} key={(x) => x} label={sectionTitle} layout="bare" class="sections" ariaLabel="Sections, in this order {everyOne}" onmove={sections.length > 1 ? (m, order) => (void moveSection(m.key as Section, order as Section[]), true) : undefined}>
		{#snippet row(x, ctx)}
			<GroupHeading title={sectionTitle(x)} grip={ctx.grip} />
			<div>{@render { what: whatSection, counts: countsSection, slip: slipSection, keeps: keepsSection, about: aboutSection }[x]()}</div>
		{/snippet}
	</EditableList>

	{#if toAdd.length}
		<div class="chips add-more" role="group" aria-label="Add to this habit">
			{#each morePills ? toAdd : toAdd.slice(0, 6) as id (id)}
				<button type="button" aria-describedby="adds-{id}" onclick={() => add(id)} onfocus={() => (pillAt = id)} onblur={() => (pillAt = null)} onmouseenter={() => (pillAt = id)} onmouseleave={() => (pillAt = null)}>+ {optional[id].word}</button>
				<span id="adds-{id}" hidden>{(ADDS[id] ?? '').charAt(0).toUpperCase() + (ADDS[id] ?? '').slice(1)}</span>
			{/each}
			{#if toAdd.length > 6 && !morePills}<button type="button" onclick={() => (morePills = true)}>More…</button>{/if}
		</div>
		<p class="meta muted" aria-hidden="true">{pillAt && ADDS[pillAt] ? `${optional[pillAt].word}: ${ADDS[pillAt]}` : pickOne(ROW_SAYS, turn, 'pills')}</p>
	{/if}
	<Hint id={addRowHints} when={addRowHints.length > 0} />

	{@render everyNew()}
	{@render wrongElsewhere()}
{/snippet}

{#snippet everyNew()}
	<details class="disclosure new-lines">
		<summary class="meta"><span class="chev" aria-hidden="true">›</span>On every new {KINDS[pageKind]}</summary>
		<div>{@render startToggles()}</div>
	</details>
{/snippet}

<!-- What a closed line has wrong: an open one says it where it stands. -->
{#snippet wrongElsewhere()}
	{#each uniq(ruleCheck.errors.filter((i) => !besideIt(lineOf(i))).map((i) => i.reason)) as reason (reason)}<p class="error">{reason}</p>{/each}
	{#each uniq(ruleCheck.warnings.filter((i) => !besideIt(lineOf(i))).map((i) => i.reason)) as reason (reason)}<p class="meta">Heads up: {reason}</p>{/each}
{/snippet}

<!-- A line of the habit by its name, with the question it asks where it asks one. -->
{#snippet lineOn(id: string)}
	{@render line(id, { name: namePart, days: schedulePart, limit: limitPart, when: cuePart, remind: remindPart, instead: insteadPart, levels: levelsPart, streak: streakPart, quick: quickPart, raise: raisePart, means: meansPart, feelings: feelingsPart, cost: costPart, identity: identityPart, treat: treatPart, reward: rewardPart, prep: prepPart, reframe: reframePart, notes: notesPart, area: areaPart, private: privatePart, inside: insidePart, started: startField, kind: typePart }[id]!, {
		...(id === 'days' || id === 'started' ? { question: appliesQuestion } : {}),
		...(id === 'inside' ? { question: moveQuestion, effect: movedIn && moveApplies === 'past' ? `Its past days count in ${parent?.name} too.` : undefined } : {}),
		...(id === 'name' ? { row: false, title: 'Rename' } : {})
	})}
{/snippet}

{#snippet pauseMeans()}
	<p class="muted meta">Paused days aren't due and never break the streak; a pause over past days takes back the misses counted for them. For a break from every habit, use <a href="/settings#vacation">Vacation</a> in Settings.</p>
{/snippet}
{#snippet pausePart()}
	{#if data.pauses.length || !phone.current}
	<SheetPart name="Pauses">
	{@render pauseMeans()}
	{#each data.pauses as p (p.id)}
		<div class="row" style="align-items: center">
			<span class="grow">{pauseSaid(p)}{p.end < data.today ? ' (past)' : ''}</span>
			<button type="button" class="quiet" data-unpause aria-label="Remove the pause, {pauseSaid(p)}" onclick={() => removePause(p)}>Remove</button>
		</div>
	{/each}
	</SheetPart>
	{/if}
	<SheetPart name="A new pause">
	{#if phone.current && !data.pauses.length}{@render pauseMeans()}{/if}
	<div class="chips" role="group" aria-label="Dates for a pause">
		{#each PAUSE_PRESETS as q (q.label)}<button type="button" class="toggle" aria-pressed={pauseFrom === q.from && pauseTo === q.to} onclick={() => ((pauseFrom = q.from), (pauseTo = q.to))}>{q.label}</button>{/each}
	</div>
	<form class="row" onsubmit={(e) => (e.preventDefault(), void addPause())}>
		<label class="grow">From <input type="date" bind:value={pauseFrom} onchange={() => pauseTo < pauseFrom && (pauseTo = pauseFrom)} required /></label>
		<label class="grow">To <input type="date" bind:value={pauseTo} min={pauseFrom || undefined} required /></label>
		<label class="grow">Note <input bind:value={pauseNote} maxlength="120" placeholder="Optional, such as {ex('vacation').toLowerCase()}" /></label>
		<button>Pause</button>
	</form>
	{#if pauseProblem}<p class="error" role="alert">{pauseProblem}</p>{/if}
	</SheetPart>
{/snippet}
<!-- Ways to log it from outside the app. -->
{#snippet linkPart()}
	<SheetPart name="App icon">
	<label class="check pin"><input type="checkbox" class="pick" checked={pinned} onchange={(e) => setPinned(e.currentTarget.checked)} /> In the app icon's menu (long-press the icon)</label>
	</SheetPart>
	{#if !build && pinned && phone.current}
		<SheetPart name="A tap there logs"><SheetPick label="A tap there logs" value={iconTap} onpick={tapLogs} options={[{ value: 'slip', label: 'A slip' }, { value: 'resisted', label: 'A resisted craving' }]} /></SheetPart>
	{:else if !build && pinned}
		<div class="field">
			<span class="label" id="tap-l">A tap there logs</span>
			<div class="chips" role="group" aria-labelledby="tap-l">
				<button type="button" class="toggle" aria-pressed={iconTap === 'slip'} onclick={() => tapLogs('slip')}>A slip</button>
				<button type="button" class="toggle" aria-pressed={iconTap === 'resisted'} onclick={() => tapLogs('resisted')}>A resisted craving</button>
			</div>
		</div>
	{/if}
	<SheetPart name="Quick link">
	<p class="meta">
		Quick link for bookmarks or a QR code: <a href="/q/{data.id}">/q/{data.id.slice(0, 8)}…</a>.
		{#if build}Add <code>?go=1</code> to log “same as last time” in one tap.{:else}Add <code>?value=1</code> to log a slip in one tap, or <code>?craving=1</code> for a craving you resisted.{/if}
	</p>
	</SheetPart>
{/snippet}

<!-- On a phone: how it goes, then the whole habit as folded parts of one card. -->
{#snippet phonePage()}
	{#if problems.name && !opened.name}<p class="error meta" role="alert">{problems.name}</p>{/if}
	{#if data.goes}<GoesCard figures={data.goes.figures} days={data.goes.days} today={data.today} />{/if}
	<nav class="goes-on" aria-label="This habit">
		<a class="button" href="/habits/{data.id}/chain">Whole chain</a>
		<a class="button" href="/habits/{data.id}/stats">Stats</a>
	</nav>
	{@render raiseAsk()}
	<div class="fold-lines">
		{@render part('when')}
		<EditableList items={sections} key={(x) => x} label={sectionTitle} layout="bare" class="parts" ariaLabel="Parts of this habit, in this order {everyOne}" onmove={arranging && sections.length > 1 ? (m, order) => (void moveSection(m.key as Section, order as Section[]), true) : undefined}>
			{#snippet row(x, ctx)}{@render part(x, ctx.grip)}{/snippet}
		</EditableList>
	</div>
	<button type="button" class="add-line" onclick={() => adding?.show()}>Add a line</button>
	{@render wrongElsewhere()}

	{@render lineOn('name')}
	<Sheet bind:this={adding} title="Add a line">
		<WayGroups told items={addWays} onpick={() => adding?.close()} />
		{@render everyNew()}
	</Sheet>
	{#if build}<Sheet bind:this={pausing} title="Pause {h.name}"><div class="su-body" id="pause">{@render pausePart()}</div></Sheet>{/if}
	<Sheet bind:this={linking} title="App icon and quick link">{@render linkPart()}</Sheet>
	{#if data.slipping}
		{@const s = data.slipping}
		<Sheet bind:this={slipSheet} bind:open={slipOpen} title={slipTitle(s.limited)} line={s.name} note={slipCounts(s)}>
			{#if slipOpen}<SlipForm habit={s} day={data.today} now={data.today} ondone={() => slipSheet?.close()} />{/if}
		</Sheet>
	{/if}
{/snippet}
{#snippet part(x: Part, grip?: Snippet)}
	<FoldLine title={partTitle(x)} line={brief(x)} {grip} open={!!opened[partKey(x)]} onfold={() => (opened[partKey(x)] = !opened[partKey(x)])}>
		{#if x === 'what'}{@render whatOnPhone()}
		{:else}<div class="su-rows">{#each linesIn[x] as id (id)}{@render lineOn(id)}{/each}</div>{/if}
	</FoldLine>
{/snippet}

{#snippet namePart()}
	<SheetPart name="Name" named={false}>
	<label class="label" for="habit-name">Name</label>
	<input id="habit-name" bind:value={h.name} placeholder="{exList('habitShort')}" maxlength="120" required />
	</SheetPart>
{/snippet}
{#snippet quickPart()}
	{#if phone.current}
		<SheetPart name="The button on Today" named={false}>
			<SheetPick label="The button on Today" bind:value={h.logButton} options={buttonWays(h).map((w) => ({ value: w.value, label: w.label, note: w.says }))} />
		</SheetPart>
	{:else}
	<div class="l-stack" style="--gap: var(--space-inline)" role="radiogroup" aria-label="The button on Today">
		{#each buttonWays(h) as w (w.value ?? 'usual')}
			<div class="option-row">
				<label class="check"><input type="radio" class="choice" name="log-button" aria-describedby="log-button-{w.value ?? 'usual'}" checked={h.logButton === w.value} onchange={() => (h.logButton = w.value)} /> {w.label}</label>
				<p class="field-hint meta" id="log-button-{w.value ?? 'usual'}">{w.says}</p>
			</div>
		{/each}
	</div>
	{/if}
{/snippet}
{#snippet privatePart()}
	<SheetPart name="Private" named={false}>
	<div class="option-row">
		<label class="check"><input type="checkbox" class="pick" bind:checked={h.private} aria-describedby="private-hint" /> Keep it private</label>
		<p class="field-hint meta" id="private-hint">
			{passcode ? 'Its name is scrambled on every page until your passcode is given. ' : ''}Its logs and notes{kind === 'group' ? ', and the habits inside it,' : ''} stay out of sight too. A key gets private access when you make it, in Settings → Other apps → Keys.
		</p>
	</div>
	<!-- The first time a habit is kept private: a passcode hides it on this screen too. It can wait: the habit is private
	     from keys either way, and Settings, under Account, makes one later. -->
	{#if h.private && (!passcode || madePasscode)}
		<MakePasscode intro="To hide it on this screen too, make a passcode: until it is given, its name is scrambled on every page." reload={false} onmade={() => (madePasscode = true)} />
	{/if}
	</SheetPart>
{/snippet}
{#snippet notesPart()}
	<SheetPart name="Notes" named={false}><NoteBox bind:value={h.notes} label="Notes" hint="Markdown: why this habit matters, the plan, links." /></SheetPart>
{/snippet}

{#if mode === 'choose' && phone.current}
	<TitleLine title="New habit" back={{ href: '/habits', label: 'Habits' }} hint={parent ? `It goes inside ${parent.name}.` : undefined} />
	<NewOnPhone areas={data.areas} copies={copyable} inside={parent} {carried} journal={!off('journal')} />
{:else if byHand}
	<TitleLine
		title={data.copiedFrom ? `Copy of ${data.copiedFrom}` : data.make ? `New ${data.make}` : 'New habit'}
		back={{ href: '/habits', label: 'Habits' }}
		hint={parent ? `It goes inside ${parent.name}.` : data.fromTask ? `It starts with ${data.fromTask.name} under What you do.` : undefined}
	/>
	<ByHand bind:name={h.name} placeholder={exList(data.make ? 'collection' : newKind === 'stop' ? 'breakHabit' : newKind === 'track' ? 'tracker' : 'habitShort', 2, 'by-hand')} ask="What kind is it?" options={newKinds} value={newKind} onpick={pickKind} act="Start tracking" doing="Starting…" make={startByHand} />
{:else if mode === 'choose'}
	<TitleLine title="New habit" back={{ href: '/habits', label: 'Habits' }} hint={parent ? `How do you want to start? It goes inside ${parent.name}.` : 'How do you want to start?'} />
	<ul class="list start-ways">
		<!-- Said in a line, as on Today: started at once, with Undo and Open it in the band. Not inside a group: it starts on its own. -->
		{#if !parent}<li class="card say-card"><Box question="What do you want to track?" areas={data.areas} /></li>{/if}
		{#if !parent}<li><a class="card" href="/gallery"><strong>Pick a ready-made habit</strong><div class="muted meta">Ready-made habits to build, track or break, with their Tasks and days set. Adjust any of it after.</div></a></li>{/if}
		<li><a class="card" href="?mode=guided{carried}"><strong>Build it step by step</strong><div class="muted meta">Four short steps, each with a line on what it does: what it is, its days, when and where, and a check.</div></a></li>
		{#if copyable.length}
			<li class="card">
				<strong>Copy one of my habits</strong>
				<div class="chips">
					{#each copyable as x (x.id)}<a class="button" href="?from={x.id}{parent ? `&parent=${parent.id}` : ''}">{x.name}</a>{/each}
				</div>
			</li>
		{/if}
		<li class="card">
			<strong>Make a group or routine</strong>
			<div class="muted meta">
				A habit that holds other habits. A group is done when enough of them are; a routine has days of its own, and Done on it marks the ones inside.
				{#if parent?.routine}{parent.name} is a routine, so a group can't go inside it for now.{/if}
			</div>
			<div class="chips">
				{#if !parent?.routine}<a class="button" href="?make=group{carried}">A group</a>{/if}
				<a class="button" href="?make=routine{carried}">A routine</a>
			</div>
		</li>
		<li><a class="card" href="?mode=full{carried}"><strong>Start blank in the full editor</strong><div class="muted meta">Every option on one page.</div></a></li>
		{#if !data.hidden.includes('journal')}
			<li><a class="card" href="/journal?setup"><strong>Start a daily journal</strong><div class="muted meta">A few lines each evening with a prompt, a mood to chart, and an optional day note on Today.</div></a></li>
		{/if}
	</ul>
	<p class="muted meta">You can skip this choice in <a href="/settings#newhabits">Settings</a>.</p>
{:else}
<TitleLine
	title={data.isNew ? (data.copiedFrom ? `Copy of ${data.copiedFrom}` : 'New habit') : h.name || 'Habit'}
	back={{ href: '/habits', label: 'Habits' }}
	hint={folded ? phoneHint : data.isNew ? (data.fromTask && build ? `It starts with ${data.fromTask.name} under What you do.` : undefined) : `${now.days && build ? now.days : now.limit} ${heldIds.length ? 'A change isn’t saved yet.' : ''}`.trim()}
	first={folded && data.slipping ? [{ label: slipWay(data.slipping.limited), onselect: () => slipSheet?.show() }] : []}
	more={menu}
	state={folded && (sections.length > 1 || h.variants.some((v) => v.slots.length > 1)) ? { label: 'Arrange', pressed: arranging, onchange: (on) => (arranging = on), hint: 'Drag ⠿ to move a part or a Task.' } : undefined}
/>
{#if !data.isNew}<RecordTabs habit={data.id} at="details" />{/if}
{#if folded}
	<!-- A phone's page says what it is by its parts: no tour and no tips over them. That it was just made, the band says. -->
{:else if typeof data.justAdded === 'string' && !addedSeen}
	<div class="notice" role="status">
		<span class="notice-text">Made {h.name}. {build ? 'It is on Today when it is due.' : 'Its counter is on Today.'} Anything here can still be changed.</span>
		<span class="notice-acts"
			>{#if isGroupKind || ruleShown}<a class="quiet" href="/habits/new?parent={data.id}">+ New habit inside</a>{/if}<a class="quiet" href="/habits/new?from={data.id}">Add another like it</a><button type="button" class="quiet" onclick={() => (addedSeen = true)}>Got it</button></span
		>
	</div>
{:else if !data.isNew}
	<Tour id="habit-page" />
{:else if mode === 'full'}
	<Hint id="habit-lines" />
{/if}

{#if data.archived}
	<form method="POST" action="?/unarchive" class="notice" use:enhance>
		<span class="notice-text">{data.deleteAfter ? `Deleted. It goes for good with its logs on ${goneAt(data.deleteAfter)}.` : 'This habit is archived: hidden from Today, with its history kept.'}</span>
		<span class="notice-acts"><button class="quiet">{data.deleteAfter ? 'Put back' : 'Unarchive'}</button></span>
	</form>
{/if}
{#if elsewhere}
	<div class="notice" data-tone="warn" role="alert">
		<span class="notice-text">{LINES[elsewhere.id].label} changed on another device{Object.keys(elsewhere.moved).length ? `: ${say({ ...base, ...elsewhere.moved } as HabitForm)[elsewhere.id] ?? ''}` : ''}. Yours isn't saved.</span>
		<span class="notice-acts"><button type="button" class="quiet" onclick={showTheirs}>Show it</button><button type="button" class="quiet" onclick={keepMine}>Keep mine</button></span>
	</div>
{/if}
{#if cameBack && heldIds.length}
	<div class="notice"><span class="notice-text">Your change from {cameBack} is back. It isn't saved yet.</span><span class="notice-acts"><button type="button" class="quiet" onclick={() => (forgetHeld(), onreset())}>Discard</button></span></div>
{/if}
{#if data.fixed.length}
	<div class="notice"><span class="notice-text">Some options on this habit blocked each other, so they read differently here: {data.fixed.join('; ')}.</span></div>
{/if}

{#if folded}
	{@render phonePage()}
{:else if !data.isNew}
	{@render lines()}
	{#if !build || !isGroupKind}{@render linkPart()}{/if}
{:else}
<form method="POST" action="?/save" class="stack" id="habit-form" {@attach keepEnter} use:enhance={keepOnError}>
	<input type="hidden" name="payload" value={payload} />

	{#if mode === 'guided'}
		<ol class="steps" aria-label="Steps" bind:this={stepList}>
			{#each guidedSteps as g, gi (g)}
				<li class:on={gi === step} class:done={gi < step}><button type="button" class="link" aria-current={gi === step ? 'step' : undefined} onclick={() => goStep(gi)} aria-disabled={gi > step && !canNext ? 'true' : undefined}>{gi + 1}. {g}</button></li>
			{/each}
		</ol>

		{#if step === 0}
			<Hint id={build ? 'habit-guided-what' : 'habit-guided-break'} />
			<label>What's the habit called? <input bind:this={nameBox} bind:value={h.name} placeholder="{build ? exList('habitShort', 3, 'guided') : exList('breakHabit', 2, 'guided')}" maxlength="120" required aria-describedby={nameFirst && !h.name.trim() ? 'guided-name-first' : undefined} /></label>
			{#if nameFirst && !h.name.trim()}<p class="error meta" id="guided-name-first" role="alert">Name it first: the other steps are about it.</p>{/if}
			{@render typePart()}
			{@render areaPart()}
			{#if build}
				{@render insidePart()}
				{#if !isGroupKind}
					<h2>What you do</h2>
					<p class="muted meta">Leave it empty for a habit you just tick off.</p>
					{@render whatYouDo()}
					{@render issueLines('what')}
				{/if}
			{:else}
				{@render startField()}
			{/if}
		{:else if step === 1 && build}
			<Hint id="habit-guided-days" />
			<h2>{tracker ? 'Which days does it ask?' : 'Which days?'}</h2>
			{@render schedulePart()}
			{#if isGroupKind && h.variants.some((v) => v.slots.length)}<p class="meta">A group has no Tasks of its own, so the ones under What you do aren’t kept.</p>{/if}
			{@render issueLines('days')}
		{:else if step === 1}
			<Hint id="habit-guided-instead" />
			<h2>What counts as a slip</h2>
			{@render meansPart()}
			<h2>When the urge comes</h2>
			{@render insteadPart()}
			<h2>Feelings</h2>
			{@render feelingsPart()}
		{:else if step === 2 && build}
			<Hint id="habit-guided-when" />
			<h2>When and where</h2>
			<p class="muted">Optional. A clear time and place make a habit easier to start.</p>
			{@render cuePart()}
			{#if !isGroupKind}{@render remindPart()}{/if}
			{@render issueLines('when')}
		{:else if step === 2}
			<Hint id="habit-guided-limit" />
			<h2>Quit or cut down</h2>
			{@render limitPart()}
			{@render issueLines('limit')}
			{#if !off('cost')}
				<h2>Cost</h2>
				<label class="check"
					><input type="checkbox" class="pick" checked={!!h.cost} onchange={(e) => (h.cost = e.currentTarget.checked ? { amount: 1, unit: myCurrency(), perDay: null } : null)} /> Count what slips cost, and what staying clear saves</label
				>
				{@render costPart()}
			{/if}
		{:else}
			<h2>Check</h2>
			<div class="card stack">
				<div><strong>{h.name || 'Unnamed habit'}</strong> · {checkKind}</div>
				{#if build}
					<div>{tracker ? describeAsks(schedule) : describeSchedule(schedule, parent ?? undefined, h.variants)}.</div>
					{#if isGroupKind}
						<div class="muted meta">Its days come from the habits inside it.</div>
					{:else}
						<div class="muted meta">{checkTasks || 'Nothing to fill in: you just tick it off.'}</div>
					{/if}
					{#if intention}<div class="intention">{intention}</div>{/if}
					{#if scored}<div class="muted meta">Streak: {now.streak}</div>{/if}
				{:else}
					<div class="muted meta">{h.limit ? `Limit: ${now.limit}` : 'Counts the days since the last slip.'}</div>
					{#if now.instead}<div class="muted meta">Instead: {now.instead}</div>{/if}
					{#if h.cost}<div class="muted meta">Cost: {now.cost}</div>{/if}
				{/if}
			</div>
			<Hint id={nextHint} />
			{#if scored && !isGroupKind && !off('levels')}
				<label class="check"><input type="checkbox" class="pick" bind:checked={h.levels.enabled} /> Start small: an easy Minimum that still counts</label>
				{#if h.levels.enabled}<label>Minimum <input bind:value={h.levels.minimum} placeholder={exLevels()[0]} maxlength="120" /></label>{/if}
			{/if}
			{#if !isGroupKind}<label class="check"><input type="checkbox" class="pick" bind:checked={pinned} /> In the app icon's menu (long-press the icon{build ? '' : '; a tap logs a slip'})</label>{/if}
		{/if}

		{#if form?.error}<p class="error save-error" role="alert">{form.error}</p>{/if}
		<div class="actions-bar l-stack">
			<div class="l-cluster">
				{#if step < guidedSteps.length - 1}
					<button type="button" class="primary" onclick={() => goStep(step + 1)} aria-disabled={canNext ? undefined : 'true'}>Next</button>
				{:else}
					<button class="primary">Save habit</button>
				{/if}
				{#if step > 0}<button type="button" onclick={() => goStep(step - 1)}>Back</button>{/if}
			</div>
		</div>
		<p class="muted meta"><button type="button" class="link" onclick={() => (mode = 'full')}>Skip to the full editor</button></p>
	{:else}
		{@render lines()}
		{#if form?.error}<p class="error save-error" role="alert">{form.error}</p>{/if}
		<div class="actions-bar l-stack">
			<div class="l-cluster">
				<button class="primary">Save habit</button>
				<a class="button" href="/habits">Cancel</a>
			</div>
		</div>
	{/if}
</form>
{/if}

{#if !data.isNew && !folded && h.direction === 'build' && mode === 'full'}
	<GroupHeading title="Pauses" />
	<section class="card stack" id="pause">{@render pausePart()}</section>
{/if}
{/if}

<style>
	p {
		margin: 0;
	}
	/* Sections stand apart as their headings did on the page itself. */
	.new-lines {
		margin-block-start: var(--space-section);
	}
	:global(.elist.sections) {
		--gap: var(--space-section);
		margin-block-start: var(--space-section);
	}
	/* The ways to start float, a row's gap (16) above the line under them, so their shadows have room. */
	.start-ways {
		margin-block-end: var(--space-group);
	}
	.lead {
		margin-block-end: var(--space-inline);
	}
	.blocked,
	.pin {
		margin-block: var(--space-group) var(--space-inline);
	}
	/* On a phone: the two pages about how it goes, side by side under it, then the parts. */
	.goes-on {
		display: grid;
		grid-template-columns: repeat(2, minmax(0, 1fr));
		gap: var(--space-inline);
		margin-block: var(--space-inline) var(--space-section);
	}
	.goes-on > a,
	.add-line {
		min-block-size: var(--target-touch);
	}
	.add-line {
		margin-block-start: var(--space-group);
	}
	.su-variant {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
		padding-inline: var(--space-group) var(--space-tight);
	}
	.su-variant > strong {
		flex: 1;
		min-inline-size: 0;
		overflow-wrap: anywhere;
	}
	.add-more {
		margin-block: var(--space-section) var(--space-group);
	}
	.variant {
		margin-block-end: var(--space-inline);
		border: 1px solid var(--line);
		border-radius: var(--radius-card);
	}
	.variant > .card {
		display: flex;
		gap: var(--space-inline);
		align-items: center;
		border: 0;
		border-bottom: 1px solid var(--line);
		border-radius: var(--radius-card) var(--radius-card) 0 0;
	}
	.variant > .card > .content {
		flex: 1;
	}
	.variant > .card > .verb {
		position: relative;
	}
	/* The floating Variants keep a row's gap (16) to the button under them, so their shadows have room. */
	.after-floats {
		margin-block-start: var(--space-inline);
	}
	.variant > .shelf:first-child {
		border-radius: calc(var(--radius-card) - 1px);
	}
	.su-slot {
		padding: var(--space-inline) var(--space-group);
	}
	/* The name keeps 5rem; with less left beside it (200% text, a narrow phone) the verbs go under it, at the end. */
	.su-slot-head {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		justify-content: flex-end;
		gap: var(--space-tight) var(--space-inline);
		min-height: var(--target-min);
	}
	.su-slot-head .grow {
		flex: 1 1 5rem;
		min-width: 0;
		overflow-wrap: anywhere;
		font-weight: 600;
	}
	.su-slot-head .slot {
		width: var(--handle-slot);
		display: flex;
	}
	.su-slot-words,
	.su-slot-body {
		margin-inline-start: calc(var(--handle-slot) + var(--space-inline));
	}
	.su-slot-body {
		padding-block: var(--space-inline);
	}
	.su-slot-add {
		padding: var(--space-inline) var(--space-group);
	}
	.intention {
		font-style: italic;
		margin: var(--space-tight) 0;
	}
	.targets {
		width: 100%;
		border-collapse: collapse;
	}
	.targets th {
		text-align: left;
		font-size: var(--font-size-chip);
		color: var(--ink-muted);
		font-weight: 500;
	}
	.targets td {
		padding: var(--space-tight) var(--space-tight) var(--space-tight) 0;
		font-size: var(--font-size-label);
	}
	.steps {
		display: flex;
		gap: var(--space-group);
		list-style: none;
		padding: 0;
		margin: 0 0 var(--space-inline);
		flex-wrap: wrap;
	}
	.steps li button {
		color: var(--ink-muted);
	}
	.steps li.on button {
		color: var(--ink);
		font-weight: 600;
	}
	.newtask {
		border-color: var(--accent);
	}
	/* The box in its card takes the card's padding, not a margin of its own. */
	.say-card :global(.ob-box) {
		margin-block: 0;
	}
	/* Today's suggestion stands under the line it answers. */
	.raise-now-ask {
		margin-block: var(--space-group);
	}
</style>
