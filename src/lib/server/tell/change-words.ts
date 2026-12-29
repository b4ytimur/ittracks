// A change to the setup as a card shows it: every single thing it changes, as it was and as it will be, worked out by
// comparing what setup says was there with what will be there. So the card shows what the change does, whatever the
// assistant says it does.
import { dayLabel } from '../bulk/report';
import type { ChangeResult, SetupChange } from '../core/setup';
import type { ISODate } from '#lib/engine/dates.ts';
import type { Line, Row } from '#lib/tell/tell.ts';

type Obj = Record<string, unknown>;
export interface SetupPreview {
	changes: ChangeResult[];
	before: Obj;
	after: Obj;
}
/** One thing that can be said of something, by a key that stays the same when its name changes. */
type Facts = Map<string, { label: string; value: string }>;

/** How each part is called; one that isn't here goes by its own name in words. */
const LABEL: Record<string, string> = {
	schedule: 'Schedule', phases: 'Phases', startDate: 'Starts', cue: 'When', askEarly: 'Before an early log', minimum: 'Minimum', target: 'Target', stretch: 'Stretch', reminder: 'Reminder',
	logButton: 'Button on Today', unlogged: 'A day nobody logs', identities: 'Identity', ifThen: 'If and then', slipMeans: 'What counts as a slip', progression: 'Raising the goal', prep: 'To prepare',
	streakRule: 'Streak', inGroup: 'Inside', fromLevel: 'From level', dayStart: 'The day starts', ranges: 'Parts of the day', pastDays: 'Days back that can be logged', nudgeYesterday: 'Asks about yesterday',
	dayNote: 'Note for the day', guidedSetup: 'Guided setup', taskTypes: 'Task types', habitStatsTabs: 'Stats of a habit', todayNumbers: 'Numbers on Today', shortcuts: 'App icon’s menu',
	myTemplates: 'My templates', vacations: 'Holiday', pauses: 'Pause', packs: 'Starter packs', perSet: 'Each set', sameDay: 'Logged twice a day', direction: 'Kind'
};
const labelOf = (key: string) => LABEL[key] ?? (key.charAt(0).toUpperCase() + key.slice(1)).replace(/([a-z])([A-Z])/g, (_, a, b) => `${a} ${b.toLowerCase()}`);

/** Parts of a field whose value says it all, without what the part is called. */
const BY_ITSELF: Record<string, (v: unknown) => string> = { type: String, unit: String, sameDay: (v) => (v === 'add' ? 'adds up over a day' : 'the last one of a day counts') };

/** Ids, and what is only there for a program. */
const UNSAID = new Set(['id', 'ref', 'taskId', 'habitId', 'variantId', 'parentId', 'totals', 'autoFilled']);
/** What a new habit or Task has without anyone asking for it. */
const PLAIN: Record<string, string> = { Archived: 'no', Kind: 'build', Streak: 'neverTwice', 'A day nobody logs': 'missed', 'Button on Today': 'target' };

const isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v);
const empty = (v: unknown) => v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length) || (isObj(v) && !Object.keys(v).length);

/** A value in words; nothing for none. */
function say(v: unknown): string {
	if (empty(v)) return '';
	if (typeof v === 'boolean') return v ? 'yes' : 'no';
	if (typeof v === 'string') return /^\d{4}-\d{2}-\d{2}$/.test(v) ? dayLabel(v) : v;
	if (Array.isArray(v)) return v.map(say).filter(Boolean).join(', ');
	if (!isObj(v)) return String(v);
	if (typeof v.from === 'string' && 'to' in v) return `${say(v.from)}${v.to ? ` to ${say(v.to)}` : ' on'}${v.schedule ? `: ${say(v.schedule)}` : ''}${v.note ? ` (${say(v.note)})` : ''}${v.habit ? `, ${say(v.habit)}` : ''}`;
	const { name, ...rest } = v;
	const more = Object.entries(rest)
		.filter(([k, x]) => !UNSAID.has(k) && !empty(x) && x !== false)
		.map(([k, x]) => (x === true ? labelOf(k).toLowerCase() : BY_ITSELF[k] ? BY_ITSELF[k](x) : `${labelOf(k).toLowerCase()} ${say(x)}`));
	return name ? `${say(name)}${more.length ? ` (${more.join(', ')})` : ''}` : more.join(', ');
}

