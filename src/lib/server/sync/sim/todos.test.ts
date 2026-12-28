// To-dos on two and three devices with the whole app: people add, tick, move and delete them, and a repeating one
// comes back wherever Today is opened first, also on a device that hasn't heard what was done to it since.
import fc from 'fast-check';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { addDays } from '#lib/engine/dates.ts';
import type { Change, Repeat, Todo } from '#lib/todos.ts';
import { exportJson, importReplace, type ExportFile } from '../../core/export';
import { uuidv5 } from '../../ids';
import { changeTodo, getTodo, loadTodos, todosDone } from '../../todos';
import type { AppCopy } from './app-copy';
import { openAppGroup, type Step } from './app-group';
import { between, one } from './app-ops';
import { ACCOUNT } from './world';

const RUNS = Number(process.env.SIM_RUNS ?? 20);
const HOW = { seed: Number(process.env.SIM_SEED ?? 1), path: process.env.SIM_PATH, endOnFailure: !!process.env.SIM_FAST, numRuns: RUNS };
vi.setConfig({ testTimeout: 10_000 + RUNS * 3_000 });
beforeEach(() => void vi.useFakeTimers({ toFake: ['Date'] }));
afterEach(() => void vi.useRealTimers());

const DAILY: Repeat = { kind: 'every', every: 1 };
const REPEATS = [null, DAILY, { kind: 'every', every: 3 }, { kind: 'every', every: 7 }, { kind: 'days', days: [1, 4] }] satisfies (Repeat | null)[];
/** `n`: which of those the device shows, or has done lately. */
type Act =
	| { k: 'open' }
	| { k: 'add'; id: string; repeat: Repeat | null; list: boolean }
	| { k: 'done'; n: number; on: boolean }
	| { k: 'words'; n: number; text: string }
	| { k: 'when'; n: number; in: number | null; repeat: Repeat | null }
	| { k: 'line'; n: number; how: 'tick' | 'add' | 'off' | 'reword' }
	| { k: 'keep' | 'untick' | 'stow' | 'drop'; n: number }
	/** The last change made on that device. */
	| { k: 'undo' }
	| { k: 'back up' }
	| { k: 'restore' };

const list = (a: AppCopy) => a.as(() => loadTodos(ACCOUNT, a.today()));
const nextOf = (id: string) => uuidv5(`${id}|next`);
const plan = (date: string | null, repeat: Repeat | null = null) => ({ date, by: false, time: null, someday: false, repeat: date ? repeat : null });

/** Everything there is about to-dos: as Today and History show it, and as it is kept. */
function shown(a: AppCopy) {
	const kept = (sql: string) => a.sqlite.prepare(sql).all() as Record<string, unknown>[];
	return {
		today: list(a),
		done: a.as(() => todosDone(ACCOUNT, '2026-01-01', '2028-01-01')),
		rows: kept('SELECT * FROM todo ORDER BY id').map(({ reminded: _, ...r }) => r),
		lines: kept('SELECT * FROM todo_item ORDER BY id')
	};
}

/** What each person said last, by when: what must stand in the end. */
interface Said {
	/** Whether it is done. */
	done: Map<string, { at: number; on: boolean; by: AppCopy }[]>;
	/** When someone last changed anything about one. */
	any: Map<string, number>;
	added: Set<string>;
	dropped: Set<string>;
	before: Map<string, string>;
}

