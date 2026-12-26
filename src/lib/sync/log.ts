// A group's files over any store: how a segment is laid out, sealed and checked. A segment is a plain
// header line, then a body that holds one line about the segment and one line per change:
//
//   {"codec":"none","device":"…","fmt":1,"group":"…","kind":"seg","seq":7,"sha256":"…"}
//   <body>
import { canon } from './canon';
import { parseHlc } from './hlc';
import { CHANGES, parseSegmentName, segmentName, type SegmentName } from './names';
import { TUNING, type BlobStore, type Change, type Codec, type Held, type Hlc, type Segment, type SyncLog, type SyncTuning } from './types';

/** Moves when a file could be misread by a version that doesn't know the change. */
const FMT = 1;
const MAX_HEADER = 1024;

interface Header {
	fmt: number;
	kind: 'seg';
	codec: Codec['name'];
	group: string;
	device: string;
	seq: number;
}
interface Meta {
	count: number;
	/** The writer's newest migration. */
	schema: number;
	hlcFrom: Hlc;
	hlcTo: Hlc;
}

const text = new TextEncoder();
const bytesOf = (s: string) => text.encode(s);
const textOf = (b: Uint8Array) => new TextDecoder('utf-8', { fatal: true }).decode(b);
async function sha256(b: Uint8Array): Promise<string> {
	const h = new Uint8Array(await crypto.subtle.digest('SHA-256', b as Uint8Array<ArrayBuffer>));
	return [...h].map((x) => x.toString(16).padStart(2, '0')).join('');
}

export function createSyncLog(p: { store: BlobStore; codec: Codec; group: string; tuning?: SyncTuning }): SyncLog {
	const { store, codec, group } = p;
	const limits = (p.tuning ?? TUNING).limits.read;

	/** The segment in a file, or why it can't be read. */
	async function open(name: SegmentName, schema: number): Promise<Segment | Held['why']> {
		const file = await store.get(segmentName(name));
		if (file === 'unavailable') return 'unavailable';
		if (file.length > limits.storedBytes) return 'damaged';
		const end = file.subarray(0, MAX_HEADER).indexOf(10);
		if (end < 0) return 'damaged';
		try {
			const { sha256: sum, ...header } = JSON.parse(textOf(file.subarray(0, end))) as Header & { sha256: string };
			if (header.fmt > FMT) return 'newer';
			const body = file.subarray(end + 1);
			const expected: Header = { fmt: FMT, kind: 'seg', codec: codec.name, group, device: name.device, seq: name.seq };
			if (canon(header) !== canon(expected) || sum !== (await sha256(body)) || !sum.startsWith(name.hash8)) return 'damaged';
			const inner = textOf(await codec.open(bytesOf(canon(header)), body, limits.plainBytes));
			const [first, ...lines] = inner.split('\n');
			const meta = JSON.parse(first) as Meta;
			if (meta.schema > schema) return 'newer';
			if (meta.count !== lines.length || meta.count > limits.changes) return 'damaged';
			const changes = lines.map((l) => JSON.parse(l) as Change);
			let last = '';
			for (const c of changes) {
				// A change keeps the clock it was made with, also where its device has had to take a new id since.
				if (!parseHlc(c.hlc) || c.hlc <= last) return 'damaged';
				last = c.hlc;
			}
			if (meta.hlcFrom !== changes[0]?.hlc || meta.hlcTo !== last) return 'damaged';
			return { kind: 'segment', ...name, schema: meta.schema, hlcTo: meta.hlcTo, changes };
		} catch {
			return 'damaged';
		}
	}

	const named = async (prefix: string) => (await store.list(prefix)).sort().flatMap((file) => parseSegmentName(file) ?? []);

	return {
		async seal({ device, seq }, schema, changes) {
			const header: Header = { fmt: FMT, kind: 'seg', codec: codec.name, group, device, seq };
			const meta: Meta = { count: changes.length, schema, hlcFrom: changes[0].hlc, hlcTo: changes.at(-1)!.hlc };
			const body = await codec.seal(bytesOf(canon(header)), bytesOf([meta, ...changes].map(canon).join('\n')));
			const sum = await sha256(body);
			const line = bytesOf(`${canon({ ...header, sha256: sum })}\n`);
			const bytes = new Uint8Array(line.length + body.length);
			bytes.set(line);
			bytes.set(body, line.length);
			const hash8 = sum.slice(0, 8);
			return { name: segmentName({ device, seq, hash8 }), hash8, bytes };
		},
		put: (name, bytes) => store.put(name, bytes),
		of: (device) => named(`${CHANGES}${device}/`),
		async *pull(self, schema, applied) {
			// Names sort by device, then seq.
			for (const name of await named(CHANGES)) {
				if (name.device === self || applied(name.device, name.seq, name.hash8)) continue;
				const got = await open(name, schema);
				yield typeof got === 'string' ? { kind: 'held', ...name, why: got } : got;
			}
		}
	};
}
