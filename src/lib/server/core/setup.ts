// Setting things up from outside the app: an assistant (or a script) creates and changes habits,
// Tasks and templates through the very checks and saves the editors use. A setup request is a list
// of changes. Without `apply` it is only a preview: the same code runs inside a transaction that is
// rolled back, so what the preview shows is exactly what Apply does. Apply runs every change in one
// transaction (all or nothing) and keeps how to undo it for a day (setup_undo).
//
// The shapes are the editors' own (src/lib/forms.ts) and the template file (src/lib/template.ts),
// so a field the app gains is settable here without new code. What this file adds is the part an
// assistant needs and a browser doesn't: names or short keys wherever the forms want ids.
import { createHash, randomUUID } from 'node:crypto';
import { and, eq, inArray, isNotNull, isNull } from 'drizzle-orm';
import { z } from 'zod';
import { db } from '../db';
import { habit, metric, occurrence, slot, task, taskPart, undoSnapshot, variant } from '../db/schema';
import { defaultLevels, defaultTriggers, emptyCue, habitForm, rowWords, type HabitForm, type TaskForm } from '#lib/forms.ts';
import { DEFAULT_STREAK_RULE } from '#lib/engine/streak.ts';
import { isPhases, tidyPhases } from '#lib/engine/schedule.ts';
import { applyAnswers, fromTemplate, mapSchedule, templateFile, TEMPLATE_FORMAT, TEMPLATE_VERSION, type TemplateFile } from '#lib/template.ts';
import { galleryItem, listGallery, PACK_OF } from '#lib/gallery/index.ts';
import { packById } from '#lib/packs.ts';
import { getHabitForm, listHabits, type ScheduleApplies } from '../repo/habits';
import { getTaskForm, setTaskArchived } from '../repo/tasks';
import { addTemplate, unadd } from '../repo/templates';
import { getSavedTemplate, listSavedTemplates, saveTemplate, deleteSavedTemplate } from '../repo/saved-templates';
import { areaFor, listAreas } from '../repo/areas';
import { identityFor, listIdentities } from '../repo/identities';
import { archiveHabit, unarchiveHabit } from '../habit-actions';
import { shareContext, sharedFile, shareFile, type ShareOptions } from '../share';
import { shareForm, shareStart } from '#lib/share.ts';
import { restoreSnapshot, withSnapshot } from '../snapshot';
import { restoreTaskSnapshot, withTaskSnapshot } from '../task-snapshot';
import { takePacks, undoPack, unitsWith, type PackUndo } from '../packs';
import { getPacks, getSettings, getTaskTypes, getUnits, getViews } from '../settings';
import { metricsFromType, PLAIN_TASK_TYPES } from '#lib/task-types.ts';
import { changeViews } from '../views';
import { DEFAULT_VIEW, emptyState, FEATURES, GROUPS, HABIT_LINES, LINES, ROWS, PAGE_LABEL, PAGES, SECTIONS, SORTS, STATS, TEMPLATES, WIDGETS, DONE_MODES, initialView, viewStateOf, type Page, type ViewSettings } from '#lib/views.ts';
import { trash } from '../trash';
import { raiseFor, userToday } from '../today';
import { notYet, raiseSome } from '../day-plan';
import { LOGS_FOLLOW, type LogsFollow } from '../progress';
import { ActionError, canSeeHabit, requireScope, type Actor } from './actor';
import { get as getPath } from '#lib/rules/core.ts';
import { brief } from './brief';
import { dryRun } from './dry-run';
import { findHabit } from './day';
import { describe } from './read';
import { hiddenTasks, unseenBy } from './private';
import { viewsSeen, type ViewsSeen } from './views-seen';
import { emit } from './events';
import { saveHabitChecked, saveTaskChecked, type Refused, type Saved } from './save';
import { ACCOUNT_CHANGES, ACCOUNT_OPS, accountDiff, accountOf, readAccount, readStats, undoAccount, type AccountOp, type AccountUndo } from './setup-account';

// ---------- input ----------

const ref = z.string().trim().min(1).max(200);
const fields = z.record(z.string(), z.unknown());
/** Your own name for what a change makes, so a later change in the same request can point at it. */
const key = z.string().trim().min(1).max(64).optional();
const set = fields.describe('Only the fields that change, in the shape setup_read shows. A list is replaced whole.');

const logsFollow = z.enum(LOGS_FOLLOW).optional();
// The Slot changes: shapes and picking rules are in setup_guide (overview, changes), to keep the tool short.
const variantPick = z.string().trim().min(1).max(200).optional();
const slotPick = z.union([z.string().trim().min(1).max(200), z.number().int().min(1).max(200)]);

// The shapes inside (habit, task, template, set) are in setup_guide, so the tool stays short.
export const setupChange = z.discriminatedUnion('op', [
	z.object({ op: z.literal('add_habit'), key, habit: fields }),
	z.object({
		op: z.literal('edit_habit'),
		habit: ref,
		set,
		scheduleApplies: z.enum(['today', 'past']).optional().describe('The schedule (and a move into a group or routine): from today on (default), or past days too. Not the Slots: see logsFollow.'),
		logsFollow: logsFollow.describe("Which logs take the Slots as they are after the change: open (default: not finished yet), today (today's too), all (past ones too).")
	}),
	// One Slot at a time, so changing a target doesn't mean sending every Variant and Slot again:
	// set alone adds one, slot and set change it, slot and delete take it out (as measure and area do).
	z.object({ op: z.literal('slot'), habit: ref, variant: variantPick, slot: slotPick.optional(), set: fields.optional(), at: z.number().int().min(1).max(200).optional(), delete: z.literal(true).optional(), logsFollow }),
	z.object({ op: z.literal('progression'), habit: ref, answer: z.enum(['raise', 'not_yet']).describe("Today's raise suggestion: raise the targets, or not yet."), tasks: z.array(ref).min(1).max(100).optional() }),
	z.object({ op: z.literal('add_task'), key, task: fields }),
	z.object({ op: z.literal('edit_task'), task: ref, set, units: z.record(z.string(), z.enum(['convert', 'relabel'])).optional() }),
	z.object({
		op: z.literal('add_template'),
		key,
		template: fields.optional(),
		from: z.string().trim().max(200).optional().describe('Or a template slug or id.'),
		answers: z.record(z.string(), z.union([z.number(), z.string().max(20), z.array(z.number().int().min(0).max(6)).max(7)])).optional(),
		reuse: z.boolean().optional(),
		remind: z.boolean().optional(),
		start: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional().describe('When its plan starts (rotations, intervals, phases count from it). Before today: where the plan is now, nothing before today counted. Default: today.')
	}),
	z.object({ op: z.literal('archive'), habit: ref.optional(), task: ref.optional(), archived: z.boolean().optional() }),
	z.object({ op: z.literal('save_template'), habit: ref, name: z.string().trim().min(1).max(120).optional(), description: z.string().max(2000).optional(), set: fields.optional() }),
	z.object({ op: z.literal('view'), change: fields }),
	brief(
		z.discriminatedUnion('op', [...ACCOUNT_CHANGES]),
		'Or a change to the account: settings, measure, stats, area, identity, tag, pause, delete, pin, pack, collection or remove_template. Shapes: setup_guide topics account and stats.'
	)
]);
export type SetupChange = z.infer<typeof setupChange>;

export const setupInput = z.object({
	changes: z.array(setupChange).min(1).max(25),
	apply: z.boolean().optional().describe('Leave out to preview.'),
	check: z.string().max(80).optional().describe('The preview\'s check. Apply needs it.')
});
export type SetupInput = z.infer<typeof setupInput>;

// ---------- references ----------

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const uuid = z.string().uuid();
const isId = (v: unknown): v is string => typeof v === 'string' && uuid.safeParse(v).success;
const low = (s: unknown) => String(s ?? '').trim().toLowerCase();
const invalid = (msg: string, details?: unknown) => new ActionError('invalid', msg, details);

/**
 * Ids for one form's own new things (Variants, Slots, fields, options, parts): an id the thing
 * already has stays, anything else (a short key such as "A" or "push", or nothing) gets a new id,
 * the same one for the same key within the form, so the form can point at it.
 */
class Keys {
	private map = new Map<string, string>();
	constructor(private own: ReadonlySet<string> = new Set()) {}
	id(k: unknown): string {
		if (isId(k) && this.own.has(k)) return k;
		if (typeof k !== 'string' || !k.trim()) return randomUUID();
		let v = this.map.get(k);
		if (!v) this.map.set(k, (v = randomUUID()));
		return v;
	}
	has(k: string) {
		return this.map.has(k);
	}
	get(k: string) {
		return this.map.get(k);
	}
}

/** One setup request: what it made so far (by key), what it touched, and how to undo it. */
class Run {
	readonly made = { habits: new Map<string, string>(), tasks: new Map<string, string>() };
	readonly touched = { habits: new Set<string>(), tasks: new Set<string>(), views: false };
	readonly about = { habits: new Set<string>(), tasks: new Set<string>() };
	readonly undo: UndoStep[] = [];
	constructor(
		readonly actor: Actor,
		readonly today: string
	) {}
	get accountId() {
		return this.actor.accountId;
	}

	habit(r: string): string {
		return this.made.habits.get(r.trim()) ?? findHabit(this.actor, r).id;
	}