/** To-dos on a few devices, and all that was said about them. */
function openTodos(size: number, server = false) {
	const said: Said = { done: new Map(), any: new Map(), added: new Set(), dropped: new Set(), before: new Map() };
	const undos = new Map<AppCopy, Change>();
	const backups = new Map<AppCopy, ExportFile>();
	/** On each device: what it hasn't looked at yet for sending, since when, and whether each was done then. Back as it was, there is nothing to say. */
	const unsent = new Map<AppCopy, { from: number; first: number | null; done: Map<string, string | null> }>();
	const first = (a: AppCopy) => a.sqlite.prepare('SELECT min(n) FROM sync_log').pluck().get() as number | null;
	let ids = 0;
	const id = () => `20000000-0000-4000-8000-${String(++ids).padStart(12, '0')}`;

	const change = (a: AppCopy, c: Change) =>
		a.as(() => {
			const of = 'todo' in c ? c.todo.id : c.id;
			const was = getTodo(ACCOUNT, of);
			const open = first(a);
			if (open === null || unsent.get(a)?.first !== open) unsent.set(a, { from: Date.now(), first: open, done: new Map() });
			const batch = unsent.get(a)!;
			const { from, done } = batch;
			expect(changeTodo(ACCOUNT, c, a.today())).not.toHaveProperty('error');
			batch.first = first(a);
			const now = getTodo(ACCOUNT, of);
			undos.set(a, was ? { do: 'put', todo: was, ...(c.do === 'stow' && c.done ? { without: c.done } : {}) } : { do: 'drop', id: of });
			said.any.set(of, Date.now());
			if (c.do === 'drop') said.dropped.add(of);
			else if (!was) said.done.delete(of);
			else if (was.doneOn !== now!.doneOn) {
				if (!done.has(of)) done.set(of, was.doneOn);
				const before = (said.done.get(of) ?? []).filter((s) => s.by !== a || s.at < from);
				said.done.set(of, now!.doneOn === done.get(of) ? before : [...before, { at: Date.now(), on: !!now!.doneOn, by: a }]);
			}
		});

	const act = (a: AppCopy, op: Act) => {
		const today = a.today();
		if (op.k === 'open') return void list(a);
		if (op.k === 'add') {
			change(a, { do: 'add', todo: { id: op.id, text: 'a', ...plan(op.repeat && today, op.repeat), items: op.list ? [{ id: id(), text: 'x' }, { id: id(), text: 'y' }] : [], at: Date.now() } });
			return void said.added.add(op.id);
		}
		if (op.k === 'undo') {
			const c = undos.get(a);
			// The page can only take back a change to what is still there, or put back what it deleted.
			if (c && (c.do === 'put' || a.as(() => getTodo(ACCOUNT, c.do === 'drop' ? c.id : '')))) change(a, c);
			return void undos.delete(a);
		}
		if (op.k === 'back up') return void backups.set(a, a.as(() => JSON.parse(JSON.stringify(exportJson(a.actor)))));
		if (op.k === 'restore') {
			if (!backups.has(a)) return;
			a.as(() => importReplace(a.actor, backups.get(a)!));
			// What anyone said before doesn't count any more, nor that something was there.
			return void [said.done, said.any, said.added, undos].forEach((x) => x.clear());
		}
		const all = [...list(a), ...Object.values(a.as(() => todosDone(ACCOUNT, addDays(today, -3), addDays(today, -1)))).flat()];
		const t: Todo | undefined = all[op.n % all.length];
		if (!t) return;
		const line = t.items[0]?.id;
		const make = (): Change | null => {
			switch (op.k) {
				case 'done':
					return { do: 'set', id: t.id, set: { done: op.on } };
				case 'words':
					return { do: 'set', id: t.id, set: { text: op.text } };
				case 'when':
					return { do: 'set', id: t.id, set: { when: { ...plan(op.in === null ? null : addDays(today, op.in), op.repeat), someday: op.in === null } } };
				case 'keep':
					return { do: 'set', id: t.id, set: { kept: true } };
				case 'untick':
				case 'drop':
					return { do: op.k, id: t.id };
				case 'stow':
					return { do: 'stow', id: t.id, done: id() };
				case 'line':
					if (op.how === 'add') return { do: 'lines', id: t.id, items: [{ id: id(), text: 'z' }] };
					if (!line) return null;
					if (op.how === 'tick') return { do: 'tick', id: t.id, item: line, done: !t.items[0].done };
					return op.how === 'off' ? { do: 'unline', id: t.id, item: line } : { do: 'reline', id: t.id, item: line, text: 'w' };
			}
		};
		const c = make();
		if (c) change(a, c);
	};

	const g = openAppGroup<Act, ReturnType<typeof shown>>(size, { server, act, shown, speaks: true });
	/** Everyone agrees, and what a person said last stands. */
	const agree = async () => {
		const end = await g.agree();
		const rows = new Map(end.rows.map((r) => [r.id as string, r]));
		for (const id of said.added) for (let i = id; i; i = rows.get(i) ? nextOf(i) : '') said.before.set(nextOf(i), i);
		/** When someone last changed one that this one came from: it comes back as it was after that. */
		const since = (id: string): number => {
			const from = said.before.get(id);
			return from ? Math.max(said.any.get(from) ?? 0, since(from)) : 0;
		};
		for (const id of said.added) if (!said.dropped.has(id)) expect([...rows.keys()], 'lost').toContain(id);
		for (const [id, all] of said.done) {
			const last = all.at(-1);
			if (last && rows.has(id) && since(id) < last.at) expect([id, !!rows.get(id)!.done_on]).toEqual([id, last.on]);
		}
		return end;
	};
	return { ...g, agree, change, id };
}

