// The bulk actions, as data: what each one applies to, its input (one Zod schema for the app,
// the API and the MCP server), the access it needs, and how the app asks for it. The app's
// selection bar is built from this list, and the server runs each entry with its function in
// src/lib/server/bulk. A new bulk action is one entry here and one function there; a new
// bulk-editable habit field is one entry in `habitBulk` (src/lib/rules/habit.ts). A new kind of
// row to select is one entry in TARGETS and its lookup in src/lib/server/bulk/select.ts.
import { z } from 'zod';
import { isRealDate } from '#lib/engine/backfill.ts';
import { habitBulk, type BulkField, type HabitBulkField } from '#lib/rules/habit.ts';
import type { FieldSpec } from './fields';

/** What a selection is made of. */
export const TARGETS = {
	habit: { one: 'habit', many: 'habits' },
	task: { one: 'Task', many: 'Tasks' },
	/** One habit's day: a log id from History, or "habit@YYYY-MM-DD". */
	day: { one: 'day', many: 'days' }
} as const;
export type TargetKind = keyof typeof TARGETS;

/** A selection as data: these ids (or names), or every item that matches a filter. */
export const selectionInput = {
	ids: z
		.array(z.string().trim().min(1).max(200))
		.min(1)
		.max(1000)
		.optional()
		.describe('The habits or Tasks to change, by id (or name). Days: a log id (as History and the read tools show it), or the habit id or name and the date as "Drink water@2026-11-16".'),
	filter: z
		.object({
			area: z.string().max(200).optional().describe('Only items in this Area (id or name).'),
			direction: z.enum(['build', 'break']).optional().describe('Habits: only build or only break habits.'),
			tag: z.string().max(100).optional().describe('Tasks: only Tasks with this tag.'),
			archived: z.boolean().optional().describe('Include archived items too. Default false.')
		})
		.optional()
		.describe('Instead of ids: every habit or Task that matches. {} is all of them. Days are picked by id only.')
};

const day = z.string().refine(isRealDate, 'Use a date as YYYY-MM-DD');
const range = (what: string) => ({
	from: day.describe(`First day ${what}, YYYY-MM-DD.`),
	to: day.describe(`Last day ${what}, YYYY-MM-DD.`)
});

export interface BulkMeta {
	target: TargetKind;
	/** Access a key needs, besides log access for the bulk action itself. */
	scope: 'log' | 'edit';
	title: string;
	description: string;
	input: z.ZodObject;
	/** How the app asks for the input; empty for actions it builds per field (set) or that need none (skip). */
	fields: FieldSpec[];
}

/** Archive or bring back: the same for habits and Tasks, one entry per kind (its target set beside it). */
function archiveFor(target: 'habit' | 'task') {
	const t = TARGETS[target];
	return {
		target,
		scope: 'edit' as const,
		title: 'Archive',
		description: `Archive the ${t.many}, or with archived: false bring them back. Archived ${t.many} keep every log and leave the lists; nothing is deleted.${
			target === 'habit' ? ' Days up to today are counted first, and days spent in the archive never count as missed.' : ''
		}`,
		input: z.object({ archived: z.boolean().default(true).describe('true (the default): archive them. false: bring them back from the archive.') }),
		fields: [{ key: 'archived', label: 'Archive', kind: 'toggle', on: 'Archive', off: 'Bring back', initial: true }] as FieldSpec[]
	} satisfies BulkMeta;
}

const setShape = Object.fromEntries(Object.entries(habitBulk).map(([k, f]) => [k, f.input.optional()])) as {
	[K in HabitBulkField]: z.ZodOptional<(typeof habitBulk)[K]['input']>;
};