	#kept: ReadonlySet<string> | undefined;
	/** Tasks only private habits use, for a key without private access: as if they weren't there. */
	get kept(): ReadonlySet<string> {
		return (this.#kept ??= hiddenTasks(this.actor));
	}

	/** A Library Task by key (made earlier in this request), id, or name (any case). */
	task(r: string): string {
		const k = r.trim();
		const made = this.made.tasks.get(k);
		if (made) return made;
		const rows = db
			.select({ id: task.id, name: task.name, archived: task.archived })
			.from(task)
			.where(and(eq(task.accountId, this.accountId), isNull(task.parentTaskId)))
			.all()
			.filter((t) => !this.kept.has(t.id));
		const byId = rows.find((t) => t.id === k);
		if (byId) return byId.id;
		const named = rows.filter((t) => low(t.name) === low(k));
		const live = named.filter((t) => !t.archived);
		if (live.length === 1) return live[0].id;
		if (!live.length && named.length === 1) return named[0].id;
		if (live.length > 1) throw new ActionError('conflict', `More than one Task is called “${k}”. Use its id.`, { ids: live.map((t) => t.id) });
		throw new ActionError('not_found', `No Task called “${k}” in the Library. Make it first with add_task (a key lets later changes point at it), or bring it in an add_template.`);
	}

	/** An Area by id or name; a name you don't have yet is added, as adding a template does. */
	area(r: unknown): string | null {
		if (r === null || r === undefined || r === '') return null;
		const s = String(r).trim();
		const all = listAreas(this.accountId);
		return all.find((a) => a.id === s)?.id ?? areaFor(this.accountId, s, true);
	}

	/** A field of a Task by id or name. */
	metric(taskId: string, r: string): string {
		const ms = db.select({ id: metric.id, name: metric.name }).from(metric).where(and(eq(metric.taskId, taskId), eq(metric.archived, false))).all();
		const hit = ms.find((m) => m.id === r) ?? ms.find((m) => low(m.name) === low(r));
		if (hit) return hit.id;
		const name = db.select({ name: task.name }).from(task).where(eq(task.id, taskId)).get()?.name ?? taskId;
		throw invalid(`“${name}” has no field “${r}”. Its fields: ${ms.map((m) => m.name).join(', ') || 'none'}.`);
	}

	/** Targets keyed by field id or name, keyed by id. */
	goals(taskId: string | null, rec: unknown): unknown {
		if (!taskId || !isObj(rec)) return rec;
		return Object.fromEntries(Object.entries(rec).map(([k, v]) => [this.metric(taskId, k), v]));
	}
}

/** "today", nothing, or a date. */
const day = (v: unknown, today: string) => (v === undefined || v === null || v === '' || v === 'today' ? today : v);

/** Options (a choice field's, or a break habit's feelings): a list of names or {id, name}. */
function options(list: unknown, before: { id: string; name: string }[], keys: Keys): unknown {
	if (!Array.isArray(list)) return list;
	const own = new Set(before.map((o) => o.id));
	return list.map((o) => {
		const x = typeof o === 'string' ? { name: o } : isObj(o) ? o : {};
		const same = isId(x.id) && own.has(x.id) ? x.id : before.find((b) => low(b.name) === low(x.name))?.id;
		return { ...x, id: same ?? keys.id(x.id ?? `option:${low(x.name)}`) };
	});
}

/** A habit form with names and keys turned into ids (see setup_guide topic "habit"). */
function resolveHabit(run: Run, raw: Obj, id: string | null): Obj {
	const f: Obj = { ...raw };
	// What this habit already has: only its own Variants and Slots keep their ids.
	const before = id ? getHabitForm(run.accountId, id) : null;
	const ownVariants = id ? db.select({ id: variant.id, name: variant.name, archived: variant.archived }).from(variant).where(eq(variant.habitId, id)).all() : [];
	const ownSlots = ownVariants.length
		? db.select({ id: slot.id }).from(slot).where(inArray(slot.variantId, ownVariants.map((v) => v.id))).all().map((s) => s.id)
		: [];
	const vKeys = new Keys(new Set(ownVariants.map((v) => v.id)));
	const sKeys = new Keys(new Set(ownSlots));
	/** Another habit it points at: one it already points at stays, even one this key can't see (a private one). */
	const habitRef = (r: string, was: string | null | undefined) => (r === was ? r : run.habit(r));
	/** Each Variant ref the schedule may use: its key or id, and its name. */
	const variantRef = new Map<string, string>();
	if (Array.isArray(f.variants)) {
		f.variants = f.variants.map((v0, i) => {
			const v = isObj(v0) ? v0 : {};
			// Named like one it has: the same Variant, so its past logs stay with it.
			const same = !isId(v.id) || !vKeys.has(String(v.id)) ? ownVariants.find((o) => !o.archived && low(o.name) === low(v.name))?.id : undefined;
			const vid = isId(v.id) && ownVariants.some((o) => o.id === v.id) ? v.id : (same ?? vKeys.id(v.id ?? `variant:${i}:${low(v.name)}`));
			if (typeof v.id === 'string') variantRef.set(v.id, vid);
			variantRef.set(vid, vid);
			if (typeof v.name === 'string') variantRef.set(low(v.name), vid);
			const slots = Array.isArray(v.slots)
				? v.slots.map((s0) => {
						const s = isObj(s0) ? s0 : {};
						const taskId = typeof s.taskId === 'string' && s.taskId ? run.task(s.taskId) : null;
						return {
							sets: null,
							fillRule: null,
							...s,
							id: sKeys.id(s.id),
							taskId,
							targets: run.goals(taskId, s.targets),
							minTargets: run.goals(taskId, s.minTargets),
							stretchTargets: run.goals(taskId, s.stretchTargets)
						};
					})
				: // A Variant it already has, sent without its Slots (a rename): its Slots stay.
					(before?.variants.find((o) => o.id === vid)?.slots ?? []);
			return { ...v, id: vid, name: v.name ?? `Variant ${i + 1}`, slots };
		});
	}
	const variants = (Array.isArray(f.variants) ? f.variants : []) as { id: string; name: string }[];
	const own = (r: string) => {
		const hit = variantRef.get(r) ?? variantRef.get(low(r));
		if (hit) return hit;
		throw invalid(`The schedule names a Variant “${r}” this habit doesn't have. Its Variants: ${variants.map((v) => v.name).join(', ') || 'none'}.`);
	};
	if (f.parentId !== undefined) f.parentId = typeof f.parentId === 'string' && f.parentId ? habitRef(f.parentId, before?.parentId) : null;
	if (isObj(f.schedule)) {
		const s: Obj = { ...f.schedule };
		// With one Variant, the schedule may leave it out.
		const only = variants.length === 1 ? variants[0].id : undefined;
		const fill = (x: Obj) => {
			if ((x.kind === 'frequency' || x.kind === 'interval' || x.kind === 'follow') && !x.variantId && only) x.variantId = only;
			if (x.kind === 'interval' || x.kind === 'rotation' || x.kind === 'phases') x.start = day(x.start, run.today);
			if (x.kind === 'weekly' && Array.isArray(x.days) && only) x.days = Object.fromEntries((x.days as unknown[]).map((d) => [String(d), only]));
			if (x.kind === 'rotation') {
				x.onMiss ??= 'wait';
				x.weekdays ??= [];
				if (Array.isArray(x.order)) x.order = x.order.map((o) => (typeof o === 'string' ? { variantId: o, restDays: 0 } : isObj(o) ? { restDays: 0, ...o } : o));
			}
			return x;
		};
		fill(s);
		if (s.kind === 'phases' && Array.isArray(s.phases))
			s.phases = s.phases.map((p) => (isObj(p) && isObj(p.schedule) ? { unit: 'week', ...p, schedule: fill({ ...p.schedule }) } : p));
		// A habit that follows its routine names the routine's Variants too, by id or name.
		const parentId = typeof f.parentId === 'string' ? f.parentId : null;
		const theirs = parentId ? db.select({ id: variant.id, name: variant.name }).from(variant).where(and(eq(variant.habitId, parentId), eq(variant.archived, false))).all() : [];
		const routine = (r: string) => {
			const hit = theirs.find((v) => v.id === r) ?? theirs.find((v) => low(v.name) === low(r));
			if (hit) return hit.id;
			throw invalid(`The routine has no Variant “${r}”. Its Variants: ${theirs.map((v) => v.name).join(', ') || 'none'}.`);
		};
		try {
			const mapped = mapSchedule(s as never, own, routine) as unknown as Obj;
			f.schedule = isPhases(mapped as never) ? tidyPhases(mapped as never) : mapped;
		} catch (e) {
			if (e instanceof ActionError) throw e;
			throw invalid('That schedule can\'t be read. See setup_guide topic "schedule".');
		}
	}
	f.startDate = day(f.startDate, run.today);
	if (f.areaId !== undefined) f.areaId = run.area(f.areaId);
	if (isObj(f.cue) && typeof f.cue.afterHabitId === 'string' && f.cue.afterHabitId) f.cue = { ...f.cue, afterHabitId: habitRef(f.cue.afterHabitId, before?.cue.afterHabitId) };
	if (isObj(f.cue) && typeof f.cue.range === 'string' && f.cue.range && f.cue.range !== before?.cue.range) f.cue = { ...f.cue, range: partOfDay(run.accountId, f.cue.range) };
	if (isObj(f.ifThen) && typeof f.ifThen.habitId === 'string' && f.ifThen.habitId) f.ifThen = { ...f.ifThen, habitId: habitRef(f.ifThen.habitId, before?.ifThen.habitId) };
	if (isObj(f.limit)) f.limit = { taper: null, ...f.limit, start: day(f.limit.start, run.today) };
	// Identity statements by id or by their words (a new statement is added).
	if (Array.isArray(f.identityIds)) {
		const mine = listIdentities(run.accountId);
		f.identityIds = f.identityIds.map((x) => (isId(x) && mine.some((i) => i.id === x) ? x : identityFor(run.accountId, String(x))));
	}
	if (f.triggers !== undefined) f.triggers = options(f.triggers, before?.triggers ?? [], new Keys());
	return f;
}

/** A part of the day by its name, as Settings has it: a habit in one that doesn't exist would be under no heading on Today. */
function partOfDay(accountId: string, name: string): string {
	const parts = getSettings(accountId).ranges.map((r) => r.name);
	const hit = parts.find((p) => p === name) ?? parts.find((p) => low(p) === low(name));
	if (hit) return hit;
	throw invalid(`There is no part of the day “${name}”. ${parts.length ? `There are: ${parts.join(', ')}. Add` : 'None is set up yet: add'} it first with { op: "settings", set: { ranges: […] } }, or use cue.time.`);
}

/** A Task form with names and keys turned into ids (see setup_guide topic "task"). */
function resolveTask(run: Run, raw: Obj, id: string | null): Obj {
	const f: Obj = { ...raw };
	const before = id ? getTaskForm(run.accountId, id) : null;
	const ownMetrics = id ? db.select({ id: metric.id, name: metric.name, archived: metric.archived }).from(metric).where(eq(metric.taskId, id)).all() : [];
	const ownParts = id ? db.select({ id: taskPart.id }).from(taskPart).where(eq(taskPart.taskId, id)).all().map((p) => p.id) : [];
	const mKeys = new Keys(new Set(ownMetrics.map((m) => m.id)));
	const pKeys = new Keys(new Set(ownParts));
	if (Array.isArray(f.metrics)) {
		f.metrics = f.metrics.map((m0, i) => {
			const m = isObj(m0) ? m0 : {};
			const known = isId(m.id) && ownMetrics.some((o) => o.id === m.id) ? (m.id as string) : ownMetrics.find((o) => !o.archived && low(o.name) === low(m.name))?.id;
			const mid = known ?? mKeys.id(m.id ?? `field:${i}:${low(m.name)}`);
			const was = before?.metrics.find((x) => x.id === mid);
			const choices = options(m.choices, was?.choices ?? [], new Keys()) as { id: string; name: string }[] | undefined;
			// A choice's score by option id or name. An option sent with an id that is given a new one here (a Task type's
			// option, or a short key) keeps its score under the new id: options keep their order.
			const sent = Array.isArray(m.choices) ? m.choices : [];
			const optionId = (k: string) => {
				const i = sent.findIndex((o) => isObj(o) && o.id === k);
				return choices!.find((c) => c.id === k || low(c.name) === low(k))?.id ?? (i >= 0 ? choices![i]?.id : undefined) ?? k;
			};
			const scores = isObj(m.scores) && Array.isArray(choices) ? Object.fromEntries(Object.entries(m.scores).map(([k, v]) => [optionId(k), v])) : m.scores;
			return { repeats: false, ...m, id: mid, ...(choices ? { choices } : {}), ...(scores !== undefined ? { scores } : {}) };
		});
	}
	if (Array.isArray(f.parts)) {
		f.parts = f.parts.map((p0) => {
			const p = typeof p0 === 'string' ? { kind: 'step', name: p0 } : isObj(p0) ? p0 : {};
			const kind = p.kind ?? (p.taskId || p.task ? 'task' : 'step');
			if (kind === 'step') return { ...p, kind, id: pKeys.id(p.id ?? `step:${low(p.name)}`) };
			const taskId = run.task(String(p.taskId ?? p.task ?? ''));
			const { task: _t, ...rest } = p;
			void _t;
			return {
				sets: null,
				...rest,
				kind,
				id: pKeys.id(p.id),
				taskId,
				targets: run.goals(taskId, p.targets) ?? {},
				minTargets: run.goals(taskId, p.minTargets) ?? {},
				stretchTargets: run.goals(taskId, p.stretchTargets) ?? {}
			};
		});
	}
	if (Array.isArray(f.tags)) f.tags = f.tags.map((t) => (typeof t === 'string' ? { name: t, level: 1 } : t));
	if (f.areaId !== undefined) f.areaId = run.area(f.areaId);
	return f;
}

/**
 * A template as an assistant writes it, made exact: keys may be left out (a name is the key),
 * a Slot or part may name its Task, targets may be keyed by field name, field keys need only be
 * unique within their Task, and a schedule may name Variants. The file itself keeps one key per
 * field across the file, so field keys are made unique here and every target follows.
 */
export function tidyTemplate(raw: Obj): Obj {
	const t: Obj = { ...raw };
	const tasks = (Array.isArray(t.tasks) ? t.tasks : []).filter(isObj).map((x) => ({ ...x }));
	const taskKey = (x: Obj) => String(x.key ?? x.name ?? '');
	const used = new Set<string>();
	/** Per Task key: its fields' refs (key or name) to their key in the file. */
	const fieldsOf = new Map<string, Map<string, string>>();
	/** A field key as it was -> every file key it became (for questions). */
	const byOldKey = new Map<string, string[]>();
	for (const task of tasks) {
		task.key = taskKey(task);
		const refs = new Map<string, string>();
		task.metrics = (Array.isArray(task.metrics) ? task.metrics : []).filter(isObj).map((m) => {
			const old = String(m.key ?? m.name ?? '');
			let k = old;
			for (let n = 2; used.has(k); n++) k = `${task.key}.${old}${n > 2 ? n : ''}`;
			used.add(k);
			refs.set(old, k);
			if (typeof m.name === 'string') refs.set(low(m.name), k);
			byOldKey.set(old, [...(byOldKey.get(old) ?? []), k]);
			return { ...m, key: k };
		});
		fieldsOf.set(String(task.key), refs);
	}
	const taskRef = (r: unknown) => {
		const s = String(r ?? '');
		return tasks.find((x) => x.key === s)?.key ?? tasks.find((x) => low(x.name) === low(s))?.key ?? s;
	};
	const goals = (taskK: unknown, rec: unknown) => {
		const refs = fieldsOf.get(String(taskK));
		if (!refs || !isObj(rec)) return rec;
		return Object.fromEntries(Object.entries(rec).map(([k, v]) => [refs.get(k) ?? refs.get(low(k)) ?? k, v]));
	};
	const withGoals = (x: Obj, taskK: unknown) => ({ ...x, targets: goals(taskK, x.targets), minTargets: goals(taskK, x.minTargets), stretchTargets: goals(taskK, x.stretchTargets) });
	for (const task of tasks)
		if (Array.isArray(task.parts))
			task.parts = task.parts.map((p) => {
				if (typeof p === 'string') return { step: p };
				if (!isObj(p) || p.step !== undefined) return p;
				const k = taskRef(p.task);
				return withGoals({ ...p, task: k }, k);
			});
	/** Variant refs (key or name) to keys, per habit of the file. */
	const variantKeys = new Map<string, Map<string, string>>();
	const tidyHabit = (h0: unknown, self: string, parent: string | null): unknown => {
		if (!isObj(h0)) return h0;
		const h: Obj = { ...h0 };
		const refs = new Map<string, string>();
		h.variants = (Array.isArray(h.variants) ? h.variants : []).filter(isObj).map((v, i) => {
			const k = String(v.key ?? v.name ?? `v${i + 1}`);
			refs.set(k, k);
			if (typeof v.name === 'string') refs.set(low(v.name), k);
			const slots = (Array.isArray(v.slots) ? v.slots : []).filter(isObj).map((s) => {
				const tk = s.task === null || s.task === undefined ? null : taskRef(s.task);
				return withGoals({ fillRule: null, ...s, task: tk }, tk);
			});
			return { ...v, key: k, name: v.name ?? k, slots };
		});
		variantKeys.set(self, refs);
		const only = (h.variants as Obj[]).length === 1 ? String((h.variants as Obj[])[0].key) : undefined;
		if (isObj(h.schedule)) {
			const s: Obj = { ...h.schedule };
			const fill = (x: Obj) => {
				if ((x.kind === 'frequency' || x.kind === 'interval' || x.kind === 'follow') && !x.variantId && only) x.variantId = only;
				if (x.kind === 'weekly' && Array.isArray(x.days) && only) x.days = Object.fromEntries((x.days as unknown[]).map((d) => [String(d), only]));
				if (x.kind === 'interval' || x.kind === 'rotation' || x.kind === 'phases') x.start = x.start ?? '2000-01-03';
				if (x.kind === 'rotation') {
					x.onMiss ??= 'wait';
					x.weekdays ??= [];
					if (Array.isArray(x.order)) x.order = x.order.map((o) => (typeof o === 'string' ? { variantId: o, restDays: 0 } : isObj(o) ? { restDays: 0, ...o } : o));
				}
				return x;
			};
			fill(s);
			if (s.kind === 'phases' && Array.isArray(s.phases)) s.phases = s.phases.map((p) => (isObj(p) && isObj(p.schedule) ? { unit: 'week', ...p, schedule: fill({ ...p.schedule }) } : p));
			const theirs = variantKeys.get(parent ?? '') ?? new Map<string, string>();
			try {
				h.schedule = mapSchedule(s as never, (r) => refs.get(r) ?? refs.get(low(r)) ?? r, (r) => theirs.get(r) ?? theirs.get(low(r)) ?? r);
			} catch {
				// Left as it is: the file's own check says what is wrong with it.
			}
		}
		return h;
	};
	t.habit = tidyHabit(t.habit, '', null);
	if (Array.isArray(t.children))
		t.children = t.children.filter(isObj).map((c, i) => {
			const k = String(c.key ?? c.name ?? `h${i + 1}`);
			const parent = c.parent === undefined || c.parent === null ? null : String(c.parent);
			return { ...(tidyHabit(c, k, parent ?? '') as Obj), key: k, parent };
		});
	if (Array.isArray(t.questions))
		t.questions = t.questions.map((q) => (isObj(q) && Array.isArray(q.metrics) ? { ...q, metrics: q.metrics.flatMap((m) => byOldKey.get(String(m)) ?? [String(m)]) } : q));
	t.tasks = tasks;
	return t;
}

/** Zod's first few problems, with where they are. */
function zodError(what: string, e: z.ZodError): ActionError {
	const issues = e.issues.slice(0, 3).map((i) => `${i.path.join('.') || what}: ${i.message}`);
	return invalid(`${what}: ${issues.join('; ')}`, e.issues.slice(0, 5));
}

// ---------- saving, with the editors' checks ----------

/** The editor's Save (core/save.ts), with a refusal as an error that names what was refused. */
function saved(what: string, raw: Obj, r: Saved | Refused): Saved {
	if ('id' in r) return r;
	if (r.notFound) throw new ActionError('not_found', `No such ${what.toLowerCase()}.`);
	if (r.zod) throw zodError(`${what} “${raw.name ?? ''}”`, r.zod);
	throw invalid(`${what} “${raw.name ?? ''}”: ${r.error}.`);
}
const saveHabitForm = (run: Run, id: string | null, raw: Obj, applies: ScheduleApplies, logsFollow: LogsFollow = 'open') =>
	saved('Habit', raw, saveHabitChecked(run.accountId, id, raw, run.today, applies, logsFollow));

/** A habit's logs that keep an earlier plan of their Variant's Slots (see keepGoals), on its Variants in use. */
const keepingPlan = (habitId: string) =>
	db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status })
		.from(occurrence)
		.innerJoin(variant, eq(occurrence.variantId, variant.id))
		.where(and(eq(occurrence.habitId, habitId), eq(variant.archived, false), isNotNull(occurrence.goals)))
		.all()
		.sort((a, b) => a.date.localeCompare(b.date));

