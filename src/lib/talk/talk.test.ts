import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Ears, Hears, May } from './ears.ts';
import { AWAY_PX, hold, HOLD_MS, LIKELY_MS, type Held } from './hold.ts';
import { movedOn, openedAnew, SILENT_MS, Talk } from './talk.svelte.ts';
import { asked, sum, tryWords, type Try } from './tries.ts';

beforeEach(() => {
	vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance', 'Date'] });
	openedAnew();
});
afterEach(() => vi.useRealTimers());
const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A button a finger can be put on. */
function button(on: Held) {
	const el = new EventTarget() as unknown as HTMLElement;
	const clicks = { n: 0 };
	const off = hold(on)(el);
	el.addEventListener('click', () => clicks.n++);
	const send = (type: string, x = 0, more = {}) => el.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { pointerId: 1, button: 0, isPrimary: true, clientX: x, clientY: 0, ...more }));
	const lift = () => (send('pointerup'), send('click'));
	return { send, lift, clicks, off: off as () => void };
}

describe('a button that can be held', () => {
	const told = () => {
		const log: string[] = [];
		return { log, on: { likely: () => log.push('likely'), not: () => log.push('not'), held: () => log.push('held'), away: (o) => log.push(o ? 'off' : 'back'), end: (how) => log.push(how) } as Held };
	};
	it('leaves a tap the click it always was', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(LIKELY_MS - 1);
		b.lift();
		expect([b.clicks.n, log]).toEqual([1, ['not']]);
	});
	it('says when it is held, and swallows the click that ends it but not the next', async () => {
		const { log, on } = told();
		const b = button(on);
		b.send('pointerdown');
		await wait(HOLD_MS);
		b.lift();
		expect([b.clicks.n, log]).toEqual([0, ['likely', 'held', 'go']]);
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
		expect(log).toEqual(['likely', 'held', 'off', 'back', 'off', 'away', 'likely', 'held', 'taken']);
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
		expect(log).toEqual(['likely', 'held']);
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

/** A microphone that opens and hears when it is told to. */
function phone(o: { may?: May; stays?: boolean } = {}) {
	const mics: { on: Hears; closed: boolean; give: () => Promise<void>; refuse: (name: string) => Promise<void> }[] = [];
	const tries: Try[] = [];
	const said: string[] = [];
	const set = { may: o.may ?? ('granted' as May), stays: !!o.stays, hidden: false };
	const talk = new Talk({
		may: () => set.may,
		stays: () => set.stays,
		way: () => ({ echo: true }),
		tried: (t) => tries.unshift(t),
		say: (s) => said.unshift(s),
		hidden: () => set.hidden,
		open: (_, on) =>
			new Promise<Ears>((ok, no) => {
				const mic = {
					on,
					closed: false,
					give: async () => {
						on.opened?.();
						ok({ level: () => 0.5, close: () => void (mic.closed = true), get open() { return !mic.closed; } });
						await wait(0);
					},
					refuse: async (name: string) => {
						no(new DOMException('', name));
						await wait(0);
					}
				};
				mics.push(mic);
			}) as Promise<Ears>
	});
	const b = button(talk.grip);
	const press = async (ms = HOLD_MS) => (b.send('pointerdown'), wait(ms));
	return { talk, mics, tries, said, set, press, ...b };
}

describe('talking while it is held', () => {
	it('is lit only once a sound came through, not when the microphone is given', async () => {
		const p = phone();
		await p.press();
		expect(p.talk.mode).toBe('opening');
		await wait(350);
		await p.mics[0].give();
		expect(p.talk.mode).toBe('opening');
		await wait(100);
		p.mics[0].on.heard();
		expect(p.talk.mode).toBe('hears');
		p.lift();
		expect(p.talk.on).toBe(false);
		expect(p.mics[0].closed).toBe(true);
		expect(p.tries[0]).toMatchObject({ opened: 600, heard: 700, first: true, warm: false });
		expect(p.said[0]).toMatch(/^It heard you after 0.7 s\./);
	});
	it('opens no microphone for a tap before the phone gave it once, and opens early after that', async () => {
		const p = phone();
		await p.press(LIKELY_MS + 20);
		p.lift();
		expect([p.mics.length, p.tries.length, p.clicks.n]).toEqual([0, 0, 1]);
		await p.press();
		await p.mics[0].give();
		p.mics[0].on.heard();
		p.lift();
		await p.press(LIKELY_MS + 20);
		expect([p.mics.length, p.talk.on]).toEqual([2, false]);
		p.lift();
		await p.mics[1].give();
		expect([p.mics[1].closed, p.tries.length, p.clicks.n]).toEqual([true, 1, 2]);
	});
	it('says so when it is let go before it hears, and closes the microphone', async () => {
		const p = phone();
		await p.press();
		p.lift();
		await wait(200);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.on, p.mics[0].closed, p.said[0]]).toEqual([false, true, 'Hold it until it turns blue, then talk.']);
	});
	it('goes on without a finger after the phone’s own question, until it is tapped', async () => {
		const p = phone({ may: 'prompt' });
		await p.press();
		p.send('pointercancel');
		await wait(2500);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.mode, p.talk.hands]).toEqual(['hears', true]);
		// A tap now is a click however long it takes, and no new hold.
		await p.press(400);
		p.lift();
		expect(p.clicks.n).toBe(1);
		p.talk.finish();
		expect([p.talk.on, p.mics.length, asked(p.tries[0]), p.tries[0].taken]).toEqual([false, 1, true, true]);
	});
	it('takes a long wait for a question where the browser doesn’t say that it asks', async () => {
		const p = phone({ may: 'unknown' });
		await p.press();
		p.lift();
		await wait(1600);
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.mode, p.talk.hands]).toEqual(['hears', true]);
	});
	it('says it when the phone refuses, and when nothing comes through', async () => {
		const p = phone();
		await p.press();
		await p.mics[0].refuse('NotAllowedError');
		expect([p.talk.on, p.said[0], p.tries[0].failed]).toEqual([false, 'The phone didn’t allow the microphone.', 'no microphone (NotAllowedError)']);
		p.lift();
		await p.press();
		await p.mics[1].give();
		await wait(SILENT_MS);
		expect([p.talk.on, p.mics[1].closed, p.said[0]]).toEqual([false, true, 'The microphone opened, but no sound came through.']);
	});
	it('listens to nobody once the app was left while it opened', async () => {
		const p = phone({ may: 'prompt' });
		await p.press();
		p.send('pointercancel');
		p.set.hidden = true;
		p.talk.leave();
		await p.mics[0].give();
		p.mics[0].on.heard();
		expect([p.talk.on, p.mics[0].closed]).toEqual([false, true]);
	});
	it('cancels off the button', async () => {
		const p = phone();
		await p.press();
		await p.mics[0].give();
		p.mics[0].on.heard();
		p.send('pointermove', AWAY_PX + 1);
		expect(p.talk.mode).toBe('away');
		p.send('pointerup', AWAY_PX + 1);
		expect([p.talk.on, p.mics[0].closed, p.said[0]]).toEqual([false, true, 'Cancelled.']);
		// The phone takes the finger while it is off: cancelled too, not listening on without one.
		await p.press();
		await p.mics[1].give();
		p.mics[1].on.heard();
		p.send('pointermove', AWAY_PX + 1);
		p.send('pointercancel');
		expect([p.talk.on, p.mics[1].closed]).toEqual([false, true]);
	});
	it('keeps the microphone open between two tries where it is told to, and closes it as the app is left', async () => {
		const p = phone({ stays: true });
		await p.press();
		await p.mics[0].give();
		p.mics[0].on.heard();
		p.lift();
		movedOn();
		await p.press();
		expect([p.talk.mode, p.mics.length]).toEqual(['hears', 1]);
		p.lift();
		expect(p.tries[0]).toMatchObject({ warm: true, moved: 1, first: false });
		expect(p.mics[0].closed).toBe(false);
		p.talk.leave();
		expect(p.mics[0].closed).toBe(true);
	});
});

