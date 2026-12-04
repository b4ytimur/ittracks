import { describe, expect, it } from 'vitest';
import { ID_NAMESPACE, occurrenceIdOf, uuidv5 } from './ids';

describe('ids worked out from what a row is', () => {
	it('makes RFC 9562 UUIDv5s', () => {
		// RFC 9562, appendix A.4: "www.example.com" in the DNS namespace.
		expect(uuidv5('www.example.com', '6ba7b810-9dad-11d1-80b4-00c04fd430c8')).toBe('2ed6657d-e927-568b-95e1-2665a8aea6a2');
	});

	it('gives a habit’s day one id, in the one namespace', () => {
		const id = occurrenceIdOf('habit-1', '2026-12-04');
		expect(id).toBe(uuidv5('habit-1|2026-12-04', ID_NAMESPACE));
		expect(id).toBe(occurrenceIdOf('habit-1', '2026-12-04'));
		expect(id).not.toBe(occurrenceIdOf('habit-1', '2026-12-05'));
		expect(id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-5[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
	});
});
