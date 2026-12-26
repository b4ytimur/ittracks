// Most writes say what a person changed, one by one. Two kinds don't, and the functions that make them are
// marked here, where sync can tell them apart. Some are the app working out what follows from the rest: a
// day judged missed, a group's day, the Task picked for today. Every device works those out itself, so
// sync leaves them alone. And one puts other data in place of all there is: a backup being restored.

type Run = <T>(write: () => T) => T;
/** How marked writes are run. */
export interface Marks {
	workedOut: Run;
	replaced: Run;
}
const plainly: Run = (write) => write();
const PLAIN: Marks = { workedOut: plainly, replaced: plainly };
let marks = PLAIN;

/** Sync sets this where it is on (null: no more). Elsewhere marked writes are writes like any other. */
export function setMarks(by: Marks | null) {
	marks = by ?? PLAIN;
}

const marked =
	(as: keyof Marks) =>
	<A extends unknown[], R>(fn: (...args: A) => R) =>
	(...args: A): R =>
		marks[as](() => fn(...args));

/** Marks a function: all it writes follows from other data. */
export const worksOut = marked('workedOut');
/** Marks a function: it takes out all the data there is and puts other data in. */
export const replacesAll = marked('replaced');
