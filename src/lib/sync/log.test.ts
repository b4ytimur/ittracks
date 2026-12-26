// The files of a group: what goes in comes out, and anything else is held with a reason, never applied
// and never in the way of the files after it.
import { beforeEach, describe, expect, it } from 'vitest';
import { plainCodec } from './codec';
import { formatHlc } from './hlc';
import { createSyncLog } from './log';
import { memoryStore } from './memory-store';
import { fileName, parseName, type FileName } from './names';
import { TUNING, type Change, type Held, type Segment, type SyncTuning, type Which } from './types';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);
const group = 'c'.repeat(32);
let files: Map<string, Uint8Array>;
beforeEach(() => void (files = new Map()));

const logOf = (over: { group?: string; tuning?: SyncTuning } = {}) => createSyncLog({ store: memoryStore(files), codec: plainCodec, group, ...over });
const change = (ms: number, device = A, name = 'x'): Change => ({ hlc: formatHlc({ ms, ctr: 0 }, device), table: 'habit', op: 'upd', key: ['h'], cells: { name } });
async function send(seq: number, changes: Change[], o: { device?: string; schema?: number; minReader?: number; group?: string } = {}) {
	const log = logOf(o.group ? { group: o.group } : {});
	const { name, bytes } = await log.seal({ device: o.device ?? A, seq }, { schema: o.schema ?? 1, minReader: o.minReader ?? 0 }, changes);
	await log.put(name, bytes);
	return name;
}
async function read(log = logOf(), schema = 1, applied: Parameters<typeof log.pull>[2] = () => false) {
	const out: (Segment | Held)[] = [];
	for await (const s of log.pull(B, schema, applied)) out.push(s);
	return out;
}
const why = async (...args: Parameters<typeof read>) => (await read(...args)).map((s) => (s.kind === 'held' ? s.why : 'ok'));

describe('a segment', () => {
	it('comes back as it was sent, in the order of its number', async () => {
		await send(2, [change(20)]);
		await send(1, [change(10), change(11, A, 'ü "quoted"\nline')]);
		expect(await read()).toMatchObject([
			{ kind: 'segment', device: A, seq: 1, schema: 1, hlcTo: change(11).hlc, changes: [change(10), change(11, A, 'ü "quoted"\nline')] },
			{ kind: 'segment', device: A, seq: 2, changes: [change(20)] }
		]);
	});
	it('says the last clock in it, also where a change that was carried over counts as made before', async () => {
		await send(1, [change(30), change(10), change(20)]);
		expect(await read()).toMatchObject([{ kind: 'segment', hlcTo: change(30).hlc, changes: [change(30), change(10), change(20)] }]);
	});
	it("is passed over when it is the reader's own, or applied already", async () => {
		const name = parseName(await send(1, [change(10)]))!;
		await send(1, [change(10, B)], { device: B });
		expect(await why(logOf(), 1, (device, seq, hash8) => device === A && seq === 1 && hash8 === name.hash8)).toEqual([]);
	});
	it('starts with a line that says what it is and nothing of what is in it', async () => {
		const name = await send(1, [change(10, A, 'a secret habit')]);
		const line = new TextDecoder().decode(files.get(name)!).split('\n')[0];
		expect(Object.keys(JSON.parse(line)).sort()).toEqual(['codec', 'device', 'fmt', 'group', 'kind', 'seq', 'sha256']);
	});
});

describe('checking a file for someone else', () => {
	it('takes what is whole and what its name says, also what only a newer version can read', async () => {
		const [name, other] = [await send(1, [change(10)]), await send(2, [change(20)])];
		const bytes = files.get(name)!;
		const newer = new TextEncoder().encode('{"fmt":2,"new":"here"}\nwhatever that is');
		const check = (n: string, b: Uint8Array, group?: string) => logOf(group ? { group } : {}).check(parseName(n)!, b);
		expect([await check(name, bytes), await check(name, newer)]).toEqual([true, true]);
		expect([await check(name, bytes.slice(0, -1)), await check(other, bytes), await check(name, new Uint8Array()), await check(name, bytes, 'd'.repeat(32))]).toEqual([false, false, false, false]);
	});
});

