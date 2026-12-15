// set: give many habits the same value for bulk-editable fields (habitBulk in rules/habit.ts).
// Each habit is checked as the editor's save would check it: the conflict rules say where a value
// can't apply (a reminder needs a time), and the history policies say whether past days care.
import { getHabitForm, checkHabitForm, habitCtx } from '../repo/habits';
import { habitLogged } from '../history';
import { listAreas } from '../repo/areas';
import { blocked, get, set as setPath, type FieldPath } from '#lib/rules/core.ts';
import { checkHabitPast, habitBulk, habitPast, habitRules, type HabitBulkField } from '#lib/rules/habit.ts';
import type { HabitForm } from '#lib/forms.ts';
import { areaOf } from './select';
import { same } from './undo';
import { plural } from './report';
import { writeHabitFields } from './habit-fields';
import { getSettings } from '../settings';
import { ActionError } from '../core/actor';
import { ownsMinimum } from '#lib/engine/levels.ts';
import type { Run } from './types';

/** A value as the preview says it: "Fitness", "on", "Grace days: 2 per week". */
function shown(k: HabitBulkField, v: unknown, areas: { id: string; name: string }[]): string {
	if (k === 'areaId') return v ? (areas.find((a) => a.id === v)?.name ?? '') : 'no Area';
	if (v === null) return 'none';
	const f = habitBulk[k];
	if ('fields' in f && v && typeof v === 'object') {
		const r = v as Record<string, unknown>;
		const kind = f.fields[0].kind === 'choice' ? f.fields[0].options.find((o) => o.value === r.kind)?.label.split(':')[0] : null;
		const rest = r.kind === 'grace' ? `${r.misses} per ${r.period}` : r.kind === 'consistency' ? `over ${r.days} days` : '';
		return [kind ?? String(r.kind), rest].filter(Boolean).join(': ');
	}
	if ('editor' in f && f.editor.kind === 'choice') return f.editor.options.find((o) => o.value === v)?.label.split(':')[0] ?? String(v);
	return typeof v === 'boolean' ? (v ? 'on' : 'off') : String(v);
}

/** A part of the day by name, any case, as Settings spells it. */
function rangeOf(accountId: string, ref: string): string {
	const ranges = getSettings(accountId).ranges;
	const r = ranges.find((x) => x.name.trim().toLowerCase() === ref.trim().toLowerCase());
	if (!r) throw new ActionError('invalid', ranges.length ? `No part of the day called “${ref}”. Pick one of: ${ranges.map((x) => x.name).join(', ')}.` : 'There are no parts of the day yet: add them in Settings first.');
	return r.name;
}

/**
 * What the editor's save does besides the field that a bulk change can't do: such habits are
 * left as they are, with the reason. Levels off takes the Slots' Minimum and Stretch numbers
 * away (their past is versioned), so that is for the habit's editor.
 */
const GUARD: Partial<Record<HabitBulkField, (form: HabitForm, value: unknown) => string | null>> = {
	'levels.enabled': (f, v) =>
		v === false && f.variants.some((x) => x.slots.some((s) => ownsMinimum(s) || s.stretchSets != null || Object.keys(s.stretchTargets ?? {}).length || s.fromLevel != null))
			? "Its Slots have Minimum or Stretch numbers, or say which levels they are part of: turn Levels off in the habit's editor, which takes them away"
			: null
};

export const setFields: Run<'set'> = ({ actor, undo, report }, habits, input) => {
	const areas = listAreas(actor.accountId);
	// Values as stored: an Area named by the caller becomes its id, a part of the day its name as Settings spells it.
	const stored = (k: string, v: unknown) =>
		typeof v !== 'string' ? v : k === 'areaId' ? areaOf(actor.accountId, v) : k === 'cue.range' ? rangeOf(actor.accountId, v) : v;
	const values = Object.fromEntries(
		Object.entries(input.set)
			.filter(([, v]) => v !== undefined)
			.map(([k, v]) => [k, stored(k, v)])
	) as Partial<Record<HabitBulkField, unknown>>;
	const fields = Object.keys(values) as HabitBulkField[];
	const detail = fields.map((k) => `${habitBulk[k].label}: ${shown(k, values[k], areas)}`).join(', ');

	for (const h of habits) {
		const line = { id: h.id, label: h.name };
		const form = getHabitForm(actor.accountId, h.id);
		if (!form) continue;
		let patched: HabitForm = form;
		for (const k of fields) patched = setPath(patched, k, values[k]);
		const todo = fields.filter((k) => !same(get(form, k), values[k]));
		if (!todo.length) {
			report.skip('Already set', line);
			continue;
		}
		// Conflict rules: a value the save would clear, or a rule it would break, can't be set here.
		const checked = checkHabitForm(patched);
		const ctx = habitCtx(patched);
		const refused = todo
			.map((k) => {
				// An exclusive pair is reported on the field that gives way, so a value that wins (a cue time over a part of the day) is caught by `other`.
				const clash = checked.errors.find((e) => e.path === k || e.other === k);
				if (same(get(checked.form, k), values[k]) && !clash) return null;
				return blocked(habitRules, patched, k as FieldPath<HabitForm>, ctx)?.reason ?? clash?.reason ?? "It can't be set on this habit";
			})
			.filter((r): r is string => !!r);
		const guarded = todo.map((k) => GUARD[k]?.(form, values[k])).find((r) => !!r);
		if (refused.length || guarded) {
			report.skip(refused[0] ?? guarded!, line);
			continue;
		}
		// History policies: a field past days depend on is refused once something is logged, and
		// one whose results are worked out from the logs says so.
		const logged = habitLogged(h.id);
		const past = checkHabitPast(form, patched, true);
		if (past.length && logged) {
			report.skip(past[0].reason, line);
			continue;
		}
		if (logged) for (const k of todo) if (habitPast[k].kind === 'recompute') report.note(`${habitBulk[k].label}: ${habitPast[k].past}.`);
		const before = Object.fromEntries(todo.map((k) => [k, get(form, k) ?? null]));
		const after = Object.fromEntries(todo.map((k) => [k, values[k]]));
		undo.habit(h.id, before, after);
		writeHabitFields(h.id, before, after);
		// A rule's warning is still allowed, as in the editor, but said next to the habit.
		const warning = checked.warnings.find((w) => todo.includes(w.path as HabitBulkField));
		report.change({ ...line, detail: warning ? `${detail}. ${warning.reason}` : detail });
	}
	report.summary(report.count ? `Set ${detail} for ${plural(report.count, 'habit')}` : 'Nothing to change');
};