type FormSlot = HabitForm['variants'][number]['slots'][number];
type FormVariant = HabitForm['variants'][number];

/**
 * Change a habit through its form: `change` takes the form as it is and gives the new one, which
 * is checked and saved as the habit editor saves it. Every habit change (edit_habit and the Slot
 * changes) answers the same way: what changed, and which logs took the new Slots or kept the old.
 */
function editHabit(
	run: Run,
	op: SetupChange['op'],
	habitRef: string,
	change: (before: HabitForm) => Obj & { what?: string },
	opts: { applies?: ScheduleApplies; logsFollow?: LogsFollow }
): ChangeResult {
	const id = run.habit(habitRef);
	const before = getHabitForm(run.accountId, id);
	if (!before) throw new ActionError('not_found', `No habit “${habitRef}”.`);
	const { what, ...next } = change(before);
	const raw = resolveHabit(run, next, id);
	const kept = keepingPlan(id);
	const following = finishedFollowing(id);
	const { result, undo } = withSnapshot(run.accountId, id, () => saveHabitForm(run, id, raw, opts.applies ?? 'today', opts.logsFollow ?? 'open'));
	run.undo.push({ k: 'habit', snapshot: undo });
	run.touched.habits.add(id);
	const after = getHabitForm(run.accountId, id);
	const changed = changedFields(before, after);
	// Logs that took the Slots as they are now, and the finished ones that keep an earlier plan.
	const keeping = keepingPlan(id);
	const slotsChanged = JSON.stringify(before.variants) !== JSON.stringify(after?.variants);
	// Finished logs that would have kept the old Slots of a Variant that changed, had logsFollow not brought the new ones.
	const reach = opts.logsFollow === 'all' ? () => true : opts.logsFollow === 'today' ? (d: string) => d === run.today : () => false;
	const changedVariants = new Set(
		before.variants.filter((v) => JSON.stringify(v.slots) !== JSON.stringify(after?.variants.find((x) => x.id === v.id)?.slots)).map((v) => v.id)
	);
	const followed = [...kept, ...following.filter((f) => !!f.variantId && changedVariants.has(f.variantId) && reach(f.date))]
		.filter((k) => !keeping.some((x) => x.id === k.id))
		.sort((a, b) => a.date.localeCompare(b.date));
	const warnings = [...result.warnings, ...leftOut(raw, after)];
	if (keeping.length && (slotsChanged || opts.logsFollow))
		warnings.push(
			`${logsText(keeping, run.today)} keep${keeping.length === 1 ? 's' : ''} the Slots ${keeping.length === 1 ? 'it' : 'they'} had: the new ones don't reach ${keeping.length === 1 ? 'it' : 'them'}, so nothing can be logged in a new Slot there. To bring the Slots as they are now to them, send logsFollow: "${keeping.some((k) => k.date !== run.today) ? 'all' : 'today'}" (what is logged stays, and so does done or missed).`
		);
	const parts = [
		what ?? (changed.length ? changed.join(', ') : ''),
		followed.length ? `${logsText(followed, run.today)} take${followed.length === 1 ? 's' : ''} the Slots as they are now` : ''
	].filter(Boolean);
	return {
		op,
		summary: parts.length && (changed.length || followed.length) ? `Change habit “${before.name}”: ${parts.join('; ')}` : `Habit “${before.name}”: nothing changes`,
		habitId: id,
		changed,
		warnings
	};
}