describe('a file that is held', () => {
	const cases: [string, Held['why'], (name: string, bytes: Uint8Array) => void][] = [
		['cut short', 'damaged', (n, b) => files.set(n, b.slice(0, -3))],
		['empty', 'damaged', (n) => files.set(n, new Uint8Array())],
		['with a changed byte', 'damaged', (n, b) => files.set(n, b.with(b.length - 9, b[b.length - 9] ^ 1))],
		['under the name of another device', 'damaged', (n, b) => (files.delete(n), files.set(n.replace(A, 'd'.repeat(32)), b))],
		['under another number', 'damaged', (n, b) => (files.delete(n), files.set(n.replace('0000000001-', '0000000003-'), b))]
	];
	it.each(cases)('is one %s, and the next one still comes', async (_, because, spoil) => {
		const name = await send(1, [change(10)]);
		await send(5, [change(50)]);
		spoil(name, files.get(name)!);
		expect((await why()).sort()).toEqual([because, 'ok'].sort());
	});
	it('is one from another group', async () => {
		await send(1, [change(10)], { group: 'e'.repeat(32) });
		expect(await why()).toEqual(['damaged']);
	});
	it('is one that only a newer ittracks can use, until this one is as new', async () => {
		await send(1, [change(10)], { schema: 2, minReader: 2 });
		await send(2, [change(20)], { schema: 2 });
		expect(await why()).toEqual(['newer', 'ok']);
		expect(await why(logOf(), 2)).toEqual(['ok', 'ok']);
	});
	it('is one with a change that has no clock, or an earlier or later one than the file says', async () => {
		await send(1, [{ ...change(40), hlc: 'x' }]);
		expect(await why()).toEqual(['damaged']);
		files.clear();
		await send(1, [change(20), change(30)]);
		for (const [was, is] of [[30, 40], [30, 25], [20, 10], [20, 25]]) {
			const open: typeof plainCodec.open = async (...a) => new TextEncoder().encode(new TextDecoder().decode(await plainCodec.open(...a)).replace(`"hlc":"${change(was).hlc}"`, `"hlc":"${change(is).hlc}"`));
			expect(await why(createSyncLog({ store: memoryStore(files), codec: { ...plainCodec, open }, group })), `${was} as ${is}`).toEqual(['damaged']);
		}
		expect(await why()).toEqual(['ok']);
	});
	it('is one that opens to more than a reader takes', async () => {
		await send(1, [change(10, A, 'x'.repeat(5000))]);
		const small = (read: Partial<SyncTuning['limits']['read']>): SyncTuning => ({ ...TUNING, limits: { ...TUNING.limits, read: { ...TUNING.limits.read, ...read } } });
		expect(await why(logOf({ tuning: small({ plainBytes: 1000 }) }))).toEqual(['damaged']);
		expect(await why(logOf({ tuning: small({ storedBytes: 100 }) }))).toEqual(['damaged']);
		expect(await why()).toEqual(['ok']);
	});
});

