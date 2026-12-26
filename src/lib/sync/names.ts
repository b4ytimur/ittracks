// The one grammar of file names in a group's folder. Any other name is never data: a conflict copy, a
// half-written file and a stray document are all passed over.
import { isDevice } from './hlc';

/** Where each kind of file is, and what its name ends with. */
const KINDS = {
	/** Changes one device published together. */
	seg: { dir: 'changes/', ext: 'seg' },
	/** Everything a device shared at one time: which parts it is in. */
	snap: { dir: 'snapshots/', ext: 'snap' },
	/** One part of that. */
	part: { dir: 'snapshots/', ext: 'snp' }
} as const;
export type FileKind = keyof typeof KINDS;

export interface FileName {
	kind: FileKind;
	device: string;
	/** Of a segment, its number: from 1, with no gaps, for each device. Of a snapshot, how many segments its device had written. */
	seq: number;
	/** Of a part, which one, from 1. */
	part?: number;
	/** The first 8 hex digits of the body's SHA-256, so two files that differ never share a name. */
	hash8: string;
}

export const dirOf = (kind: FileKind, device = '') => `${KINDS[kind].dir}${device && `${device}/`}`;

/** Ten digits, so names sort as their numbers do. */
const pad = (n: number, width: number) => String(n).padStart(width, '0');
const inRange = (n: unknown, from: number, width: number) => Number.isInteger(n) && (n as number) >= from && (n as number) < 10 ** width;

export function fileName({ kind, device, seq, part, hash8 }: FileName): string {
	if (!isDevice(device) || !inRange(seq, kind === 'seg' ? 1 : 0, 10) || (kind === 'part') !== inRange(part, 1, 4)) throw new Error('Not a sync file');
	return `${dirOf(kind, device)}${pad(seq, 10)}-${part === undefined ? '' : `${pad(part, 4)}-`}${hash8}.${KINDS[kind].ext}`;
}

const NAME = /^[a-z]+\/([0-9a-f]{32})\/(\d{10})-(?:(\d{4})-)?([0-9a-f]{8})\.([a-z]+)$/;
export function parseName(name: string): FileName | null {
	const m = NAME.exec(name);
	const kind = m && (Object.keys(KINDS) as FileKind[]).find((k) => KINDS[k].ext === m[5]);
	if (!m || !kind) return null;
	const n: FileName = { kind, device: m[1], seq: Number(m[2]), ...(m[3] !== undefined && { part: Number(m[3]) }), hash8: m[4] };
	try {
		return fileName(n) === name ? n : null;
	} catch {
		return null;
	}
}