const SLOT_NUMBERS = ['targets', 'minTargets', 'stretchTargets', 'minSets', 'stretchSets', 'fromLevel'] as const;

/**
 * Slot numbers the save left out: the rules clear what can't apply (a Minimum with Levels off,
 * targets on a tracker), so the answer says so instead of the number going quietly.
 */
function leftOut(raw: Obj, after: HabitForm | null): string[] {
	if (!after || !Array.isArray(raw.variants)) return [];
	const empty = (v: unknown) => v === null || v === undefined || (isObj(v) && !Object.keys(v).length);
	const where: string[] = [];
	const why = new Set<string>();
	for (const v of raw.variants as { id: string; name: string; slots: Obj[] }[]) {
		const saved = after.variants.find((x) => x.id === v.id);
		v.slots.forEach((s, i) => {
			const now = saved?.slots.find((x) => x.id === s.id) as Obj | undefined;
			const gone = now ? SLOT_NUMBERS.filter((k) => !empty(s[k]) && empty(now[k])) : [];
			if (!gone.length) return;
			where.push(`Slot ${i + 1}${after.variants.length > 1 ? ` of “${v.name}”` : ''}: ${gone.join(', ')}`);
			for (const k of gone)
				why.add(
					k === 'targets'
						? 'a tracker has no targets'
						: !after.levels.enabled
							? `Levels are off on “${after.name}” (turn them on first in the same request: edit_habit set: { levels: { enabled: true } })`
							: (k === 'minTargets' || k === 'minSets') && (now?.fromLevel === 'target' || now?.fromLevel === 'stretch')
								? `a Slot from the ${now?.fromLevel === 'target' ? 'Target' : 'Stretch'} up isn't part of a Minimum day, so it has no Minimum numbers`
								: "a level's own sets need a Task that logs something per set"
				);
		});
	}
	return where.length ? [`Not saved: ${where.join('; ')}. Why: ${[...why].join('; ')}.`] : [];
}

/** The habit's form with one Variant's Slots changed: the Variant by name or id, or its only one. */
function inVariant(run: Run, form: HabitForm, ref: string | undefined, edit: (v: FormVariant) => { slots: unknown[]; what: string }): Obj & { what: string } {
	const list = form.variants;
	if (!list.length) throw invalid(`“${form.name}” has no Variants, so no Slots.`);
	const v = ref ? (list.find((x) => x.id === ref) ?? list.find((x) => low(x.name) === low(ref))) : list.length === 1 ? list[0] : undefined;
	if (!v)
		throw invalid(
			ref
				? `“${form.name}” has no Variant “${ref}”. Its Variants: ${list.map((x) => x.name).join(', ')}.`
				: `“${form.name}” has ${list.length} Variants: say which with variant (${list.map((x) => x.name).join(', ')}).`
		);
	const { slots, what } = edit(v);
	return { ...form, variants: list.map((x) => (x.id === v.id ? { ...x, slots } : x)), what: list.length > 1 ? `${what} in “${v.name}”` : what };
}

/** A new Slot at a place counting from 1 (default last), from names: resolveHabit gives it its ids. */
function addSlot(run: Run, v: FormVariant, set: Obj, at: number | undefined) {
	const i = Math.min(at ?? v.slots.length + 1, v.slots.length + 1) - 1;
	const slots: unknown[] = [...v.slots];
	slots.splice(i, 0, { ...set, id: undefined });
	return { slots, what: `add Slot ${i + 1} “${slotName(run, set.taskId) ?? 'auto-filled'}”` };
}

/** One Slot changed: targets merged by field (null takes one away), everything else replaced. */
function editSlot(run: Run, v: FormVariant, pick: string | number, set: Obj) {
	const i = slotAt(run, v, pick);
	const old = v.slots[i];
	// Another Task: its fields differ, so the old numbers go unless new ones are sent.
	const taskId = typeof set.taskId === 'string' && set.taskId ? run.task(set.taskId) : set.taskId === null ? null : old.taskId;
	const moved = taskId !== old.taskId;
	const merged = (k: 'targets' | 'minTargets' | 'stretchTargets') => {
		const now = moved ? {} : old[k];
		if (set[k] === undefined) return now;
		if (set[k] === null) return {};
		if (!isObj(set[k])) throw invalid(`${k} takes numbers by field name, such as { "Reps": 12 }.`);
		const add = run.goals(taskId, set[k]) as Record<string, unknown>;
		return Object.fromEntries(Object.entries({ ...now, ...add }).filter(([, x]) => x !== null));
	};
	const next = { ...old, ...set, id: old.id, taskId, targets: merged('targets'), minTargets: merged('minTargets'), stretchTargets: merged('stretchTargets') };
	const what = changedFields(old, next);
	return {
		slots: v.slots.map((x, j) => (j === i ? next : x)),
		what: `change Slot ${i + 1} “${slotName(run, old.taskId) ?? 'auto-filled'}”${what.length ? `: ${what.join(', ')}` : ''}`
	};
}

function removeSlot(run: Run, v: FormVariant, pick: string | number) {
	const i = slotAt(run, v, pick);
	return { slots: v.slots.filter((_, j) => j !== i), what: `remove Slot ${i + 1} “${slotName(run, v.slots[i].taskId) ?? 'auto-filled'}”` };
}

/** A Task's name for a summary. */
function slotName(run: Run, taskRef: unknown): string | null {
	if (typeof taskRef !== 'string' || !taskRef) return null;
	return db.select({ name: task.name }).from(task).where(eq(task.id, run.task(taskRef))).get()?.name ?? null;
}

/** Which Slot of the Variant: its place from 1, its id, or its Task by id or name (one Slot with it). */
function slotAt(run: Run, v: FormVariant, pick: string | number): number {
	const listed = () => v.slots.map((x, i) => `${i + 1} ${slotName(run, x.taskId) ?? '(auto-filled)'}`).join(', ') || 'none';
	if (typeof pick === 'number') {
		if (pick > v.slots.length) throw invalid(`“${v.name}” has ${plural(v.slots.length, 'Slot')}: ${listed()}.`);
		return pick - 1;
	}
	const byId = v.slots.findIndex((x) => x.id === pick);
	if (byId >= 0) return byId;
	let taskId: string | null = null;
	try {
		taskId = run.task(pick);
	} catch {
		// Not a Task: the message below lists the Slots.
	}
	const hits = v.slots.flatMap((x: FormSlot, i) => (taskId && x.taskId === taskId ? [i] : []));
	if (hits.length === 1) return hits[0];
	if (hits.length > 1) throw invalid(`“${v.name}” has ${hits.length} Slots with “${pick}” (${hits.map((i) => i + 1).join(', ')}): say which by its place.`);
	throw invalid(`“${v.name}” has no Slot “${pick}”. Its Slots: ${listed()}.`);
}

/** A habit's finished logs (done or missed) that follow their Variant's Slots as they are now. */
const finishedFollowing = (habitId: string) =>
	db
		.select({ id: occurrence.id, date: occurrence.date, status: occurrence.status, variantId: occurrence.variantId })
		.from(occurrence)
		.innerJoin(variant, eq(occurrence.variantId, variant.id))
		.where(and(eq(occurrence.habitId, habitId), eq(variant.archived, false), isNull(occurrence.goals), inArray(occurrence.status, ['done', 'missed'])))
		.all();

