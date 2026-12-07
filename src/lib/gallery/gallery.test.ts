import { describe, expect, it } from 'vitest';
import { listGallery, PACK_OF, slugsOfPack } from '.';
import { FIRST_PICKS, picksAt } from './picks';
import { packById, PACKS } from '#lib/packs.ts';
import { STARTER_KINDS, unitTable } from '#lib/units.ts';
import { applyAnswers, fromTemplate } from '#lib/template.ts';
import { habitForm, taskForm } from '#lib/forms.ts';
import { checkHabit } from '#lib/rules/habit.ts';
import { checkTask } from '#lib/rules/task.ts';

describe('gallery', () => {
	const items = listGallery(unitTable(STARTER_KINDS.map((k) => (k.id === 'weight' ? { ...k, shown: 'lb' } : k))));

	it('ships 20 valid templates', () => {
		expect(items).toHaveLength(20);
	});

	it.each(items.map((i) => [i.slug, i] as const))('%s makes a valid habit and Tasks', (_, item) => {
		expect(JSON.stringify(item.template)).not.toContain('{weight}');
		const made = fromTemplate(applyAnswers(item.template, {}), '2026-01-05');
		expect(habitForm.safeParse(made.habit).error?.issues ?? []).toEqual([]);
		for (const t of made.tasks) expect(taskForm.safeParse(t.form).success).toBe(true);
		// No options that block each other, so adding a starter template never fails.
		const repeats = (id: string) => made.tasks.find((t) => t.id === id)?.form.metrics.some((m) => m.repeats);
		expect(checkHabit(made.habit, { taskRepeats: repeats }).errors).toEqual([]);
		for (const t of made.tasks) expect(checkTask(t.form).errors).toEqual([]);
		for (const q of item.template.questions)
			if (q.kind === 'number')
				for (const m of q.metrics) expect(item.template.tasks.some((t) => t.metrics.some((x) => x.key === m))).toBe(true);
	});

	it('every pack a template brings is there, and so is the template', () => {
		for (const [slug, id] of Object.entries(PACK_OF)) {
			expect(items.some((i) => i.slug === slug)).toBe(true);
			expect(packById(id)).toBeDefined();
		}
	});

	it('every pack opens at least one template, so a pack chip on an empty Today never opens an empty Gallery', () => {
		for (const p of PACKS) expect(slugsOfPack(p.id).length, p.id).toBeGreaterThan(0);
		expect(slugsOfPack('running').sort()).toEqual(['daily-walk', 'running-3']);
	});

	it('offers an empty Today ready-made habits by their own names, three at a time, turning', () => {
		for (const p of FIRST_PICKS) expect(items.find((i) => i.slug === p.slug)?.template.name, p.slug).toBe(p.name);
		expect(new Set(FIRST_PICKS.map((p) => p.slug)).size).toBe(FIRST_PICKS.length);
		expect(picksAt(0).map((p) => p.slug)).toEqual(['daily-walk', 'reading', 'gratitude']);
		expect(picksAt(FIRST_PICKS.length - 1)).toHaveLength(3);
		expect(picksAt(-1)[0]).toBe(FIRST_PICKS.at(-1));
		expect(new Set([0, 1, 2, 3].map((t) => picksAt(t)[0].slug)).size).toBe(4);
	});

	it('uses the weight unit of the person', () => {
		const t = items.find((i) => i.slug === 'beginner-5x5')!.template;
		expect(t.tasks.flatMap((x) => x.metrics).some((m) => m.unit === 'lb')).toBe(true);
	});
});
