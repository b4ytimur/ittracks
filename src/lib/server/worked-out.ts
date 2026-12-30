// Most writes say what a person changed, one by one. Three kinds don't, and the functions that make them are
// marked here, where sync can tell them apart. Some are the app working out what follows from the rest: a
// day judged missed, a group's day, the Task picked for today. Every device works those out itself, so
// sync leaves them alone. Some carry something over once it is due (a to-do that repeats comes back): every
// device does the same from the same rows, whenever it is next opened, so what a person did since must stand.
// And one puts other data in place of all there is: a backup being restored.

/** A row, by its table and its key there. */
export interface RowName {
	table: string;
	key: (string | number)[];
}

type Run = <T>(write: () => T) => T;
/** How marked writes are run. */
export interface Marks {
	workedOut: Run;
	replaced: Run;
	carried: <T>(from: RowName[], write: () => T) => T;
}
const plainly: Run = (write) => write();
const PLAIN: Marks = { workedOut: plainly, replaced: plainly, carried: (_, write) => write() };
let marks = PLAIN;

/** Sync sets this where it is on (null: no more). Elsewhere marked writes are writes like any other. */
export function setMarks(by: Marks | null) {
	marks = by ?? PLAIN;
}

/** Runs `run` with no marks: on a copy of the data, which no device follows. */
export function unmarked<T>(run: () => T): T {
	const was = marks;
	marks = PLAIN;
	try {
		return run();
	} finally {
		marks = was;
	}
}

const marked =
	(as: 'workedOut' | 'replaced') =>
	<A extends unknown[], R>(fn: (...args: A) => R) =>
	(...args: A): R =>
		marks[as](() => fn(...args));

/** Marks a function: all it writes follows from other data. */
export const worksOut = marked('workedOut');
/** Marks a function: it takes out all the data there is and puts other data in. */
export const replacesAll = marked('replaced');
/** Runs writes that carry something over from these rows, as every device does by itself. */
export const carriesOver = <T>(from: RowName[], write: () => T): T => marks.carried(from, write);