/** "today's log (done)", "3 logs (2026-12-09 to 2026-12-11)", or both. */
function logsText(rows: { date: string; status: string }[], today: string): string {
	const now = rows.find((r) => r.date === today);
	const past = rows.filter((r) => r.date !== today);
	const span = past.length === 1 ? past[0].date : `${past[0]?.date} to ${past.at(-1)?.date}`;
	return [now ? `today's log (${now.status})` : '', past.length ? `${plural(past.length, 'earlier log')} (${span})` : ''].filter(Boolean).join(' and ');
}
function saveTaskForm(run: Run, id: string | null, raw: Obj, units: Record<string, 'convert' | 'relabel'> = {}) {
	// Unit choices by field id or name.
	const metrics = (Array.isArray(raw.metrics) ? raw.metrics : []) as { id: string; name: string }[];
	const choices = Object.fromEntries(Object.entries(units).map(([k, v]) => [metrics.find((m) => m.id === k || low(m.name) === low(k))?.id ?? k, v]));
	const r = saveTaskChecked(run.actor, id, raw, choices);
	if ('error' in r && /^Choose what happens/.test(r.error)) r.error += '. Pass units: {"<field>": "convert" or "relabel"} on edit_task';
	return saved('Task', raw, r);
}

// ---------- the changes ----------

const blankHabit = (today: string): HabitForm => ({
	name: '',
	direction: 'build',
	scoring: 'habit',
	notes: '',
	startDate: today,
	variants: [],
	schedule: null,
	parentId: null,
	cue: emptyCue(),
	streakRule: DEFAULT_STREAK_RULE,
	minimumCounts: true,
	levels: defaultLevels(),
	logButton: null,
	private: false,
	remind: false,
	reminder: null,
	identityIds: [],
	ifThen: { when: '', then: '', habitId: null },
	slipMeans: '',
	triggers: defaultTriggers(),
	reframe: '',
	bundle: { reward: '', strict: false },
	prep: [],
	reward: { celebrate: false, message: '', jar: null },
	cost: null,
	limit: null,
	progression: null,
	areaId: null,
	unlogged: 'missed'
});

/** A new Task's fields, timer and words from a Task type (by key or name), as the editor's Make a Task does. */
function fromType(run: Run, raw: Obj): Partial<TaskForm> {
	if (typeof raw.type !== 'string' || !raw.type) return {};
	const types = getTaskTypes(run.accountId);
	const t = types.find((x) => x.key === raw.type) ?? types.find((x) => low(x.name) === low(raw.type));
	if (!t) throw new ActionError('not_found', `No Task type “${raw.type}”. setup_read ref "settings" lists them (taskTypes), with the plain ones: ${PLAIN_TASK_TYPES.map((p) => p.name).join(', ')}.`);
	return { metrics: metricsFromType(t, getUnits(run.accountId)) as TaskForm['metrics'], restTimerEnabled: t.restTimerEnabled, ...rowWords(), ...t.words };
}

const blankTask = (): Partial<TaskForm> => ({ notes: '', restTimerEnabled: false, restTimerSeconds: 90, tags: [], metrics: [], parts: [], areaId: null, collectionIds: [] });

/** How to undo one change. */
type UndoStep =
	| { k: 'habit'; snapshot: string }
	| { k: 'task'; snapshot: string }
	| { k: 'added'; made: { habits: string[]; tasks: string[] } }
	| { k: 'archive'; t: 'habit' | 'task'; id: string; archived: boolean }
	| { k: 'pack'; undo: PackUndo }
	| { k: 'saved'; id: string }
	| { k: 'views'; before: ViewSettings; after: ViewSettings }
	| AccountUndo;

export interface ChangeResult {
	op: SetupChange['op'];
	/** One line, in the user's words. */
	summary: string;
	habitId?: string;
	taskId?: string;
	/** Top-level fields an edit changed. */
	changed?: string[];
	warnings?: string[];
}

type Op<K extends SetupChange['op']> = (run: Run, c: Extract<SetupChange, { op: K }>) => ChangeResult;

/** The top-level fields whose value differs. */
const changedFields = (a: object | null, b: object | null) =>
	[...new Set([...Object.keys(a ?? {}), ...Object.keys(b ?? {})])].filter(
		(k) => JSON.stringify((a as Obj | null)?.[k] ?? null) !== JSON.stringify((b as Obj | null)?.[k] ?? null)
	);
const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

/** A ready-made template (with the starter pack it brings) or a saved one (with the packs it names). */
function templateFrom(run: Run, from: string): { tpl: TemplateFile; packs: string[] } {
	const pack = PACK_OF[from] && !getPacks(run.accountId).includes(PACK_OF[from]) ? packById(PACK_OF[from]) : undefined;
	const builtIn = galleryItem(from, pack ? unitsWith(run.accountId, pack.id) : getUnits(run.accountId));
	if (builtIn) return { tpl: builtIn.template, packs: pack ? [pack.id] : [] };
	const saved = getSavedTemplate(run.accountId, from);
	if (saved) return { tpl: saved.template, packs: saved.template.packs };
	throw new ActionError('not_found', `No template “${from}”. setup_read with ref "templates" lists them.`);
}

/** A view change with names where it wants ids: views by name, Areas and habits by name. */
function resolveView(run: Run, raw: Obj): Obj {
	const c: Obj = { ...raw };
	const all = getViews(run.accountId);
	const { views: v, leftOut } = viewsSeen(run.actor, all);
	const page = c.page as Page;
	const viewId = (r: unknown, on?: Page) => {
		const s = String(r ?? '');
		if (s === DEFAULT_VIEW || s === 'last') return s;
		const mine = v.saved.filter((x) => !on || x.page === on);
		const hit = mine.find((x) => x.id === s) ?? mine.find((x) => low(x.name) === low(s));
		if (!hit) throw invalid(`No such view: “${s}”. setup_read ref "views" lists them.`);
		return hit.id;
	};
	if (typeof c.view === 'string') c.view = viewId(c.view, page);
	if ((c.op === 'delete' || c.op === 'rename') && typeof c.id === 'string') c.id = viewId(c.id);
	if (c.op === 'open' && typeof c.value === 'string') c.value = viewId(c.value, page);
	if (c.op === 'restore' && (leftOut.size || JSON.stringify(v) !== JSON.stringify(all))) throw invalid('restore puts every view back at once, and this key is not shown them all. setup_undo takes a change back.');
	if (c.op === 'undelete' && isObj(c.view) && leftOut.has(String(c.view.id))) throw invalid('No such view');
	/** The view an update changes: the one named, else the one the page is on. */
	const target = c.op === 'update' && PAGES.includes(page) ? ((c.view as string | undefined) ?? all.active[page] ?? initialView(all, page)) : null;
	if (target && leftOut.has(target)) throw invalid('The page is on a view this key is not shown. Say which view to change with view (a name, an id, or "default").');
	if (isObj(c.state)) {
		const st: Obj = { ...emptyState(), ...c.state };
		const u = unseenBy(run.actor);
		const pick = (what: string, items: { id: string; name: string }[], kept: ReadonlySet<string>, r: unknown) => {
			const mine = items.filter((x) => !kept.has(x.id));
			const hit = mine.find((x) => x.id === r) ?? mine.find((x) => low(x.name) === low(r));
			if (!hit) throw new ActionError('not_found', `No ${what} “${r}”.`);
			return hit.id;
		};
		// What the view is kept to already may come back as this key was shown it, also what it can't see or what is gone.
		const shown = target ? viewStateOf(v, page, target) : undefined;
		if (Array.isArray(st.areas)) st.areas = st.areas.map((a) => (a === '' || shown?.areas.includes(a) ? a : pick('Area', listAreas(run.accountId), u.areas, a)));
		if (typeof st.habit === 'string' && st.habit && st.habit !== shown?.habit) st.habit = run.habit(st.habit);
		if (typeof st.identity === 'string' && st.identity)
			st.identity =
				target && st.identity === shown?.identity
					? viewStateOf(all, page, target)!.identity
					: pick('identity', listIdentities(run.accountId).map((i) => ({ id: i.id, name: i.statement })), u.identities, st.identity);
		// A tag it was never shown can't have been taken out by it.
		const untold = target ? (viewStateOf(all, page, target)?.tags ?? []).filter((t) => !shown?.tags.includes(t)) : [];
		if (untold.length) st.tags = [...(Array.isArray(st.tags) ? st.tags : []), ...untold];
		c.state = st;
	}
	return c;
}

const viewName = (v: ViewSettings, id: string | undefined) => (!id || id === DEFAULT_VIEW ? 'Default' : (v.saved.find((x) => x.id === id)?.name ?? id));

