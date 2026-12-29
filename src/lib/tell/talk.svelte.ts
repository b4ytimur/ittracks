// A conversation with "Say anything" as the page has it: what was said, what came of each sentence, and the presses on
// it (Yes, No, Undo). What is saved is the server's word (api/tell); this only keeps it in order for the panel (Tell).
import type { Card, Saved, Told } from './tell';

/** One sentence and what came of it; null while it is being read. */
export interface Turn {
	id: string;
	said: string;
	told: Told | null;
}
export type Answered<T> = { ok: true; body: T } | { ok: false; why: string; /** Nothing came back: it may have been heard all the same. */ lost?: true };
/** Sends one request to api/tell. */
export type Send = <T>(body: object) => Promise<Answered<T>>;

/** What an Undo gives back: the thing as it stands now. */
export interface Undone {
	saved?: Saved;
	card?: Card;
}

export const LOST = 'ittracks can’t be reached. Your words are still here: send them again.';

/** The address on the server, asked by a page. */
export const send: Send = async <T>(body: object): Promise<Answered<T>> => {
	const r = await fetch('/api/tell', { method: 'POST', headers: { 'content-type': 'application/json', accept: 'application/json' }, body: JSON.stringify(body) }).catch(() => null);
	const b = await r?.json().catch(() => null);
	if (!r || (!b && r.ok)) return { ok: false, why: LOST, lost: true };
	return r.ok ? { ok: true, body: b as T } : { ok: false, why: (b as { message?: string } | null)?.message ?? 'Something went wrong. Try again.' };
};

/** A sentence this soon after the last one goes on from it ("no, ninety"), also once the panel was closed. */
const GOES_ON_MS = 5 * 60_000;

export class Talk {
	/** What is being written. */
	text = $state('');
	turns = $state<Turn[]>([]);
	/** Why the last sentence came to nothing. */
	problem = $state('');
	/** Something was said since the panel was opened. */
	used = $state(false);
	busy = $derived(this.turns.some((t) => !t.told));
	#send: Send;
	#changed: () => unknown;
	#newId: () => string;
	/** The sentence no answer came to: sent again, it goes by the same id, so it is never done twice. */
	#lost: { id: string; said: string } | null = null;
	#pressing = false;
	#last: { talk: string; at: number } | null = null;

	constructor(o: { send: Send; /** Something was stored or taken back: the pages show it. */ changed: () => unknown; newId: () => string }) {
		this.#send = o.send;
		this.#changed = o.changed;
		this.#newId = o.newId;
	}

	/** Sends what is written. Gives back what came of it, or null when it came to nothing: the words are back in the box then. */
	async say(): Promise<Turn | null> {
		const said = this.text.trim();
		if (!said || this.busy) return null;
		const id = this.#lost?.said === said ? this.#lost.id : this.#newId();
		const last = this.#last && Date.now() - this.#last.at < GOES_ON_MS ? this.#last.talk : null;
		const talk = this.turns.findLast((t) => t.told)?.told?.talk ?? last;
		this.#lost = null;
		this.problem = this.text = '';
		this.used = true;
		this.turns.push({ id, said, told: null });
		const r = await this.#send<Told>({ op: 'say', id, talk, say: said });
		if (r.ok) this.#last = { talk: r.body.talk, at: Date.now() };
		const had = new Set(this.turns.flatMap((t) => t.told?.cards.map((c) => c.id) ?? []));
		if (!r.ok || (r.body.trouble && !r.body.saved && !r.body.answer && r.body.cards.every((c) => had.has(c.id)))) {
			this.turns = this.turns.filter((t) => t.id !== id);
			this.text = said;
			this.problem = r.ok ? r.body.trouble! : r.why;
			if (!r.ok && r.lost) this.#lost = { id, said };
			return null;
		}
		const turn = this.turns.find((t) => t.id === id)!;
		// An open card stays under the sentence that asked for it. One that isn't open any more had its place taken.
		const open = new Map(r.body.cards.map((c) => [c.id, c]));
		for (const t of this.turns)
			if (t.told) t.told.cards = t.told.cards.flatMap((c) => (c.state !== 'open' ? [c] : open.has(c.id) ? [open.get(c.id)!] : []));
		turn.told = { ...r.body, cards: r.body.cards.filter((c) => !had.has(c.id)) };
		if (r.body.saved) await this.#changed();
		return turn;
	}

	/** Yes or No on a card. */
	async decide(turn: Turn, card: Card, yes: boolean) {
		await this.#press(async () => {
			const r = await this.#send<{ card: Card }>({ op: 'card', talk: turn.told!.talk, card: card.id, yes });
			this.#put(turn, r.ok ? r.body.card : { ...card, note: r.lost ? 'ittracks can’t be reached. Try again.' : r.why });
			if (r.ok && r.body.card.state === 'yes') await this.#changed();
		});
	}
	/** Takes back what a sentence saved, or a card that was agreed to. */
	async undo(turn: Turn, what: Saved | Card) {
		await this.#press(async () => {
			const r = await this.#send<Undone>({ op: 'undo', talk: turn.told!.talk, what: what.id });
			const why = r.ok ? '' : r.lost ? 'Not taken back: ittracks can’t be reached. Try again.' : r.why;
			if ('rows' in what) turn.told!.saved = r.ok ? r.body.saved! : { ...what, kept: [why] };
			else this.#put(turn, r.ok ? r.body.card! : { ...what, note: why });
			if (r.ok) await this.#changed();
		});
	}
	/** One press at a time, so none is sent twice. */
	async #press(run: () => Promise<void>) {
		if (this.#pressing) return;
		this.#pressing = true;
		try {
			await run();
		} finally {
			this.#pressing = false;
		}
	}
	#put(turn: Turn, card: Card) {
		turn.told!.cards = turn.told!.cards.map((c) => (c.id === card.id ? card : c));
	}

	/** The panel was closed: what is over is no news the next time. Words not sent, a sentence being read and one with a card nobody answered stay. */
	rest() {
		this.used = false;
		this.problem = '';
		this.turns = this.turns.filter((t) => !t.told || t.told.cards.some((c) => c.state === 'open'));
	}
}

/** What came of a sentence, in one line for a screen reader, or for the band once the panel is closed. */
export function toldWords(t: Told): string {
	return [
		t.saved && `Saved: ${t.saved.rows.map((r) => `${r.name}, ${r.what}${r.was ? `, was ${r.was}` : ''}`).join('; ')}.`,
		...t.cards.filter((c) => c.state === 'open').map((c) => c.title),
		t.answer,
		t.trouble
	]
		.filter(Boolean)
		.join(' ');
}
