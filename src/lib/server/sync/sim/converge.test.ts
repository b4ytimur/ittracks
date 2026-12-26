// Devices that edit the same habits, days and notes, over a folder that delays, reorders, repeats and
// cuts files, with clocks up to a day wrong and crashes in the middle of anything, end up the same.
//
// A failure prints the shortest list of ops that still fails, with its seed. SIM_RUNS runs more of them,
// SIM_SEED others.
import fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import { openGroup } from './group';
import { problems, registers, restate, seen } from './look';
import { ANY, withParents } from './any-row';
import { act, anOp, speaksOf, type Hands, type Op } from './ops';
import type { Replica } from './replica';
import { PLACES } from './settings';

const RUNS = Number(process.env.SIM_RUNS ?? 150);
/** The same histories every time, so a change never fails for one it has nothing to do with. */
const SEED = Number(process.env.SIM_SEED ?? 1);

async function play(size: number, ops: Op[]) {
	const group = openGroup(size);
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
				await r.engine[op.k]();
				check(r);
				// A pull that brings nothing leaves what was recorded for later.
				if (op.k === 'publish') speaks[op.r].clear();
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
			} else if (op.k === 'snapshot') await r.snapshot();
			else if (op.k === 'newcomer') {
				const made = devices.length > size ? null : await group.newcomer(r);
				if (!made) continue;
				r = made;
				hands.push({ deleted: null, made: 0 });
				for (const s of [speaks, spoke]) s.push(new Set());
			} else if (op.k === 'deliver') folder.deliver(op.n, op.how);
			else if (op.k === 'evict') folder.evict(op.r, op.n);
			else if (op.k === 'tick') group.tick(op.ms);
			else if (op.k === 'skew') group.skew(op.r, op.ms);
			else act(r, op, hands[op.r]);
			expect(problems(r), JSON.stringify(op)).toEqual([]);
		}
		await group.rest();
		devices.forEach(check);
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
	it(
		`holds for ${RUNS} random histories`,
		async () => {
			const history = fc
				.tuple(fc.integer({ min: 2, max: 3 }), fc.uniqueArray(fc.constantFrom(...ANY), { maxLength: 3 }), fc.uniqueArray(fc.nat({ max: PLACES.length - 1 }), { maxLength: 3 }))
				.chain(([n, tables, places]) => fc.tuple(fc.constant(n), fc.array(anOp(n, withParents(tables), places), { maxLength: 80, size: 'max' })));
			await fc.assert(
				fc.asyncProperty(history, ([n, ops]) => play(n, ops)),
				{ numRuns: RUNS, seed: SEED }
			);
		},
		600_000
	);
});