const OPS: { [K in SetupChange['op']]: Op<K> } = {
	...(ACCOUNT_OPS as unknown as { [K in AccountOp]: Op<K> }),
	view: (run, c) => {
		const before = getViews(run.accountId);
		const change = resolveView(run, c.change);
		const r = changeViews(run.accountId, change);
		run.touched.views = true;
		// Its words name the view, so its event is about the habit that view is kept to, before or after.
		const named = before.saved.find((x) => x.id === (change.view ?? change.id ?? change.value ?? (change.op === 'update' ? before.active[change.page as string] : undefined)));
		for (const h of [named?.state.habit, isObj(change.state) ? change.state.habit : null]) if (typeof h === 'string' && h) run.about.habits.add(h);
		// The views as they read back, which is what setup_undo compares with.
		const after = getViews(run.accountId);
		if (JSON.stringify(before) !== JSON.stringify(after)) run.undo.push({ k: 'views', before, after });
		const page = typeof change.page === 'string' && change.page in PAGE_LABEL ? PAGE_LABEL[change.page as keyof typeof PAGE_LABEL] : '';
		const summary: Record<string, () => string> = {
			save: () => `Add the view “${change.name}” to ${page}`,
			update: () => `Change the view “${viewName(before, (change.view as string) ?? before.active[change.page as string])}” on ${page}`,
			select: () => `Put ${page} on the view “${viewName(before, change.view as string)}”`,
			delete: () => `Delete the view “${viewName(before, change.id as string)}”`,
			open: () => `${page} opens with ${change.value === 'last' ? 'the view it was on last' : `the view “${viewName(before, change.value as string)}”`}`,
			patch: () => `Change the layout: ${Object.keys(change).filter((k) => k !== 'op').join(', ')}`,
			template: () => `Switch to the view template “${TEMPLATES.find((t) => t.id === change.id)?.name ?? change.id}”`,
			restore: () => 'Put the views back as they were'
		};
		return { op: c.op, summary: summary[String(change.op)]?.() ?? 'Change the views', warnings: r.warnings };
	},

	add_habit: (run, c) => {
		const start = blankHabit(run.today);
		const raw = { ...start, ...c.habit } as Obj;
		// A build habit with nothing said about Variants gets one, named after it.
		if (raw.direction !== 'break' && (!Array.isArray(raw.variants) || !raw.variants.length) && !(isObj(raw.schedule) && raw.schedule.kind === 'group'))
			raw.variants = [{ id: 'main', name: String(raw.name ?? 'Main'), slots: [] }];
		const { id, warnings } = saveHabitForm(run, null, resolveHabit(run, raw, null), 'today');
		if (c.key) run.made.habits.set(c.key, id);
		run.touched.habits.add(id);
		run.undo.push({ k: 'added', made: { habits: [id], tasks: [] } });
		return { op: c.op, summary: `Add habit “${raw.name}”`, habitId: id, warnings };
	},
	edit_habit: (run, c) =>
		editHabit(run, c.op, c.habit, (before) => ({ ...before, ...c.set }), { applies: c.scheduleApplies, logsFollow: c.logsFollow }),
	slot: (run, c) =>
		editHabit(
			run,
			c.op,
			c.habit,
			(before) =>
				inVariant(run, before, c.variant, (v) => {
					if (c.slot === undefined) {
						if (c.delete || !c.set) throw invalid('Say which Slot with slot (its Task, id or place from 1), or send set alone to add one.');
						return addSlot(run, v, c.set, c.at);
					}
					if (c.at !== undefined) throw invalid('at places a new Slot (set without slot).');
					if (c.delete) return removeSlot(run, v, c.slot);
					if (!c.set) throw invalid('Send set (what changes in the Slot), or delete: true to take it out.');
					return editSlot(run, v, c.slot, c.set);
				}),
			{ logsFollow: c.logsFollow }
		),
	progression: (run, c) => {
		const id = run.habit(c.habit);
		const h = db.select().from(habit).where(eq(habit.id, id)).get()!;
		if (!h.progression) throw invalid(`“${h.name}” has no progression: set one with edit_habit (progression: { after, by, unit }).`);
		const suggested = raiseFor(h);
		const by = `${h.progression.by}${h.progression.unit === 'percent' ? '%' : h.progression.by === 1 ? ' step' : ' steps'}`;
		const variants = db.select({ id: variant.id }).from(variant).where(and(eq(variant.habitId, id), eq(variant.archived, false))).all();
		const aimed = db.select({ id: slot.id, taskId: slot.taskId, targets: slot.targets }).from(slot).where(inArray(slot.variantId, variants.map((v) => v.id))).all().filter((s) => Object.keys(s.targets ?? {}).length);
		const slots =
			c.answer === 'raise' && c.tasks
				? c.tasks.flatMap((t) => {
						const taskId = run.task(t);
						const of = aimed.filter((s) => s.taskId === taskId).map((s) => s.id);
						if (!of.length) throw new ActionError('invalid', `“${t}” has no target to raise in “${h.name}”.`);
						return of;
					})
				: null;
		const { result, undo } = withSnapshot(run.accountId, id, () => (c.answer === 'raise' ? raiseSome(run.actor, h, run.today, slots) : notYet(run.actor, id, run.today)));
		const lines = result?.lines ?? [];
		run.undo.push({ k: 'habit', snapshot: undo });
		run.touched.habits.add(id);
		return {
			op: c.op,
			summary:
				c.answer === 'raise'
					? `Raise the targets of “${h.name}” by ${by}${lines.length ? `: ${lines.join('; ')}` : ''}${result?.left ? ` (${result.left} more ${result.left === 1 ? 'Task stays as it is' : 'Tasks stay as they are'})` : ''}`
					: `Keep the targets of “${h.name}”; the count toward the next raise starts again today`,
			habitId: id,
			warnings: suggested ? [] : [`Today doesn't suggest a raise for “${h.name}” yet: it waits for ${h.progression.after} logs at Target or better in a row.`]
		};
	},
	add_task: (run, c) => {
		const raw = { ...blankTask(), ...fromType(run, c.task), ...c.task } as Obj;
		delete raw.type;
		const { id, warnings } = saveTaskForm(run, null, resolveTask(run, raw, null));
		if (c.key) run.made.tasks.set(c.key, id);
		run.touched.tasks.add(id);
		run.undo.push({ k: 'added', made: { habits: [], tasks: [id] } });
		return { op: c.op, summary: `Add Task “${raw.name}” to the Library`, taskId: id, warnings };
	},
	edit_task: (run, c) => {
		const id = run.task(c.task);
		const before = getTaskForm(run.accountId, id);
		if (!before) throw new ActionError('not_found', `No Task “${c.task}”.`);
		const raw = resolveTask(run, { ...before, ...c.set }, id);
		const { result, undo } = withTaskSnapshot(run.accountId, id, () => saveTaskForm(run, id, raw, c.units));
		run.undo.push({ k: 'task', snapshot: undo });
		run.touched.tasks.add(id);
		const changed = changedFields(before, getTaskForm(run.accountId, id));
		return {
			op: c.op,
			summary: changed.length ? `Change Task “${before.name}”: ${changed.join(', ')}` : `Task “${before.name}”: nothing changes`,
			taskId: id,
			changed,
			warnings: result.warnings
		};
	},
	add_template: (run, c) => {
		let tpl: TemplateFile;
		let packs: string[] = [];
		if (c.from) ({ tpl, packs } = templateFrom(run, c.from));
		else if (c.template) {
			const t = c.template;
			const name = isObj(t.habit) && typeof t.habit.name === 'string' ? t.habit.name : 'Template';
			const p = templateFile.safeParse(tidyTemplate({ format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, name, tasks: [], ...t }));
			if (!p.success) throw zodError('Template', p.error);
			tpl = p.data;
			packs = tpl.packs;
		} else throw invalid('add_template needs a template, or from: a template\'s slug or id.');
		// Say which habit and field is wrong, before adding says only that something is.
		const made = fromTemplate(applyAnswers(tpl, c.answers ?? {}), run.today, undefined, c.start ?? run.today);
		for (const h of [made.habit, ...made.children.map((x) => x.habit)]) {
			const p = habitForm.safeParse(h);
			if (!p.success) throw zodError(`Template habit “${h.name}”`, p.error);
		}
		// A template brings the starter packs it uses (units, groupings, measures) first, as the Gallery does.
		const taken = takePacks(run.accountId, packs);
		if (taken) run.undo.push({ k: 'pack', undo: taken });
		const r = addTemplate(run.accountId, tpl, { today: run.today, answers: c.answers, reuse: c.reuse ?? true, remind: c.remind, start: c.start });
		if ('error' in r) throw invalid(r.error);
		if (c.key) run.made.habits.set(c.key, r.habitId);
		for (const h of r.made.habits) run.touched.habits.add(h);
		for (const t of r.made.tasks) run.touched.tasks.add(t);
		run.undo.push({ k: 'added', made: r.made });
		const parts = [plural(r.created, 'new Task'), r.reused ? `${r.reused} from your Library` : '', r.inside ? plural(r.inside, 'habit') + ' inside' : ''].filter(Boolean);
		return { op: c.op, summary: `Add “${r.name}” (${parts.join(', ')})`, habitId: r.habitId };
	},
	archive: (run, c) => {
		const archived = c.archived ?? true;
		if (!c.habit === !c.task) throw invalid('archive takes a habit or a task.');
		if (c.habit) {
			const id = run.habit(c.habit);
			const h = db.select({ name: habit.name, archived: habit.archived }).from(habit).where(eq(habit.id, id)).get()!;
			if (h.archived !== archived) {
				if (archived) archiveHabit(run.accountId, id, run.today);
				else unarchiveHabit(run.accountId, id, run.today);
				run.undo.push({ k: 'archive', t: 'habit', id, archived });
			}
			run.touched.habits.add(id);
			return { op: c.op, summary: h.archived === archived ? `Habit “${h.name}” is already ${archived ? 'archived' : 'active'}` : `${archived ? 'Archive' : 'Bring back'} habit “${h.name}”`, habitId: id };
		}
		const id = run.task(c.task!);
		const t = db.select({ name: task.name, archived: task.archived }).from(task).where(eq(task.id, id)).get()!;
		if (t.archived !== archived) {
			setTaskArchived(run.accountId, id, archived);
			run.undo.push({ k: 'archive', t: 'task', id, archived });
		}
		run.touched.tasks.add(id);
		return { op: c.op, summary: t.archived === archived ? `Task “${t.name}” is already ${archived ? 'archived' : 'active'}` : `${archived ? 'Archive' : 'Bring back'} Task “${t.name}”`, taskId: id };
	},
	save_template: (run, c) => {
		const id = run.habit(c.habit);
		const who = { seen: (h: string) => canSeeHabit(run.actor, h), seenTask: (t: string) => !run.kept.has(t) };
		const file = c.set ? shareWith(run, id, c, who) : shareFile(run.accountId, id, { name: c.name, description: c.description, ...who });
		if (!file) throw new ActionError('not_found', `No habit “${c.habit}”.`);
		const saved = saveTemplate(run.accountId, file);
		run.about.habits.add(id);
		run.undo.push({ k: 'saved', id: saved });
		return { op: c.op, summary: `Keep “${file.name}” in My templates (Gallery), with ${plural(file.tasks.length, 'Task')}${file.children.length ? ` and ${plural(file.children.length, 'habit')} inside` : ''}`, habitId: id };
	}
};

