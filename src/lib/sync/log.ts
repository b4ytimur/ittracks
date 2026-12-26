// A group's files over any store: how one is laid out, sealed and checked. Each is a plain header line,
// then a sealed body:
//
//   {"codec":"none","device":"…","fmt":1,"group":"…","kind":"seg","seq":7,"sha256":"…"}
//   <body>
//
// A segment's body holds one line about it and one line per change. A snapshot is a run of bytes this
// file knows nothing about, cut in parts, and a file that names them.
import { canon } from './canon';
import { parseHlc } from './hlc';
import { dirOf, fileName, parseName, type FileKind, type FileName } from './names';
import { TUNING, type BlobStore, type Change, type Codec, type Held, type Hlc, type Segment, type Snapshot, type SyncLog, type SyncTuning, type Version } from './types';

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
}
/** What a file is, before its hash is known. */
type What = Omit<FileName, 'hash8'>;

const text = new TextEncoder();
const bytesOf = (s: string) => text.encode(s);
const textOf = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(b);
async function sha256(b: Uint8Array): Promise<string> {
	const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
	return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}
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
			let last = '';
			for (const c of changes) {
				// A change keeps the clock it was made with, also where its device has had to take a new id since.
				if (!parseHlc(c.hlc) || c.hlc <= last) return 'damaged';
				last = c.hlc;
			}
			if (meta.hlcFrom !== changes[0]?.hlc || meta.hlcTo !== last) return 'damaged';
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
		return parseHlc(meta.hlcTo) && Array.isArray(meta.parts) ? meta : 'damaged';
	}

	async function openParts(name: FileName, meta: SnapshotMeta): Promise<Snapshot | Held['why']> {
		const parts: Uint8Array[] = [];
		for (const [i, hash8] of meta.parts.entries()) {
			const part = await opened({ kind: 'part', device: name.device, seq: name.seq, part: i + 1, hash8 });
			if (typeof part === 'string') return part;
			parts.push(part);
		}
		return { schema: meta.schema, hlcTo: meta.hlcTo, bytes: joined(parts) };
	}

	const named = async (kind: FileKind, device?: string) =>
		(await store.list(dirOf(kind, device))).sort().flatMap((file) => {
			const n = parseName(file);
			return n?.kind === kind ? [n] : [];
		});

	return {
		async seal({ device, seq }, { schema, minReader }, changes) {
			const meta: SegmentMeta = { count: changes.length, schema, minReader, hlcFrom: changes[0].hlc, hlcTo: changes.at(-1)!.hlc };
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
		async putSnapshot({ device, seq }, { schema, hlcTo, bytes }) {
			const meta: SnapshotMeta = { schema, hlcTo, parts: [] };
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
			// Any will do. The latest leaves the least to catch up on.
			for (const { name, meta } of found.sort((a, b) => (a.meta.hlcTo < b.meta.hlcTo ? 1 : -1))) {
				const got = meta.schema > schema ? 'newer' : await openParts(name, meta);
				if (typeof got !== 'string') return got;
				why = got;
			}
			return why;
		}
	};
}
