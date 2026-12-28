// Devices that edit the same habits, days and notes, over a folder that delays, reorders, repeats and
// cuts files, with clocks up to a day wrong and crashes in the middle of anything, end up the same.
//
// A failure prints the shortest list of ops that still fails, with its seed. SIM_RUNS runs more of them,
// SIM_SEED others.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { folderSim, type Between } from './folder-sim';
import { openGroup, reach } from './group';
import { problems, registers, restate, seen } from './look';
import { ANY, withParents } from './any-row';
import { act, anOp, speaksOf, type Hands, type Op } from './ops';
import { OLD, type Replica } from './replica';
import { serverSim } from './server-sim';
import { PLACES } from './settings';

const RUNS = Number(process.env.SIM_RUNS ?? 150);
const MIXED = Math.ceil(RUNS / 2);
/** The same histories every time, so a change never fails for one it has nothing to do with. */
const SEED = Number(process.env.SIM_SEED ?? 1);
/** SIM_FAST: a history that fails is printed as it is. SIM_PATH: only that one, from the `path` it was printed with. */
const HOW = { seed: SEED, path: process.env.SIM_PATH, endOnFailure: !!process.env.SIM_FAST };
const TIME = 300_000 + RUNS * 2_000;

/** `old`: which devices run the version before, until they are updated. */
async function play(size: number, ops: Op[], old: boolean[] = [], between: (devices: number) => Between = folderSim) {
	const group = openGroup(size, old, between);
	const { devices, folder } = group;
	const hands: Hands[] = devices.map(() => ({ deleted: null, made: 0 }));
	/** By device, the tables its edits since the last time may speak of; and those in its backup. */
	const speaks = devices.map(() => new Set<string>());
	const spoke = devices.map(() => new Set<string>());
	const check = (r: Replica) => {
		const unasked = r.said.filter((c) => !speaks[r.i].has(c.table));
		expect(unasked).toEqual([]);
		r.said.length = 0;
	};
	try {
		for (const planned of ops) {
			const op = { ...planned, r: planned.r % devices.length };
			let r = devices[op.r];
			for (const t of speaksOf(op, hands[op.r])) speaks[op.r].add(t);
			if (op.k === 'publish' || op.k === 'pull') {
				const went = await reach<unknown>(r.engine[op.k]());
				check(r);
				// A pull that brings nothing leaves what was recorded for later.
				if (op.k === 'publish' && went !== null) speaks[op.r].clear();
			}
			else if (op.k === 'crash') await group.crash(r, op.during, op.at);
			else if (op.k === 'backUp') {
				group.backUp(r);
				spoke[op.r] = new Set(speaks[op.r]);
			} else if (op.k === 'fromBackup') {
				r = group.putBack(r);
				speaks[op.r] = new Set(spoke[op.r]);
			} else if (op.k === 'clone') {
				if (devices.length > size) continue;
				r = group.clone(r);
				hands.push({ deleted: null, made: 0 });
				for (const s of [speaks, spoke]) s.push(new Set(speaks[op.r]));
			} else if (op.k === 'snapshot') await reach(r.snapshot());
			else if (op.k === 'tidy') await group.tidy();
			else if (op.k === 'newcomer') {
				const made = devices.length > size ? null : await group.newcomer(r);
				if (!made) continue;
				r = made;
				hands.push({ deleted: null, made: 0 });
				for (const s of [speaks, spoke]) s.push(new Set());
			} else if (op.k === 'deliver') await folder.deliver(op.n, op.how);
			else if (op.k === 'evict') folder.evict(op.r, op.n);
			else if (op.k === 'update') r.update();
			else if (op.k === 'tick') group.tick(op.ms);
			else if (op.k === 'skew') group.skew(op.r, op.ms);
			else act(r, op, hands[op.r]);
			expect(problems(r), JSON.stringify(op)).toEqual([]);
		}
		await group.rest();
		devices.forEach(check);
		// What every version knows is the same everywhere. The rest shows once they are updated.
		if (devices.some((r) => r.version === OLD)) {
			devices.forEach(restate);
			for (const r of devices) expect(seen(r, OLD.tables)).toEqual(seen(devices[0], OLD.tables));
			devices.forEach((r) => r.update());
			await group.rest();
			devices.forEach(check);
		}
		// What the app made of the days is each device's own here; what people said is not.
		devices.forEach(restate);
		const [first, ...others] = devices;
		const [all, screen] = [registers(first), seen(first)];
		for (const r of others) {
			expect(seen(r)).toEqual(screen);
			expect(registers(r)).toEqual(all);
		}
		for (const r of devices) expect(problems(r)).toEqual([]);

		// Every file again changes nothing, and nothing that arrived is sent on.
		first.sqlite.exec('DELETE FROM sync_applied');
		await first.engine.pull();
		expect(registers(first)).toEqual(all);
		expect(await first.engine.publish()).toBe(0);

		const late = group.join();
		await late.engine.pull();
		expect(problems(late)).toEqual([]);
		restate(late);
		expect(seen(late)).toEqual(screen);
		expect(registers(late)).toEqual(all);

		for (const r of await group.fromSnapshots()) {
			expect((await r.engine.pull()).held).toEqual([]);
			expect(await r.engine.publish()).toBe(0);
			expect(problems(r)).toEqual([]);
			restate(r);
			expect(seen(r)).toEqual(screen);
			expect(registers(r)).toEqual(all);
		}
	} finally {
		group.close();
	}
}