type Who = Pick<ShareOptions, 'seen' | 'seenTask'>;
/** The template file with what the Share page adds (its form, lib/share.ts): the gallery details and the questions, their fields and Variants by name. */
function shareWith(run: Run, id: string, c: Extract<SetupChange, { op: 'save_template' }>, who: Who) {
	const sc = shareContext(run.accountId, id, who);
	if (!sc) return null;
	const names = [...Object.keys(shareForm.shape).filter((k) => k !== 'name' && k !== 'description')];
	const odd = Object.keys(c.set!).find((k) => !names.includes(k));
	if (odd) throw invalid(`save_template's set has no “${odd}”. It takes ${names.join(', ')}.`);
	if (c.set!.includeNote) requireScope(run.actor, 'notes');
	const all = sc.metrics.map((m) => `${m.task}: ${m.name}`);
	const fieldsOf = (r: unknown) => {
		const hits = sc.metrics.filter((m) => m.id === r || low(m.name) === low(r) || low(`${m.task}: ${m.name}`) === low(r));
		if (!hits.length) throw new ActionError('not_found', `No number “${r}” to ask for. ${all.length ? `It has: ${all.join('; ')}.` : 'Its Tasks have none.'}`);
		return hits;
	};
	const variantOf = (r: unknown) => {
		const v = sc.habit.variants.find((x) => x.id === r || low(x.name) === low(r));
		if (!v) throw new ActionError('not_found', `No Variant “${r}” in ${sc.habit.name}.`);
		return v.id;
	};
	const numbers = Array.isArray(c.set!.numbers)
		? c.set!.numbers.map((n) => {
				if (!isObj(n) || !Array.isArray(n.fields) || !n.fields.length) throw invalid('Each of numbers takes label and fields: the fields its answer sets.');
				const { fields: asked, leave, ...rest } = n;
				const hits = asked.flatMap(fieldsOf);
				return { label: hits[0].name, unit: hits[0].unit, default: hits.find((m) => m.target !== null)?.target ?? 0, ...rest, metrics: [...new Set(hits.map((m) => m.id))], ...(Array.isArray(leave) ? { leave: leave.map(variantOf) } : {}) };
			})
		: c.set!.numbers;
	const form = { ...shareStart(c.name ?? sc.habit.name, sc.ctx), description: c.description ?? '', ...c.set, ...(numbers === undefined ? {} : { numbers }) };
	const parsed = shareForm.safeParse(form);
	if (!parsed.success) throw invalid(`save_template's set: ${parsed.error.issues[0].path.join('.')}: ${parsed.error.issues[0].message}`);
	const r = sharedFile(run.accountId, id, parsed.data, who);
	if ('error' in r) throw invalid(r.error);
	return r.file;
}

// ---------- preview and apply ----------


type Described = ReturnType<typeof describe>;

/** What describe leaves out of a habit but a person checks before saying yes: only what is set. */
function settingsOf(actor: Actor, id: string) {
	const accountId = actor.accountId;
	const notes = actor.scopes.has('notes');
	const f = getHabitForm(accountId, id);
	if (!f) return {};
	const habitName = (x: string | null) =>
		x ? (canSeeHabit(actor, x) ? (db.select({ name: habit.name }).from(habit).where(eq(habit.id, x)).get()?.name ?? null) : 'a private habit') : null;
	const cue = [f.cue.time, f.cue.range, f.cue.place && `at ${f.cue.place}`, (habitName(f.cue.afterHabitId) ?? f.cue.afterText) && `after ${habitName(f.cue.afterHabitId) ?? f.cue.afterText}`].filter(Boolean).join(' · ');
	const identities = listIdentities(accountId).filter((i) => f.identityIds.includes(i.id)).map((i) => i.statement);
	return Object.fromEntries(
		Object.entries({
			cue: cue || null,
			askEarly: f.cue.askEarly ? `asks in the app before a log more than ${f.cue.askEarly} h early` : null,
			levels: f.levels.enabled ? { minimum: f.levels.minimum, target: f.levels.target, stretch: f.levels.stretch } : null,
			reminder: f.remind ? (f.reminder?.time ?? 'on') : null,
			logButton: f.logButton,
			private: f.private || null,
			unlogged: f.unlogged === 'ignore' ? 'ignored (not counted as missed)' : null,
			identities: identities.length ? identities : null,
			ifThen: f.direction === 'break' && (f.ifThen.when || f.ifThen.then) ? `When ${f.ifThen.when}, then ${f.ifThen.then || habitName(f.ifThen.habitId)}` : null,
			slipMeans: f.direction === 'break' && f.slipMeans ? f.slipMeans : null,
			limit: f.limit,
			cost: f.cost,
			progression: f.progression,
			prep: f.prep.length ? f.prep : null,
			notes: notes && f.notes ? `${f.notes.slice(0, 200)}${f.notes.length > 200 ? '…' : ''}` : null
		}).filter(([, v]) => v !== null && v !== undefined)
	);
}

/**
 * One setting across every habit (not archived), so checking it doesn't take a read per habit:
 * the fields asked for, as paths into the habit's form ("unlogged", "cue.time", "levels.enabled"),
 * or without fields each habit's settings in short, as a setup preview shows them.
 */
function readHabits(actor: Actor, fields: string[] | undefined) {
	const notes = actor.scopes.has('notes');
	const habits = listHabits(actor.accountId).filter((h) => canSeeHabit(actor, h.id));
	const forms = habits.map((h) => ({ h, f: getHabitForm(actor.accountId, h.id)! }));
	if (!fields?.length)
		return {
			habits: forms.map(({ h, f }) => ({ id: h.id, name: h.name, streakRule: f.streakRule.kind, ...settingsOf(actor, h.id) })),
			next: 'Send fields (paths into the habit form, such as "unlogged", "cue.time" or "levels.enabled") to read exactly those; setup_guide topic "habit" has the form.'
		};
	const keys = new Set(Object.keys(habitForm.shape));
	const bad = fields.filter((p) => !keys.has(p.split('.')[0]));
	if (bad.length) throw invalid(`The habit form has no ${bad.map((p) => `“${p}”`).join(', ')}. Its fields: ${[...keys].join(', ')}.`);
	const shown = fields.filter((p) => notes || p.split('.')[0] !== 'notes');
	return {
		habits: forms.map(({ h, f }) => ({ id: h.id, name: h.name, ...Object.fromEntries(shown.map((p) => [p, getPath(f, p) ?? null])) })),
		...(shown.length < fields.length ? { privacy: 'notes is left out: this key has no notes access.' } : {})
	};
}

/** The views as a person reads them: each page's views (only what differs from a blank view) and the layout. */
function viewsOf({ views: v, leftOut }: ViewsSeen) {
	const blank = emptyState() as Record<string, unknown>;
	const set = (st: Record<string, unknown>) => Object.fromEntries(Object.entries(st).filter(([k, x]) => JSON.stringify(x) !== JSON.stringify(blank[k])));
	return {
		template: v.template,
		startPage: v.startPage,
		pages: Object.fromEntries(
			PAGES.map((p) => [
				p,
				{
					on: leftOut.has(v.active[p]) ? 'a view this key is not shown' : viewName(v, v.active[p] ?? DEFAULT_VIEW),
					views: [{ name: 'Default', id: DEFAULT_VIEW, state: set((v.defaults[p] ?? {}) as Record<string, unknown>) }, ...v.saved.filter((x) => x.page === p).map((x) => ({ name: x.name, id: x.id, state: set(x.state) }))]
				}
			])
		),
		today: { ...v.today, order: `${v.today.order.length} habits in My order` },
		habits: v.habits,
		history: v.history,
		hidden: v.hidden
	};
}

/** The touched habits and Tasks as describe shows them (without the running totals), with their settings. */
function slice(d: Described, touched: Run['touched'], actor: Actor) {
	return {
		habits: d.habits.filter((h) => touched.habits.has(h.id)).map(({ totals: _t, ...h }) => (void _t, { ...h, settings: settingsOf(actor, h.id) })),
		tasks: d.tasks.filter((t) => touched.tasks.has(t.id))
	};
}

const checkOf = (accountId: string, changes: unknown, before: unknown) =>
	createHash('sha256').update(JSON.stringify([accountId, changes, before])).digest('base64url').slice(0, 16);

const KEEP_MS = 24 * 3600_000;

/** Setting up, and taking it back, can touch any habit. */
function requireEvery(actor: Actor) {
	if (actor.habitIds) throw new ActionError('forbidden', 'Setting up needs a key that can see every habit. This one is limited to some.');
}

/** Preview a setup request, or apply it with `apply: true` and the check its preview gave: nothing is saved that wasn't shown. */
export function runSetup(actor: Actor, input: SetupInput) {
	requireScope(actor, 'edit');
	requireScope(actor, 'read');
	requireEvery(actor);
	if (input.apply && !input.check)
		throw invalid('Nothing was saved: preview first. Call setup with the same changes and without apply, show the user what it answers, and once they agree call it again with apply: true and the check from that answer.');
	const today = userToday(actor.accountId, actor.tz);
	const exec = () => {
		const start = describe(actor);
		const viewsBefore = viewsSeen(actor, getViews(actor.accountId));
		const accountBefore = accountOf(actor);
		const run = new Run(actor, today);
		/** As things are before: read now, cut to what the changes touch once they are known. */
		const settingsBefore = new Map(listHabits(actor.accountId, { archived: true }).map((h) => [h.id, settingsOf(actor, h.id)]));
		const changes: ChangeResult[] = [];
		input.changes.forEach((c, i) => {
			try {
				changes.push((OPS[c.op] as Op<typeof c.op>)(run, c as never));
			} catch (e) {
				if (e instanceof ActionError) throw new ActionError(e.code, `Change ${i + 1} (${c.op}): ${e.message}`, e.details);
				throw e;
			}
		});
		// The account's own things (settings, measures, Stats, Areas…): only the parts that changed.
		const account = accountDiff(accountBefore, accountOf(actor));
		const before = {
			habits: start.habits.filter((h) => run.touched.habits.has(h.id)).map(({ totals: _t, ...h }) => (void _t, { ...h, settings: settingsBefore.get(h.id) ?? {} })),
			tasks: start.tasks.filter((t) => run.touched.tasks.has(t.id)),
			...(run.touched.views ? { views: viewsOf(viewsBefore) } : {}),
			...(account ? { account: account.before } : {})
		};
		const after = { ...slice(describe(actor), run.touched, actor), ...(run.touched.views ? { views: viewsOf(viewsSeen(actor, getViews(actor.accountId))) } : {}), ...(account ? { account: account.after } : {}) };
		return { run, changes, before, after, check: checkOf(actor.accountId, input.changes, before) };
	};

	if (!input.apply) {
		const r = dryRun(exec);
		return {
			preview: true,
			check: r.check,
			summary: r.changes.map((c) => c.summary),
			changes: r.changes,
			before: r.before,
			after: r.after,
			next: 'Nothing is saved yet. Show the user what changes, in plain words, and ask. To make it happen, call setup again with the same changes, apply: true and this check. Things this makes get their ids when it is applied, so cite those from the apply answer, not from here.'
		};
	}

	return db.transaction(() => {
		const r = exec();
		if (input.check !== r.check)
			throw new ActionError('conflict', 'Something changed since the preview (or the changes are not the same). Preview again and show the user the new result.');
		const id = randomUUID();
		const summary = r.changes.map((c) => c.summary);
		db.insert(undoSnapshot).values({ id, accountId: actor.accountId, data: { setup: r.run.undo, summary, today } }).run();
		const both = (k: 'habits' | 'tasks') => [...new Set([...r.run.touched[k], ...r.run.about[k]])];
		emit(actor, 'setup.applied', { data: { undo: id, summary, habits: both('habits'), tasks: both('tasks') } });
		return {
			preview: false,
			undo: id,
			summary,
			changes: r.changes,
			after: r.after,
			next: 'Saved. Tell the user what changed. setup_undo with this undo id puts it all back (for a day).'
		};
	});
}

