import { readFileSync } from 'node:fs';
import { afterEach, describe, expect, it } from 'vitest';
import { refocus, TUCKED } from './Band.svelte';
import { band, keepBand, showToast, undoWith } from '#lib/toast.svelte.ts';

// A page whose focus moves to whatever takes it; `takes: false` is a place that is inert or hidden.
const page = () => {
	const doc = { body: {} as unknown, activeElement: null as unknown };
	doc.activeElement = doc.body;
	const el = (isConnected = true, takes = true) => {
		const it = { isConnected, focus: () => void (takes && (doc.activeElement = it)) };
		return it;
	};
	return { doc, el };
};

describe('refocus: where focus goes once the pressed Undo went with its entry', () => {
	it('back where the change was made', () => {
		const { doc, el } = page();
		const from = el();
		refocus(doc, from, el());
		expect(doc.activeElement).toBe(from);
	});
	it('to the band when that place is gone, takes no focus, or was never there', () => {
		type El = ReturnType<typeof page>['el'];
		for (const place of [(el: El) => el(false), (el: El) => el(true, false), () => null]) {
			const { doc, el } = page();
			const shelf = el();
			refocus(doc, place(el), shelf);
			expect(doc.activeElement).toBe(shelf);
		}
	});
	it('focus that is somewhere already stays there', () => {
		const { doc, el } = page();
		const elsewhere = el();
		doc.activeElement = elsewhere;
		refocus(doc, el(), el());
		expect(doc.activeElement).toBe(elsewhere);
	});
});

describe('an entry keeps what had focus when it was posted', () => {
	const doc = globalThis.document;
	afterEach(() => {
		(globalThis as { document?: unknown }).document = doc;
		band.entries = [];
	});
	it('the control that made the change, and nothing while focus was on the page', () => {
		const body = {};
		const grip = {};
		(globalThis as { document?: unknown }).document = { body, activeElement: grip };
		showToast('Moved Deep work to 2 of 2.', () => true);
		expect(band.entries[0].from).toBe(grip);
		(globalThis as { document?: unknown }).document = { body, activeElement: body };
		showToast('Archived Gym.', () => true);
		expect(band.entries[0].from).toBeNull();
	});
	it('no page (the server): nothing', () => {
		(globalThis as { document?: unknown }).document = undefined;
		showToast('Saved.');
		expect(band.entries[0].from).toBeNull();
	});
});

describe('the band is kept for the account across a reload', () => {
	const doc = globalThis.document;
	afterEach(() => {
		(globalThis as { document?: unknown }).document = doc;
		band.entries = [];
	});
	it('brings back an Undo that is steps, and leaves one that is only a function', async () => {
		const store = new Map<string, string>();
		(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
		keepBand('acct-1');
		showToast('Renamed to “Walk”.', undoWith('/habits?/rename', { id: 'h1', name: 'Run' }));
		showToast('Moved a card.', () => true);
		const saved = JSON.parse(store.get('ittracks:band:acct-1')!);
		expect(saved.map((k: { text: string }) => k.text)).toEqual(['Renamed to “Walk”.']);
		// A reload: the page starts with an empty band and reads it back.
		band.entries = [];
		keepBand('acct-2');
		expect(band.entries).toEqual([]);
		keepBand('acct-1');
		expect(band.entries.map((e) => e.text)).toEqual(['Renamed to “Walk”.']);
		expect(band.entries[0].replay).toEqual([{ action: '/habits?/rename', fields: { id: 'h1', name: 'Run' } }]);
		expect(typeof band.entries[0].undo).toBe('function');
	});
});

// The floor asks TUCKED whether the band pill is tucked, so it must be the stylesheet's own rule, or a menu would
// place itself over a band that is showing (or under one that is gone).
describe('TUCKED', () => {
	it("is echo-shelf.css's tuck rule, word for word", () => {
		const css = readFileSync('src/styles/echo-shelf.css', 'utf8');
		expect(css).toContain(`\n${TUCKED} {\n\ttransform: `);
	});
});