/** Everything there is to say of a habit or Task (as describe shows it), one fact for each thing that can change on its own. */
function facts(o: Obj | undefined): Facts {
	const out: Facts = new Map();
	const put = (key: string, label: string, v: unknown) => {
		const value = say(v);
		if (value) out.set(key, { label, value });
	};
	const walk = (key: string, label: string, v: unknown) => {
		if (!isObj(v)) return put(key, label, v);
		for (const [k, x] of Object.entries(v)) if (!UNSAID.has(k)) walk(`${key}.${k}`, labelOf(k), x);
	};
	for (const [k, v] of Object.entries(o ?? {})) {
		if (UNSAID.has(k)) continue;
		if (k === 'settings') for (const [s, x] of Object.entries(v as Obj)) walk(s, labelOf(s), x);
		else if (k === 'variants') variants(v as Obj[], put);
		else if (k === 'fields') for (const f of v as Obj[]) put(`fields.${f.id}`, 'Field', f);
		else if (k === 'inside') (v as Obj[]).forEach((p, i, all) => slot(`inside.${p.taskId}.${all.slice(0, i).filter((x) => x.taskId === p.taskId).length}`, 'Inside it', p, false, put));
		else put(k, labelOf(k), v);
	}
	return out;
}
type Put = (key: string, label: string, v: unknown) => void;

function variants(all: Obj[], put: Put) {
	for (const v of all) {
		const tasks = (v.tasks as Obj[]) ?? [];
		if (all.length > 1) put(`variants.${v.id}`, 'Variant', v.name);
		tasks.forEach((t, i) => slot(`variants.${v.id}.${t.taskId}.${tasks.slice(0, i).filter((x) => x.taskId === t.taskId).length}`, all.length > 1 ? `In ${v.name}` : 'Task', t, all.length === 1 && tasks.length === 1, put));
	}
}
/** A Task where it is used: that it is there, its sets, and each of its targets. `alone`: the only one, so its name goes without saying. */
function slot(key: string, where: string, t: Obj, alone: boolean, put: Put) {
	const name = say(t.task) || 'Filled by itself';
	put(key, where, name);
	const label = (k: string) => (alone ? k : `${name} · ${k}`);
	for (const [k, x] of Object.entries(t)) if (!UNSAID.has(k) && k !== 'task' && k !== 'targets' && k !== 'step') put(`${key}.${k}`, label(labelOf(k)), x);
	for (const [k, x] of Object.entries((t.targets as Obj) ?? {})) put(`${key}.targets.${k}`, label(k), x);
}

/** What differs, in the order it is said. */
function compare(was: Facts, now: Facts): (Line & { key: string })[] {
	return [...new Set([...was.keys(), ...now.keys()])].flatMap((key) => {
		const [a, b] = [was.get(key), now.get(key)];
		if (a?.value === b?.value) return [];
		// A Task taken out says so once, not once for each of its targets.
		const up = key.split('.').slice(0, 3).join('.');
		if (key !== up && key.startsWith('variants.') && was.has(up) !== now.has(up) && !b) return [];
		return [{ key, name: (b ?? a)!.label, ...(a ? { was: a.value } : {}), ...(b ? { now: b.value } : {}) }];
	});
}

/** The account's own things: a list says what goes and what comes. What only waits to go back on the icon's menu is no change to say. */
function accountLines(was: Obj, now: Obj): Line[] {
	return [...new Set([...Object.keys(was), ...Object.keys(now)])].flatMap((k): Line[] => {
		if (k === 'shortcutsWaiting') return [];
		const [a, b] = [was[k], now[k]];
		if (Array.isArray(a) && Array.isArray(b)) {
			const [as, bs] = [a.map(say), b.map(say)];
			const [gone, come] = [as.filter((x) => !bs.includes(x)), bs.filter((x) => !as.includes(x))];
			if (!gone.length && !come.length) return JSON.stringify(a) === JSON.stringify(b) ? [] : [{ name: labelOf(k), was: as.join(', '), now: bs.join(', ') }];
			return Array.from({ length: Math.max(gone.length, come.length) }, (_, i) => ({ name: labelOf(k), ...(gone[i] ? { was: gone[i] } : {}), ...(come[i] ? { now: come[i] } : {}) }));
		}
		if (isObj(a) && isObj(b)) return accountLines(a, b);
		return JSON.stringify(a ?? null) === JSON.stringify(b ?? null) ? [] : [{ name: labelOf(k), ...(empty(a) ? {} : { was: say(a) }), ...(empty(b) ? {} : { now: say(b) }) }];
	});
}

/** The parts of a habit's or Task's form that go by another name in what describe shows. */
const SHOWN_AS: Record<string, string[]> = { schedule: ['schedule', 'phases', 'variants'], cue: ['cue', 'askEarly'], remind: ['reminder'], areaId: ['area'], identityIds: ['identities'], triggers: ['feelings'], metrics: ['fields'], parts: ['inside'], parentId: ['inGroup'] };