interface SetupBatch {
	setup: UndoStep[];
	summary: string[];
	undone?: boolean;
}

/** Put back everything one applied setup request changed, newest change first. */
export function undoSetup(actor: Actor, id: string) {
	requireScope(actor, 'edit');
	requireEvery(actor);
	const row = db.select().from(undoSnapshot).where(and(eq(undoSnapshot.id, id), eq(undoSnapshot.accountId, actor.accountId))).get();
	const b = row?.data as SetupBatch | undefined;
	if (!row || !Array.isArray(b?.setup) || Date.now() - row.createdAt.getTime() > KEEP_MS) throw new ActionError('not_found', 'No setup change with that id to undo (they are kept for a day).');
	if (b.undone) throw new ActionError('conflict', 'That setup change was already undone.');
	const today = userToday(actor.accountId, actor.tz);
	const kept: string[] = [];
	db.transaction(() => {
		for (const u of [...b.setup].reverse()) {
			switch (u.k) {
				case 'habit':
					if (!restoreSnapshot(actor.accountId, u.snapshot)) kept.push('a habit changed again since, so it stays as it is now');
					break;
				case 'task':
					if (!restoreTaskSnapshot(actor.accountId, u.snapshot)) kept.push('a Task changed again since, so it stays as it is now');
					break;
				case 'added':
					if (u.made.habits.length) unadd(actor.accountId, u.made, today);
					else for (const t of u.made.tasks) trash(actor.accountId, 'task', t, today);
					break;
				case 'archive':
					if (u.t === 'habit') (u.archived ? unarchiveHabit : archiveHabit)(actor.accountId, u.id, today);
					else setTaskArchived(actor.accountId, u.id, !u.archived);
					break;
				case 'pack': {
					const why = undoPack(actor.accountId, u.undo);
					if (why) kept.push(why);
					break;
				}
				case 'saved':
					deleteSavedTemplate(actor.accountId, u.id);
					break;
				case 'views':
					if (JSON.stringify(getViews(actor.accountId)) === JSON.stringify(u.after)) changeViews(actor.accountId, { op: 'restore', views: u.before });
					else kept.push('the views changed again since, so they stay as they are now');
					break;
				default: {
					const why = undoAccount(actor, u, today);
					if (why) kept.push(why);
				}
			}
		}
		db.update(undoSnapshot).set({ data: { ...b, undone: true } }).where(eq(undoSnapshot.id, id)).run();
		emit(actor, 'setup.undone', { data: { undo: id, summary: b.summary, kept } });
	});
	return { undone: b.summary, kept };
}

// ---------- reading what to change ----------

/** Names for the ids in a form, so it reads without another call. */
function namesFor(accountId: string, taskIds: string[]) {
	const tasks = taskIds.length ? db.select({ id: task.id, name: task.name }).from(task).where(inArray(task.id, taskIds)).all() : [];
	const fields = taskIds.length
		? db.select({ id: metric.id, taskId: metric.taskId, name: metric.name, unit: metric.unit, type: metric.type }).from(metric).where(and(inArray(metric.taskId, taskIds), eq(metric.archived, false))).all()
		: [];
	return {
		tasks: Object.fromEntries(tasks.map((t) => [t.id, t.name])),
		fields: Object.fromEntries(fields.map((m) => [m.id, `${tasks.find((t) => t.id === m.taskId)?.name ?? ''} › ${m.name}${m.unit ? ` (${m.unit})` : ''}`]))
	};
}

/**
 * What to change, in the shape setup takes: a habit's or Task's form with names for its ids, a
 * habit as a template file (to copy or share), a template, the list of templates, or the views.
 */
export function readSetup(actor: Actor, input: { ref: string; as?: 'form' | 'template'; fields?: string[] }) {
	requireScope(actor, 'read');
	const m = input.ref.trim().match(/^(habits|habit|task|template|templates|views|settings|stats)(?::(.*))?$/i);
	if (!m) throw invalid('ref is habits, habit:<id or name>, task:<id or name>, template:<slug or id>, templates, views, settings, or stats.');
	const kind = m[1].toLowerCase();
	const what = (m[2] ?? '').trim();
	const accountId = actor.accountId;
	switch (kind) {
		case 'habits':
			return readHabits(actor, input.fields);
		case 'settings':
			return readAccount(actor);
		case 'stats':
			return readStats(actor);
		case 'views':
			return {
				views: viewsOf(viewsSeen(actor, getViews(accountId))),
				options: {
					pages: PAGES,
					sorts: SORTS,
					groups: GROUPS,
					todayRows: ROWS,
					todaySections: SECTIONS,
					todayDone: DONE_MODES,
					todayWidgets: WIDGETS,
					todayLines: LINES,
					todayHeadline: STATS,
					habitsLines: HABIT_LINES,
					features: FEATURES,
					templates: TEMPLATES.map((t) => ({ id: t.id, name: t.name, blurb: t.blurb })),
					about:
						'Each Today view keeps its own words in its state: rows (todayRows), num (todayHeadline; "last" is the last value its main field logged), done (todayDone), hide (todayLines), first, fits and status. A hidden headline is kept as num "none" and status "due" as "all" (done says where finished habits go), so a view read back says those. todaySections and todayWidgets are kept only for older accounts, from before each view had its own words: no page reads them now.'
				},
				next: 'Change them with setup (op view, change: one view change; setup_guide topic "views").'
			};
		case 'templates':
			return {
				builtIn: listGallery(getUnits(accountId)).map((g) => ({
					ref: `template:${g.slug}`,
					name: g.template.name,
					description: g.template.description,
					category: g.template.meta?.category ?? 'Other',
					daysPerWeek: g.template.meta?.daysPerWeek ?? null,
					minutesPerDay: g.template.meta?.minutesPerDay ?? null,
					questions: g.template.questions.map((q) => ({ key: q.key, kind: q.kind, label: q.label, default: q.default }))
				})),
				mine: listSavedTemplates(accountId).map((s) => ({ ref: `template:${s.id}`, name: s.template.name, description: s.template.description })),
				next: 'Read one with setup_read ref "template:<slug>", or add it with setup (add_template, from: "<slug>", answers).'
			};
		case 'template': {
			const t = galleryItem(what, getUnits(accountId))?.template ?? getSavedTemplate(accountId, what)?.template;
			if (!t) throw new ActionError('not_found', `No template “${what}”. setup_read with ref "templates" lists them.`);
			return { ref: `template:${what}`, template: t, next: 'add_template takes it as it is (from) or changed (template).' };
		}
		case 'habit': {
			if (!what) throw invalid('Name the habit: habit:<id or name>.');
			const id = findHabit(actor, what).id;
			if (input.as === 'template') {
				const kept = hiddenTasks(actor);
				const file = shareFile(accountId, id, { noHowTo: !actor.scopes.has('notes'), seen: (h) => canSeeHabit(actor, h), seenTask: (t) => !kept.has(t) });
				if (!file) throw new ActionError('not_found', 'No such habit.');
				return { ref: `habit:${id}`, template: file, next: 'Change it and pass it to add_template to make a new habit like this one.' };
			}
			const full = getHabitForm(accountId, id)!;
			// A habit's note is private like the journal: only for a key with notes access (an edit keeps it).
			const { notes: _n, ...rest } = full;
			const form = actor.scopes.has('notes') ? full : (void _n, rest as HabitForm);
			const taskIds = [...new Set(form.variants.flatMap((v) => v.slots.map((s) => s.taskId)).filter((x): x is string => !!x))];
			const all = listHabits(accountId, { archived: true });
			return {
				ref: `habit:${id}`,
				id,
				form,
				names: {
					...namesFor(accountId, taskIds),
					habits: Object.fromEntries(
						all.filter((h) => h.id === form.parentId || h.id === form.cue.afterHabitId || h.id === form.ifThen.habitId).map((h) => [h.id, canSeeHabit(actor, h.id) ? h.name : 'a private habit'])
					),
					areas: Object.fromEntries(listAreas(accountId).filter((a) => a.id === form.areaId).map((a) => [a.id, a.name])),
					identities: Object.fromEntries(listIdentities(accountId).filter((i) => form.identityIds.includes(i.id)).map((i) => [i.id, i.statement]))
				},
				next: 'Change it with setup (edit_habit, set: only the fields that change).'
			};
		}
		case 'task': {
			if (!what) throw invalid('Name the Task: task:<id or name>.');
			const run = new Run(actor, userToday(accountId, actor.tz));
			const id = run.task(what);
			const full = getTaskForm(accountId, id)!;
			const { notes: _n, ...rest } = full;
			const form = actor.scopes.has('notes') ? full : (void _n, rest as TaskForm);
			const inside = form.parts.flatMap((p) => (p.kind === 'task' ? [p.taskId] : []));
			return {
				ref: `task:${id}`,
				id,
				form,
				names: { ...namesFor(accountId, inside), areas: Object.fromEntries(listAreas(accountId).filter((a) => a.id === form.areaId).map((a) => [a.id, a.name])) },
				next: 'Change it with setup (edit_task, set: only the fields that change).'
			};
		}
	}
	throw invalid('Unknown ref.');
}
