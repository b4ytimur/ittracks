// Insights against a real (in-memory) database: each question answered from the same statistics the assistant gets,
// in plain words, the address filled in where it says nothing, a habit's own tab asking about that habit, and the
// page drawn with its question, its picks and its answer.
import { beforeAll, describe, expect, it, vi } from 'vitest';
import { render } from 'svelte/server';
// The hints this person is done with, as the app frame's data gives them.
const app = vi.hoisted(() => ({ page: { data: { hints: [] as string[] } } }));
vi.mock('$app/state', () => ({ page: app.page }));
import { migrate } from 'drizzle-orm/better-sqlite3/migrator';
import { eq } from 'drizzle-orm';
import { db } from '#lib/server/db/index.ts';
import { habit } from '#lib/server/db/schema.ts';
import { createAccount } from '#lib/server/auth.ts';
import { saveSettings } from '#lib/server/settings.ts';
import { userToday } from '#lib/server/today.ts';
import { addTemplate } from '#lib/server/repo/templates.ts';
import { appActor } from '#lib/server/core/actor.ts';
import { runAction } from '#lib/server/core/actions.ts';
import { galleryItem } from '#lib/gallery/index.ts';
import { addDays } from '#lib/engine/dates.ts';
import { load } from './+page.server';
import Page from './+page.svelte';
import type { PageServerData } from './$types';

let me: string;
let today: string;
const ids: Record<string, string> = {};
type Data = PageServerData;
const ask = (q: string) => load({ locals: { account: { id: me } }, cookies: { get: () => undefined }, url: new URL(`http://x/stats/insights?${q}`) } as never) as Data;

beforeAll(async () => {
	migrate(db, { migrationsFolder: './drizzle' });
	me = await createAccount('insights', 'correct horse battery');
	saveSettings(me, { timeZone: 'UTC', dayStart: '00:00' });
	today = userToday(me);
	const add = (slug: string, answers: Record<string, number> = {}) => {
		const r = addTemplate(me, galleryItem(slug)!.template, { today, answers });
		if ('error' in r) throw new Error(r.error);
		return r.habitId;
	};
	ids.water = add('drink-water', { glasses: 8 });
	ids.read = add('reading', { pages: 10 });
	for (const h of [ids.water, ids.read]) db.update(habit).set({ startDate: addDays(today, -70), settledThrough: null }).where(eq(habit.id, h)).run();
	const app = appActor(me);
	// Water climbs by a glass a week; pages follow water; reading is done on most days but never on Sundays' share.
	for (let i = 60; i >= 1; i--) {
		const water = 2 + Math.floor((60 - i) / 7) + (i % 3);
		runAction(app, 'log_value', { habit: ids.water, date: addDays(today, -i), value: water, finish: 'yes' });
		if (i % 4) runAction(app, 'log_value', { habit: ids.read, date: addDays(today, -i), field: 'Pages', value: water * 3, finish: 'yes' });
	}
});

describe('Insights', () => {
	it('lists what can be asked about and answers the trend by default, in words', () => {
		const d = ask('');
		expect(d.ask.q).toBe('trend');
		expect(d.measures.map((m) => m.group)).toContain('fields');
		const water = d.measures.find((m) => m.label.startsWith('Glasses'))!;
		const t = ask(`a=${water.key}&days=90`);
		expect(t.problem).toBe('');
		expect(t.answer!.said).toMatch(/went up over the last 90 days, by about/);
		expect(t.answer!.sure).toMatch(/chance/);
		expect(t.answer!.base).toMatch(/^Based on \d+ days with a log/);
		expect(t.answer!.numbers).toMatch(/Mann-Kendall/);
	});
	it('a habit’s own tab asks about that habit and goes back to it', () => {
		const d = ask(`habit=${ids.read}`);
		expect(d.habit).toEqual({ id: ids.read, name: 'Read' });
		expect(d.ask.a).toBe(`h:${ids.read}`);
	});
	it('answers the days of the week, before and after a date, and what goes together', () => {
		const keys = ask('').measures;
		const water = keys.find((m) => m.label.startsWith('Glasses'))!.key;
		const pages = keys.find((m) => m.label.startsWith('Pages'))!.key;
		expect(ask(`q=days&a=${water}`).answer!.said).toMatch(/come out highest .* lowest/);
		expect(ask(`q=change&a=${water}`).answer).toBeNull();
		const c = ask(`q=change&a=${water}&at=${addDays(today, -30)}`).answer!;
		expect(c.said).toMatch(/came to about .* against .* before/);
		expect(c.mind.at(-1)).toMatch(/isn’t an experiment/);
		const l = ask(`q=link&a=${water}&b=${pages}`).answer!;
		expect(l.said).toMatch(/^On days with more Glasses.*came out higher: a (strong|very strong) link\.$/);
		expect(l.mind.at(-1)).toMatch(/doesn’t show that one causes the other/);
	});
	it('draws the question, its picks and the answer, and nothing it would change', () => {
		const d = ask('');
		const html = render(Page, { props: { data: d as never } }).body.replace(/<!--.*?-->/g, '');
		expect(html).toContain('Is it going up or down?');
		expect(html).toMatch(/<form method="GET"/);
		expect(html).toContain('The numbers behind it');
		expect(html).toContain('data-hint="insights-ask"');
		expect(html).not.toMatch(/method="POST"/i);
	});
	it('points to the numbers behind it only under an answer that has them', () => {
		const draw = (d: Data) => render(Page, { props: { data: d as never } }).body.replace(/<!--.*?-->/g, '');
		const water = ask('').measures.find((m) => m.label.startsWith('Glasses'))!.key;
		app.page.data = { hints: ['insights-ask'] };
		try {
			expect(draw(ask(`a=${water}&days=90`))).toContain('data-hint="insights-numbers"');
			// Waiting for a date, too little to tell, or a problem: no numbers, so no hint about them.
			const waiting = draw(ask(`q=change&a=${water}`));
			expect(waiting).toContain('Pick the first day after the change');
			expect(waiting).not.toContain('The numbers behind it');
			expect(waiting).not.toContain('data-hint="insights-numbers"');
			const empty = ask(`q=change&a=${water}&at=${addDays(today, -80)}`);
			expect(empty.answer!.empty).toBe(true);
			expect(draw(empty)).not.toContain('data-hint="insights-numbers"');
			expect(draw({ ...ask(`a=${water}`), problem: 'That measure isn’t there any more.' })).not.toContain('data-hint="insights-numbers"');
		} finally {
			app.page.data = { hints: [] };
		}
	});
});
