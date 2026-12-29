import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ears, Hears } from './ears.ts';
import { AWAY_PX, hold, HOLD_MS, STILL_PX, type Held } from './hold.ts';
import { ASKED_MS, SILENT_MS, Talk, TAIL_MS, type Heard } from './talk.svelte.ts';

beforeEach(() => void vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] }));
afterEach(() => vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A button a finger can be put on. */
function button(on: Held, other?: () => Element) {
	const el = new EventTarget() as unknown as HTMLElement;
	const clicks = { n: 0 };
	const off = hold(on, other)(el);
	el.addEventListener('click', () => clicks.n++);
	const send = (type: string, x = 0, more = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: 0, ...more }));
	const lift = () => (send('pointerup'), send('click'));
	return { send, lift, clicks, off: off as () => void };
}

/** Something that stands from one place to another. */
const card = (left: number, right: number) => ({ getBoundingClientRect: () => ({ left, right, top: -9, bottom: 9 }) }) as Element;

describe('a button that can be held', () => {
	const told = () => {
		const log: string[] = [];
		return { log, on: { held: () => log.push('held'), moved: (to) => log.push(`to ${to}`), end: (how) => log.push(how) } as Held };
	};
	it('leaves a tap the click it always was', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(HOLD_MS - 1);
		b.lift();
		expect([b.clicks.n, log]).toEqual([1, []]);
	});
	it('says when it is held, and swallows the click that ends it but not the next', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.lift();
		expect([b.clicks.n, log]).toEqual([0, ['held', 'button']]);
		b.send('pointerdown');
		b.lift();
		expect(b.clicks.n).toBe(1);
	});
	it('takes a key’s click after a hold that sent none', async () => {
		const b = button(told().on);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.send('pointerup');
		await wait(1000);
		b.send('click');
		expect(b.clicks.n).toBe(1);
	});
	it('knows a finger off it, one that came back, and one the phone took', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.send('pointermove', AWAY_PX + 1);
		b.send('pointermove', 0);
		b.send('pointermove', AWAY_PX + 1);
		b.send('pointerup', AWAY_PX + 1);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.send('pointercancel');
		expect(log).toEqual(['held', 'to off', 'to button', 'to off', 'off', 'held', 'taken']);
	});
	it('may be let go on something else, as long as that is there, but not by a thumb that isn’t quite still', async () => {
		const { log, on } = told();
		let there: Element | null = card(10, 300);
		const b = button(on, () => there!);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.send('pointermove', STILL_PX - 1);
		b.send('pointermove', STILL_PX + 1);
		b.send('pointermove', AWAY_PX + 1);
		b.send('pointermove', 301);
		b.send('pointermove', 299);
		b.send('pointerup', 299);
		b.send('click');
		expect([log, b.clicks.n]).toEqual([['held', 'to other', 'to off', 'to other', 'other'], 0]);
		there = null;
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.send('pointermove', 60);
		b.send('pointerup', 60);
		expect(log.slice(5)).toEqual(['held', 'button']);
	});
	it('follows one finger, and none where no hold can start', async () => {
		const { log, on } = told();
		const b = button({ ...on, ready: () => false });
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.lift();
		expect([b.clicks.n, log]).toEqual([1, []]);
		const c = button(on);
		c.send('pointerdown');
		c.send('pointerup', 0, { pointerId: 2 });
		await wait(HOLD_MS);
		expect(log).toEqual(['held']);
	});
	it('lets go when it is taken off the page', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.off();
		expect(log.at(-1)).toBe('taken');
	});
});

