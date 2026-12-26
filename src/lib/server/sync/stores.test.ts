// What every store does, whatever it keeps files in. The engine relies on this and nothing else of it.
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { memoryStore } from '#lib/sync/memory-store.ts';
import { fileName } from '#lib/sync/names.ts';
import type { BlobStore } from '#lib/sync/types.ts';
import { folderStore } from './folder-store';

const made: string[] = [];
const folder = () => {
	made.push(mkdtempSync(join(tmpdir(), 'ittracks-store-')));
	return made.at(-1)!;
};
afterAll(() => made.forEach((d) => rmSync(d, { recursive: true, force: true })));

const name = (seq: number, device = 'a'.repeat(32)) => fileName({ kind: 'seg', device, seq, hash8: '0123abcd' });
const bytes = (...b: number[]) => new Uint8Array(b);

describe.each<[string, () => BlobStore]>([
	['in memory', () => memoryStore()],
	['in a folder', () => folderStore(folder())]
])('a store %s', (_, make) => {
	it('gives back what was put, by name', async () => {
		const s = make();
		await s.put(name(1), bytes(1, 2, 0, 255));
		await s.put(name(2), bytes());
		expect(await s.get(name(1))).toEqual(bytes(1, 2, 0, 255));
		expect(await s.get(name(2))).toEqual(bytes());
	});
	it('lists names by how they start, and nothing before there is any', async () => {
		const s = make();
		expect(await s.list('changes/')).toEqual([]);
		await s.put(name(1), bytes(1));
		await s.put(name(1, 'b'.repeat(32)), bytes(2));
		expect((await s.list('changes/')).sort()).toEqual([name(1), name(1, 'b'.repeat(32))]);
		expect(await s.list(`changes/${'b'.repeat(32)}/`)).toEqual([name(1, 'b'.repeat(32))]);
		expect(await s.list('other/')).toEqual([]);
	});
	it("says a file it doesn't have is unavailable", async () => {
		expect(await make().get(name(9))).toBe('unavailable');
	});
	it('takes the same file twice, and removes one that is not there', async () => {
		const s = make();
		await s.put(name(1), bytes(1));
		await s.put(name(1), bytes(1));
		expect(await s.list('')).toEqual([name(1)]);
		await s.remove(name(1));
		await s.remove(name(1));
		expect(await s.list('')).toEqual([]);
		expect(await s.get(name(1))).toBe('unavailable');
	});
	it('keeps its own copy of the bytes', async () => {
		const s = make();
		const b = bytes(1);
		await s.put(name(1), b);
		b[0] = 9;
		expect(await s.get(name(1))).toEqual(bytes(1));
	});
});

describe('a folder', () => {
	it('passes over everything that is not a file of ours', async () => {
		const root = folder();
		const s = folderStore(root);
		await s.put(name(1), bytes(1));
		const dir = dirname(join(root, name(1)));
		// What a sync client or a person may leave beside it.
		for (const f of ['0000000001-0123abcd (1).seg', "0000000001-0123abcd (Ana's conflicted copy).seg", '.DS_Store', '.0000000002-0123abcd.seg.icloud']) writeFileSync(join(dir, f), 'x');
		writeFileSync(join(root, 'notes.txt'), 'x');
		expect(await s.list('')).toEqual([name(1)]);
	});
	it('puts a cut file right, and leaves nothing half written', async () => {
		const root = folder();
		const s = folderStore(root);
		await s.put(name(1), bytes(1, 2, 3));
		writeFileSync(join(root, name(1)), bytes(1));
		await s.put(name(1), bytes(1, 2, 3));
		expect(await s.get(name(1))).toEqual(bytes(1, 2, 3));
		expect(readdirSync(join(root, '.staging'))).toEqual([]);
	});
	it('never leaves its own folder', async () => {
		const s = folderStore(folder());
		for (const bad of ['../x', '/etc/passwd', 'changes/../../x', `changes/${'a'.repeat(32)}/../x.seg`]) {
			await expect(s.put(bad, bytes(1))).rejects.toThrow('Not a sync file');
			await expect(s.get(bad)).rejects.toThrow('Not a sync file');
			await expect(async () => s.remove(bad)).rejects.toThrow('Not a sync file');
		}
	});
});
