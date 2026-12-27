import { readFileSync } from 'node:fs';
import { compileModule } from 'svelte/compiler';
import { transformWithOxc } from 'vite';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { refocus, TUCKED } from './Band.svelte';
import { announce, band, bandHidden, dismiss, hideBand, keepBand, privateNow, showBand, showToast, undoWith } from '#lib/toast.svelte.ts';
import { bandFollows } from '#lib/private/client.svelte.ts';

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

describe('announce: said through the band, with no line or Undo', () => {
	afterEach(() => {
		band.note = null;
	});
	it('says each one anew, even the same words twice', () => {
		expect(announce('Undone. Gym is open again.')).toBeUndefined();
		expect(band.note).toEqual({ text: 'Undone. Gym is open again.', n: 1 });
		announce('Undone. Gym is open again.');
		expect(band.note).toEqual({ text: 'Undone. Gym is open again.', n: 2 });
		expect(band.entries).toEqual([]);
	});
	// Tests build the band for the server, where state is a plain object, so the dev build for the browser is checked here:
	// an assignment whose value is used (`x = band.note = {…}`, `void (band.note = {…})`) gets $.assign, and warns assignment_value_stale.
	it('assigns to the band only as statements, so the browser dev build has no stale assignment value', async () => {
		const file = 'src/lib/toast.svelte.ts';
		const { code } = await transformWithOxc(readFileSync(file, 'utf8'), file, { lang: 'ts' });
		const js = compileModule(code, { dev: true, filename: file, generate: 'client' }).js.code;
		expect(js).toContain('band.entries = entries');
		expect(js.split('\n').filter((l) => l.includes('$.assign'))).toEqual([]);
	});
});

describe('the band is kept for the account across a reload', () => {
	const doc = globalThis.document;
	afterEach(() => {
		(globalThis as { document?: unknown }).document = doc;
		band.entries = [];
	});
	it('brings back an Undo that is steps, and only the line of one that is a function', async () => {
		const store = new Map<string, string>();
		(globalThis as { localStorage?: unknown }).localStorage = { getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) };
		keepBand('acct-1');
		showToast('Renamed to “Walk”.', undoWith('/habits?/rename', { id: 'h1', name: 'Run' }));
		showToast('Moved a card.', () => true);
		const saved = JSON.parse(store.get('ittracks:band:acct-1')!);
		// The newest line stands, so its Undo is never mistaken for the one before it.
		expect(saved.map((k: { text: string }) => k.text)).toEqual(['Moved a card.', 'Renamed to “Walk”.']);
		// A reload: the page starts with an empty band and reads it back.
		band.entries = [];
		keepBand('acct-2');
		expect(band.entries).toEqual([]);
		keepBand('acct-1');
		expect(band.entries.map((e) => [e.text, typeof e.undo])).toEqual([['Moved a card.', 'undefined'], ['Renamed to “Walk”.', 'function']]);
		expect(band.entries[1].replay).toEqual([{ action: '/habits?/rename', fields: { id: 'h1', name: 'Run' } }]);
	});
});

describe('the band names no habit that is private now', () => {
	const store = new Map<string, string>();
	const kept = (account: string) => JSON.parse(store.get(`ittracks:band:${account}`)!).map((k: { text: string }) => k.text);
	const said = () => band.entries.map((e) => e.text);
	const undo = () => undoWith('/log?/undo', { id: 'l1' });
	beforeEach(() => {
		store.clear();
		(globalThis as { localStorage?: unknown }).localStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
			removeItem: (k: string) => void store.delete(k)
		};
	});
	afterEach(() => {
		band.entries = [];
		privateNow.shown = false;
		privateNow.set = undefined;
	});
	it('made private while shown, what was said before stays until they hide, and is not kept', () => {
		keepBand('acct-private-1');
		showToast('Logged Water.', undo());
		showToast('Changed Water: Private.', undo());
		expect(kept('acct-private-1')).toHaveLength(2);
		bandFollows({ shown: true, set: 'water' });
		expect(said()).toHaveLength(2);
		expect(kept('acct-private-1')).toEqual([]);
		bandFollows({ shown: false, set: 'water' });
		expect(said()).toEqual([]);
	});
	it('made private on another device, it goes when the band is read back, and what is said since stays', () => {
		keepBand('acct-private-2');
		showToast('Logged Water.', undo());
		band.entries = [];
		bandFollows({ shown: false, set: 'water' });
		keepBand('acct-private-other');
		keepBand('acct-private-2');
		expect(said()).toEqual([]);
		showToast('Logged Gym.', undo());
		bandFollows({ shown: false, set: 'water' });
		expect(said()).toEqual(['Logged Gym.']);
		expect(kept('acct-private-2')).toEqual(['Logged Gym.']);
	});
	it('what a page says as it opens stays, though the layout says only after it which habits are private', async () => {
		vi.resetModules();
		const toast = await import('#lib/toast.svelte.ts');
		const { bandFollows } = await import('#lib/private/client.svelte.ts');
		toast.showToast('Snacks: craving resisted', undo());
		bandFollows({ shown: false, set: 'water' });
		toast.keepBand('acct-private-3');
		expect(toast.band.entries.map((e) => e.text)).toEqual(['Snacks: craving resisted']);
		// Others are private now, and it may name one of them.
		bandFollows({ shown: false, set: 'water,snacks' });
		expect(toast.band.entries).toEqual([]);
	});
});

describe('Hide keeps the band hidden until the next change', () => {
	afterEach(() => {
		vi.useRealTimers();
		band.entries = [];
		band.hidden = 0;
	});
	it('hides the newest change, through a reload, and a newer change shows it again', () => {
		const store = new Map<string, string>();
		(globalThis as { localStorage?: unknown }).localStorage = {
			getItem: (k: string) => store.get(k) ?? null,
			setItem: (k: string, v: string) => void store.set(k, v),
			removeItem: (k: string) => void store.delete(k)
		};
		vi.useFakeTimers();
		vi.setSystemTime(1_000);
		keepBand('acct-hide');
		showToast('Renamed to “Walk”.', undoWith('/habits?/rename', { id: 'h1', name: 'Run' }));
		vi.setSystemTime(2_000);
		showToast('Logged Water.', undoWith('/log?/undo', { id: 'l1' }));
		expect(bandHidden()).toBe(false);
		hideBand();
		expect(bandHidden()).toBe(true);
		expect(store.get('ittracks:band:acct-hide:hidden')).toBe('2000');
		// A reload reads it back with the entries.
		band.entries = [];
		band.hidden = 0;
		keepBand('acct-other');
		keepBand('acct-hide');
		expect(band.entries.map((e) => e.text)).toEqual(['Logged Water.', 'Renamed to “Walk”.']);
		expect(bandHidden()).toBe(true);
		// The newest going (taken back on its row) is no new change: it stays hidden, with the one before.
		dismiss(band.entries[0].id);
		expect(bandHidden()).toBe(true);
		// A new change shows it.
		vi.setSystemTime(3_000);
		showToast('Logged Stretch.');
		expect(bandHidden()).toBe(false);
		// The tab's press clears it, and so does the store.
		hideBand();
		showBand();
		expect(bandHidden()).toBe(false);
		expect(store.has('ittracks:band:acct-hide:hidden')).toBe(false);
	});
	it('has nothing to hide with no change', () => {
		hideBand();
		expect(band.hidden).toBe(0);
		expect(bandHidden()).toBe(false);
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
