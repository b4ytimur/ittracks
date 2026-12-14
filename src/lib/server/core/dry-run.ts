// A preview that runs the real code: inside a transaction that is rolled back, so what a preview
// answers is exactly what applying does. setup and log_many preview this way.
import { db } from '../db';

/** Thrown inside a transaction to roll it back while keeping what it found. */
class Rollback<T> extends Error {
	constructor(public value: T) {
		super('rollback');
	}
}

/** Run `fn` and roll back everything it wrote; returns what it returned. */
export function dryRun<T>(fn: () => T): T {
	try {
		db.transaction(() => {
			throw new Rollback(fn());
		});
	} catch (e) {
		if (e instanceof Rollback) return e.value as T;
		throw e;
	}
	throw new Error('unreachable');
}
