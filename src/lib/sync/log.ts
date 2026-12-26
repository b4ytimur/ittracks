// A group's files over any store: how one is laid out, sealed and checked. Each is a plain header line,
// then a sealed body:
//
//   {"codec":"none","device":"…","fmt":1,"group":"…","kind":"seg","seq":7,"sha256":"…"}
//   <body>
//
// A segment's body holds one line about it and one line per change. A snapshot is a run of bytes this
// file knows nothing about, cut in parts, and a file that names them.
import { canon, same } from './canon';
import { later, parseHlc } from './hlc';
import { dirOf, fileName, parseName, type FileKind, type FileName } from './names';
import { sha256 } from './sha256';
import { TUNING, type BlobStore, type Change, type Codec, type Held, type Hlc, type Segment, type Snapshot, type SyncLog, type SyncTuning, type Version, type Which } from './types';

/** Moves when a file could be misread by a version that doesn't know the change. */
const FMT = 1;
const MAX_HEADER = 1024;

interface Header {
	fmt: number;
	kind: FileKind;
	codec: Codec['name'];
	group: string;
	device: string;
	seq: number;
	part?: number;
}
interface SegmentMeta extends Version {
	count: number;
	hlcFrom: Hlc;
	hlcTo: Hlc;
}
interface SnapshotMeta {
	schema: number;
	hlcTo: Hlc;
	/** The hash in each part's name, in order. */
	parts: string[];
	/** The segments it is made of: by device, the number and the hash in each one's name. */
	files: Record<string, [seq: number, hash8: string][]>;
}
/** The first and the last reading in a file. Its changes are in the order they were recorded, which a carried one's reading isn't. */
const spanOf = (changes: Change[]) => {
	const all = changes.map((c) => c.hlc);
	return { hlcFrom: all.reduce((a, b) => (b < a ? b : a)), hlcTo: all.reduce((a, b) => later(a, b)!) };
};
/** What a file is, before its hash is known. */
type What = Omit<FileName, 'hash8'>;

/** A segment as one word, to look it up by. */
export const idOf = ({ device, seq, hash8 }: Which) => `${device}/${seq}-${hash8}`;
const filesOf = (meta: SnapshotMeta): Which[] => Object.entries(meta.files).flatMap(([device, all]) => all.map(([seq, hash8]) => ({ device, seq, hash8 })));

const text = new TextEncoder();
const bytesOf = (s: string) => text.encode(s);
const textOf = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(b);
function joined(all: Uint8Array[]): Uint8Array {
	const out = new Uint8Array(all.reduce((n, b) => n + b.length, 0));
	let at = 0;
	for (const b of all) {
		out.set(b, at);
		at += b.length;
	}
	return out;
}