/** Where the words stand, and off them and the button. */
const [ON_WORDS, OFF] = [100, -AWAY_PX - 1];
/** A microphone that opens and hears when it is told to, and words that come when they are given. */
function phone() {
	const mics: { on: Hears; closed: boolean; give: () => Promise<void>; refuse: (name: string) => Promise<void> }[] = [];
	const heard: { words: string; blocks: number; dropped: boolean; fail: (why: string) => void }[] = [];
	const [said, told, broke]: [string[], string[], string[][]] = [[], [], []];
	const edited: { words: string; all: Heard | null }[] = [];
	const set = { hidden: false, doing: Promise.resolve() as Promise<unknown> };
	const talk = new Talk({
		say: (s) => said.unshift(s),
		told: (w) => (told.push(w), set.doing),
		edit: (words, all) => {
			const e = { words, all: null as Heard | null };
			edited.push(e);
			void all.then((a) => (e.all = a));
		},
		broke: (w, why) => broke.push([w, why]),
		hidden: () => set.hidden,
		listen: (fail) => {
			const it = { words: '', blocks: 0, dropped: false, fail };
			heard.push(it);
			return { get words() { return it.words; }, take: () => void it.blocks++, end: async () => it.words, drop: () => void (it.dropped = true) };
		},
		open: (on) =>
			new Promise<Ears>((ok, no) => {
				const mic = {
					on,
					closed: false,
					give: async () => {
						on.opened?.();
						ok({ level: () => 0.5, close: () => void (mic.closed = true) });
						await wait(0);
					},
					refuse: async (name: string) => {
						no(new DOMException('', name));
						await wait(0);
					}
				};
				mics.push(mic);
			})
	});
	const b = button(talk.grip, () => card(60, 200));
	const press = async (ms = HOLD_MS) => (b.send('pointerdown'), wait(ms));
	/** Held until it hears. */
	const hears = async () => {
		await press();
		await mics.at(-1)!.give();
		mics.at(-1)!.on.heard();
	};
	return { talk, mics, heard, said, told, broke, edited, set, press, hears, ...b };
}

