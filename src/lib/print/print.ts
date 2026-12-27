// A page to print: what was logged for the habits someone picks, between two dates, as a person reads it on paper. This
// part turns one habit's logs and values into the rows of its table, or into short lists of dates where a log has
// nothing to write but that it was done. No database here (server/print.ts reads), and no layout (PrintPage.svelte).

/** A habit as its part of the page names it. */
export interface Asked {
	id: string;
	name: string;
	/** Its plan in words: "Every day". Empty where it has none. */
	says: string;
	kind: 'build' | 'track' | 'break';
}

/** One log of it, or one slip. */
export interface PrintLog {
	ref: string;
	date: string;
	kind: 'log' | 'slip';
	status?: string;
	/** "1 of 2 steps", for a log short of its plan. */
	short?: string | null;
	/** All that is in it, a piece for each Task: "Bench press: 80 kg × 8, 8". */
	pieces?: string[];
	/** The Tasks in its plan that are only ticked off, ticked or not. */
	ticks?: string[];
	/** Of a slip. */
	count?: number;
	time?: string | null;
	feeling?: string | null;
	place?: string | null;
	notes?: string | null;
}

/** One value in a log. `type: 'tick'` is a Task ticked off. */
export interface PrintValue {
	ref: string;
	task: string;
	fieldId: string;
	field: string;
	type: string;
	unit: string | null;
	value: number | string | boolean;
	/** A Choice of several parts: the time of each, and its unit. */
	parts?: Record<string, number>;
	partsUnit?: string;
}

export interface PrintDay {
	date: string;
	/** What became of the day, where its values don't say it: "Missed", "Skipped", "1 of 2 steps". */
	result: string;
	/** One for each column; none where nothing was logged. */
	cells: string[];
	note: string;
}
export interface PrintPart {
	id: string;
	name: string;
	says: string;
	/** "Done on 24 days · missed 3". */
	counts: string;
	/** The table's own columns, between the date and the note. Empty: `lists` says it all. */
	columns: string[];
	days: PrintDay[];
	lists: { name: string; items: { date: string; more: string }[] }[];
}

/** More columns than this don't fit across a sheet: each day then says what is in it in one. */
export const MAX_COLUMNS = 6;
const LAST = / › ([^›]+)$/;
const days = (n: number) => `${n} ${n === 1 ? 'day' : 'days'}`;

function valueText(v: PrintValue): string {
	const parts = Object.entries(v.parts ?? {}).filter(([, n]) => n > 0);
	if (parts.length > 1) return parts.map(([name, n]) => `${name} ${n}${v.partsUnit ? ` ${v.partsUnit}` : ''}`).join(', ');
	return v.value === true ? '✓' : v.value === false ? 'no' : String(v.value);
}

interface Column {
	key: string;
	task: string;
	field: string | null;
	unit: string | null;
}
const keyOf = (v: Pick<PrintValue, 'task' | 'type' | 'fieldId'>) => (v.type === 'tick' ? `tick ${v.task}` : `${v.fieldId} ${v.task}`);

/** The columns a habit's values make: a ticked Task each, and each field. `rank`: where a field stands in its Task. */
function columnsOf(logs: PrintLog[], byLog: Map<string, PrintValue[]>, rank: (fieldId: string) => number): Column[] {
	const out = new Map<string, Column & { rank: number }>();
	const tasks: string[] = [];
	const put = (c: Column, at: number) => {
		if (!tasks.includes(c.task)) tasks.push(c.task);
		if (!out.has(c.key)) out.set(c.key, { ...c, rank: at });
	};
	for (const l of logs) {
		for (const task of l.ticks ?? []) put({ key: `tick ${task}`, task, field: null, unit: null }, 0);
		for (const v of byLog.get(l.ref) ?? []) put({ key: keyOf(v), task: v.task, field: v.type === 'tick' ? null : v.field, unit: v.unit }, v.type === 'tick' ? 0 : rank(v.fieldId));
	}
	return [...out.values()].sort((a, b) => tasks.indexOf(a.task) - tasks.indexOf(b.task) || a.rank - b.rank);
}

/** What stands over a column: the field, with its Task where there are several, and the unit all its values have. */
function heads(columns: Column[]): string[] {
	const fields = columns.filter((c) => c.field !== null);
	const several = new Set(columns.map((c) => c.task)).size > 1;
	/** A Task by its own name, unless another has the same one elsewhere. */
	const short = (task: string) => {
		const own = LAST.exec(task)?.[1] ?? task;
		return [...new Set(columns.map((c) => c.task))].filter((t) => (LAST.exec(t)?.[1] ?? t) === own).length > 1 ? task : own;
	};
	return columns.map((c) => {
		if (c.field === null) return short(c.task);
		const alone = fields.filter((f) => f.task === c.task).length === 1;
		// "Weight: Weight" says it once.
		const name = !several || (alone && short(c.task).toLowerCase() === c.field.toLowerCase()) ? c.field : `${short(c.task)}: ${c.field}`;
		return c.unit ? `${name} (${c.unit})` : name;
	});
}