export function createSyncLog(p: { store: BlobStore; codec: Codec; group: string; tuning?: SyncTuning }): SyncLog {
	const { store, codec, group } = p;
	const { read: limits, write } = (p.tuning ?? TUNING).limits;

	const headerOf = ({ kind, device, seq, part }: What): Header => ({ fmt: FMT, kind, codec: codec.name, group, device, seq, ...(part !== undefined && { part }) });

	async function sealed(what: What, inner: Uint8Array) {
		const header = headerOf(what);
		const body = await codec.seal(bytesOf(canon(header)), inner);
		const sum = await sha256(body);
		const hash8 = sum.slice(0, 8);
		return { name: fileName({ ...what, hash8 }), hash8, bytes: joined([bytesOf(`${canon({ ...header, sha256: sum })}\n`), body]) };
	}

	/** A file's two halves, if they are what its name says. */
	async function halves(name: FileName, file: Uint8Array): Promise<{ header: Uint8Array; body: Uint8Array } | Held['why']> {
		if (file.length > limits.storedBytes) return 'damaged';
		const end = file.subarray(0, MAX_HEADER).indexOf(10);
		if (end < 0) return 'damaged';
		try {
			const { sha256: sum, ...header } = JSON.parse(textOf(file.subarray(0, end))) as Header & { sha256: string };
			if (header.fmt > FMT) return 'newer';
			const body = file.subarray(end + 1);
			if (canon(header) !== canon(headerOf(name)) || sum !== (await sha256(body)) || !sum.startsWith(name.hash8)) return 'damaged';
			return { header: bytesOf(canon(header)), body };
		} catch {
			return 'damaged';
		}
	}

	/** What was sealed in a file, or why it can't be read. */
	async function opened(name: FileName): Promise<Uint8Array | Held['why']> {
		const file = await store.get(fileName(name));
		if (file === 'unavailable') return 'unavailable';
		const got = await halves(name, file);
		return typeof got === 'string' ? got : codec.open(got.header, got.body, limits.plainBytes).catch(() => 'damaged' as const);
	}

	async function openSegment(name: FileName, schema: number): Promise<Segment | Held['why']> {
		const file = await opened(name);
		if (typeof file === 'string') return file;
		try {
			const [first, ...lines] = textOf(file).split('\n');
			const meta = JSON.parse(first) as SegmentMeta;
			if (meta.minReader > schema) return 'newer';
			if (meta.count !== lines.length || meta.count > limits.changes) return 'damaged';
			const changes = lines.map((l) => JSON.parse(l) as Change);
			// A change keeps the clock it was made with, also where its device has had to take a new id since.
			if (!changes.length || !changes.every((c) => parseHlc(c.hlc)) || !same(spanOf(changes), { hlcFrom: meta.hlcFrom, hlcTo: meta.hlcTo })) return 'damaged';
			const { device, seq, hash8 } = name;
			return { kind: 'segment', device, seq, hash8, schema: meta.schema, hlcTo: meta.hlcTo, changes };
		} catch {
			return 'damaged';
		}
	}

	async function openMeta(name: FileName): Promise<SnapshotMeta | Held['why']> {
		const file = await opened(name);
		if (typeof file === 'string') return file;
		const meta = JSON.parse(textOf(file)) as SnapshotMeta;
		return parseHlc(meta.hlcTo) && Array.isArray(meta.parts) && meta.files ? meta : 'damaged';
	}
	const partsOf = ({ device, seq }: FileName, { parts }: SnapshotMeta): FileName[] => parts.map((hash8, i) => ({ kind: 'part', device, seq, part: i + 1, hash8 }));

	async function openParts(name: FileName, meta: SnapshotMeta): Promise<(Snapshot & { name: string }) | Held['why']> {
		const parts: Uint8Array[] = [];
		for (const p of partsOf(name, meta)) {
			const part = await opened(p);
			if (typeof part === 'string') return part;
			parts.push(part);
		}
		return { schema: meta.schema, hlcTo: meta.hlcTo, bytes: joined(parts), files: filesOf(meta), name: fileName(name) };
	}

	const named = async (kind: FileKind, device?: string) =>
		(await store.list(dirOf(kind, device))).sort().flatMap((file) => {
			const n = parseName(file);
			return n?.kind === kind ? [n] : [];
		});

	return {
		async seal({ device, seq }, { schema, minReader }, changes) {
			const meta: SegmentMeta = { count: changes.length, schema, minReader, ...spanOf(changes) };
			return sealed({ kind: 'seg', device, seq }, bytesOf([meta, ...changes].map(canon).join('\n')));
		},
		put: (name, bytes) => store.put(name, bytes),
		check: async (name, bytes) => (await halves(name, bytes)) !== 'damaged',
		of: (device) => named('seg', device),
		async *pull(self, schema, applied) {
			// Names sort by device, then seq.
			for (const name of await named('seg')) {
				const { device, seq, hash8 } = name;
				if (device === self || applied(device, seq, hash8)) continue;
				const got = await openSegment(name, schema);
				yield typeof got === 'string' ? { kind: 'held', device, seq, hash8, why: got } : got;
			}
		},
		async putSnapshot({ device, seq }, { schema, hlcTo, bytes, files }) {
			const meta: SnapshotMeta = { schema, hlcTo, parts: [], files: {} };
			for (const f of files) (meta.files[f.device] ??= []).push([f.seq, f.hash8]);
			for (let at = 0; at < bytes.length; at += write.partBytes) {
				const part = await sealed({ kind: 'part', device, seq, part: meta.parts.length + 1 }, bytes.subarray(at, at + write.partBytes));
				await store.put(part.name, part.bytes);
				meta.parts.push(part.hash8);
			}
			const snap = await sealed({ kind: 'snap', device, seq }, bytesOf(canon(meta)));
			await store.put(snap.name, snap.bytes);
		},
		async snapshot(schema) {
			let why: Held['why'] | 'none' = 'none';
			const found: { name: FileName; meta: SnapshotMeta }[] = [];
			for (const name of await named('snap')) {
				const meta = await openMeta(name);
				if (typeof meta === 'string') why = meta;
				else found.push({ name, meta });
			}
			// Only the snapshots tell of a segment that is gone.
			const there = new Set((await named('seg')).map(idOf));
			const gone = found.flatMap(({ meta }) => filesOf(meta).map(idOf)).filter((id) => !there.has(id));
			// The latest leaves the least to catch up on.
			for (const { name, meta } of found.sort((a, b) => (a.meta.hlcTo < b.meta.hlcTo ? 1 : -1))) {
				const has = new Set(filesOf(meta).map(idOf));
				if (!gone.every((id) => has.has(id))) continue;
				const got = meta.schema > schema ? 'newer' : await openParts(name, meta);
				if (typeof got !== 'string') return got;
				why = got;
			}
			return found.length && why === 'none' ? 'unavailable' : why;
		},
		async snapshots(but) {
			const out: { name: string; files: Which[] }[] = [];
			for (const n of await named('snap')) {
				const name = fileName(n);
				const meta = but.has(name) ? null : await openMeta(n);
				if (meta && typeof meta !== 'string') out.push({ name, files: filesOf(meta) });
			}
			return out;
		},
		async remove(files) {
			for (const { device, seq, hash8 } of files) await store.remove(fileName({ kind: 'seg', device, seq, hash8 }));
		},
		async removeSnapshots(but) {
			const kept = parseName(but)!;
			const meta = await openMeta(kept);
			if (typeof meta === 'string') return;
			const keep = new Set([but, ...partsOf(kept, meta).map(fileName)]);
			// The file that names the parts goes first, so nobody starts on one that is going.
			for (const n of [...(await named('snap')), ...(await named('part'))]) if (!keep.has(fileName(n))) await store.remove(fileName(n));
		}
	};
}