describe('what the tries come to', () => {
	const t = (o: Partial<Try>): Try => ({ at: 0, opened: 500, heard: 600, may: 'granted', first: false, moved: 0, warm: false, echo: true, taken: false, ...o });
	it('leaves out of the waits what was asked first and what was still open', () => {
		const s = sum([t({}), t({ heard: 800, echo: false }), t({ heard: 4000, may: 'prompt', first: true }), t({ heard: 250, warm: true }), t({ heard: null })]);
		expect(s.wait).toEqual({ n: 2, mid: 700, low: 600, high: 800 });
		expect([s.echo?.mid, s.plain?.mid]).toEqual([600, 800]);
	});
	it('says when the phone asked', () => {
		expect(sum([t({ may: 'prompt', first: true }), t({ opened: 2000, moved: 2 }), t({ may: 'prompt' }), t({})]).asked).toEqual({ n: 3, first: 1, moved: 1, else: 1 });
	});
	it('puts a try in words', () => {
		expect(tryWords(t({ first: true, may: 'prompt', heard: 3100 }))).toBe('3.1 s, the phone asked, first since the app was opened');
		expect(tryWords(t({ moved: 2, echo: false }))).toBe('0.6 s, after 2 other pages, without echo removal');
		expect(tryWords(t({ heard: null }))).toBe('let go before it heard anything');
	});
	it('is empty before the first', () => expect(sum([])).toMatchObject({ n: 0, wait: null, asked: { n: 0 } }));
});