describe('a snapshot', () => {
	const tuning: SyncTuning = { ...TUNING, limits: { ...TUNING.limits, write: { ...TUNING.limits.write, partBytes: 4 } } };
	const bytes = (s: string) => new TextEncoder().encode(s);
	const at = (ms: number, device = A) => formatHlc({ ms, ctr: 0 }, device);
	const keep = (ms: number, what: string, o: { device?: string; schema?: number; files?: Which[] } = {}) => logOf({ tuning }).putSnapshot({ device: o.device ?? A, seq: 0 }, { schema: o.schema ?? 1, hlcTo: at(ms, o.device), bytes: bytes(what), files: o.files ?? [] });
	const got = async (schema = 1) => {
		const s = await logOf().snapshot(schema);
		return typeof s === 'string' ? s : new TextDecoder().decode(s.bytes);
	};

	it('comes back whole from its parts, and is no segment', async () => {
		const made = [{ device: A, seq: 1, hash8: '0123abcd' }, { device: B, seq: 12, hash8: 'abcd0123' }];
		await keep(10, 'more than one part', { files: made });
		expect(files.size).toBe(1 + 5);
		expect(await logOf().snapshot(1)).toEqual({ schema: 1, hlcTo: at(10), bytes: bytes('more than one part'), files: made, name: [...files.keys()].at(-1) });
		expect(await read()).toEqual([]);
	});
	it('is the latest of several, by any device', async () => {
		await keep(20, 'later', { device: B });
		await keep(10, 'earlier');
		expect(await got()).toBe('later');
	});
	it('is one that has all that is gone, also when a later one lacks some of it', async () => {
		const name = await send(1, [change(5)]);
		const { device, seq, hash8 } = parseName(name)!;
		await keep(10, 'with it', { files: [{ device, seq, hash8 }] });
		await keep(20, 'without', { device: B });
		expect(await got()).toBe('without');
		await logOf().remove([{ device, seq, hash8 }]);
		expect([files.has(name), await got()]).toEqual([false, 'with it']);
		files.delete([...files.keys()].find((n) => n.startsWith(`snapshots/${A}`) && n.includes('-0002-'))!);
		expect(await got()).toBe('unavailable');
	});
	it('stays alone when the others are removed, with all of its parts', async () => {
		await keep(10, 'this one stays');
		const [only] = await logOf().snapshots(new Set());
		await keep(20, 'this one goes', { device: B });
		await keep(30, 'and this too');
		expect(await logOf().snapshots(new Set([only.name]))).toHaveLength(2);
		await logOf().removeSnapshots(only.name);
		expect([files.size, await got()]).toEqual([1 + 4, 'this one stays']);
	});
	it('is none while a part is missing or not what was written, unless an earlier one is whole', async () => {
		expect(await got()).toBe('none');
		await keep(20, 'four parts, all');
		const [name, whole] = [...files].find(([n]) => n.includes('-0002-'))!;
		files.delete(name);
		expect(await got()).toBe('unavailable');
		files.set(name, whole.slice(0, -1));
		expect(await got()).toBe('damaged');
		await keep(10, 'earlier', { device: B });
		expect(await got()).toBe('earlier');
		files.set(name, whole);
		expect(await got()).toBe('four parts, all');
	});
	it('is not one with the parts of another', async () => {
		await keep(20, 'four');
		const parts = [...files.keys()].filter((n) => n.endsWith('.snp'));
		await keep(20, 'five', { device: B });
		const other = [...files.keys()].find((n) => n.endsWith('.snp') && !parts.includes(n))!;
		files.set(parts[0], files.get(other)!);
		files.delete([...files.keys()].find((n) => n.includes(B) && n.endsWith('.snap'))!);
		expect(await got()).toBe('damaged');
	});
	it('from a newer ittracks waits until this one is as new', async () => {
		await keep(20, 'what is new', { schema: 2 });
		expect(await got()).toBe('newer');
		expect(await got(2)).toBe('what is new');
		await keep(10, 'older', { device: B });
		expect(await got()).toBe('older');
	});
});

describe('names', () => {
	it('are read back, and nothing else is one', () => {
		const n: FileName = { kind: 'seg', device: A, seq: 12, hash8: '0123abcd' };
		const seg = `changes/${A}/0000000012-0123abcd.seg`;
		const all: [FileName, string][] = [
			[n, seg],
			[{ ...n, kind: 'snap', seq: 0 }, `snapshots/${A}/0000000000-0123abcd.snap`],
			[{ ...n, kind: 'part', part: 3 }, `snapshots/${A}/0000000012-0003-0123abcd.snp`]
		];
		for (const [name, file] of all) {
			expect(fileName(name)).toBe(file);
			expect(parseName(file)).toEqual(name);
		}
		const not = ['', `changes/${A}/12-0123abcd.seg`, `${seg} `, `x/${seg}`, seg.replace('.seg', ' (1).seg'), seg.replace('0000000012', '0000000000'), seg.replace('changes', 'snapshots'), seg.replace('-', '-0001-'), all[2][1].replace('-0003', ''), all[2][1].replace('0003', '0000')];
		for (const x of not) expect(parseName(x), x).toBe(null);
		for (const wrong of [{ seq: 0 }, { device: '../..' }, { part: 1 }, { kind: 'part' as const }]) expect(() => fileName({ ...n, ...wrong })).toThrow();
	});
});
