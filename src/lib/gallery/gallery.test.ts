import { describe, expect, it } from 'vitest';
import { listGallery, PACK_OF } from '.';
import { packById } from '#lib/packs.ts';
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

	it('uses the weight unit of the person', () => {
		const t = items.find((i) => i.slug === 'beginner-5x5')!.template;
		expect(t.tasks.flatMap((x) => x.metrics).some((m) => m.unit === 'lb')).toBe(true);
	});
});