/** One habit's part. `logs` and `values` are its own, in the dates asked for. */
export function partOf(habit: Asked, logs: PrintLog[], values: PrintValue[], rank: (fieldId: string) => number = () => 0): PrintPart {
	const byLog = Map.groupBy(values, (v) => v.ref);
	const noteOf = (l: PrintLog) => l.notes?.trim() ?? '';
	// A day still open says something only once something is in it.
	const said = logs.filter((l) => l.status !== 'due' || byLog.has(l.ref) || noteOf(l)).sort((a, b) => a.date.localeCompare(b.date) || (a.time ?? '').localeCompare(b.time ?? ''));
	const base = { id: habit.id, name: habit.name, says: habit.says };
	const notes = said.filter(noteOf).map((l) => ({ date: l.date, more: noteOf(l) }));
	const list = (name: string, items: { date: string; more: string }[]) => (items.length ? [{ name, items }] : []);

	if (habit.kind === 'break') {
		const slips = said.filter((l) => l.kind === 'slip');
		const total = slips.reduce((n, l) => n + (l.count ?? 1), 0);
		const more = (l: PrintLog) => [(l.count ?? 1) > 1 ? `${l.count} times` : '', l.time, l.feeling, l.place].filter(Boolean).join(', ');
		return {
			...base,
			counts: total ? `${total} ${total === 1 ? 'slip' : 'slips'} on ${days(new Set(slips.map((l) => l.date)).size)}` : 'No slips',
			columns: [],
			days: [],
			lists: [...list('Slips', slips.map((l) => ({ date: l.date, more: more(l) }))), ...list('Notes', notes)]
		};
	}

	const of = (status: string) => said.filter((l) => l.status === status);
	const [done, missed, skipped] = [of('done'), of('missed'), of('skipped')];
	const counts =
		habit.kind === 'track'
			? said.length
				? `Logged on ${days(said.length)}`
				: 'Nothing logged'
			: done.length || missed.length || skipped.length
				? [`Done on ${days(done.length)}`, missed.length ? `missed ${missed.length}` : '', skipped.length ? `skipped ${skipped.length}` : ''].filter(Boolean).join(' · ')
				: 'Nothing logged';

	const all = columnsOf(said, byLog, rank);
	// A habit that is only ticked off, with one thing in it: the days it was not say all there is.
	if (!all.length || (all.length === 1 && all[0].field === null)) {
		const short = (l: PrintLog) => l.short ?? '';
		return {
			...base,
			counts,
			columns: [],
			days: [],
			lists: [
				...list('Missed', missed.map((l) => ({ date: l.date, more: short(l) }))),
				...list('Done in part', done.filter(short).map((l) => ({ date: l.date, more: short(l) }))),
				...list('Skipped', skipped.map((l) => ({ date: l.date, more: '' }))),
				...list('Notes', notes)
			]
		};
	}

	/** Whether each day fits its columns: not where a set or a round has a value of its own in the same one. */
	const twice = said.some((l) => {
		const keys = (byLog.get(l.ref) ?? []).map(keyOf);
		return new Set(keys).size < keys.length;
	});
	const wide = all.length > MAX_COLUMNS || twice;
	const ticksOnly = all.every((c) => c.field === null);
	const cellsOf = (l: PrintLog): string[] => {
		const its = byLog.get(l.ref) ?? [];
		// A Done over nothing but ticks ticks them all, and writes none of them.
		if (!its.length && ticksOnly && l.status === 'done' && !l.short) return wide ? ['All done'] : all.map((c) => (l.ticks?.includes(c.task) ? '✓' : ''));
		if (!its.length) return [];
		const at = new Map(its.map((v) => [keyOf(v), v]));
		const left = (l.ticks ?? []).filter((t) => !at.has(`tick ${t}`));
		if (!wide) return all.map((c) => (at.has(c.key) ? valueText(at.get(c.key)!) : c.field === null && left.includes(c.task) ? 'no' : ''));
		const not = left.length ? `Not done: ${left.join(', ')}` : '';
		return [ticksOnly ? not || 'All done' : [...(l.pieces ?? []), not].filter(Boolean).join('; ')];
	};
	const resultOf = (l: PrintLog, cells: string[]) => {
		if (l.status === 'missed') return l.short ? `Missed, ${l.short}` : 'Missed';
		if (l.status === 'skipped') return 'Skipped';
		if (l.status === 'due' && habit.kind === 'build') return 'Still open';
		return l.short || (cells.some(Boolean) || habit.kind === 'track' ? '' : 'Done');
	};
	return {
		...base,
		counts,
		columns: wide ? ['What was logged'] : heads(all),
		days: said.map((l) => {
			const cells = cellsOf(l);
			return { date: l.date, result: resultOf(l, cells), cells, note: noteOf(l) };
		}),
		lists: []
	};
}

/** The address of the page for some habits and dates. Without dates it is the last 30 days, whenever it is opened. */
export function printHref(ask: { habits?: string[]; from?: string; to?: string; notes?: boolean }): string {
	const q = new URLSearchParams([...(ask.habits ?? []).map((id) => ['habit', id]), ...(ask.from ? [['from', ask.from]] : []), ...(ask.to ? [['to', ask.to]] : []), ...(ask.notes === false ? [['notes', 'off']] : [])]);
	return q.size ? `/print?${q}` : '/print';
}