describe('convergence', () => {
	const about = fc.tuple(fc.integer({ min: 2, max: 3 }), fc.uniqueArray(fc.constantFrom(...ANY), { maxLength: 3 }), fc.uniqueArray(fc.nat({ max: PLACES.length - 1 }), { maxLength: 3 }));
	const SIZE = { maxLength: 80, size: 'max' } as const;
	const tidy = fc.oneof(fc.constant({ k: 'tidy' as const, r: 0 }), fc.nat({ max: 12 }).map((at) => ({ k: 'crash' as const, during: 'tidy' as const, at, r: 0 })), fc.constant({ k: 'tick' as const, ms: 1_000, r: 0 }));
	it(
		`holds for ${RUNS} random histories`,
		async () => {
			const history = about.chain(([n, tables, places]) => fc.tuple(fc.constant(n), fc.array(anOp(n, withParents(tables), places), SIZE)));
			await fc.assert(
				fc.asyncProperty(history, ([n, ops]) => play(n, ops)),
				{ ...HOW, numRuns: RUNS }
			);
		},
		TIME
	);
	it(
		`holds for ${MIXED} random histories over a server that is often out of reach and removes old files`,
		async () => {
			const history = about.chain(([n, tables, places]) => fc.tuple(fc.constant(n), fc.array(fc.oneof({ weight: 6, arbitrary: anOp(n, withParents(tables), places) }, { weight: 1, arbitrary: tidy }), SIZE)));
			await fc.assert(
				fc.asyncProperty(history, ([n, ops]) => play(n, ops, [], serverSim)),
				{ ...HOW, numRuns: MIXED }
			);
		},
		TIME
	);
	// The rare cases of the two above: lines of the log, and settings that point at each other.
	it(
		`holds for ${MIXED} random histories with old databases put back, over such a server`,
		async () => {
			const views = PLACES.flatMap(({ path }, i) => (['views saved', 'views open'].includes(path.join(' ')) ? [i] : []));
			const old = fc.record({ k: fc.constantFrom('backUp' as const, 'fromBackup' as const, 'snapshot' as const, 'newcomer' as const), r: fc.nat({ max: 2 }) });
			const op = fc.oneof({ weight: 6, arbitrary: anOp(2, ['event'], views) }, { weight: 1, arbitrary: tidy }, { weight: 1, arbitrary: old });
			await fc.assert(
				fc.asyncProperty(fc.array(op, SIZE), (ops) => play(2, ops, [], serverSim)),
				{ ...HOW, numRuns: MIXED }
			);
		},
		TIME
	);
	it(
		`holds for ${MIXED} random histories with devices on two versions of the app`,
		async () => {
			const news = fc.uniqueArray(fc.constantFrom('pause', 'collection_task', 'task_tag', 'metric', 'slip', 'task'), { minLength: 1, maxLength: 2 });
			const history = fc
				.tuple(about, news)
				.chain(([[n, tables, places], more]) => fc.tuple(fc.constant(n), fc.array(anOp(n, withParents([...tables.slice(0, 1), ...more]), places, true), SIZE), fc.array(fc.boolean(), { minLength: n, maxLength: n })));
			await fc.assert(
				fc.asyncProperty(history, ([n, ops, old]) => play(n, ops, [true, ...old.slice(1)])),
				{ ...HOW, numRuns: MIXED }
			);
		},
		TIME
	);
});
