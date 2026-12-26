// Most writes say what a person did. Some are the app working out what follows from that: a day judged
// missed, a group's day, the Task picked for today. Every device works those out itself, so sync leaves
// them alone; the functions that make them are marked here, where sync can tell them apart.

type Run = <T>(write: () => T) => T;
const plainly: Run = (write) => write();
let run = plainly;

/** How marked writes are run. Sync sets this where it is on (null: no more). Elsewhere they are writes like any other. */
export function setWorkedOut(by: Run | null) {
	run = by ?? plainly;
}

/** Marks a function: all it writes follows from other data. */
export const worksOut =
	<A extends unknown[], R>(fn: (...args: A) => R) =>
	(...args: A): R =>
		run(() => fn(...args));
