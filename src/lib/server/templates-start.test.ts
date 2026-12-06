// Starting from templates in the app: what Add on a row turns on, what a broken one says, and your own templates'
// Remove with its Undo.
import { beforeAll, describe, expect, it } from 'vitest';
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { db } from './db';
import { createAccount } from './auth';
import { addTemplate, readAddForm, type AddResult } from './repo/templates';
import { getSavedTemplate, listSavedTemplates, putBackSavedTemplate, removeSavedTemplate, saveTemplate } from './repo/saved-templates';
import { getHabitForm } from './repo/habits';
import { getUnits } from './settings';
import { shareContext, sharedFile } from './share';
import { startHabit } from './start';
import { listGallery } from '#lib/gallery/index.ts';
import { readHabit } from '#lib/say/read.ts';
import { checkTemplate, TEMPLATE_FORMAT, TEMPLATE_VERSION, type TemplateFile } from '#lib/template.ts';
import { shareStart } from '../../routes/(app)/habits/[id]/share/start';

let me: string;
const today = '2026-11-25';
beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('templates-start', 'correct horse battery');
});
const gallery = (slug: string) => listGallery(getUnits(me)).find((g) => g.slug === slug)!.template;
/** A ready-made one whose author had the reminder on. */
const suggesting = (): TemplateFile => {
	const t = gallery('meditation');
	return { ...t, habit: { ...t.habit, remind: true } };
};
const form = (fields: Record<string, string>) => {
	const f = new FormData();
	for (const [k, v] of Object.entries(fields)) f.set(k, v);
	return f;
};

describe('a reminder a template suggests', () => {
	it('stays off when added as it comes, from a row', () => {
		const tpl = suggesting();
		const add = readAddForm(form({ plain: 'on', addAreas: 'on' }), tpl);
		expect(add.remind).toBe(false);
		const r = addTemplate(me, add.tpl, { today, ...add }) as AddResult;
		expect(getHabitForm(me, r.habitId)!.remind).toBe(false);
	});
	it('is on only when the person ticks Remind me', () => {
		const tpl = suggesting();
		const add = readAddForm(form({ remind: 'on', addAreas: 'on', name: 'Sit' }), tpl);
		expect(add.remind).toBe(true);
		const r = addTemplate(me, add.tpl, { today, ...add }) as AddResult;
		expect(getHabitForm(me, r.habitId)!.remind).toBe(true);
		expect(readAddForm(form({ addAreas: 'on' }), tpl).remind).toBe(false);
	});
});

it('a template it can’t add names the habit and what is wrong with it', () => {
	const tpl = gallery('reading');
	const broken = { ...tpl, habit: { ...tpl.habit, name: 'Read', schedule: null } } as TemplateFile;
	const r = addTemplate(me, broken, { today });
	expect(r).toHaveProperty('error');
	expect((r as { error: string }).error).toMatch(/^The template can't be added: “Read”: .+\. Nothing was changed\.$/);
});

it('a broken file says where, what is wrong, and what to do next', () => {
	const c = checkTemplate(JSON.stringify({ format: TEMPLATE_FORMAT, version: TEMPLATE_VERSION, name: 'x', habit: {} }));
	expect(c.ok).toBe(false);
	if (!c.ok) expect(c.why).toMatch(/^That template is broken at habit › \S+: .+\. Nothing was changed\. Ask whoever made it for the file again, or make the habit by hand\.$/);
});

describe('your templates', () => {
	it('Remove takes one out, and its Undo puts it back as it was', () => {
		const id = saveTemplate(me, gallery('journaling'));
		const removed = removeSavedTemplate(me, id)!;
		expect(removed).toMatchObject({ id, name: gallery('journaling').name });
		expect(getSavedTemplate(me, id)).toBeNull();
		expect(removeSavedTemplate(me, id)).toBeNull();
		// Its Undo goes through the browser and back, as JSON.
		expect(putBackSavedTemplate(me, JSON.parse(JSON.stringify(removed)))).toEqual({ name: removed.name });
		expect(getSavedTemplate(me, id)?.template.name).toBe(gallery('journaling').name);
		expect(listSavedTemplates(me).filter((s) => s.id === id)).toHaveLength(1);
	});
	it('Keep as a template saves a habit in one press, as the Share page starts', () => {
		const started = startHabit(me, readHabit('read 10 pages every evening', getUnits(me)), today);
		if ('error' in started) throw new Error(started.error);
		const sc = shareContext(me, started.habit)!;
		const r = sharedFile(me, started.habit, shareStart(sc.habit.name, sc.ctx));
		if ('error' in r) throw new Error(r.error);
		expect(r.file).toMatchObject({ name: 'Read', questions: [] });
		expect(getSavedTemplate(me, saveTemplate(me, r.file))?.template.habit.name).toBe('Read');
	});
	it('puts back nothing that isn’t a template', () => {
		expect(putBackSavedTemplate(me, null)).toHaveProperty('error');
		expect(putBackSavedTemplate(me, { id: crypto.randomUUID(), name: 'x', file: { nope: 1 }, createdAt: new Date().toISOString() })).toHaveProperty('error');
	});
});