describe('talking while it is held', () => {
	it('is lit only once a sound came through, not when the microphone is given', async () => {
		const p = phone();
		await p.press();
		expect(p.talk.mode).toBe('opening');
		await p.mics[0].give();
		expect(p.talk.mode).toBe('opening');
		p.mics[0].on.heard();
		p.mics[0].on.sound(new Float32Array(9));
		expect([p.talk.mode, p.heard[0].blocks]).toEqual(['hears', 1]);
	});
	it('hears the last word out after it is let go, and is busy until what was said is done', async () => {
		const p = phone();
		let done = () => {};
		p.set.doing = new Promise<void>((ok) => (done = ok));
		await p.hears();
		p.lift();
		expect([p.talk.mode, p.mics[0].closed]).toEqual(['reading', false]);
		p.mics[0].on.sound(new Float32Array(9));
		p.heard[0].words = 'Two glasses of water.';
		await wait(TAIL_MS);
		expect([p.talk.mode, p.mics[0].closed, p.told, p.heard[0].blocks]).toEqual(['reading', true, ['Two glasses of water.'], 1]);
		// Neither a press nor leaving the app stops it any more.
		await p.press();
		p.lift();
		p.talk.leave();
		expect([p.talk.mode, p.mics.length]).toEqual(['reading', 1]);
		done();
		await wait(0);
		expect([p.talk.on, p.told.length, p.said]).toEqual([false, 1, []]);
	});
	it('says so where no words came through', async () => {
		const p = phone();
		await p.hears();
		p.lift();
		await wait(TAIL_MS);
		expect([p.talk.on, p.told, p.said]).toEqual([false, [], ['No words came through. Hold it and say it again.']]);
	});
	it('opens nothing for a tap', async () => {
		const p = phone();
		await p.press(HOLD_MS - 20);
		p.lift();
		await wait(HOLD_MS);
		expect([p.mics.length, p.heard.length, p.clicks.n]).toEqual([0, 0, 1]);
	});
	it('says so when it is let go before it hears, and closes the microphone', async () => {
		const p = phone();
		await p.press();
		p.lift();
		await wait(400);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.on, p.mics[0].closed, p.heard[0].dropped, p.said[0]]).toEqual([false, true, true, 'Hold it until it turns blue, then talk.']);
	});
	it('goes on without a finger after the phone’s own question, until it is tapped', async () => {
		const p = phone();
		await p.press();
		p.send('pointercancel');
		await wait(900);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.mode, p.talk.hands]).toEqual(['hears', true]);
		// A tap now is a click however long it takes, and no new hold.
		await p.press(400);
		p.lift();
		expect(p.clicks.n).toBe(1);
		p.heard[0].words = 'Vitamins.';
		void p.talk.finish();
		await wait(TAIL_MS);
		expect([p.talk.on, p.mics.length, p.told]).toEqual([false, 1, ['Vitamins.']]);
	});
	it('takes a long wait for a question', async () => {
		const p = phone();
		await p.press();
		p.lift();
		await wait(ASKED_MS);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.mode, p.talk.hands]).toEqual(['hears', true]);
	});
	it('says it when the phone refuses, and when nothing comes through', async () => {
		const p = phone();
		await p.press();
		await p.mics[0].refuse('NotAllowedError');
		expect([p.talk.on, p.said[0]]).toEqual([false, 'The phone didn’t allow the microphone.']);
		p.lift();
		await p.press();
		await p.mics[1].give();
		await wait(SILENT_MS);
		expect([p.talk.on, p.mics[1].closed, p.said[0]]).toEqual([false, true, 'The microphone opened, but no sound came through.']);
	});
	it('listens to nobody once the app was left', async () => {
		const p = phone();
		await p.press();
		p.send('pointercancel');
		p.set.hidden = true;
		p.talk.leave();
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.on, p.mics[0].closed]).toEqual([false, true]);
		p.set.hidden = false;
		await p.hears();
		p.talk.leave();
		expect([p.talk.on, p.mics[1].closed, p.told]).toEqual([false, true, []]);
	});
	it('cancels off the button', async () => {
		const p = phone();
		await p.hears();
		p.heard[0].words = 'Never mind';
		p.send('pointermove', OFF);
		expect(p.talk.mode).toBe('away');
		p.send('pointerup', OFF);
		expect([p.talk.on, p.mics[0].closed, p.heard[0].dropped, p.told, p.said[0]]).toEqual([false, true, true, [], 'Cancelled.']);
		// The phone takes the finger while it is off: cancelled too, not listening on without one.
		await p.hears();
		p.send('pointermove', OFF);
		p.send('pointercancel');
		expect([p.talk.on, p.mics[1].closed]).toEqual([false, true]);
	});
	it('gives back the words there were when it breaks off, and says why where there were none', async () => {
		const p = phone();
		await p.hears();
		p.heard[0].fail('ittracks can’t be reached.');
		expect([p.talk.on, p.broke, p.said[0]]).toEqual([false, [], 'ittracks can’t be reached.']);
		p.lift();
		await p.hears();
		p.heard[1].words = 'Two glasses';
		p.mics[1].on.lost();
		expect([p.talk.on, p.broke]).toEqual([false, [['Two glasses', 'The phone closed the microphone.']]]);
	});
	it('hands the words over to be changed when it is let go on them, at once, and the rest a moment later', async () => {
		const p = phone();
		await p.hears();
		p.heard[0].words = 'Two glasses';
		p.send('pointermove', ON_WORDS);
		expect(p.talk.mode).toBe('edit');
		p.send('pointermove', 0);
		expect(p.talk.mode).toBe('hears');
		p.send('pointermove', ON_WORDS);
		p.send('pointerup', ON_WORDS);
		expect([p.talk.on, p.edited, p.mics[0].closed]).toEqual([false, [{ words: 'Two glasses', all: null }], false]);
		// The sound of the last word is still taken, and a microphone the phone closes now is no news.
		p.mics[0].on.sound(new Float32Array(9));
		p.mics[0].on.lost();
		p.heard[0].words = 'Two glasses of water.';
		await wait(TAIL_MS);
		expect([p.edited[0].all, p.heard[0].blocks, p.mics[0].closed]).toEqual([{ words: 'Two glasses of water.', why: '' }, 1, true]);
		expect([p.told, p.broke, p.said]).toEqual([[], [], []]);
	});
	it('says there why the rest didn’t come', async () => {
		const p = phone();
		await p.hears();
		p.heard[0].words = 'Two';
		p.send('pointermove', ON_WORDS);
		p.send('pointerup', ON_WORDS);
		p.heard[0].fail('ittracks can’t be reached.');
		await wait(TAIL_MS);
		expect([p.edited[0].all, p.broke, p.said]).toEqual([{ words: 'Two', why: 'ittracks can’t be reached.' }, [], []]);
	});
	it('keeps the words when the phone takes a finger that is on them, and lets them be changed without one', async () => {
		const p = phone();
		await p.hears();
		p.send('pointermove', ON_WORDS);
		p.send('pointercancel');
		expect([p.talk.on, p.edited.length]).toEqual([false, 1]);
		await wait(TAIL_MS);
		await p.press();
		p.send('pointercancel');
		await p.mics[1].give();
		p.mics[1].on.heard();
		expect(p.talk.hands).toBe(true);
		p.talk.edit();
		expect([p.talk.on, p.edited.length, p.told]).toEqual([false, 2, []]);
	});
	it('knows where the finger went before it heard', async () => {
		const p = phone();
		await p.press();
		p.send('pointermove', OFF);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect(p.talk.mode).toBe('away');
	});
});