const which = { n: fc.nat(5) };
const repeat = fc.constantFrom(...REPEATS);
const acts = [
	{ weight: 5, arbitrary: one('add', { id: fc.constant(''), repeat, list: fc.boolean() }) },
	{ weight: 10, arbitrary: one('open', {}) },
	{ weight: 12, arbitrary: one('done', { ...which, on: fc.oneof({ weight: 3, arbitrary: fc.constant(true) }, { weight: 1, arbitrary: fc.constant(false) }) }) },
	{ weight: 3, arbitrary: one('words', { ...which, text: fc.constantFrom('b', 'c') }) },
	{ weight: 3, arbitrary: one('when', { ...which, in: fc.constantFrom(null, 0, 1, 4), repeat }) },
	{ weight: 5, arbitrary: one('line', { ...which, how: fc.constantFrom('tick' as const, 'tick' as const, 'add' as const, 'off' as const, 'reword' as const) }) },
	...(['keep', 'untick', 'stow', 'drop'] as const).map((k) => ({ weight: 1, arbitrary: one(k, which) })),
	{ weight: 2, arbitrary: one('undo', {}) }
];
const backup = [{ weight: 1, arbitrary: one('back up', {}) }, { weight: 1, arbitrary: one('restore', {}) }];
/** What everyone knows at first. */
const START: Step<Act>[] = [{ r: 0, k: 'add', id: '', repeat: DAILY, list: true }, { r: 1, k: 'add', id: '', repeat: REPEATS[4], list: false }, { r: 0, k: 'sync' }];
const steps = (size: number, more: { weight: number; arbitrary: fc.Arbitrary<object> }[] = []) =>
	fc
		.array(fc.tuple(fc.nat(size), fc.oneof(...(acts as typeof more), ...(between as typeof more), ...more)).map(([r, op]) => ({ r, ...op }) as Step<Act>), { minLength: 5, maxLength: 40 })
		.map((ops) => [...START, ...ops].map((op, i) => (op.k === 'add' ? { ...op, id: `10000000-0000-4000-8000-${String(i).padStart(12, '0')}` } : op)));

describe('to-dos', () => {
	it.each([
		{ size: 2, name: '2 devices' },
		{ size: 3, name: '3 devices' },
		{ size: 2, name: '2 devices, with backups restored', more: backup },
		{ size: 3, name: '3 devices where old files are removed', server: true }
	])('are the same on every device, and what was said last stands: $name', async ({ size, more, server }) => {
		await fc.assert(
			fc.asyncProperty(steps(size, more), async (ops) => {
				const g = openTodos(size, server);
				try {
					for (const op of ops) await g.step(op);
					await g.agree();
				} finally {
					g.close();
				}
			}),
			HOW
		);
	});
});

