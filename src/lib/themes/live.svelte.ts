// What the page is painted with before the server has it: a theme or a light or dark just picked, while it saves, and
// the theme being edited while it is the one in use, as each colour changes. The root layout paints this over what the
// server said (data.look), and each part clears what it set once the server has it.
import type { Scheme, ThemeDef } from './model.ts';

export const live = $state<{ id: string | null; def: ThemeDef | null; scheme: Scheme | null }>({ id: null, def: null, scheme: null });

/** Paint a theme now. */
export function paintTheme(id: string, def: ThemeDef) {
	live.id = id;
	live.def = def;
}
/** Paint light or dark now. */
export function paintScheme(scheme: Scheme) {
	live.scheme = scheme;
}
/** Back to what the server says. */
export function paintSaved(what: 'theme' | 'scheme' = 'theme') {
	if (what === 'scheme') live.scheme = null;
	else {
		live.id = null;
		live.def = null;
	}
}