export const BULK = {
	skip_days: {
		target: 'habit',
		scope: 'log',
		title: 'Skip days',
		description:
			'Skip every due day of the habits from `from` to `to` (a sick week). Days already done stay done; days after today are left out (pause those instead). A skip neither adds to nor breaks a streak.',
		input: z.object(range('to skip')),
		fields: [
			{ key: 'from', label: 'From', kind: 'date', initial: -2 },
			{ key: 'to', label: 'To', kind: 'date', initial: 0 }
		]
	},
	pause: {
		target: 'habit',
		scope: 'edit',
		title: 'Pause',
		description: 'Pause the habits for a date range: paused days are not due and never count as missed. A pause over past days takes back the misses counted for them.',
		input: z.object({ ...range('of the pause'), note: z.string().max(120).optional().describe('Why, shown with the pause.') }),
		fields: [
			{ key: 'from', label: 'From', kind: 'date', initial: 1 },
			{ key: 'to', label: 'To', kind: 'date', initial: 7 },
			{ key: 'note', label: 'Note', kind: 'text', placeholder: '{vacation}', optional: true }
		]
	},
	skip: {
		target: 'day',
		scope: 'log',
		title: 'Skip',
		description:
			'Skip each picked day, as Skip on the day itself does: a missed day becomes skipped, which neither adds to nor breaks a streak. Done days stay done, and days after today or too far back to log are left out with the reason.',
		input: z.object({}),
		fields: []
	},
	archive: { ...archiveFor('habit'), target: 'habit' },
	archive_tasks: { ...archiveFor('task'), target: 'task' },
	set: {
		target: 'habit',
		scope: 'edit',
		title: 'Change a setting',
		description: `Set fields on every habit at once: ${Object.entries(habitBulk)
			.map(([k, f]) => `${k} (${f.label})`)
			.join(', ')}. Habits a setting can't apply to (a reminder needs a time) are left as they are, with the reason. A schedule or Slots differ per habit: setup takes one edit_habit or slot change per habit, with one preview and one undo.`,
		input: z.object({
			set: z
				.object(setShape)
				.refine((s) => Object.values(s).some((v) => v !== undefined), 'Set at least one field')
				.describe('The fields to set and their new values.')
		}),
		fields: []
	},
	convert_unit: {
		target: 'task',
		scope: 'edit',
		title: 'Change a unit',
		description:
			'Change the unit of the field called `field` in every Task, e.g. every Weight field from kg to lb. values "convert" converts past values and targets (units of one kind only: kg and lb, km and mi, min and h); "relabel" keeps the numbers. With inside (the default), Library Tasks inside the selected ones change too, at any depth: a workout\'s exercises.',
		input: z.object({
			field: z.string().trim().min(1).max(200).describe('The field name, matched in any case: "Weight".'),
			to: z.string().trim().max(20).describe('The new unit: lb, kg, km, mi, min, h… or any word.'),
			values: z.enum(['convert', 'relabel']).describe('What happens to past values: converted, or the numbers kept.'),
			inside: z.boolean().default(true).describe('true (the default): the field also changes in Library Tasks inside the selected Tasks, at any depth. false: only the selected Tasks.')
		}),
		fields: [
			{ key: 'field', label: 'Field', kind: 'select', source: 'fields' },
			{ key: 'to', label: 'New unit', kind: 'text', placeholder: '{unitTo}', suggest: 'units', unitOf: 'field' },
			{
				key: 'values',
				label: 'Past values',
				kind: 'choice',
				options: [
					{ value: 'convert', label: 'Convert them' },
					{ value: 'relabel', label: 'Keep the numbers' }
				],
				initial: 'convert',
				example: { unit: 'to', field: 'field' }
			},
			{ key: 'inside', label: 'Tasks inside them', kind: 'toggle', on: 'Change them too', off: 'Leave them', initial: true }
		]
	}
} satisfies Record<string, BulkMeta>;

export type BulkName = keyof typeof BULK;
export const BULK_NAMES = Object.keys(BULK) as [BulkName, ...BulkName[]];

/** One action as the bulk input names it: { name: 'skip_days', from, to }. */
export const bulkAction = z.discriminatedUnion(
	'name',
	BULK_NAMES.map((name) => BULK[name].input.extend({ name: z.literal(name) })) as unknown as [z.ZodObject<{ name: z.ZodLiteral<BulkName> }>, ...z.ZodObject<{ name: z.ZodLiteral<BulkName> }>[]]
);

/** The core `bulk` action's input. */
export const bulkInput = z.object({
	action: bulkAction.describe(`The change, with its own input: ${BULK_NAMES.map((n) => `${n} (${BULK[n].title})`).join(', ')}.`),
	...selectionInput,
	apply: z.boolean().optional().describe('false or left out: only preview. true: change everything in one go.')
});
export type BulkInput = z.infer<typeof bulkInput>;

// ---------- the app's selection bar ----------

/** A button on the selection bar: an action, the inputs it asks for, and how they become its input. */
export interface BulkButton {
	id: string;
	label: string;
	action: BulkName;
	fields: FieldSpec[];
	/** The action's input from the form's values. */
	toInput: (values: Record<string, unknown>) => Record<string, unknown>;
}

