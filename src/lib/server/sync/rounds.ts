// When the engine runs: soon after a change here, every so often for the others' files, and once more as the app
// stops. One thing at a time, and nothing that goes wrong ends it: it is tried again at the next round.
import { SyncError } from '#lib/sync/http-store.ts';
import type { Held } from '#lib/sync/types.ts';

/** In ms. */
export interface Pace {
	/** How soon after a change it goes out. */
	send: number;
	/** How often the others' files are looked for, and what couldn't go out is tried again. */
	take: number;
	/** How often old files are removed, by who does that. */
	tidy: number;
	/** How long quitting waits for the last changes to go out. They go at the next start otherwise. */
	quit: number;
}
export const PACE: Pace = { send: 1_000, take: 15_000, tidy: 24 * 3_600_000, quit: 2_000 };

export interface SyncState {
	/** When everything last went through, both ways. */
	at: Date | null;
	/** Why the last round didn't. */
	error: string | null;
	/** The same in one word, for who has their own words for it (`SyncError`). */
	why: string | null;
	/** Something changed here that hasn't gone out. */
	waiting: boolean;
	/** The others' files that can't be used yet. */
	held: Held[];
}

export interface Rounds {
	state(): SyncState;
	/** A round now. Resolves when it is over. */
	now(): Promise<void>;
	stop(): Promise<void>;
}

export interface RoundsParts {
	engine: { publish(): Promise<number>; pull(): Promise<{ held: Held[]; stuck: string | null }>; /** Only of who keeps the files. */ tidy?(): Promise<void> };
	/** Something changed here that hasn't gone out. */
	waiting: () => boolean;
	pace?: Pace;
}

export function startRounds({ engine, waiting, pace = PACE }: RoundsParts): Rounds {
	let state: Omit<SyncState, 'waiting'> = { at: null, error: null, why: null, held: [] };
	let running: Promise<void> | null = null;
	let stopped = false;
	let tidied = -Infinity;

	const nameOf = (h: Held) => `${h.device}/${h.seq}-${h.hash8} ${h.why}`;
	/** Each file once, for as long as it can't be used. */
	const sayNew = (held: Held[]) => {
		const known = new Set(state.held.map(nameOf));
		for (const h of held) if (!known.has(nameOf(h))) console.error(`Sync: changes from another computer can't be used yet: ${nameOf(h)}`, h.cause ?? '');
	};

	/** Runs one thing, unless another is on its way: then that one is waited for. */
	const alone = (run: () => Promise<void>) =>
		(running ??= run()
			.catch((e) => {
				const error = String((e as Error)?.message ?? e);
				// Said once, not every round until it is over.
				if (error !== state.error) console.error('Sync failed', e);
				state = { ...state, error, why: (e as { why?: string })?.why ?? 'other' };
			})
			.finally(() => (running = null)));
	const send = () =>
		alone(async () => {
			await engine.publish();
		});
	const round = () =>
		alone(async () => {
			const { held, stuck } = await engine.pull();
			sayNew(held);
			if (stuck) throw new SyncError(stuck);
			await engine.publish();
			state = { at: new Date(), error: null, why: null, held };
			if (!engine.tidy || Date.now() - tidied < pace.tidy) return;
			tidied = Date.now();
			// Everything is in place without it.
			await engine.tidy().catch((e) => console.error('Old sync files could not be removed', e));
		});

	// After an error, changes wait for the next round: that one says whether it is over.
	const sender = setInterval(() => !running && !state.error && waiting() && void send(), pace.send);
	const taker = setInterval(() => void round(), pace.take);
	sender.unref?.();
	taker.unref?.();
	void round();

	return {
		state: () => ({ ...state, waiting: waiting() }),
		async now() {
			await running;
			await round();
		},
		async stop() {
			if (stopped) return;
			stopped = true;
			clearInterval(sender);
			clearInterval(taker);
			const last = (async () => {
				await running;
				if (waiting()) await send();
			})();
			let late: ReturnType<typeof setTimeout>;
			await Promise.race([last, new Promise<void>((ok) => (late = setTimeout(ok, pace.quit)))]);
			clearTimeout(late!);
		}
	};
}
