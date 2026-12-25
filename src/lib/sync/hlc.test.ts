import { describe, expect, it } from 'vitest';
import { EPOCH, formatHlc, isDevice, later, parseHlc, receive, send, type ClockState } from './hlc';

const A = 'a'.repeat(32);
const B = 'b'.repeat(32);

describe('a clock reading', () => {
	it('is read back as it was written', () => {
		expect(parseHlc(formatHlc({ ms: 1_798_000_000_123, ctr: 7 }, A))).toEqual({ ms: 1_798_000_000_123, ctr: 7, device: A });
	});
	it('sorts as text by time, then count, then device', () => {
		const inOrder = [EPOCH, formatHlc({ ms: 9, ctr: 0xffff }, B), formatHlc({ ms: 10, ctr: 0 }, A), formatHlc({ ms: 10, ctr: 9 }, B), formatHlc({ ms: 10, ctr: 10 }, A), formatHlc({ ms: 10, ctr: 10 }, B), formatHlc({ ms: 4096, ctr: 0 }, A)];
		expect([...inOrder].reverse().sort()).toEqual(inOrder);
	});
	it('is nothing else', () => {
		for (const x of [null, 5, '', A, formatHlc({ ms: 1, ctr: 1 }, A).toUpperCase(), `${EPOCH} `]) expect(parseHlc(x)).toBe(null);
		expect([isDevice(A), isDevice(A.slice(1)), isDevice('G'.repeat(32)), isDevice(1)]).toEqual([true, false, false, false]);
	});
	it('is later than none', () => {
		expect([later(undefined, 'x'), later('x', undefined), later('a', 'b'), later(undefined, undefined)]).toEqual(['x', 'x', 'b', undefined]);
	});
});

describe('the clock', () => {
	it('follows the time, and counts within a millisecond or when the time goes back', () => {
		let c: ClockState = { ms: 0, ctr: 0 };
		const seen = [100, 100, 101, 50, 102].map((now) => (c = send(c, now)));
		expect(seen).toEqual([
			{ ms: 100, ctr: 0 },
			{ ms: 100, ctr: 1 },
			{ ms: 101, ctr: 0 },
			{ ms: 101, ctr: 1 },
			{ ms: 102, ctr: 0 }
		]);
	});
	it('moves past everything it has seen', () => {
		expect(receive({ ms: 100, ctr: 5 }, { ms: 200, ctr: 3 }, 150)).toEqual({ ms: 200, ctr: 4 });
		expect(receive({ ms: 200, ctr: 5 }, { ms: 100, ctr: 9 }, 150)).toEqual({ ms: 200, ctr: 6 });
		expect(receive({ ms: 200, ctr: 5 }, { ms: 200, ctr: 9 }, 150)).toEqual({ ms: 200, ctr: 10 });
		expect(receive({ ms: 100, ctr: 5 }, { ms: 100, ctr: 9 }, 150)).toEqual({ ms: 150, ctr: 0 });
	});
	it('rolls into the next millisecond when the count is full, still going forward', () => {
		const full = { ms: 100, ctr: 0xffff };
		expect(send(full, 100)).toEqual({ ms: 101, ctr: 0 });
		expect(receive(full, full, 100)).toEqual({ ms: 101, ctr: 0 });
		expect(formatHlc(send(full, 100), A) > formatHlc(full, A)).toBe(true);
	});
});
