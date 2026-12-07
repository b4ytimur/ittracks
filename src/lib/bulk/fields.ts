// How the app asks for one input of a bulk action, as data. BulkForm.svelte renders any of
// these, so a new action or a new bulk-editable field needs no new form code.
import { roundConverted, type UnitTable } from '#lib/units.ts';

export interface FieldOption {
	value: string;
	label: string;
	/** For a field a unit change can pick: the units it is in now ("kg"), so the change can say what it does to them. */
	units?: string[];
}

export type FieldSpec = {
	/** The input's key in the action's input. */
	key: string;
	label: string;
	hint?: string;
	/** Asked only while another input of the same form has one of these values (a grace rule's misses). */
	when?: { key: string; is: string[] };
} & (
	| { kind: 'date'; /** Days from today it starts at: 0 today, -1 yesterday. */ initial?: number }
	| { kind: 'number'; min?: number; max?: number; step?: number; initial?: number }
	| { kind: 'select'; /** A list the page provides, such as "areas" or "fields". */ source: string; /** Shown for null; left out, a value is required. */ empty?: string }
	| {
			kind: 'choice';
			options: FieldOption[];
			initial?: string;
			/**
			 * Each option says what it does to a value (unitExample): from the unit the field picked in the input `field`
			 * is in, to the unit typed in the input `unit`.
			 */
			example?: { unit: string; field: string };
	  }
	| { kind: 'toggle'; on: string; off: string; initial?: boolean }
	| {
			kind: 'text';
			/** {kind} holes are filled with this visit's example (src/lib/examples.ts), so it never shows one fixed value. */
			placeholder?: string;
			/** A unit change's new unit: once the field picked in this input has a unit, the placeholder is another of its kind (lb for kg). */
			unitOf?: string;
			optional?: boolean;
			/** A list the page provides, offered as suggestions. */
			suggest?: string;
	  }
);

/** A field spec without its key and label: how to edit a value, wherever it sits. */
export type FieldEditor = FieldSpec extends infer F ? (F extends unknown ? Omit<F, 'key' | 'label'> : never) : never;

/** Option lists a page hands to the bulk bar, by source name. */
export type FieldSources = Record<string, FieldOption[]>;

/** A form's starting values. */
export function initialValues(fields: FieldSpec[], today: string, sources: FieldSources = {}): Record<string, unknown> {
	const out: Record<string, unknown> = {};
	for (const f of fields) {
		if (f.kind === 'date') out[f.key] = shift(today, f.initial ?? 0);
		else if (f.kind === 'number') out[f.key] = f.initial ?? f.min ?? 0;
		else if (f.kind === 'toggle') out[f.key] = f.initial ?? true;
		else if (f.kind === 'choice') out[f.key] = f.initial ?? f.options[0]?.value ?? '';
		else if (f.kind === 'select') out[f.key] = f.empty !== undefined ? null : (sources[f.source]?.[0]?.value ?? '');
		else out[f.key] = '';
	}
	return out;
}

/** The inputs a form asks for now: those whose `when` holds for its values. */
export const askedFields = (fields: FieldSpec[], values: Record<string, unknown>) =>
	fields.filter((f) => !f.when || f.when.is.includes(String(values[f.when.key])));

const shift = (d: string, n: number) => {
	const t = new Date(`${d}T00:00:00Z`);
	t.setUTCDate(t.getUTCDate() + n);
	return t.toISOString().slice(0, 10);
};

/**
 * The unit a field picked for a unit change is in now: the first of its option's `units` that is one, or else the first
 * unit its label names ("Weight · 3 Tasks · kg"). '' when it has none.
 */
export function fieldUnit(o: FieldOption | undefined, table: UnitTable): string {
	if (!o) return '';
	if (o.units) return o.units.map((u) => u.trim()).find((u) => u && u !== 'no unit') ?? '';
	const words = o.label.split(' · ').pop()?.split(', ') ?? [];
	return words.map((w) => table.find(w)?.name).find((u) => !!u) ?? '';
}

/** Another unit of the same kind, the nearest in size and of two the larger (lb for kg, mi for km, h for min); '' for a unit alone or unknown. */
export function unitNear(unit: string, table: UnitTable): string {
	const u = table.find(unit);
	const near = (x: { per: number }) => Math.abs(Math.log(x.per / (u?.per ?? 1)));
	return (
		table
			.kindOf(unit)
			?.units.filter((x) => !x.off && x !== u)
			.sort((a, b) => near(a) - near(b) || b.per - a.per)[0]?.name ?? ''
	);
}

/**
 * What a unit change does to a value, for its choice: "10 kg becomes 22.046 lb" to convert, "10 kg becomes 10 lb" to keep
 * the numbers. From the unit the field is in now and the unit typed; without the field's unit, from the nearest unit of
 * the typed one's kind. Says when the two don't convert, as the preview will. Nothing when there is nothing to say.
 */
export function unitExample(choice: string, to: string, table: UnitTable, from = ''): string {
	const typed = to.trim();
	if (!typed) return '';
	const name = table.find(typed)?.name ?? typed;
	const own = table.find(from)?.name ?? from.trim();
	if (own && table.same(own, typed)) return '';
	const base = own || unitNear(typed, table);
	if (!base) return '';
	if (choice !== 'convert') return `10 ${base} becomes 10 ${name}`;
	const f = table.factor(base, name);
	return f === null ? `${base} can’t be converted to ${name}` : `10 ${base} becomes ${roundConverted(10 * f)} ${name}`;
}