/** The buttons for a kind of selection: one per action, and one per bulk-editable field for `set`. */
export function buttonsFor(kind: TargetKind): BulkButton[] {
	const out: BulkButton[] = [];
	for (const name of BULK_NAMES) {
		const m: BulkMeta = BULK[name];
		if (m.target !== kind) continue;
		if (name === 'set')
			for (const [key, f] of Object.entries(habitBulk) as [HabitBulkField, BulkField][])
				out.push(
					'fields' in f
						? { id: `set:${key}`, label: f.label, action: 'set', fields: f.fields, toInput: (v) => ({ set: { [key]: f.value(v) } }) }
						: {
								id: `set:${key}`,
								label: f.label,
								action: 'set',
								fields: [{ ...f.editor, key: 'value', label: f.label } as FieldSpec],
								toInput: (v) => ({ set: { [key]: v.value } })
							}
				);
		else out.push({ id: name, label: m.title, action: name, fields: m.fields, toInput: (v) => v });
	}
	return out;
}

/** The action the bar opens on: the only one there is (a day's Skip), since there is nothing to choose. */
export const openingButton = (kind: TargetKind): BulkButton | null => {
	const b = buttonsFor(kind);
	return b.length === 1 ? b[0] : null;
};

/**
 * Whether the bar takes an answer that came back (request `mine`, `latest` the newest asked): a preview only while nothing
 * newer was asked, since a new selection or input made it wrong; an apply always, since the server has made the change
 * and its Undo must be offered.
 */
export const takesAnswer = (apply: boolean, mine: number, latest: number) => apply || mine === latest;

/**
 * The bar's status line: what went wrong; Applying… while an apply is away, whatever a newer preview did, since only the
 * apply's answer ends it; then what the preview found (`left`: items that stay as they are), or why there is none yet.
 */
export function barSays(o: { error: string; applying: boolean; filled: boolean; preview: { count: number; notes: string[] } | null; left: number }): string {
	if (o.error) return o.error;
	if (o.applying) return 'Applying…';
	if (!o.preview) return o.filled ? 'Checking…' : 'Fill in what it needs to see what changes.';
	const { count, notes } = o.preview;
	if (!count) return 'Nothing would change.';
	return `${count} will change${o.left ? `, ${o.left} will stay as ${o.left === 1 ? 'it is' : 'they are'}` : ''}. ${notes.join(' ')}`.trim();
}

/**
 * Jump to next's view, as an IntersectionObserver rootMargin: the screen less what stands over the page's rows, read from
 * the root's computed scroll padding. On top that is the pinned title line and one stuck group heading (html.pinned in
 * title-line.css; Select always pins the line), at the foot --tabbar-clear, the dock (echo-shelf.css). Whole pixels,
 * rounded out, so a row a fraction under either is out of view; 'auto' takes nothing off.
 */
export function jumpMargin(root: { scrollPaddingTop: string; scrollPaddingBottom: string }): string {
	const px = (v: string) => Math.max(0, Math.ceil(parseFloat(v) || 0));
	return `${-px(root.scrollPaddingTop)}px 0px ${-px(root.scrollPaddingBottom)}px 0px`;
}

/** The share of a row that counts as all of it, for rounding: the observer reports as a row crosses it (rowSeen). */
export const ALL_SEEN = 0.99;

/**
 * Where a changing row is, from its IntersectionObserver entry against jumpMargin's view: 'in' while all of it is
 * inside, 'out' while any of it is cut off or off the screen, 'gone' while it has no box (a filter or a fold took it off
 * the page), where Jump to next can't take it.
 */
export function rowSeen(e: { intersectionRatio: number; boundingClientRect: { height: number } }): 'in' | 'out' | 'gone' {
	if (!e.boundingClientRect.height) return 'gone';
	return e.intersectionRatio >= ALL_SEEN ? 'in' : 'out';
}

/**
 * The row Jump to next goes to: the first changing row out of view after the one it went to last (`from`), in reading
 * order and round to the top again; from the top before its first press, or once that row no longer changes. Null while
 * every changing row is in view.
 */
export function nextOutOfView(order: readonly string[], out: ReadonlySet<string>, from: string | null): string | null {
	const at = from === null ? -1 : order.indexOf(from);
	for (let i = 1; i <= order.length; i++) {
		const id = order[(at + i) % order.length];
		if (out.has(id)) return id;
	}
	return null;
}

/** Units for the unit field's suggestions. */
export const unitOptions = (names: string[]) => names.map((u) => ({ value: u, label: u }));
