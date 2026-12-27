// The times of a habit done several times a day, as its editor changes them (engine/moments.ts). The habit's own When is
// the first; every further time is a copy of its Slots with that time on them, so each keeps its own targets. Pure.
import type { HabitForm } from '#lib/forms.ts';
import { dayOrder } from '#lib/engine/day.ts';

type Variant = HabitForm['variants'][number];
type Slot = Variant['slots'][number];

/** The times besides the habit's own (`own`, its cue's clock), over its Variants, in the day's order. */
export const moreTimes = (variants: Variant[], own: string | null, dayStart = '00:00'): string[] =>
	[...new Set(variants.flatMap((v) => v.slots.map((s) => s.time ?? null)))].filter((t): t is string => t !== null && t !== own).sort((a, b) => dayOrder(a, dayStart) - dayOrder(b, dayStart));

/** Its Slots in the order the day has them, those of one time as they stood; any time last. */
const inOrder = (slots: Slot[], own: string | null, dayStart: string): Slot[] => {
	const at = (s: Slot) => ((t) => (t === null ? Infinity : dayOrder(t, dayStart)))(s.time ?? own);
	return [...slots].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
};

/** Another time: every Variant's Slots of its first time once more, at that one. `first` makes the Slot of a Variant that has none. */
export function withTime(variants: Variant[], time: string, own: string | null, newId: () => string, first: () => Slot, dayStart = '00:00'): Variant[] {
	return variants.map((v) => {
		const slots = v.slots.length ? v.slots : [first()];
		const at = (s: Slot) => s.time ?? own;
		const again = slots.some((s) => at(s) === own) ? slots.filter((s) => at(s) === own) : slots.filter((s) => at(s) === at(slots[0]));
		return { ...v, slots: inOrder([...slots, ...again.map((s) => ({ ...s, id: newId(), time }))], own, dayStart) };
	});
}

/** One of its times moved: the Slots at it go along, and keep what they aim for. */
export const movedTime = (variants: Variant[], from: string, to: string, own: string | null, dayStart = '00:00'): Variant[] =>
	variants.map((v) => ({ ...v, slots: inOrder(v.slots.map((s) => (s.time === from ? { ...s, time: to } : s)), own, dayStart) }));

/** One of its times taken away, with its Slots. A Variant done only then keeps them, at the habit's own time. */
export const withoutTime = (variants: Variant[], time: string): Variant[] =>
	variants.map((v) => ({ ...v, slots: v.slots.some((s) => s.time !== time) ? v.slots.filter((s) => s.time !== time) : v.slots.map((s) => ({ ...s, time: null })) }));

const clock = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;

/** A time to offer for the next one: twelve hours after the only one there is, else the middle of the longest wait of the day. */
export function offerTime(times: string[], dayStart = '00:00'): string {
	const start = Number(dayStart.slice(0, 2)) * 60 + Number(dayStart.slice(3));
	const at = times.map((t) => dayOrder(t, dayStart)).sort((a, b) => a - b);
	if (at.length < 2) return clock((start + (at[0] ?? 0) + 720) % 1440);
	const [from, to] = at.slice(1).map((t, i): [number, number] => [at[i], t]).reduce((a, b) => (b[1] - b[0] > a[1] - a[0] ? b : a));
	return clock((start + Math.round((from + to) / 2 / 15) * 15) % 1440);
}

/** "08:00, 14:00 and 20:00" */
export const listTimes = (times: string[]): string => (times.length > 1 ? `${times.slice(0, -1).join(', ')} and ${times.at(-1)}` : (times[0] ?? ''));
