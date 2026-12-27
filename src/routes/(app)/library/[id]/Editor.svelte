<script lang="ts">
	// A Task's page: every line reads as what it is and opens where it stands, and what it has logged is charted under them.
	// On a phone it starts with how it goes, and all of it is folded under that, as on a habit's page.
	import { keepEnter } from '#lib/keep-enter.ts';
	import { ex, exList, turnNow } from '#lib/turn.svelte.ts';
	import { pick as turnPick } from '#lib/examples.ts';
	import { TASK_REST_LINES } from '#lib/hints/task.ts';
	import Hint from '#lib/ui/Hint.svelte';
	import { retireHint, seenHints } from '#lib/hints-client.svelte.ts';
	import Segmented from '#lib/ui/Segmented.svelte';
	import CollectionChips from './CollectionChips.svelte';
	import { metricTypes } from '#lib/metric-types.ts';
	import CardGrid from '#lib/stats/ui/CardGrid.svelte';
	import { onDestroy, tick, untrack, type Snippet } from 'svelte';
	import { beforeNavigate, goto, refreshAll } from '$app/navigation';
	import { page } from '$app/state';
	import { deserialize, type ActionResult, type SubmitFunction } from '$app/forms';
	import type { ActionData, PageData } from './$types';
	import ByHand from '#lib/detail/ByHand.svelte';
	import SaidLine from '#lib/detail/SaidLine.svelte';
	import SaidSheet from '#lib/detail/SaidSheet.svelte';
	import SheetPart from '#lib/ui/SheetPart.svelte';
	import SheetPick from '#lib/ui/SheetPick.svelte';
	import TaskGoes from '#lib/detail/TaskGoes.svelte';
	import { chartName, taskGoes } from '#lib/detail/task-goes.ts';
	import * as W from '#lib/detail/words.ts';
	import Markdown from '#lib/Markdown.svelte';
	import { insteadLine } from '#lib/log/places.ts';
	import { shortDay } from '#lib/stats/format.ts';
	import EditableList from '#lib/ui/EditableList.svelte';
	import FoldLine from '#lib/ui/FoldLine.svelte';
	import Sheet from '#lib/ui/Sheet.svelte';
	import WayGroups from '#lib/ui/WayGroups.svelte';
	import { readPhone } from '#lib/wide.ts';
	import { focusOn, rowOf } from '#lib/ui/focus.ts';
	import TitleLine from '#lib/ui/TitleLine.svelte';
	import GroupHeading from '#lib/ui/GroupHeading.svelte';
	import type { Way } from '#lib/ui/MenuButton.svelte';
	import { dismiss, postAction, runAction, showError, showToast, undoWith } from '#lib/toast.svelte.ts';
	import { enhance } from '#lib/enhance.ts';
	import { deleteHere, goneAt } from '#lib/undelete.ts';
	import { noteDefaults, rowWords, sameDayFor, type MetricForm, type TaskForm } from '#lib/forms.ts';
	import { TASK_CHILDREN, takeAddedElsewhere } from '#lib/child-sets.ts';
	import { knownAfter, ordered } from '#lib/known.ts';
	import NoteBox from '#lib/NoteBox.svelte';
	import OptionList from '#lib/OptionList.svelte';
	import { defaultStep, fieldsSaid, fixedType, freshFields, metricsFromType, typeFromTask, typeSaveTarget, type TaskType } from '#lib/task-types.ts';
	import { PACKS } from '#lib/packs.ts';
	import { blocked } from '#lib/rules/core.ts';
	import { checkTask, checkTaskPast, metricPast, metricRules, readyToSave, taskRules, unfinishedMetric } from '#lib/rules/task.ts';
	import { allowedNow, lockedNow } from '#lib/rules/history.ts';
	import type { UnitChoice } from '#lib/units.ts';
	import { units } from '#lib/units-here.ts';
	import { groups } from '#lib/groupings-here.ts';
	import { promptFor } from '#lib/journal.ts';
	import AreaChips from '#lib/ui/AreaChips.svelte';

	let {
		data,
		form,
		openLines = [],
		onreset
	}: {
		data: PageData;
		form: ActionData;
		openLines?: string[];
		/** Start over from what the server has, with these lines open, and focus on the first of `focus` there when it fell. */
		onreset: (open?: string[], focus?: string[]) => unknown;
	} = $props();
	/** Areas made from the Area line, until the page's data has them. */
	let madeAreas = $state<{ id: string; name: string }[]>([]);
	/** Collections made from the Collections line, and Library Tasks made from the parts picker, likewise. */
	let madeCollections = $state<PageData['collections']>([]);
	let madeTasks = $state<PageData['library']>([]);
	let alive = true;
	onDestroy(() => (alive = false));
	const phone = readPhone();
	/** On a phone the page is how it goes and folded parts. */
	const folded = $derived(phone.current && !data.isNew);
	/** There a new Task is given its name and what it logs, and its page opens for the rest (ByHand). */
	const byHand = $derived(phone.current && data.isNew);

	// The editor works on a local copy; the whole thing is sent as JSON on save.
	let t = $state<TaskForm>(untrack(() => structuredClone(data.task)));
	let newTag = $state('');

	// Conflict rules (src/lib/rules): what is blocked right now, and why.
	const restBlock = $derived(blocked(taskRules, t, 'restTimerEnabled', undefined));
	const quickBlock = (m: MetricForm) => blocked(metricRules, m, 'quick', undefined);
	const prefillBlock = (m: MetricForm) => blocked(metricRules, m, 'prefill', undefined);
	const longBlock = (m: MetricForm) => blocked(metricRules, m, 'long', undefined);
	const repeatsBlock = (m: MetricForm) => blocked(metricRules, m, 'repeats', undefined);
	const today = new Date().toISOString().slice(0, 10);

	// History policies (src/lib/rules/history.ts): what an edit may do to data already logged.
	let unitChoices = $state<Record<string, UnitChoice>>({});
	/** Fields taken off with logs kept, and put back on this visit: checked against what they were, as the server does. */
	const putBack = $derived(data.archivedFields.filter((a) => t.metrics.some((m) => m.id === a.id)));
	const past = $derived(data.isNew ? null : checkTaskPast({ ...data.task, metrics: [...data.task.metrics, ...putBack] }, t, data.logged, units(), unitChoices));
	/** The ones still off, each with Put back. */
	const takenOff = $derived(data.archivedFields.filter((a) => !t.metrics.some((m) => m.id === a.id)));
	/** Put a field back as it was, with its id: its logs line up again, and the line saves it with Undo in the band. */
	function bringBack(m: MetricForm) {
		t.metrics.push(structuredClone($state.snapshot(m)) as MetricForm);
		void focusOn(`${rowOf(m.id)} button[aria-expanded]`);
	}
	const isLogged = (id: string) => data.logged.metrics.includes(id);
	/** A part with anything logged under it: removing it archives it, so past logs keep their place. */
	const partLogged = (id: string) => data.logged.parts.includes(id);
	const library = $derived([...data.library, ...madeTasks.filter((m) => !data.library.some((l) => l.id === m.id))]);
	const choiceOf = (id: string) => library.find((l) => l.id === id);
	const numericType = (type: string) => type === 'number' || type === 'count' || type === 'duration';
	let addPart = $state('');
	function addLibraryPart(taskId: string) {
		if (!taskId) return;
		const id = crypto.randomUUID();
		t.parts.push({ kind: 'task', id, taskId, sets: null, targets: {}, minTargets: {}, stretchTargets: {} });
		addPart = '';
		retireHint('task-parts');
		void focusOn(`${rowOf(id)} a`);
	}
	/** A new step, with focus in its name: typing goes there, not to the button again. */
	function addStep() {
		const id = crypto.randomUUID();
		t.parts.push({ kind: 'step', id, name: '' });
		retireHint('task-parts');
		void focusOn(`${rowOf(id)} input`);
	}
	function setPartTarget(map: Record<string, number>, id: string, v: string) {
		if (v === '' || !Number.isFinite(Number(v))) delete map[id];
		else map[id] = Number(v);
	}
	/** Sets on this Task repeat what's inside it, unless it has fields of its own logged per set. */
	const roundsHere = $derived(t.parts.length > 0 && !t.metrics.some((m) => m.repeats));
	const savedMetric = (id: string) => data.task.metrics.find((x) => x.id === id) ?? data.archivedFields.find((x) => x.id === id);
	/** New fields whose "A second quick log the same day" was picked by hand: the rest follow their name and unit. */
	const sameDayPicked = new Set<string>();
	/** New fields whose "Start with" was picked by hand: a text field otherwise starts blank (a link is never yesterday's). */
	const prefillPicked = new Set<string>();
	$effect(() => {
		for (const m of t.metrics) {
			if (savedMetric(m.id)) continue;
			if (!sameDayPicked.has(m.id) && !m.repeats) m.sameDay = sameDayFor(m);
			if (!prefillPicked.has(m.id) && m.type === 'text') m.prefill = 'blank';
		}
	});
	/** May this field switch to `type` now? Logged numbers can only become another kind of number. */
	const typeOk = (m: MetricForm, type: string) => {
		const was = savedMetric(m.id);
		return !was || allowedNow(metricPast, 'type', isLogged(m.id), was.type, type);
	};
	const typeLocked = (m: MetricForm) => (savedMetric(m.id) ? lockedNow(metricPast, 'type', isLogged(m.id)) : null);
	const repeatsLocked = (m: MetricForm) => (savedMetric(m.id) ? lockedNow(metricPast, 'repeats', isLogged(m.id)) : null);
	const unitEdit = (m: MetricForm) => past?.units.find((u) => u.metricId === m.id) ?? null;
	/** 100 kg as lb, for the "convert" choice: two decimals are enough to read. */
	const sample = (f: number) => Math.round(100 * f * 100) / 100;
	// Only choices for unit changes still in the form are sent.
	const unitsPayload = $derived(
		JSON.stringify(Object.fromEntries((past?.units ?? []).filter((u) => u.choice).map((u) => [u.metricId, u.choice])))
	);
	/** Numbers per option are on while any option has one. */
	const scored = (m: MetricForm) => Object.keys(m.scores).length > 0;
	function toggleScores(m: MetricForm, on: boolean) {
		// A falling scale by default: the first option is the best (Great = 5 ... Bad = 1).
		m.scores = on ? Object.fromEntries(m.choices.map((c, i) => [c.id, m.choices.length - i])) : {};
		// With no numbers there is no lower one to be better.
		if (!on) m.better = null;
	}
	/** Set or clear the number of option `c` (its id). */
	function setScore(m: MetricForm, c: string, v: string) {
		const n = Number(v);
		const next = { ...m.scores };
		if (v === '' || !Number.isFinite(n)) delete next[c];
		else next[c] = n;
		m.scores = next;
	}
	let newLevel = $state<number | null>(null);
	/** The levels on a list, strongest first as Settings shows them, with the one it has even when that is off the list. */
	const onList = (levels: { id: number; name: string; off?: boolean }[], has = 0) => levels.filter((l) => !l.off || l.id === has);
	const levelsOf = (tag: string, has = 0) => onList(groups().of(tag).levels, has);
	/** The tag being typed as the account spells it, when it has it in any case: "core" joins "Core". */
	const knownTag = $derived(data.allTags.find((x) => x.toLowerCase() === newTag.trim().toLowerCase()) ?? null);
	/** Several groupings: a new tag is put in the one picked; one already there stays in its own. */
	const groupings = $derived(groups().groupings);
	let newGroup = $state('');
	const groupNow = $derived(knownTag ? groups().of(knownTag) : (groupings.find((g) => g.id === newGroup) ?? groupings[0]));
	const newLevels = $derived(onList(groupNow.levels));
	const levelNow = $derived(newLevels.some((l) => l.id === newLevel) ? newLevel! : (newLevels[Math.floor(newLevels.length / 2)]?.id ?? 1));
	let tagProblem = $state('');

	/** The kinds of field, each with what it is for; the examples turn between visits. */
	const typeLabels: Record<string, string> = {
		number: `Number (any decimal, such as ${ex('numberThing')})`,
		count: `Count (whole numbers, such as ${ex('countThing')})`,
		duration: 'Duration (minutes, hours or seconds)',
		checkbox: 'Checkbox (done?)',
		choice: 'Choice (pick one)',
		text: 'Text (a word or a journal entry)'
	};

	async function addTag() {
		const typed = newTag.trim();
		if (!typed) return;
		const name = knownTag ?? typed;
		const at = t.tags.findIndex((g) => g.name.toLowerCase() === name.toLowerCase());
		// Already on it: its level is what can change, so focus goes there.
		if (at >= 0) return void focusOn(`#tag-level-${at}`);
		tagProblem = '';
		// A new name in a grouping other than the first is made there first; the Task then links it by name.
		if (!knownTag && groupings.length > 1 && groupNow.id !== groupings[0].id) {
			const r = await runAction<{ name: string }>('?/tagIn', { name, grouping: groupNow.id });
			if (!r.ok || !r.data) return void (tagProblem = r.error ?? `${name} isn’t added: the app can’t be reached. Try again.`);
			void refreshAll();
		}
		t.tags.push({ name, level: levelNow });
		retireHint('task-tags');
		newTag = '';
	}

	function addMetric(preset?: Partial<MetricForm>) {
		const id = crypto.randomUUID();
		openFields[id] = true;
		retireHint('task-fields-empty');
		t.metrics.push({
			id,
			name: '',
			type: 'number',
			unit: '',
			repeats: false,
			choices: [],
			prefill: 'last',
			step: null,
			required: false,
			quick: true,
			...noteDefaults(),
			...preset
		});
		void focusOn(`${rowOf(id)} input`);
	}

	/** Start from a Task type: its fields replace the current ones, and Undo in the band puts them back. */
	let typeKey = $state('');
	/** The type a chip being pointed at or focused stands for: its description shows before it is picked. */
	let peek = $state('');
	const typeSaid = $derived(data.types.find((x) => x.key === (peek || typeKey))?.description ?? '');
	function applyType(type: TaskType) {
		const was = { metrics: $state.snapshot(t.metrics), restTimerEnabled: t.restTimerEnabled, rowOne: t.rowOne, rowMany: t.rowMany, betweenName: t.betweenName };
		const key = typeKey;
		typeKey = type.key;
		t.metrics = metricsFromType(type, units());
		t.restTimerEnabled = type.restTimerEnabled;
		Object.assign(t, rowWords(), type.words);
		// A saved Task says it in the band itself, with its own Undo, once the line saves. The card goes once it has fields,
		// so the focus moves to the line that now says them, never to the page.
		if (!data.isNew) {
			retireHint('task-type-start');
			if (!t.metrics.length) return;
			// On a phone the part they are in opens, and no sheet comes up by itself.
			opened[folded ? 'part-logs' : 'fields'] = true;
			return void focusOn('#line-fields :is(.fold, .su-open)');
		}
		const replaced = was.metrics.filter((m) => m.name.trim()).length;
		showToast(`Fields from ${type.name}${replaced ? `, in place of ${replaced} of yours` : ''}.`, () => {
			if (!alive) return 'The new Task was left, so there is nothing to put back.';
			Object.assign(t, was);
			typeKey = key;
		});
	}

	// Save these fields as a type: a new one, or in place of one of one's own.
	let typeName = $state('');
	let typeReplace = $state('');
	let typeOpen = $state(false);
	let typeProblem = $state('');
	const unnamedField = $derived(t.metrics.some((m) => !m.name.trim()));
	/** Why a type keeps its fields: a plain one, or a pack's. Only one's own can be saved over. */
	const fixed = (key: string) => fixedType(key, PACKS);
	const mineTypes = $derived(data.types.filter((x) => !fixed(x.key)));
	const replaceName = $derived(mineTypes.find((x) => x.key === typeReplace)?.name ?? '');
	/** Where the fields would go, said before they are sent: in place of one's own of that name, or refused for a name another type has. */
	const typeTarget = $derived(typeName.trim() || typeReplace ? typeSaveTarget(typeName || replaceName, typeReplace || null, data.types, fixed) : null);
	const typeClash = $derived(typeTarget && 'error' in typeTarget ? typeTarget.error : '');
	/** A new type named as one of one's own already is (any case): it is saved in place of that one, said before and after. */
	const sameType = $derived(!typeReplace && typeTarget && 'replaces' in typeTarget && typeTarget.replaces ? (mineTypes.find((x) => x.key === typeTarget.replaces) ?? null) : null);
	const typePayload = $derived(JSON.stringify({ replace: typeReplace || null, type: typeFromTask(typeName || replaceName, t) }));
	let typing = $state<Sheet>();
	async function openTypeSave() {
		if (folded) typing?.show();
		else typeOpen = true;
		await tick();
		document.getElementById('type-name')?.focus();
	}
	/** What stops a type from saving, said before it is sent; the server says the rest. */
	const typeSubmit: SubmitFunction = ({ cancel }) => {
		typeProblem = unnamedField
			? 'Name every field first, since a type keeps its fields by name.'
			: !typeName.trim() && !typeReplace
				? 'Give the type a name first.'
				: typeClash;
		if (typeProblem) return cancel();
		return async ({ result, update }) => {
			await update({ reset: false });
			if (result.type !== 'success' || !result.data?.typeSaved) return;
			const { typeSaved: name, key, was } = result.data as { typeSaved: string; key: string; was: TaskType | null };
			retireHint('task-save-type');
			typeName = '';
			typeReplace = '';
			typing?.close();
			const said = was ? `Saved the type ${name} in place of your earlier ${was.name}.` : `Saved the type ${name}. A new Task can start from it.`;
			showToast(said, undoWith(`/library/${TASK}?/undoType`, { payload: JSON.stringify({ key, was }) }));
		};
	};
	/** A new Task, saved: on to its page, where each line saves by itself, with Undo in the band. */
	async function saved({ result, update }: { result: ActionResult; update: (o?: { reset?: boolean }) => Promise<void> }) {
		if (result.type !== 'redirect') return update({ reset: false });
		await onward(result.location);
	}
	async function onward(to: string) {
		const id = /^\/library\/([\w-]+)$/.exec(to)?.[1];
		const name = t.name.trim();
		if (typeKey) retireHint('task-type-start');
		await goto(to);
		if (!id) return;
		const drop = undoWith(`/library/${id}?/delete`, {});
		showToast(
			`Added ${name} to the Library.`,
			async () => {
				if (!(await drop())) return false;
				if (page.url.pathname === `/library/${id}`) await goto('/library');
			},
			undefined,
			// On to a habit that logs it: the new habit starts with this Task in its first Slot.
			{ label: 'Use it in a new habit', run: () => goto(`/habits/new?task=${id}`) }
		);
	}

	const allCollections = $derived([...data.collections, ...madeCollections.filter((m) => !data.collections.some((c) => c.id === m.id))]);
	/** A Collection by its name, or Parent › Child for one inside another. */
	const collectionName = (id: string) => {
		const c = allCollections.find((x) => x.id === id);
		const p = c?.parentId ? allCollections.find((x) => x.id === c.parentId) : null;
		return c ? (p ? `${p.name} › ${c.name}` : c.name) : '';
	};
	const isNumeric = (m: MetricForm) => m.type === 'number' || m.type === 'count' || m.type === 'duration';
	const ago = (d: string) => new Date(d + 'T12:00:00').toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

	// ----- Lines: each saves by itself; what touches logged values waits for its own Save -----

	type Key = keyof TaskForm;
	const LINES: Record<string, { label: string; fields: Key[] }> = {
		name: { label: 'Name', fields: ['name'] },
		fields: { label: 'What you log', fields: ['metrics'] },
		parts: { label: 'Inside this Task', fields: ['parts'] },
		rest: { label: 'Rest', fields: ['restTimerEnabled', 'restTimerSeconds'] },
		words: { label: 'Its words', fields: ['rowOne', 'rowMany', 'betweenName'] },
		notes: { label: 'How to', fields: ['notes'] },
		tags: { label: 'Tags', fields: ['tags'] },
		area: { label: 'Area', fields: ['areaId'] },
		collections: { label: 'Collections', fields: ['collectionIds'] }
	};
	const copy = <T,>(v: T): T => JSON.parse(JSON.stringify(v ?? null));
	let base = $state.raw(untrack(() => copy(data.task)));
	/** A new Task, or a saved one with no fields and nothing logged, can start from a type. */
	const typeCard = $derived(data.isNew || (t.metrics.length === 0 && base.metrics.length === 0 && !data.logged.metrics.length));
	/** What the lines send: a field or step still being typed waits, so a rename beside it still saves. */
	const sent = $derived(data.isNew ? t : readyToSave(t, base));
	const waiting = $derived(
		data.isNew
			? []
			: [
					...t.metrics.filter(unfinishedMetric).map((m) => m.name.trim() || base.metrics.find((x) => x.id === m.id)?.name || 'The new field'),
					...t.parts.filter((p) => p.kind === 'step' && !p.name.trim()).map((p) => (base.parts.find((x) => x.id === p.id) as { name?: string } | undefined)?.name || 'The new step')
				]
	);
	const changedKey = (k: Key) => ordered(sent[k]) !== ordered(base[k]);
	/** Checked as the lines send it, so a field still being typed isn't red: it waits, said quietly. */
	const ruleCheck = $derived(checkTask(sent));
	const edited = $derived(Object.fromEntries(Object.entries(LINES).map(([id, l]) => [id, l.fields.some(changedKey)])));
	/** Fields and steps with logs that this change takes away, by name. */
	const goneFields = $derived(base.metrics.filter((m) => isLogged(m.id) && !t.metrics.some((x) => x.id === m.id)).map((m) => m.name));
	const goneParts = $derived(base.parts.filter((p) => partLogged(p.id) && !t.parts.some((x) => x.id === p.id)));
	const holds = (id: string) => !data.isNew && edited[id] && (id === 'fields' ? (past?.units.length ?? 0) > 0 || goneFields.length > 0 : id === 'parts' ? goneParts.length > 0 : false);
	const effectOf = (id: string) =>
		id === 'fields'
			? [
					goneFields.length ? `${goneFields.join(', ')} ${goneFields.length === 1 ? 'has' : 'have'} logged values. They stay in History and Stats; targets set on ${goneFields.length === 1 ? 'it' : 'them'} in habits go.` : '',
					past?.units.length ? 'What is logged follows the choice above.' : ''
				]
					.filter(Boolean)
					.join(' ')
			: 'It has logs. They keep their place in past logs.';

	let opened = $state<Record<string, boolean>>(untrack(() => Object.fromEntries((data.isNew ? ['name', 'fields', ...openLines] : openLines).map((k) => [k, true]))));
	let added = $state<Record<string, boolean>>({});
	let problems = $state<Record<string, string>>({});
	let saving = $state<Record<string, boolean>>({});
	let elsewhere = $state<{ id: string; moved: Partial<TaskForm> } | null>(null);
	const timers = new Map<string, ReturnType<typeof setTimeout>>();
	const said = new Map<string, { entry: number; was: Partial<TaskForm> }>();
	const pick = (f: TaskForm, keys: Key[]) => Object.fromEntries(keys.map((k) => [k, copy(f[k])])) as Partial<TaskForm>;

	/** Its own, read once: an Undo in the band is pressed on other pages too, where `data` is theirs. */
	const TASK = untrack(() => data.taskId);
	async function send(body: object): Promise<{ status: number; r: { form?: TaskForm; before?: TaskForm; undo?: string; error?: string; moved?: Partial<TaskForm> } } | null> {
		const res = await fetch(`/api/tasks/${TASK}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body), keepalive: true }).catch(() => null);
		return res && { status: res.status, r: await res.json().catch(() => ({})) };
	}
	let onServer = $state.raw(untrack(() => copy(data.task)));
	/** Each line's save under way, so starting over can wait for it. */
	const underway = new Map<string, Promise<unknown>>();
	async function saveLine(id: string) {
		const keys = LINES[id].fields.filter(changedKey);
		clearTimeout(timers.get(id));
		timers.delete(id);
		if (!keys.length) return;
		const held = holds(id);
		if (saving[id]) return void (held || wait(id));
		saving[id] = true;
		const set = pick(sent, keys);
		const was = pick(onServer, keys);
		const sending = send({ set, was, keep: held, units: id === 'fields' ? JSON.parse(unitsPayload) : {} });
		underway.set(id, sending);
		const a = await sending;
		underway.delete(id);
		saving[id] = false;
		if (!a) return void (problems[id] = 'Not saved: the app can’t be reached. It is tried again when you change something here.');
		if (a.status === 409 && a.r.moved) return void (elsewhere = { id, moved: a.r.moved });
		if (!a.r.form || !a.r.before) return void (problems[id] = a.r.error ?? 'Not saved.');
		problems[id] = '';
		base = { ...base, ...set };
		onServer = knownAfter(onServer, set, { before: a.r.before, form: a.r.form }, TASK_CHILDREN);
		keepTheirs(a.r.form, set);
		tell(id, was, a.r.undo);
		if (held) {
			flush();
			return void onreset(Object.keys(opened).filter((k) => opened[k]));
		}
		if (keys.some(changedKey)) wait(id);
	}
	/** Fields and steps added elsewhere since this page loaded, which the server kept: shown here too, so the next change sends them on. */
	function keepTheirs(server: TaskForm, set: Partial<TaskForm>) {
		const mine = $state.snapshot(t) as TaskForm;
		const shown = takeAddedElsewhere(mine, server, [base, set], TASK_CHILDREN);
		if (!shown) return;
		t.metrics = shown.metrics;
		t.parts = shown.parts;
		base = takeAddedElsewhere(base, server, [mine, set], TASK_CHILDREN) ?? base;
	}
	function tell(id: string, was: Partial<TaskForm>, undo?: string) {
		const l = LINES[id];
		const name = t.name;
		if (undo) {
			showToast(`Changed ${l.label.toLowerCase()} of ${name}.`, async () => {
				const r = await fetch('/api/undo', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ id: undo }) }).catch(() => null);
				if (!r?.ok) return r?.status === 409 ? `${name} changed again since, so it is left as it is.` : false;
				await onreset();
				return true;
			});
			return;
		}
		const first = said.get(id);
		if (first) dismiss(first.entry);
		const back = { ...was, ...(first?.was ?? {}) };
		const now = pick(onServer, Object.keys(back) as Key[]);
		const entry = showToast(id === 'name' ? `Renamed to ${name}.` : `Changed ${l.label.toLowerCase()} of ${name}.`, async () => {
			const a = await send({ set: back, was: now });
			if (!a?.r.form) return a?.status === 409 ? `${l.label} changed again since, so it is left as it is.` : false;
			said.delete(id);
			await onreset(Object.keys(opened).filter((k) => opened[k]));
			return true;
		});
		said.set(id, { entry, was: back });
	}
	function wait(id: string) {
		clearTimeout(timers.get(id));
		timers.set(id, setTimeout(() => saveLine(id), 800));
	}
	$effect(() => {
		if (data.isNew) return;
		const ids = Object.keys(LINES).filter((id) => edited[id] && !holds(id));
		void ordered(ids.map((id) => pick(t, LINES[id].fields)));
		untrack(() => ids.forEach(wait));
		// A change that became one to ask about is not sent by a timer from before.
		untrack(() => Object.keys(LINES).filter(holds).forEach((id) => (clearTimeout(timers.get(id)), timers.delete(id))));
	});
	const flush = () => [...timers.keys()].forEach((id) => void saveLine(id));
	beforeNavigate(flush);
	/**
	 * Start over from what is saved, after an action that changed more than a line (archive): each line's change waiting
	 * to be saved is sent first, so the page made anew has it and no save of the old page lands after it. The control
	 * pressed goes with the old page, so focus goes to the first of `focus`.
	 */
	async function startOver(...focus: string[]) {
		await settle();
		for (const w of timers.values()) clearTimeout(w);
		timers.clear();
		await onreset(Object.keys(opened).filter((k) => opened[k]), focus);
	}
	/** Each line's change waiting to be saved is sent, and its answer waited for. */
	async function settle() {
		for (let i = 0; i < 3 && (timers.size || underway.size); i++) {
			flush();
			await Promise.all(underway.values());
		}
	}
	function cancelLine(id: string) {
		Object.assign(t, pick(base, LINES[id].fields));
		unitChoices = {};
		problems[id] = '';
	}
	function keepMine() {
		if (!elsewhere) return;
		onServer = { ...onServer, ...elsewhere.moved };
		const { id } = elsewhere;
		elsewhere = null;
		void saveLine(id);
	}

	const metricWords = (m: MetricForm) =>
		`${m.name || 'A field'}: ${typeLabels[m.type].replace(/ \(.*/, '').toLowerCase()}${m.unit ? ` in ${m.unit}` : ''}${m.type === 'choice' && m.several && !m.repeats ? ' of several' : ''}${m.repeats ? `, each ${t.rowOne}` : ''}`;
	const say = (f: TaskForm): Record<string, string> => ({
		name: f.name,
		fields: f.metrics.length ? W.sentence(f.metrics.map(metricWords).join('. ')) : 'Nothing to fill in: you tick it off.',
		parts: W.listWords(f.parts.map((p) => (p.kind === 'step' ? p.name : (choiceOf(p.taskId)?.name ?? 'A Task'))), 'Nothing inside it.'),
		rest: f.restTimerEnabled ? `${f.restTimerSeconds % 60 ? `${f.restTimerSeconds} s` : `${f.restTimerSeconds / 60} min`} between ${f.rowMany}.` : 'Off.',
		words: `One ${f.rowOne}, several ${f.rowMany}. ${f.betweenName} between them.`,
		notes: W.noteWords(f.notes),
		tags: W.listWords(f.tags.map((g) => `${g.name} ${groups().levelName(g.name, g.level)}`)),
		area: [...data.areas, ...madeAreas].find((a) => a.id === f.areaId)?.name ?? 'None.',
		collections: W.listWords(f.collectionIds.map(collectionName).filter(Boolean), 'In none.')
	});
	const now = $derived(say(t));
	const before = $derived(say(base));
	const shows: Record<string, boolean> = $derived({
		rest: t.restTimerEnabled || base.restTimerEnabled || !!added.rest,
		notes: !!t.notes || !!added.notes,
		tags: t.tags.length > 0 || !!added.tags,
		parts: t.parts.length > 0 || base.parts.length > 0 || !!added.parts
	});
	const words: Record<string, string> = $derived({ rest: `${t.betweenName} between ${t.rowMany}`, notes: 'How to', tags: 'Tags', parts: 'Steps and Tasks inside it' });
	const toAdd = $derived(Object.keys(words).filter((id) => !shows[id] && (id !== 'rest' || !restBlock)));
	function add(id: string) {
		added[id] = true;
		openLine(id);
		if (id === 'rest') t.restTimerEnabled = true;
		// Its + goes away, so focus goes into the line's first control (past a hint's Got it), never to the page.
		tick().then(() => {
			const el = document.getElementById(`line-${id}`);
			el?.scrollIntoView({ block: 'nearest' });
			[...(el?.querySelectorAll<HTMLElement>('.su-body input, .su-body select, .su-body textarea, .su-body button') ?? [])].find((x) => !x.closest('.ob-hint'))?.focus();
		});
	}

	// ----- On a phone: the parts of the page as folded lines, each with what it comes to -----
	type Part = 'times' | 'charts' | 'logs' | 'notes' | 'about';
	/** The lines in each part that show now. Last times and the charts have none, and How to is only its words. */
	const linesIn = $derived<Record<Part, string[]>>({
		times: [],
		charts: [],
		logs: ['fields', ...(t.metrics.some((m) => m.repeats) || t.parts.some((p) => p.kind === 'task') ? ['words'] : []), ...['rest', 'parts'].filter((id) => shows[id])],
		notes: shows.notes ? ['notes'] : [],
		about: ['area', 'collections', ...(shows.tags ? ['tags'] : [])]
	});
	const items = $derived(data.history?.items ?? []);
	const goes = $derived(taskGoes(items, data.task.name));
	/** Its last times as they were logged, where it has rows; every other card is one of its charts. */
	const times = $derived(items.find((i) => i.card.look.chart === 'sessions')?.result?.sessions ?? []);
	const isRecords = (i: (typeof items)[number]) => i.card.look.chart === 'records';
	/** Records first, and each by its own name: whose they are is the page's title. */
	const charts = $derived(
		items
			.filter((i) => i.card.look.chart !== 'sessions')
			.sort((a, b) => Number(isRecords(b)) - Number(isRecords(a)))
			.map((i) => ({ ...i, card: { ...i.card, title: chartName(i.card.title, data.task.name) } }))
	);
	const partTitles = $derived<Record<Part, string>>({ times: 'Last times', charts: charts.some(isRecords) ? 'Records and charts' : 'Charts', logs: 'What you log', notes: 'How to', about: 'About' });
	const parts = $derived((['times', 'charts', 'logs', 'notes', 'about'] as const).filter((p) => (p === 'times' ? times.length : p === 'charts' ? charts.length : linesIn[p].length)));
	/** Open parts stand among the open lines, so they come back with them when the page starts over. */
	const partKey = (p: Part) => `part-${p}`;
	const partOf = (id: string) => parts.find((p) => linesIn[p].includes(id));
	/** What a folded part comes to, in a line. A change in it that isn't saved says so first. */
	function brief(p: Part): string {
		const waits = linesIn[p].find((id) => holds(id) || problems[id]);
		if (waits) return `${LINES[waits].label}: not saved`;
		if (p === 'times') return `${shortDay(times[0].date)} · ${times[0].text}`;
		if (p === 'charts') return charts.map((i) => i.card.title).join(' · ');
		if (p === 'notes') return now.notes || 'Nothing yet';
		if (p === 'about') return [W.bare(now.area), t.tags.map((g) => g.name).join(', ')].filter((x) => x && x !== 'None').join(' · ') || 'Area, Collections and tags';
		if (!t.metrics.length) return t.parts.length ? W.bare(now.parts) : 'Nothing to fill in: you tick it off';
		return `${W.briefWords(t.metrics.map((m) => m.name || 'A field'))}${t.metrics.every((m) => m.repeats) ? `, each ${t.rowOne}` : ''}`;
	}
	/** Open a line: on a phone the part it stands in is open under its sheet. */
	function openLine(id: string) {
		opened[id] = true;
		const p = folded && partOf(id);
		if (p) opened[partKey(p)] = true;
	}
	let adding = $state<Sheet>();
	/** What Add a line offers: the lines this Task doesn't have, each with what it does, and its fields as a type. */
	const addWays = $derived<Way[]>([
		...toAdd.map((id) => ({ label: words[id], value: { rest: 'A countdown on the log screen', notes: 'Shows on the log screen', tags: 'Habits and Stats can pick and split by them', parts: 'Steps to tick off, and Tasks logged with it' }[id], onselect: () => add(id) })),
		...(t.metrics.length ? [{ label: 'Save these fields as a Task type', value: 'A new Task can start from it', onselect: openTypeSave }] : [])
	]);
	const saveTypeWay = $derived<Way[]>(t.metrics.length ? [{ label: 'Save fields as a type…', onselect: openTypeSave }] : []);
	const menu = $derived<(Way | '-')[]>(
		data.isNew
			? byHand
				? []
				: saveTypeWay
			: [
					// On a phone its name has its sheet here, and its fields as a type are in Add a line.
					...(folded ? [{ label: 'Rename', onselect: () => (opened.name = true) }] : []),
					// An archived Task isn't offered to habits until it is back.
					...(data.archived ? [] : [{ label: 'Use in a new habit', href: `/habits/new?task=${data.taskId}` }]),
					{ label: 'Duplicate', action: '?/duplicate' },
					...(folded ? [] : saveTypeWay),
					'-' as const,
					data.archived ? { label: 'Unarchive', action: '?/unarchive' } : { label: 'Archive', onselect: archiveHere },
					{ label: 'Delete', onselect: () => deleteHere('task', data.taskId, t.name, '/library') }
				]
	);
	/**
	 * Archive where it stands: what is still being typed is sent first, so its Undo brings the Task back as it was left.
	 * The page says so, and Undo in the band brings it back. A failure says so in the band, with Retry when no answer came;
	 * its address is whole, since the band outlives the page.
	 */
	async function archiveHere() {
		await settle();
		const name = t.name;
		const r = await runAction(`/library/${TASK}?/archive`, {});
		if (!r.ok) return void showError(r.error ? `${name} is not archived: ${r.error}.` : `${name} is not archived: the app can’t be reached. Try again.`, r.error ? undefined : archiveHere);
		// A Retry pressed in the band on another page, or on another Task, archives it there and leaves that page where it is.
		if (alive) await startOver('.titlebar [aria-haspopup="menu"]');
		else await refreshAll();
		const back = undoWith(`/library/${TASK}?/unarchive`, {});
		showToast(`Archived ${name}. Its logs are kept.`, async () => {
			if (!(await back())) return false;
			// The band loads the page again after an Undo; this Task's page starts over only while it is still the one shown.
			if (alive) await onreset();
		});
	}
	/** Fields whose settings stand open; one just added does. */
	let openFields = $state<Record<string, boolean>>({});
	/** The first field standing open: the one per-field hint stands there, never in each. */
	const firstOpen = $derived(t.metrics.find((m) => openFields[m.id])?.id ?? null);

	/** Once per log, or a value for each row. */
	function setRepeats(m: MetricForm, rows: boolean) {
		m.repeats = rows;
		if (rows) retireHint('task-per-row');
	}
	/**
	 * A field turned into a Choice starts with two options to name. Turned into anything else, options with no name go with
	 * their numbers, so none left hidden keeps it from saving; named ones stay for a switch back.
	 */
	function typeChanged(m: MetricForm) {
		// Better or worse goes with numbers: a field that has none any more drops it.
		if (!isNumeric(m) && !(m.type === 'choice' && scored(m))) m.better = null;
		if (m.type === 'choice') {
			if (!m.choices.length) m.choices = [0, 1].map(() => ({ id: crypto.randomUUID(), name: '' }));
			return;
		}
		const named = m.choices.filter((c) => c.name.trim());
		if (named.length === m.choices.length) return;
		m.choices = named;
		m.scores = Object.fromEntries(Object.entries(m.scores).filter(([k]) => named.some((c) => c.id === k)));
	}
	const namedOptions = (m: MetricForm) => m.choices.filter((c) => c.name.trim()).length;
	/** The first open Choice still short of two options: its hint stands there only. */
	const firstThin = $derived(t.metrics.find((m) => openFields[m.id] && m.type === 'choice' && namedOptions(m) < 2)?.id ?? null);
	/** A few option sets that go together, turning between visits; one tap fills the options with one. */
	const optionSets = exList('optionSet', 3).split(', ');
	function fillOptions(m: MetricForm, set: string) {
		m.choices = set.split(' · ').map((name) => ({ id: crypto.randomUUID(), name }));
		m.scores = {};
		retireHint('task-choice-two');
	}
	/** Each row suggests its own option: a set that goes together, by place. */
	const optionAt = (i: number) => `Such as ${ex('optionSet').split(' · ')[i] ?? ex('option', String(i))}`;
	// A Choice with two named options has done what its hint asks.
	$effect(() => {
		if (t.metrics.some((m) => m.type === 'choice' && namedOptions(m) >= 2)) untrack(() => retireHint('task-choice-two'));
	});
	/** How a row reads with this field after a ×: the field before it first, in their own units. */
	function timesSample(m: MetricForm) {
		const i = t.metrics.indexOf(m);
		const before = t.metrics.slice(0, i).reverse().find((x) => x.repeats && isNumeric(x) && !x.times);
		const n = (v: string, u: string) => (u ? `${v} ${u}` : v);
		return `${n('20', before?.unit ?? '')} × ${n('8', m.unit)}`;
	}
	/** What the closed When logging fold holds, said short. */
	function loggingSaid(m: MetricForm) {
		const num = isNumeric(m);
		const starts = m.type === 'checkbox' || (m.type === 'text' && m.long) ? '' : { last: 'starts from last time', target: 'starts at the target', blank: 'starts blank' }[m.prefill];
		return [
			num && !m.repeats ? (m.sameDay === 'replace' ? 'a second log replaces it' : 'adds up over a day') : '',
			num && m.repeats && m.times ? 'after a ×' : '',
			(num || (m.type === 'choice' && scored(m))) && m.better === 'less' ? 'less is better' : '',
			starts,
			num ? `step ${m.step ?? defaultStep(m.type, m.unit, units())}` : '',
			m.required ? 'required' : '',
			m.quick ? '' : 'not on quick logs'
		]
			.filter(Boolean)
			.join(' · ');
	}

	// Copy fields from another Task: whole, with options, numbers and prompts, under new ids.
	/** Library Tasks with fields to copy; with none, Copy fields from isn't offered. */
	const fieldSources = $derived(data.library.filter((l) => l.metrics.length));
	let copyFrom = $state('');
	let copyProblem = $state('');
	async function copyFields(id: string) {
		if (!id) return;
		const r = await runAction<{ name: string; metrics: MetricForm[] }>('?/fieldsOf', { id });
		if (!r.ok || !r.data) return void (copyProblem = r.error ?? 'The fields aren’t copied: the app can’t be reached. Try again.');
		copyProblem = '';
		copyFrom = '';
		const fresh = freshFields(r.data.metrics);
		const had = $state.snapshot(t.metrics);
		t.metrics = [...t.metrics, ...fresh];
		retireHint('task-fields-empty');
		// The Copy button goes with the pick: the focus moves to the first field copied.
		if (fresh.length) void focusOn(`${rowOf(fresh[0].id)} button[aria-expanded]`);
		if (data.isNew)
			showToast(`Copied ${fresh.length} ${fresh.length === 1 ? 'field' : 'fields'} from ${r.data.name}.`, () => {
				if (!alive) return 'The new Task was left, so there is nothing to put back.';
				t.metrics = had;
			});
	}

	// By hand on a phone: what is written down each time is one answer of a list, a type, fields of one's own or another
	// Task's, and whichever it is can be changed right under it.
	type Logged = Pick<TaskForm, 'metrics' | 'restTimerEnabled' | 'rowOne' | 'rowMany' | 'betweenName'>;
	const NOTHING = 'check';
	const OWN = 'own-fields';
	const COPY = 'copy';
	let logs = $state(NOTHING);
	/** Each answer as it was left: looking at another one loses nothing. */
	const left: Record<string, Logged> = {};
	let fieldsOpen = $state(false);
	let copying = $state<Sheet>();
	let copied = $state('');
	const logged = (): Logged => ({ metrics: $state.snapshot(t.metrics) as MetricForm[], restTimerEnabled: t.restTimerEnabled, rowOne: t.rowOne, rowMany: t.rowMany, betweenName: t.betweenName });
	const logWays = $derived([
		{ value: NOTHING, label: 'Nothing to fill in', note: 'You tick it off' },
		...data.types.filter((x) => x.key !== NOTHING).map((x) => ({ value: x.key, label: x.name, note: x.description || fieldsSaid(x) })),
		{ value: OWN, label: 'Fields of your own', note: 'Name each thing you write down' },
		...(fieldSources.length ? [{ value: COPY, label: 'A copy of another Task', note: 'Its fields, not its logs' }] : [])
	]);
	function pickLogs(way: string) {
		left[logs] = logged();
		logs = way;
		const type = data.types.find((x) => x.key === way);
		typeKey = type?.key ?? '';
		const was = left[way];
		Object.assign(t, was ?? { metrics: type ? metricsFromType(type, units()) : [], restTimerEnabled: !!type?.restTimerEnabled, ...rowWords(), ...type?.words });
		if (was) return;
		if (way === COPY) copying?.show();
		if (way !== OWN) return;
		// The first of one's own is there to be named.
		addMetric();
		fieldsOpen = true;
		void focusOn(`${rowOf(t.metrics[0].id)} .field-body input`);
	}
	async function copyWhole(id: string) {
		const r = await runAction<Logged & { name: string }>('?/fieldsOf', { id });
		if (!r.ok || !r.data) return void (copyProblem = r.error ?? 'The fields aren’t copied: the app can’t be reached. Try again.');
		copyProblem = '';
		const { name, metrics, ...rows } = r.data;
		copied = name;
		Object.assign(t, rows, { metrics: freshFields(metrics) });
	}
	/** What a field still needs before the Task can be made; said in its sheet too, once Make was pressed. */
	const unfinished = $derived.by(() => {
		const m = t.metrics.find(unfinishedMetric);
		return !m ? '' : m.name.trim() ? `${m.name.trim()} needs two options.` : 'A field has no name yet: name it, or remove it.';
	});
	let asked = $state(false);
	/** Made as it stands; what isn't finished opens instead, and says what it needs. */
	async function makeByHand(): Promise<string> {
		if (logs === COPY && !copied) return copying?.show(), 'Pick the Task to copy first.';
		if (unfinished) {
			for (const m of t.metrics.filter(unfinishedMetric)) openFields[m.id] = true;
			asked = fieldsOpen = true;
			return unfinished;
		}
		const r = await postAction('?/save', { payload: JSON.stringify(t), units: unitsPayload }).then(async (x) => deserialize(await x.text())).catch(() => null);
		if (r?.type === 'redirect') return await onward(r.location), '';
		return String((r?.type === 'failure' && (r.data as { error?: string } | undefined)?.error) || 'Not made: the app couldn’t be reached. What you wrote is still here, so press Make this Task again.');
	}
	/** Where the address puts it: an Area, or a Collection ticked by hand. */
	const goesIn = $derived([data.areas.find((a) => a.id === data.task.areaId)?.name, ...data.task.collectionIds.map(collectionName)].filter(Boolean).join(' and '));

	// A new Library Task to go inside this one, by its name.
	let newPart = $state('');
	let partProblem = $state('');
	async function addNewPart() {
		const name = newPart.trim();
		if (!name) return void (partProblem = 'Name the new Task.');
		const r = await runAction<{ id: string; name: string }>('?/quickTask', { name });
		if (!r.ok || !r.data) return void (partProblem = r.error ?? `${name} isn’t added: the app can’t be reached. Try again.`);
		const made = r.data;
		madeTasks = [...madeTasks, { id: made.id, name: made.name, metrics: [], hasParts: false }];
		partProblem = '';
		newPart = '';
		addLibraryPart(made.id);
		const gone = undoWith(`/library/${made.id}?/delete`, {});
		showToast(`Added ${made.name} to the Library; open it to say what it logs.`, async () => {
			if (!(await gone())) return false;
			if (!alive) return;
			t.parts = t.parts.filter((p) => p.kind !== 'task' || p.taskId !== made.id);
			madeTasks = madeTasks.filter((x) => x.id !== made.id);
		});
	}

	/** The line under a new Task's title, at rest; it turns between visits. */
	const restLine = turnPick(TASK_REST_LINES, turnNow(), 'task-title');
	/** Several named fields on a saved Task not made from a type, and no type of one's own yet: worth saving as one. */
	const typeWorth = $derived(!data.isNew && !typeKey && t.metrics.filter((m) => m.name.trim()).length >= 2 && !mineTypes.length);

</script>

<svelte:head><title>{data.isNew ? 'New task' : t.name} · ittracks</title></svelte:head>

{#snippet line(id: string, b: Snippet, lead = false)}
	{@const Line = folded ? SaidSheet : SaidLine}
	<Line
		{id}
		label={id === 'rest' ? t.betweenName : folded && id === 'fields' ? 'Fields' : LINES[id].label}
		words={now[id] || 'Nothing yet.'}
		{...folded ? { row: !['name', 'notes'].includes(id) } : { lead }}
		bind:open={() => !!opened[id], (v) => (opened[id] = v)}
		held={holds(id)}
		was={before[id]}
		effect={holds(id) ? effectOf(id) : ''}
		saving={saving[id]}
		problem={problems[id]}
		onsave={() => saveLine(id)}
		oncancel={() => cancelLine(id)}
	>
		{@render b()}
	</Line>
{/snippet}

{#snippet namePart()}
	<SheetPart name="Name" named={false}>
		<label class="label" for="task-name">Name</label>
		<input id="task-name" bind:value={t.name} placeholder={ex('task')} maxlength="120" required />
	</SheetPart>
{/snippet}
{#snippet areaPart()}
	<SheetPart name="Area" named={false}><AreaChips rows={phone.current} areas={data.areas} bind:value={t.areaId} onadd={(a) => (madeAreas = [...madeAreas, a])} /></SheetPart>
{/snippet}
{#snippet collectionsPart()}
	<SheetPart name="Collections" named={false}><CollectionChips rows={phone.current} collections={data.collections} bind:value={t.collectionIds} onadd={(c) => (madeCollections = [...madeCollections, c])} /></SheetPart>
{/snippet}
{#snippet notesPart()}
	<SheetPart name="How to" named={false}><NoteBox bind:value={t.notes} label="How to" hint="Markdown. Shows as “How to” on the log screen: {ex('howTo')}." /></SheetPart>
{/snippet}
{#snippet tagsPart()}
	<Hint id="task-tags" when={!t.tags.length} />
	<p class="meta muted">Auto-filled slots in a habit pick Tasks by these tags, and Stats can split by them. <a href="/settings#groupings">Groupings and levels</a> are in Settings.</p>
	{#if phone.current && t.tags.length}
		<SheetPart name="Its tags">
			{#each t.tags as g, i (g.name)}
				<div class="sp-line">
					<label for="tag-level-{i}"><span>{g.name}{#if groupings.length > 1}<span class="meta muted"> · {groups().of(g.name).name}</span>{/if}</span>
						<select id="tag-level-{i}" bind:value={g.level} aria-label="Level for {g.name}">{#each levelsOf(g.name, g.level) as l (l.id)}<option value={l.id}>{l.name}</option>{/each}</select></label
					>
					<button type="button" class="icon-button" aria-label="Remove {g.name}" onclick={() => t.tags.splice(i, 1)}><svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" aria-hidden="true"><path d="M6 6l12 12M18 6 6 18" /></svg></button>
				</div>
			{/each}
		</SheetPart>
	{/if}
	{#each phone.current ? [] : t.tags as g, i (g.name)}
		<div class="row">
			<span class="grow">{g.name}{#if groupings.length > 1}<span class="meta muted"> · {groups().of(g.name).name}</span>{/if}</span>
			<select id="tag-level-{i}" bind:value={g.level} aria-label="Level for {g.name}" style="width: auto">
				{#each levelsOf(g.name, g.level) as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			</select>
			<button type="button" class="quiet" aria-label="Remove {g.name}" onclick={() => t.tags.splice(i, 1)}>Remove</button>
		</div>
	{/each}
	<SheetPart name="Add a tag">
	<div class="row">
		<label class="grow"
			>New tag <input bind:value={newTag} list="all-tags" maxlength="40" placeholder={ex('member')}
				onkeydown={(e) => e.key === 'Enter' && (e.preventDefault(), void addTag())} /></label
		>
		{#if groupings.length > 1}
			{#if knownTag}
				<span class="meta muted">In {groupNow.name}</span>
			{:else}
				<label
					>In
					<select bind:value={() => groupNow.id, (v) => (newGroup = v)} style="width: auto">
						{#each groupings as gr (gr.id)}<option value={gr.id}>{gr.name}</option>{/each}
					</select>
				</label>
			{/if}
		{/if}
		{#if phone.current}<label>How much <select bind:value={() => levelNow, (v) => (newLevel = v)}>{#each newLevels as l (l.id)}<option value={l.id}>{l.name}</option>{/each}</select></label>
		{:else}
		<select bind:value={() => levelNow, (v) => (newLevel = v)} aria-label="Level" style="width: auto">
			{#each newLevels as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
		</select>
		{/if}
		<button type="button" onclick={() => void addTag()}>Add{phone.current ? ' this tag' : ''}</button>
	</div>
	{#if tagProblem}<p class="error meta" role="alert">{tagProblem}</p>{/if}
	</SheetPart>
{/snippet}
{#snippet restPart()}
	<SheetPart name="Rest" named={false}>
	<div class="row">
		<label class="grow" style="color: var(--ink)"
			><input type="checkbox" bind:checked={t.restTimerEnabled} disabled={!!restBlock && !t.restTimerEnabled} /> Start a countdown after each {t.rowOne}</label
		>
		{#if restBlock}<p class="muted meta">{restBlock.reason}: pick “For each {t.rowOne}” on a field first.</p>{/if}
		{#if t.restTimerEnabled}
			<label
				>Seconds <input class="w-num" type="number" min="5" max="3600" step="5" bind:value={t.restTimerSeconds} /></label
			>
		{/if}
	</div>
	</SheetPart>
{/snippet}
{#snippet wordsPart()}
	{@const sample = ex('rowWords').split(' · ')}
	<SheetPart name="Its words" named={false}>
	<p class="meta">What this Task calls one row of what you log, and the pause between two. The log, its clock and the messages use them.</p>
	<div class="row">
		<label class="grow">One row <input bind:value={t.rowOne} maxlength="20" placeholder={sample[0]} /></label>
		<label class="grow">Several rows <input bind:value={t.rowMany} maxlength="20" placeholder={sample[1]} /></label>
		<label class="grow">The pause between rows <input bind:value={t.betweenName} maxlength="20" placeholder={sample[2]} /></label>
	</div>
	</SheetPart>
{/snippet}
{#snippet unitMeans(u: NonNullable<ReturnType<typeof unitEdit>>)}
					<p class="muted meta" style="margin: var(--space-tight) 0 0">
						{u.choice === 'convert'
							? 'Every logged value, Slot target and the targets kept with past logs are converted when you save.'
							: u.choice === 'relabel'
								? 'Nothing is converted: 100 stays 100, now read as ' + (u.to || 'no unit') + '.'
								: u.change.kind === 'convertible'
									? 'Pick one to save.'
									: `${u.from || 'No unit'} and ${u.to || 'no unit'} don't convert, so the numbers can only be kept. Pick it to save.`}
					</p>
{/snippet}
{#snippet fieldsPart()}
	<Hint id="task-fields-empty" when={!t.metrics.length && !typeKey && (!typeCard || seenHints().includes('task-type-start'))} />
	<p class="meta">The values you fill in each time.{#if t.metrics.some((m) => m.repeats)}{' '}One logged for each {t.rowOne} gets a value in every {t.rowOne}.{/if}</p>
	<EditableList
		items={t.metrics}
		key={(m) => m.id}
		label={(m) => m.name || 'Field'}
		layout="bare"
		ariaLabel="Fields"
		onmove={(_, order) => (t.metrics = order.map((k) => t.metrics.find((m) => m.id === k)!))}
	>
		{#snippet row(m, ctx)}
			<div class="field-row" class:card={phone.current} class:sheet-part={phone.current}>
				<div class="field-head">
					<span class="slot">{@render ctx.grip?.()}</span>
					<strong class="grow">{m.name || 'New field'}</strong>
					<button type="button" class="quiet" aria-expanded={!!openFields[m.id]} aria-label="{openFields[m.id] ? 'Close' : 'Change'} {m.name || 'the new field'}" onclick={() => (openFields[m.id] = !openFields[m.id])}>{openFields[m.id] ? 'Close' : 'Change'}</button>
					{#if !phone.current}<button type="button" class="quiet" aria-label="{isLogged(m.id) ? 'Archive' : 'Remove'} {m.name || 'the new field'}" onclick={() => (t.metrics = t.metrics.filter((x) => x !== m))}>{isLogged(m.id) ? 'Archive' : 'Remove'}</button>{/if}
				</div>
				{#if !openFields[m.id]}
					<p class="meta field-words">{metricWords(m).replace(/^[^:]*: /, '')}</p>
				{:else}
					<div class="stack field-body">
			<div class="row">
				<label class="grow">Name <input bind:value={m.name} placeholder={ex('field', m.id)} maxlength="120" required /></label>
				<label class="grow"
					>Type
					<select bind:value={m.type} onchange={() => typeChanged(m)}>
						{#each metricTypes as type (type)}<option value={type} disabled={!typeOk(m, type)}>{phone.current ? typeLabels[type].split(' (')[0] : typeLabels[type]}</option>{/each}
					</select>
				</label>
				{#if phone.current && typeLabels[m.type].includes(' (')}<p class="meta type-means">{W.sentence(typeLabels[m.type].split(' (')[1].replace(')', ''))}</p>{/if}
				{#if m.type === 'number' || m.type === 'count' || m.type === 'duration'}
					<label>Unit <input class="w-text" bind:value={m.unit} maxlength="20" placeholder={m.type === 'duration' ? 'min' : m.type === 'count' ? ex('unitCount') : ex('unitNumber')} list="known-units" /></label>
				{/if}
			</div>
			{#if typeLocked(m)}
				<p class="muted meta">
					{isNumeric(m) ? 'Has logged values, so it can only switch between number, count and duration.' : 'Has logged values, so its type is fixed.'}
				</p>
			{/if}
			{#if repeatsLocked(m)}
				<p class="muted meta">Has logged values, so it stays {m.repeats ? `a value for each ${t.rowOne}` : 'one value per log'}.</p>
			{:else if repeatsBlock(m) && !m.repeats}
				<p class="muted meta">One value per log: {repeatsBlock(m)?.reason.toLowerCase()}.</p>
			{:else}
				{#if phone.current}
					<SheetPart name="How often">
						<SheetPick
							label="How often {m.name || 'this field'} is logged"
							value={m.repeats}
							onpick={(v) => setRepeats(m, v)}
							options={[
								{ value: false, label: 'Once per log', note: 'one value for the whole log' },
								{ value: true, label: `For each ${t.rowOne}`, note: `a value in every ${t.rowOne} of a log` }
							]}
						/>
					</SheetPart>
				{:else}
				<div class="l-cluster">
					<Segmented
						label="How often {m.name || 'this field'} is logged"
						options={[
							{ value: 'once', label: 'Once per log' },
							{ value: 'rows', label: `For each ${t.rowOne}` }
						]}
						bind:value={() => (m.repeats ? 'rows' : 'once'), (v) => setRepeats(m, v === 'rows')}
					/>
					<span class="meta muted">{m.repeats ? `A value in every ${t.rowOne} of a log.` : 'One value for the whole log.'}</span>
				</div>
				{/if}
				<Hint id="task-per-row" when={m.id === firstOpen && !(m.type === 'choice' && namedOptions(m) < 2)} />
			{/if}
			{#if unitEdit(m)}
				{@const u = unitEdit(m)!}
				{#if phone.current}
					<SheetPart name="Values it already has, in {u.from || 'no unit'}">
						<SheetPick
							label="Values {m.name || 'this field'} already has"
							value={u.choice}
							onpick={(v) => (unitChoices[m.id] = v!)}
							options={[
								...(u.change.kind === 'convertible' ? [{ value: 'convert' as const, label: 'Convert them', note: `100 ${u.from} becomes ${sample(u.change.factor)} ${u.to}` }] : []),
								{ value: 'relabel' as const, label: 'Keep the numbers', note: `they were already in ${u.to || 'no unit'}` }
							]}
						/>
						{@render unitMeans(u)}
					</SheetPart>
				{:else}
				<fieldset class="card past">
					<legend class="muted">Values {m.name || 'this field'} already has, in {u.from || 'no unit'}</legend>
					{#if u.change.kind === 'convertible'}
						<label style="color: var(--ink)"
							><input type="radio" name="unit-{m.id}" checked={u.choice === 'convert'} onchange={() => (unitChoices[m.id] = 'convert')} /> Convert them: 100 {u.from} becomes {sample(u.change.factor)} {u.to}</label
						>
					{/if}
					<label style="color: var(--ink)"
						><input type="radio" name="unit-{m.id}" checked={u.choice === 'relabel'} onchange={() => (unitChoices[m.id] = 'relabel')} /> Keep the numbers: they were already in {u.to || 'no unit'}</label
					>
					{@render unitMeans(u)}
				</fieldset>
				{/if}
			{/if}
			{#if m.type === 'choice'}
				<SheetPart name="Options">
				{#if !phone.current}<span class="meta muted">Options</span>{/if}
				<OptionList
					bind:options={m.choices}
					used={(id) => data.logged.options.includes(id)}
					label="Option"
					addLabel="Add option"
					placeholderAt={optionAt}
					usedTitle="Picked in past logs: they keep it, and a rename shows there too"
				>
					{#snippet after(o: { id: string; name: string })}
						{#if scored(m)}
							<input class="score" type="number" step="any" value={m.scores[o.id] ?? ''} oninput={(e) => setScore(m, o.id, e.currentTarget.value)} aria-label="Number for {o.name || 'this option'}" />
						{/if}
					{/snippet}
				</OptionList>
				{#if !namedOptions(m)}
					<div class="chips" role="group" aria-label="Fill the options with a set">
						{#each optionSets as set (set)}<button type="button" onclick={() => fillOptions(m, set)}>{set}</button>{/each}
					</div>
				{/if}
				<Hint id="task-choice-two" when={m.id === firstThin} />
				{#if m.choices.length >= 2}
					<label style="color: var(--ink)"
						><input type="checkbox" checked={scored(m)} onchange={(e) => toggleScores(m, e.currentTarget.checked)} /> Give each option a number, so Stats can chart it ({ex('scoreScale')})</label
					>
					{#if scored(m) && isLogged(m.id)}<p class="muted meta">A changed number counts from today on: past days keep the numbers they had.</p>{/if}
					{#if scored(m)}
						<label style="color: var(--ink)"
							><input type="checkbox" checked={m.better === 'less'} onchange={(e) => (m.better = e.currentTarget.checked ? 'less' : null)} /> Less is better: a lower number is the better day in Stats</label
						>
					{/if}
					{#if !m.repeats}
						<label style="color: var(--ink)"
							><input type="checkbox" bind:checked={m.several} /> Can pick several, each with its own minutes: the focus timer shows them as parts to time</label
						>
					{/if}
				{/if}
				</SheetPart>
			{/if}
			{#if m.type === 'text'}
				<SheetPart name="How long">
				<label style="color: var(--ink)"
					><input type="checkbox" bind:checked={m.long} disabled={!!longBlock(m) && !m.long} /> Several lines (Markdown), for a journal entry or a reflection</label
				>
				{#if longBlock(m) && !m.long}<p class="muted meta">{longBlock(m)?.reason}.</p>{/if}
				{#if m.long}
					<label
						>Starter text <span class="meta">(fills each new log, like headings to write under)</span>
						<textarea bind:value={m.starter} rows="3" maxlength="2000" placeholder={ex('starter')}></textarea>
					</label>
					<label
						>Prompts, one per line <span class="meta">(one shows each day and is saved with your answer)</span>
						<textarea
							value={m.prompts.join('\n')}
							oninput={(e) =>
								(m.prompts = e.currentTarget.value
									.split('\n')
									.map((s) => s.trim())
									.filter(Boolean)
									.slice(0, 100))}
							rows="3"
							placeholder={exList('prompt', 2).replace(', ', '\n')}
						></textarea>
					</label>
					{#if m.prompts.length}
						<div class="row">
							<label class="grow"
								>Which prompt each day
								<select bind:value={m.promptOrder}>
									<option value="order">In order, one a day</option>
									<option value="random">Random, the same all day</option>
								</select>
							</label>
						</div>
						<p class="muted meta">Today's prompt: “{promptFor(m, today)}”</p>
					{/if}
				{/if}
				</SheetPart>
			{/if}
			<details class="log-settings">
				<summary class="meta">{#if phone.current}<span class="chev" aria-hidden="true">›</span><span><strong>When logging</strong><span class="muted">{W.sentence(loggingSaid(m))}</span></span>{:else}When logging<span class="muted">: {loggingSaid(m)}</span>{/if}</summary>
				{#if isNumeric(m)}
					<div class="row">
						{#if m.repeats}<label class="grow" style="color: var(--ink)"><input type="checkbox" bind:checked={m.times} /> Written after a ×, as in {timesSample(m)}</label>{/if}
						<label class="grow" style="color: var(--ink)"><input type="checkbox" checked={m.better === 'less'} onchange={(e) => (m.better = e.currentTarget.checked ? 'less' : null)} /> Less is better</label>
					</div>
					{#if !m.repeats}
						<!-- Rule T3: a quick log or the AI logging it a second time in a day. -->
						<label
							>A second quick log the same day
							<select bind:value={m.sameDay} onchange={() => sameDayPicked.add(m.id)}>
								<option value="add">Adds to it, like {ex('addsUp')}</option>
								<option value="replace">Replaces it, like {ex('replaces')}</option>
							</select>
						</label>
					{/if}
				{/if}
				<div class="row">
					{#if m.type === 'checkbox' || (m.type === 'text' && m.long)}
						<p class="muted meta grow">{prefillBlock({ ...m, prefill: 'last' })?.reason}.</p>
					{:else}
						<label class="grow"
							>Start with
							<select bind:value={m.prefill} onchange={() => prefillPicked.add(m.id)}>
								<option value="last">Last time's value</option>
								<option value="target" disabled={!isNumeric(m)}>The target{isNumeric(m) ? '' : ' (numbers only)'}</option>
								<option value="blank">Blank</option>
							</select>
						</label>
					{/if}
					{#if isNumeric(m)}
						<label
							>+/− step
							<input class="w-num" type="number" step="any" min="0" value={m.step ?? ''} placeholder={String(defaultStep(m.type, m.unit, units()))}
								oninput={(e) => (m.step = e.currentTarget.value && Number(e.currentTarget.value) > 0 ? Number(e.currentTarget.value) : null)} />
						</label>
					{/if}
				</div>
				<label style="color: var(--ink)"
					><input type="checkbox" bind:checked={m.required} onchange={() => m.required && (m.quick = true)} /> Required before Finish</label
				>
				<label style="color: var(--ink)"
					><input type="checkbox" bind:checked={m.quick} disabled={m.required} /> <span>Show on quick logs <span class="meta">(the short logs from links, shortcuts and an assistant)</span></span></label
				>
				{#if m.required}<p class="muted meta" style="margin: 0">{quickBlock({ ...m, quick: false })?.reason}.</p>{/if}
			</details>
			{#if phone.current}<div class="ways sp-end"><button type="button" onclick={() => (t.metrics = t.metrics.filter((x) => x !== m))}>{isLogged(m.id) ? 'Archive' : 'Remove'} {m.name || 'the new field'}</button></div>{/if}
					</div>
				{/if}
				{#if unitEdit(m) && !openFields[m.id]}<p class="meta field-words">Its unit changes: open it to say what happens to what is logged.</p>{/if}
			</div>
		{/snippet}
	</EditableList>
	<SheetPart name="Add to it">
	<div class="row">
		<button type="button" onclick={() => addMetric()}>+ Field</button>
		{#if phone.current && fieldSources.length}
			<label class="sp-add"><select aria-label="Copy fields from another Task" value="" onchange={(e) => { void copyFields(e.currentTarget.value); e.currentTarget.value = ''; }}>
				<option value="">Copy the fields of…</option>
				{#each fieldSources as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			</select></label>
		{:else if fieldSources.length}
			<!-- Picked, then copied with its button: arrow keys pass through the list without copying. A Task's fields come over whole, options and prompts too. -->
			<select class="grow" bind:value={copyFrom} aria-label="Copy fields from another Task">
				<option value="">Copy fields from…</option>
				{#each fieldSources as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			</select>
			{#if copyFrom}<button type="button" onclick={() => void copyFields(copyFrom)}>Copy</button>{/if}
		{/if}
	</div>
	{#if copyProblem}<p class="error meta" role="alert">{copyProblem}</p>{/if}
	</SheetPart>
	{#each takenOff as m (m.id)}
		<p class="meta muted">{m.name} was taken off; its logs are kept. <button type="button" class="quiet" aria-label="Put back {m.name}" onclick={() => bringBack(m)}>Put back</button></p>
	{/each}
	<Hint id="task-save-type" when={typeWorth && !folded} />
{/snippet}
{#snippet partsPart()}
	<Hint id="task-parts" when={!t.parts.length && !folded} />
	<p class="meta">
		Steps you tick off, like “{ex('step')}”, and Tasks from your Library logged inside this one, like {ex('partsOf')}. A Task can sit inside several others.
		{#if roundsHere}Sets on this Task, in a habit, repeat everything inside it as rounds.{/if}
	</p>
	<EditableList
		items={t.parts}
		key={(p) => p.id}
		label={(p) => (p.kind === 'step' ? p.name || 'Step' : (choiceOf(p.taskId)?.name ?? 'Task'))}
		layout="bare"
		ariaLabel="Inside this Task"
		onmove={(_, order) => (t.parts = order.map((k) => t.parts.find((p) => p.id === k)!))}
	>
		{#snippet row(p, ctx)}
			<div class="field-row" class:card={phone.current} class:sheet-part={phone.current}>
				<div class="field-head">
					<span class="slot">{@render ctx.grip?.()}</span>
				{#if p.kind === 'step'}
					<input class="grow" bind:value={p.name} aria-label="Step name" maxlength="120" placeholder={ex('step', p.id)} required />
				{:else}
					{@const c = choiceOf(p.taskId)}
					<a class="grow" href="/library/{p.taskId}">{c?.name ?? 'A Task'}</a>
				{/if}
					<button type="button" class="quiet" aria-label="{partLogged(p.id) ? 'Archive' : 'Remove'} {p.kind === 'step' ? p.name || 'the step' : (choiceOf(p.taskId)?.name ?? 'the Task')}" onclick={() => (t.parts = t.parts.filter((x) => x !== p))}>{partLogged(p.id) ? 'Archive' : 'Remove'}</button>
				</div>
				<div class="field-body" class:stack={phone.current}>
			{#if p.kind === 'task'}
				{@const c = choiceOf(p.taskId)}
				{@const nums = (c?.metrics ?? []).filter((m) => numericType(m.type))}
				{#if c && (c.hasParts || c.metrics.some((m) => m.repeats))}
					<label
						>{c.metrics.some((m) => m.repeats) ? 'Sets' : 'Rounds'}
						<span class="meta" hidden={phone.current}>{c.metrics.some((m) => m.repeats) ? '(how many rows of it each time)' : '(how many times through what is inside it)'}</span>
						<input class="w-num" type="number" min="0" max="50" step="1" value={p.sets ?? ''} oninput={(e) => (p.sets = e.currentTarget.value ? Math.max(0, Math.round(Number(e.currentTarget.value))) : null)} />
					</label>
				{/if}
				{#if nums.length}
					<table class="targets">
						<thead><tr><th></th><th>Minimum</th><th>Target</th><th>Stretch</th></tr></thead>
						<tbody>
							{#each nums as m (m.id)}
								<tr>
									<td>{m.name}{m.unit ? ` (${m.unit})` : ''}</td>
									<td><input type="number" step="any" inputmode="decimal" value={p.minTargets[m.id] ?? ''} oninput={(e) => setPartTarget(p.minTargets, m.id, e.currentTarget.value)} aria-label="{m.name} minimum" /></td>
									<td><input type="number" step="any" inputmode="decimal" value={p.targets[m.id] ?? ''} oninput={(e) => setPartTarget(p.targets, m.id, e.currentTarget.value)} aria-label="{m.name} target" /></td>
									<td><input type="number" step="any" inputmode="decimal" value={p.stretchTargets[m.id] ?? ''} oninput={(e) => setPartTarget(p.stretchTargets, m.id, e.currentTarget.value)} aria-label="{m.name} stretch" /></td>
								</tr>
							{/each}
						</tbody>
					</table>
				{/if}
			{/if}
				</div>
			</div>
		{/snippet}
	</EditableList>
	{#if t.parts.some((p) => p.kind === 'task')}
		<p class="muted meta" style="margin: 0 0 var(--space-inline)">
			Targets set here apply in every habit that uses this Task. Minimum and Stretch count in habits with levels on.
		</p>
	{/if}
	<SheetPart name="Add to it">
	<div class="row">
		<button type="button" onclick={addStep}>Add a step</button>
		{#if phone.current}
			<label class="sp-add"><select aria-label="A Task from your Library" value="" onchange={(e) => { const id = e.currentTarget.value; e.currentTarget.value = ''; if (id === 'new') addPart = id; else addLibraryPart(id); }}>
				<option value="">Add a Task from your Library…</option>
				{#each library as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
				<option value="new">+ A new Task…</option>
			</select></label>
		{:else}
		<!-- Picked, then added with its button: arrow keys pass through the list without adding. -->
		<select class="grow" bind:value={addPart} aria-label="A Task from your Library">
			<option value="">Add a Task from your Library…</option>
			{#each library as l (l.id)}<option value={l.id}>{l.name}</option>{/each}
			<option value="new">+ A new Task…</option>
		</select>
		{#if addPart !== 'new'}<button type="button" disabled={!addPart} onclick={() => addLibraryPart(addPart)}>Add</button>{/if}
		{/if}
	</div>
	{#if addPart === 'new'}
		<div class="l-cluster">
			<input
				class="w-text"
				bind:value={newPart}
				maxlength="120"
				placeholder={ex('task', 'part')}
				aria-label="The new Task’s name"
				onkeydown={(e) => {
					if (e.key === 'Enter') {
						e.preventDefault();
						void addNewPart();
					} else if (e.key === 'Escape') {
						e.preventDefault();
						addPart = '';
					}
				}}
			/>
			<button type="button" onclick={() => void addNewPart()}>Add it</button>
			<button type="button" class="quiet" onclick={() => (addPart = '')}>Cancel</button>
		</div>
		{#if partProblem}<p class="error meta" role="alert">{partProblem}</p>{/if}
	{/if}
	</SheetPart>
{/snippet}

<TitleLine
	title={data.isNew ? 'New task' : t.name || 'Task'}
	back={{ href: '/library', label: 'Library' }}
	hint={data.usage
		? [
				data.usage.habits.length ? `In ${data.usage.habits.map((h) => h.name).join(', ')}` : 'Not used in any habit',
				data.usage.inside.length ? `inside ${data.usage.inside.map((p) => p.name).join(', ')}` : '',
				data.usage.lastLogged ? `logged ${data.usage.timesLogged} ${data.usage.timesLogged === 1 ? 'time' : 'times'}${folded && times.length ? '' : `, last on ${ago(data.usage.lastLogged)}`}` : ''
			]
				.filter(Boolean)
				.join(' · ')
		: byHand
			? goesIn ? `It goes in ${goesIn}.` : undefined
			: restLine}
	more={menu}
/>

{#if data.archived}
	<form method="POST" action="?/unarchive" class="notice" use:enhance>
		<span class="notice-text">{data.deleteAfter ? `Deleted. It goes for good with its logs on ${goneAt(data.deleteAfter)}.` : 'This Task is archived: hidden from the Library and pickers, with its history kept.'}</span>
		<span class="notice-acts"><button class="quiet">{data.deleteAfter ? 'Put back' : 'Unarchive'}</button></span>
	</form>
{/if}
{#if elsewhere}
	<div class="notice" data-tone="warn" role="alert">
		<span class="notice-text">{LINES[elsewhere.id].label} changed on another device: {say({ ...base, ...elsewhere.moved } as TaskForm)[elsewhere.id]}. Yours isn't saved.</span>
		<span class="notice-acts"><button type="button" class="quiet" onclick={() => onreset([elsewhere!.id])}>Show it</button><button type="button" class="quiet" onclick={keepMine}>Keep mine</button></span>
	</div>
{/if}

{#if typeCard && !byHand}
	<div class="card l-stack">
		<span class="muted meta" id="type-label">Start from a type</span>
		<!-- Each type is described to a screen reader by its own words; the line under them shows them to the eye only, so
		     nothing is said twice, and pointing at one says nothing. -->
		<div class="chips" role="group" aria-labelledby="type-label" onfocusout={(e) => !e.currentTarget.contains(e.relatedTarget as Node | null) && (peek = '')} onmouseleave={() => (peek = '')}>
			{#each data.types as type, i (type.key)}
				<button type="button" class="toggle" aria-pressed={typeKey === type.key} aria-describedby={type.description ? `type-said-${i}` : undefined} onclick={() => applyType(type)} onfocus={() => (peek = type.key)} onmouseenter={() => (peek = type.key)}>{type.name}</button>
				{#if type.description}<span id="type-said-{i}" hidden>{type.description}</span>{/if}
			{/each}
		</div>
		<p class="muted meta" aria-hidden="true">{typeSaid || 'Each type says here what it logs.'}</p>
		<Hint id="task-type-start" when={!t.metrics.some((m) => m.name.trim()) || !!typeKey} />
	</div>
{/if}

<datalist id="known-units">
		{#each units().names() as u (u)}<option value={u}></option>{/each}
	</datalist>
<datalist id="all-tags">
		{#each data.allTags as name (name)}<option value={name}></option>{/each}
	</datalist>


{#snippet lines()}
	<div class="card su-lines">
		{@render line('name', namePart, true)}
		{#if shows.notes}{@render line('notes', notesPart)}{/if}
	</div>
	<GroupHeading title="What you log" />
	<div class="card su-lines">
		{@render line('fields', fieldsPart)}
		{#if t.metrics.some((m) => m.repeats) || t.parts.some((p) => p.kind === 'task')}{@render line('words', wordsPart)}{/if}
		{#if shows.rest}{@render line('rest', restPart)}{/if}
		{#if shows.parts}{@render line('parts', partsPart)}{/if}
	</div>
	<GroupHeading title="About" />
	<div class="card su-lines">
		{@render line('area', areaPart)}
		{@render line('collections', collectionsPart)}
		{#if shows.tags}{@render line('tags', tagsPart)}{/if}
	</div>
	{#if toAdd.length}
		<div class="chips add-more" role="group" aria-label="Add to this Task">
			{#each toAdd as id (id)}<button type="button" onclick={() => add(id)}>+ {words[id]}</button>{/each}
		</div>
	{/if}
	{@render checks()}
{/snippet}
<!-- What waits to be finished, and what doesn't fit together. -->
{#snippet checks()}
	{#if waiting.length}<p class="muted meta">{waiting.join(', ')} {waiting.length === 1 ? 'is' : 'are'} saved once finished: a field or step needs a name, and a Choice two options.</p>{/if}
	{#each [...new Set([...ruleCheck.errors, ...(past?.errors ?? [])].map((i) => i.reason))] as reason (reason)}<p class="error">{reason}</p>{/each}
	{#each [...new Set(ruleCheck.warnings.map((i) => i.reason))] as reason (reason)}<p class="muted meta">{reason}.</p>{/each}

{/snippet}

{#if byHand}
	<ByHand bind:name={t.name} placeholder={exList('task', 2)} ask="What do you write down each time?" options={logWays} value={logs} onpick={pickLogs} under={logs === NOTHING ? undefined : holding} act="Make this Task" doing="Making…" make={makeByHand} />
	<Sheet title="Copy the fields of" bind:this={copying}>
		<WayGroups items={fieldSources.map((l) => ({ label: l.name, onselect: () => void copyWhole(l.id) }))} onpick={() => copying?.close()} />
	</Sheet>
{:else if data.isNew}
	<form method="POST" action="?/save" class="stack" {@attach keepEnter} use:enhance={() => saved}>
		<input type="hidden" name="payload" value={JSON.stringify(t)} />
		<input type="hidden" name="units" value={unitsPayload} />
		{@render lines()}
		{#if form?.error}<p class="error" role="alert">{form.error}</p>{/if}
		<div class="actions-bar l-stack">
			<div class="l-cluster">
				<button class="primary">Save task</button>
				<a class="button" href="/library">Cancel</a>
			</div>
		</div>
	</form>
{:else if folded}
	{@render phonePage()}
{:else}
	{@render lines()}
{/if}

<!-- By hand: under the answer picked, what it holds, to change before the Task is made. -->
{#snippet holding()}
	<div class="su-rows">
		{#if logs === COPY}
			<button type="button" class="su-open" aria-haspopup="dialog" onclick={() => copying?.show()}><span class="su-lab"><span class="su-label meta">Copied from</span></span><span class="su-words">{copied || 'No Task yet'}</span><span class="su-act">{copied ? 'Change' : 'Pick'}</span></button>
			{#if copyProblem}<p class="error meta" role="alert">{copyProblem}</p>{/if}
		{/if}
		{#if logs !== COPY || copied}<SaidSheet id="fields" label="You write down" words={now.fields} title="What you write down each time" act="Change" bind:open={fieldsOpen} problem={asked && fieldsOpen ? unfinished : ''}>{@render fieldsPart()}</SaidSheet>{/if}
	</div>
{/snippet}
{#snippet lineOn(id: string)}
	{#if id === 'fields'}{@render line(id, fieldsPart)}
	{:else if id === 'words'}{@render line(id, wordsPart)}
	{:else if id === 'rest'}{@render line(id, restPart)}
	{:else if id === 'parts'}{@render line(id, partsPart)}
	{:else if id === 'area'}{@render line(id, areaPart)}
	{:else if id === 'collections'}{@render line(id, collectionsPart)}
	{:else if id === 'tags'}{@render line(id, tagsPart)}{/if}
{/snippet}
<!-- On a phone: how it goes, then all of the Task as folded parts of one card. -->
{#snippet phonePage()}
	{#if problems.name && !opened.name}<p class="error meta" role="alert">{problems.name}</p>{/if}
	{#if goes}<TaskGoes {...goes} />{/if}
	<div class="fold-lines">
		{#each parts as p (p)}
			<FoldLine title={partTitles[p]} line={brief(p)} open={!!opened[partKey(p)]} onfold={() => (opened[partKey(p)] = !opened[partKey(p)])}>
				{#if p === 'times'}
					<ul class="times">
						<!-- Unkeyed: one log can hold the same Task twice. -->
						{#each times as s}
							<li>
								<strong class="num">{shortDay(s.date)}</strong>
								{#if s.met === 1}<span class="tag strong">Target met</span>{:else if s.met !== null}<span class="tag">{s.met ? 'Partly met' : 'Not met'}</span>{/if}
								<span class="num">{s.text}</span>
								{#if s.instead}<span class="meta">{insteadLine(s.task, s.instead)}</span>{/if}
							</li>
						{/each}
					</ul>
				{:else if p === 'charts'}<div class="charts">{@render history(charts)}</div>
				{:else if p === 'notes'}
					<div class="how-to l-stack">
						{#if t.notes.trim()}<Markdown text={t.notes} />{/if}
						<button type="button" aria-haspopup="dialog" onclick={() => (opened.notes = true)}>{t.notes.trim() ? 'Change it' : 'Write it'}</button>
						{#if problems.notes && !opened.notes}<p class="error meta" role="alert">{problems.notes}</p>{/if}
					</div>
					{@render line('notes', notesPart)}
				{:else}<div class="su-rows">{#each linesIn[p] as id (id)}{@render lineOn(id)}{/each}</div>{/if}
			</FoldLine>
		{/each}
	</div>
	{#if addWays.length}<button type="button" class="add-line" onclick={() => adding?.show()}>Add a line</button>{/if}
	{@render checks()}

	{@render line('name', namePart)}
	<Sheet bind:this={adding} title="Add a line"><WayGroups told items={addWays} onpick={() => adding?.close()} /></Sheet>
	{#if t.metrics.length}<Sheet bind:this={typing} title="Save these fields as a Task type"><SheetPart name="Save as a type" named={false}>{@render typeSave()}</SheetPart></Sheet>{/if}
{/snippet}

{#snippet typeSave()}
		<div class="l-stack type-save">
			<p class="meta muted">A type keeps these fields with their units, options and numbers, prompts and starter text, the row words and the countdown. A new Task can start from it.</p>
			<form method="POST" action="?/saveType" class="row" use:enhance={typeSubmit}>
				<input type="hidden" name="type" value={typePayload} />
				<label class="grow"
					>Its name <input id="type-name" bind:value={typeName} maxlength="40" placeholder={typeReplace ? replaceName : `Such as ${ex('taskType')}`} aria-invalid={typeClash ? 'true' : undefined} /></label
				>
				{#if mineTypes.length}
					<label
						>Save as
						<select bind:value={typeReplace} style="width: auto">
							<option value="">A new type</option>
							{#each mineTypes as o (o.key)}<option value={o.key}>In place of {o.name}</option>{/each}
						</select>
					</label>
				{/if}
				<button>Save type</button>
			</form>
			{#if typeClash}<p class="meta" role="status">{typeClash}</p>{:else if sameType}<p class="meta muted">Saves in place of your type {sameType.name}, with Undo in the band.</p>{/if}
			{#if (typeProblem && typeProblem !== typeClash) || form?.typeError}<p class="error meta" role="alert">{(typeProblem !== typeClash && typeProblem) || form?.typeError}</p>{/if}
			<p class="meta muted">Types are changed in <a href="/settings#types">Settings › Task types</a>.</p>
		</div>
{/snippet}
{#if t.metrics.length && !phone.current}
	<details class="disclosure save-type" bind:open={typeOpen}>
		<summary><span class="chev" aria-hidden="true">›</span> Save these fields as a Task type</summary>
		{@render typeSave()}
	</details>
{/if}

{#if items.length && !folded}
	<details class="disclosure task-history" open>
		<summary><span class="chev" aria-hidden="true">›</span> Last times</summary>
		{@render history(items)}
	</details>
{/if}
{#snippet history(cards: typeof items)}
	{#if data.history}
		<CardGrid
			items={cards}
			where={{ board: '' }}
			board={{ range: '90d', filter: { areas: [], tags: [], habit: null, identity: null, direction: 'all' } }}
			catalog={data.history.catalog}
			measures={data.history.measures}
			hidden={[]}
			suggested={[]}
			gallery={[]}
			readonly
			csv={(id) => `/stats/export?task=${data.taskId}&card=${id}`}
		/>
	{/if}
{/snippet}

<style>
	p {
		margin: 0;
	}
	.add-more {
		margin-block: var(--space-section) var(--space-group);
	}
	.task-history,
	.save-type {
		margin-block-start: var(--space-section);
	}
	/* On a phone: its last times, a line each with what was done under it; its How to, to read; the button after the card. */
	.fold-lines {
		margin-block-start: var(--space-group);
	}
	.times {
		list-style: none;
		margin: 0;
		padding: var(--space-inline) 0;
	}
	.times > li {
		display: flex;
		flex-wrap: wrap;
		align-items: center;
		gap: 0 var(--space-inline);
		padding: var(--space-inline) var(--space-group) var(--space-inline) calc(var(--space-group) + var(--space-section) + var(--space-tight));
	}
	.times > li > .num:not(strong),
	.times > li > .meta {
		flex-basis: 100%;
		overflow-wrap: anywhere;
	}
	/* The part is their card: a chart to a row, a line between two. */
	.charts :global(ul.cards) {
		gap: 0;
	}
	.charts :global(ul.cards > li) {
		grid-column: 1 / -1;
	}
	.charts :global(ul.cards > li + li) {
		border-block-start: 1px solid var(--line);
	}
	.charts :global(ul.cards > li > .card) {
		padding: var(--space-group);
		border: 0;
		border-radius: 0;
		background: none;
		--elev: 0 0 transparent;
	}
	.how-to {
		padding: var(--space-group) var(--space-group) var(--space-group) calc(var(--space-group) + var(--space-section) + var(--space-tight));
	}
	.how-to > button {
		align-self: start;
		min-block-size: var(--target-touch);
	}
	.add-line {
		min-block-size: var(--target-touch);
		margin-block-start: var(--space-group);
	}
	.type-save {
		--gap: var(--space-inline);
		margin-block-start: var(--space-inline);
	}
	.field-row {
		padding-block: var(--space-inline);
	}
	.field-head {
		display: flex;
		align-items: center;
		gap: var(--space-inline);
	}
	.field-head .grow {
		flex: 1;
		min-width: 0;
		overflow-wrap: anywhere;
	}
	/* In a sheet with large text the name keeps a line of its own, and its two acts go under it. */
	:global(.sheet) .field-head {
		flex-wrap: wrap;
	}
	:global(.sheet) .field-head .grow {
		flex-basis: 6rem;
	}
	:global(.sheet) .row > label {
		max-inline-size: 100%;
	}
	:global(.sheet) .row .w-text {
		max-inline-size: 100%;
	}
	.field-head .slot {
		width: var(--handle-slot);
		display: flex;
	}
	.field-words,
	.field-body {
		margin-inline-start: calc(var(--handle-slot) + var(--space-inline));
	}
	.field-body {
		padding-block: var(--space-inline);
	}
	/* In a sheet a field is a frame: what it holds starts where the frame does, its parts a line across it apart. */
	:global(.sheet-part) > .field-words {
		margin-inline-start: calc(var(--handle-slot) + var(--space-inline));
	}
	:global(.sheet-part) > .field-body {
		margin-inline-start: 0;
		padding-block: 0;
	}
	:global(.sheet-part) .field-head {
		min-block-size: var(--target-touch);
	}
	:global(.sheet-part) .log-settings {
		margin: 0 calc(-1 * var(--space-group));
		padding: 0 var(--space-group);
		border-block-start: 1px solid var(--line);
	}
	:global(.sheet-part) .log-settings > summary {
		display: flex;
		gap: var(--space-inline);
		min-block-size: var(--target-act);
		align-items: center;
		color: var(--ink);
		font-size: var(--font-size-body);
		list-style: none;
	}
	:global(.sheet-part) .log-settings > summary .muted {
		display: block;
		font-size: var(--font-size-meta);
	}
	:global(.sheet-part) .log-settings > summary strong {
		font-weight: 600;
	}
	.score {
		width: 4rem;
	}
	.log-settings summary {
		cursor: pointer;
		color: var(--accent-ink);
	}
	@media (max-width: 39.99rem) {
		.log-settings summary {
			padding-block: calc((var(--target-touch) - 1lh) / 2);
		}
	}
	.log-settings[open] > * + * {
		margin-top: var(--space-inline);
	}
	.past {
		margin: 0;
	}
	.targets input {
		width: var(--field-num);
	}
	.targets th {
		text-align: left;
		font-size: var(--font-size-chip);
		color: var(--ink-muted);
		font-weight: 500;
	}
</style>