/** Every line of a card for a change to the setup. None: it would change nothing. */
export function setupLines({ changes, before, after }: SetupPreview, today: ISODate): Line[] {
	const lines: Line[] = [];
	const things = (['habits', 'tasks'] as const).flatMap((kind) => {
		const [was, now] = [(before[kind] as Obj[]) ?? [], (after[kind] as Obj[]) ?? []];
		return [...new Set([...was, ...now].map((x) => x.id as string))].map((id) => ({ id, was: was.find((x) => x.id === id), now: now.find((x) => x.id === id) }));
	});
	const several = things.length > 1;
	for (const t of things) {
		const called = String((t.was ?? t.now)!.name);
		let own = compare(facts(t.was), facts(t.now));
		if (!t.was) own = own.filter((l) => l.name !== 'Name' && PLAIN[l.name] !== l.now && !(l.name === 'Starts' && t.now!.startDate === today));
		// A part that changed in a way its words don't show still has to be on the card.
		for (const c of changes.filter((c) => c.habitId === t.id || c.taskId === t.id))
			for (const f of c.changed ?? [])
				if (!own.some((l) => (SHOWN_AS[f] ?? [f]).some((k) => l.key === k || l.key.startsWith(`${k}.`)))) own.push({ key: f, name: labelOf(f), now: 'changed' });
		if (!own.length && !t.was) own = [{ key: 'new', name: 'New', now: called }];
		lines.push(
			...own.map(({ key, name, ...l }): Line => {
				const archived = key === 'archived' && t.was && (l.now === 'yes' ? 'Leaves your lists, keeps every log' : 'Back on your lists');
				if (archived) return several ? { name: called, now: archived } : { name: archived };
				return { name: several ? `${called} · ${name}` : name, ...l };
			})
		);
	}
	lines.push(...accountLines((before.account as Obj) ?? {}, (after.account as Obj) ?? {}));
	if (before.views || after.views) lines.push(...accountLines((before.views as Obj) ?? {}, (after.views as Obj) ?? {}));
	return lines;
}

/** The parts of a habit that one short sentence changes, and what somebody would call it: a part that isn't here is asked first. */
const SMALL: Record<string, string> = { name: 'name', schedule: 'how often', cue: 'time', reminder: 'time', targets: 'goal' };

/**
 * A change so small that its Undo is question enough: one of those parts of one habit there is. It says what is saved;
 * null for anything else. What counts is what the change does, so one that goes on to other parts is none.
 */
export function smallChange({ changes, before, after }: SetupPreview): Row[] | null {
	const [was, now] = [(before.habits as Obj[]) ?? [], (after.habits as Obj[]) ?? []];
	const others = (o: Obj) => Object.entries(o).some(([k, v]) => k !== 'habits' && !empty(v));
	if (changes.length !== 1 || changes[0].warnings?.length || was.length !== 1 || now.length !== 1 || was[0].id !== now[0].id || others(before) || others(after)) return null;
	const lines = compare(facts(was[0]), facts(now[0]));
	const parts = new Set(lines.map(({ key }) => SMALL[key.includes('.targets.') ? 'targets' : key.split('.')[0]]));
	if (!lines.length || parts.size !== 1 || parts.has(undefined!)) return null;
	const name = String(was[0].name);
	return lines.map((l) => (l.key === 'name' ? { name, what: `now called ${l.now}` } : { name, what: `${l.name}: ${l.now ?? 'none'}`, ...(l.was ? { was: l.was } : {}) }));
}

const quoted = (summary: string) => summary.match(/“([^”]+)”/)?.[1];

/** What the card asks, and the word on its button. */
export function setupTitle(changes: SetupChange[], preview: SetupPreview): { title: string; yes: string } {
	const of = preview.changes.map((c) => quoted(c.summary));
	const what = [...new Set(of)];
	if (changes.length > 1 && what.length > 1) return { title: `Make these ${changes.length} changes?`, yes: 'Make them' };
	const c = changes[0];
	const name = what[0] ?? '';
	if (changes.every((x) => x.op === 'archive')) return c.op === 'archive' && c.archived === false ? { title: `Bring ${name} back?`, yes: 'Bring it back' } : { title: `Archive ${name}?`, yes: 'Archive' };
	if (c.op === 'add_habit' || c.op === 'add_task' || c.op === 'add_template') return { title: name ? `Add ${name}?` : 'Add this?', yes: 'Add' };
	if (c.op === 'pause') return c.remove ? { title: 'Take the pause out?', yes: 'Take it out' } : { title: c.habit ? `Pause ${name || 'it'}?` : 'Pause everything?', yes: 'Pause' };
	if (['edit_habit', 'slot', 'progression', 'edit_task'].includes(c.op) && name) return { title: `Change ${name}?`, yes: 'Change it' };
	return { title: `${preview.changes[0].summary}?`, yes: 'Change it' };
}

/** Changes that delete something. They are never made from here. */
export function deletes(c: SetupChange): boolean {
	if (c.op === 'delete' || c.op === 'remove_template') return true;
	if (c.op === 'pack') return !!c.remove;
	// Taking a Task out of a habit's plan leaves the Task and every log.
	if (c.op !== 'slot' && 'delete' in c && c.delete) return true;
	if (c.op === 'view' || c.op === 'stats') return /(^|\.)(delete|reset)$/.test(String((c.change as Obj).op));
	return false;
}
