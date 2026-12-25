// The one grammar of file names in a group's folder. Any other name is never data: a conflict copy, a
// half-written file and a stray document are all passed over.
import { isDevice } from './hlc';

export interface SegmentName {
	device: string;
	/** From 1, with no gaps, for each device. */
	seq: number;
	/** The first 8 hex digits of the body's SHA-256, so two files that differ never share a name. */
	hash8: string;
}

export const CHANGES = 'changes/';
const SEGMENT = /^changes\/([0-9a-f]{32})\/(\d{10})-([0-9a-f]{8})\.seg$/;

/** Ten digits, so names sort as their numbers do. */
export function segmentName(n: SegmentName): string {
	if (!isDevice(n.device) || !Number.isInteger(n.seq) || n.seq < 1 || n.seq > 9_999_999_999) throw new Error('Not a segment');
	return `${CHANGES}${n.device}/${String(n.seq).padStart(10, '0')}-${n.hash8}.seg`;
}
export function parseSegmentName(name: string): SegmentName | null {
	const m = SEGMENT.exec(name);
	return m && Number(m[2]) > 0 ? { device: m[1], seq: Number(m[2]), hash8: m[3] } : null;
}
