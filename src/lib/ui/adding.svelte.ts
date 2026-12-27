// What the + in a phone's bar can add. The app's layout has the button and its sheet (AddHere), the same on every page;
// the page shown says what it makes itself, by the add its title line already names, and that stands first. Today also
// says how its note is written, as it has that note's words. A page drawn on its own (a test) says it to nobody.
import { getContext, onDestroy, setContext } from 'svelte';
import type { Way } from './Ways.svelte';

export interface Offer {
	/** What the page makes: a card on Stats, a Task in the Area the Library shows. */
	own?: Way;
	/** How the note is written from this page; null: there is none to write. */
	note?: Way | null;
}

const ADDING = Symbol('adding');

class Adding {
	#from = $state.raw<(() => Offer)[]>([]);
	own = $derived(this.#from.map((f) => f().own).findLast(Boolean));
	note = $derived(this.#from.map((f) => f().note).findLast((n) => n !== undefined));
	/** Until what it gives back is called. */
	take(offer: () => Offer) {
		this.#from = [...this.#from, offer];
		return () => (this.#from = this.#from.filter((f) => f !== offer));
	}
}

export const provideAdding = () => setContext(ADDING, new Adding());
/** What the page under the caller makes, for as long as the caller is drawn. */
export function offerAdd(offer: () => Offer) {
	const adding = getContext<Adding | undefined>(ADDING);
	if (adding) onDestroy(adding.take(offer));
}

const pathOf = (w: Way) => w.href?.split('?')[0];
/** The page's own before what every page can add. One of those that it makes too (a habit, on Habits) moves up, with the page's own address. */
export function ownFirst(own: Way | undefined, ways: Way[]): Way[] {
	if (!own) return ways;
	const same = ways.find((w) => w.label === own.label || (own.href && pathOf(w) === pathOf(own)));
	return [{ ...own, label: same?.label ?? own.label }, ...ways.filter((w) => w !== same)];
}