describe('a daily one', () => {
	const ID = '10000000-0000-4000-8000-000000000001';
	const [MON, TUE, WED, THU, FRI] = [14, 15, 16, 17, 18].map((d) => `2026-12-${d}`);
	/** Written on the phone on Monday at 9:00, and known to both. */
	async function daily(items: string[] = []) {
		const g = openTodos(2);
		const [phone, laptop] = g.apps;
		g.change(phone, { do: 'add', todo: { id: ID, text: 'Water the plants', ...plan(MON, DAILY), items: items.map((text) => ({ id: g.id(), text })), at: Date.now() } });
		await g.step({ r: 0, k: 'sync' });
		const next = (a: AppCopy) => list(a).find((t) => !t.doneOn)!;
		const tick = (a: AppCopy, t = next(a)) => g.change(a, { do: 'set', id: t.id, set: { done: true } });
		const pass = (hours: number) => g.step({ r: 0, k: 'pass', hours });
		const send = (r: number) => g.step({ r, k: 'publish' });
		/** By day: what was done, and what there is to do. */
		const end = async () => {
			const { today, done } = await g.agree();
			g.close();
			return { done: Object.keys(done).sort(), open: today.filter((t) => !t.doneOn).map((t) => t.date), text: today.filter((t) => !t.doneOn).map((t) => [t.text, ...t.items.map((i) => (i.done ? `${i.text} ✓` : i.text))].join(', ')) };
		};
		return { ...g, phone, laptop, next, tick, pass, send, end };
	}

	it('ticked on the phone stays so when the laptop opens later and had not heard', async () => {
		const { phone, laptop, tick, pass, step, send, end } = await daily();
		tick(phone);
		await step({ r: 0, k: 'sync' });
		await pass(23);
		tick(phone);
		await send(0);
		await pass(1);
		list(laptop);
		expect(await end()).toMatchObject({ done: [MON, TUE], open: [] });
	});

	it('ticked in the evening is there again in the morning, where the laptop opens first and had not heard', async () => {
		const { phone, laptop, next, tick, pass, step, end } = await daily();
		await pass(10);
		tick(phone);
		await pass(14);
		// Nobody ticked it, as far as the laptop knows.
		expect(next(laptop)).toMatchObject({ id: ID, date: TUE });
		await step({ r: 0, k: 'sync' });
		expect(next(laptop)).toMatchObject({ id: nextOf(ID), date: TUE });
		expect(await end()).toMatchObject({ done: [MON], open: [TUE] });
	});

	it('deleted on the phone stays deleted, also when the laptop had changed the one of the day before', async () => {
		const { phone, laptop, change, next, tick, pass, step, send, end } = await daily();
		tick(phone);
		await pass(1);
		change(laptop, { do: 'set', id: ID, set: { kept: true } });
		await pass(23);
		change(phone, { do: 'drop', id: next(phone).id });
		await send(0);
		await step({ r: 0, k: 'sync' });
		expect(await end()).toMatchObject({ done: [MON], open: [] });
	});

	it('is not done anew by a laptop that was away for days', async () => {
		const { phone, laptop, tick, pass, step, end } = await daily();
		tick(phone);
		await step({ r: 0, k: 'sync' });
		for (let i = 0; i < 3; i++) {
			await pass(24);
			tick(phone);
		}
		await pass(24);
		expect(list(laptop)).toMatchObject([{ id: nextOf(ID), date: FRI }]);
		expect(await end()).toMatchObject({ done: [MON, TUE, WED, THU], open: [FRI] });
	});

	it('deleted, put off or said another way on the phone stays so', async () => {
		for (const [change, open] of [
			[{ do: 'drop' }, []],
			[{ do: 'set', set: { when: plan(FRI) } }, [FRI]],
			[{ do: 'set', set: { text: 'Water them all' } }, [TUE]]
		] as const) {
			const { phone, laptop, next, tick, pass, step, change: say, end } = await daily();
			tick(phone);
			await step({ r: 0, k: 'sync' });
			await pass(23);
			say(phone, { ...change, id: next(phone).id } as Change);
			await pass(1);
			list(laptop);
			const all = await end();
			expect(all).toMatchObject({ done: [MON], open });
			if (change.do === 'set' && 'text' in change.set) expect(all.text).toEqual([change.set.text]);
		}
	});

	it('keeps the lines ticked on the phone', async () => {
		const { phone, laptop, next, tick, pass, step, change, end } = await daily(['kitchen', 'balcony']);
		tick(phone);
		await step({ r: 0, k: 'sync' });
		await pass(23);
		change(phone, { do: 'tick', id: next(phone).id, item: next(phone).items[1].id, done: true });
		await pass(1);
		list(laptop);
		expect(await end()).toMatchObject({ open: [TUE], text: ['Water the plants, kitchen, balcony ✓'] });
	});

	it.each([[0, 1], [1, 0]])('comes back in the words it had last, from the device that knows them (%i)', async (knows, other) => {
		for (const [say, text] of [
			[() => ({ do: 'set', id: ID, set: { text: 'Water them all' } }), 'Water them all, kitchen'],
			[(t: Todo) => ({ do: 'reline', id: ID, item: t.items[0].id, text: 'balcony' }), 'Water the plants, balcony']
		] as [(t: Todo) => Change, string][]) {
			const { apps, tick, pass, step, change, end } = await daily(['kitchen']);
			tick(apps[0]);
			await step({ r: 0, k: 'sync' });
			await pass(10);
			change(apps[knows], say(list(apps[knows])[0]));
			await pass(14);
			list(apps[knows]);
			list(apps[other]);
			expect(await end()).toMatchObject({ open: [TUE], text: [text] });
		}
	});

	it('counts what was done just before it came back, on a device that has sent nothing since', async () => {
		const { phone, laptop, tick, pass, step, change, end } = await daily();
		tick(phone);
		await step({ r: 0, k: 'sync' });
		await pass(1);
		change(phone, { do: 'set', id: ID, set: { when: plan(MON, { kind: 'every', every: 3 }) } });
		await pass(1);
		change(laptop, { do: 'set', id: ID, set: { when: plan(MON, { kind: 'every', every: 2 }) } });
		await pass(22);
		list(laptop);
		await pass(1);
		list(phone);
		expect(await end()).toMatchObject({ done: [MON], open: [WED] });
	});
});
