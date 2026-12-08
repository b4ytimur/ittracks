// The depth rules (EL.15, EL.17): the page has one ground and modules float on it at rest. Nothing moves at rest,
// hover changes an edge and nothing else, no glass, no blur, no parallax, and no element between the page and its
// fixed layers makes a containing block or a scroll container. Every exception is listed with its reason; a stale
// entry fails too, so the lists only shrink.
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
	.map((f) => f.replaceAll('\\', '/'))
	.filter((f) => /\.(svelte|css|ts|html)$/.test(f) && !f.endsWith('.test.ts'))
	.map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length;
const blank = (s: string) => s.replace(/[^\n]/g, ' ');
const noComments = (css: string) => css.replace(/\/\*[\s\S]*?\*\//g, blank);

type Decl = { prop: string; value: string; at: number };
type Rule = { file: string; src: string; context: string[]; selector: string; decls: Decl[] };

// Index of the brace that closes the one at `open`, skipping quoted strings.
function closing(css: string, open: number) {
	for (let i = open + 1, depth = 1; i < css.length; i++) {
		const c = css[i];
		if (c === '"' || c === "'") i = css.indexOf(c, i + 1);
		else if (c === '{') depth++;
		else if (c === '}' && --depth === 0) return i;
	}
	return css.length;
}

// Every style rule in a stylesheet, with the at-rules around it (@media, @supports, @keyframes …) and its declarations.
// `at` is an offset into the file, for line numbers. Nested rules resolve & against their parent.
function walk(file: string, src: string, css: string, base: number, context: string[], parent: string | null, out: Rule[]) {
	const decls: Decl[] = [];
	let start = 0;
	for (let i = 0; i < css.length; i++) {
		const c = css[i];
		if (c === '"' || c === "'") i = css.indexOf(c, i + 1);
		else if (c === ';' || c === '}') {
			const text = css.slice(start, i);
			const d = /^(\s*)([\w-]+)\s*:([\s\S]*)$/.exec(text);
			if (parent !== null && d) decls.push({ prop: d[2].toLowerCase(), value: d[3].trim(), at: base + start + d[1].length });
			start = i + 1;
		} else if (c === '{') {
			const prelude = css.slice(start, i).trim();
			const end = closing(css, i);
			const inner = css.slice(i + 1, end);
			if (prelude.startsWith('@')) walk(file, src, inner, base + i + 1, [...context, prelude.replace(/\s+/g, ' ')], parent, out);
			else {
				const selector = parent === null ? prelude : prelude.includes('&') ? prelude.replaceAll('&', `:is(${parent})`) : `:is(${parent}) ${prelude}`;
				walk(file, src, inner, base + i + 1, context, selector.replace(/\s+/g, ' '), out);
			}
			i = end;
			start = end + 1;
		}
	}
	const tail = css.slice(start);
	const d = /^(\s*)([\w-]+)\s*:([\s\S]*)$/.exec(tail);
	if (parent !== null && d && d[3].trim()) decls.push({ prop: d[2].toLowerCase(), value: d[3].trim(), at: base + start + d[1].length });
	if (parent !== null) out.push({ file, src, context, selector: parent, decls });
}

// The global stylesheets (app.css, tokens.css, styles/*.css), every Svelte <style>, and every inline style in markup
// (style="…", style:prop="…") as a rule of its own with the selector [style].
const rules: Rule[] = [];
for (const [f, src] of files) {
	if (f.endsWith('.css')) walk(f, src, noComments(src), 0, [], null, rules);
	if (!/\.(svelte|html)$/.test(f)) continue;
	for (const m of src.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)) walk(f, src, noComments(m[1]), m.index + m[0].indexOf('>') + 1, [], null, rules);
	const markup = src.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>/g, blank);
	for (const m of markup.matchAll(/\sstyle="([^"]*)"/g)) walk(f, src, `[style]{${m[1]}}`, m.index, [], null, rules);
	for (const m of markup.matchAll(/\sstyle:([\w-]+)(?:\|important)?=("[^"]*"|\{[^}]*\})/g))
		rules.push({ file: f, src, context: [], selector: '[style]', decls: [{ prop: m[1].toLowerCase(), value: m[2], at: m.index }] });
}
// Svelte's :global(x) styles x: unwrapped, so a component's :global(body) is a rule on body.
const unglobal = (selector: string) => {
	for (let at = selector.indexOf(':global('); at >= 0; at = selector.indexOf(':global(')) {
		let end = at + 8;
		for (let depth = 1; end < selector.length && depth; end++) depth += selector[end] === '(' ? 1 : selector[end] === ')' ? -1 : 0;
		selector = selector.slice(0, at) + selector.slice(at + 8, end - 1) + selector.slice(end);
	}
	return selector;
};
for (const r of rules) r.selector = unglobal(r.selector);
const declarations = rules.flatMap((r) => r.decls.map((d) => ({ ...d, rule: r, where: `${r.file}:${lineOf(r.src, d.at)}` })));

// Script code only: Svelte markup, <style> and comments out, for the listener and frame checks.
const scriptOf = (f: string, src: string) => {
	const code = f.endsWith('.svelte') ? [...src.matchAll(/<script[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n') : f.endsWith('.ts') ? src : '';
	return code.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/g, '');
};
const markupOf = (src: string) => src.replace(/<(script|style)[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, '');

// Splits at top-level commas (not inside parentheses): selector lists and box-shadow layers.
const topLevel = (s: string, sep = ',') => {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '(' || s[i] === '[') depth++;
		else if (s[i] === ')' || s[i] === ']') depth--;
		else if (s[i] === sep && depth === 0) (parts.push(s.slice(start, i)), (start = i + 1));
	}
	return [...parts, s.slice(start)].map((p) => p.trim()).filter(Boolean);
};

// A selector's subject: its last compound, with the arguments of :not(), :has(), :is() and :where() taken out, so
// .card:has(> a:hover) is a .card and .card:not(.shelf .card) is not a .shelf.
const subject = (selector: string) => {
	const flat = selector.replace(/\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g, '()');
	return flat.split(/\s*[\s>+~]\s*/).filter(Boolean).at(-1) ?? '';
};

const allowedStale = (allowed: Record<string, string>, used: Set<string>) => Object.keys(allowed).filter((k) => !used.has(k));

// (a) Glass, blur, a fixed background: the rejected looks. The ground's texture is a tiled background, never a filter.
it('no backdrop-filter, filter or fixed background', () => {
	const found = declarations
		.filter((d) => !d.prop.startsWith('--'))
		.filter((d) => /^(?:-webkit-)?(?:backdrop-filter|filter)$/.test(d.prop) || (/^background(?:-attachment)?$/.test(d.prop) && /\bfixed\b/.test(d.value)))
		.map((d) => `${d.where} ${d.prop}: ${d.value}`);
	expect(found).toEqual([]);
});

// (b) Hover changes an edge or a colour, never a size, a place or a height: no transform, no shadow and no --elev on
// :hover. An inset ring is an edge drawn inside (Segmented's track), so it passes. A module (a card, a holder, the
// tab bar, the band) changes only its border colour on hover.
const MODULES = /\.(?:card|holder|days-card|side-card|year-card|tabbar|band)(?![\w-])/;
const onHover = rules.filter((r) => r.selector.includes(':hover') && !r.context.some((c) => c.startsWith('@keyframes')));
const resolves = (name: string): string[] => declarations.filter((d) => d.prop === name).map((d) => d.value);
// True if a box-shadow value has a layer that isn't inset, looking through custom properties to their definitions.
const outerShadow = (value: string, seen = new Set<string>()): boolean =>
	topLevel(value).some((layer) => {
		if (/^(?:none|initial|inherit|unset|revert)$/.test(layer) || /\binset\b/.test(layer)) return false;
		const only = /^var\((--[\w-]+)\s*(?:,[\s\S]*)?\)$/.exec(layer);
		if (!only) return true;
		if (seen.has(only[1])) return false;
		seen.add(only[1]);
		const defs = resolves(only[1]);
		return defs.length === 0 || defs.some((v) => outerShadow(v, seen));
	});

it('hover never moves, grows or lifts anything', () => {
	const found = onHover.flatMap((r) =>
		r.decls
			.filter((d) => /^(?:transform|translate|scale|rotate|--elev)$/.test(d.prop) || /--shadow-/.test(`${d.prop} ${d.value}`) || (d.prop === 'box-shadow' && outerShadow(d.value)))
			.map((d) => `${r.file}:${lineOf(r.src, d.at)} ${r.selector} { ${d.prop}: ${d.value} }`)
	);
	expect(found).toEqual([]);
});

it('a module on hover changes only its border colour', () => {
	const found = onHover
		.flatMap((r) => topLevel(r.selector).filter((s) => s.includes(':hover') && MODULES.test(subject(s))).map((s) => ({ r, s })))
		.flatMap(({ r, s }) => r.decls.filter((d) => d.prop !== 'border-color').map((d) => `${r.file}:${lineOf(r.src, d.at)} ${s} { ${d.prop}: ${d.value} }`));
	expect(found).toEqual([]);
});

// (c) Nothing moves at rest: an endless animation is the dust's alone, in ground.css. A frame loop runs only where a
// gesture or a measurement needs one, each listed with its reason.
const FRAMES: Record<string, string> = {
	'lib/ui/EditableList.svelte': 'auto-scroll while a held row nears the top or bottom edge, one frame per step, stopped on drop',
	'lib/ui/GroupHeading.svelte': 'one frame to read the stuck top before the IntersectionObserver is set up'
};

it('only the ground animates forever; frame loops only where listed', () => {
	const endless = [
		...declarations.filter((d) => /\binfinite\b/.test(d.value)).map((d) => d.rule.file),
		...files.filter(([f, src]) => /\biterations\s*:\s*Infinity\b/.test(scriptOf(f, src))).map(([f]) => f)
	];
	expect(endless.filter((f) => f !== 'styles/ground.css')).toEqual([]);
	const loops = files.filter(([f, src]) => /\brequestAnimationFrame\b/.test(scriptOf(f, src))).map(([f]) => f);
	expect(loops.filter((f) => !(f in FRAMES))).toEqual([]);
	expect(allowedStale(FRAMES, new Set(loops))).toEqual([]);
});

// (d) No parallax and no tilt: the pointer is followed only where a gesture or a chart's readout needs it, nothing
// listens to the device's motion, no animation runs off the scroll position, and a file that listens to scroll
// writes no transform.
const POINTER: Record<string, string> = {
	'lib/ui/EditableList.svelte': 'dragging a row (DragHandle)',
	'lib/stats/ui/BoardTabs.svelte': 'dragging a board tab to reorder it',
	'lib/stats/ui/XY.svelte': "the chart's crosshair and readout follow the pointer over the plot"
};

it('no parallax, tilt or scroll-driven motion', () => {
	const follows = files.filter(([f, src]) => /\b(?:on)?(?:pointer|mouse)move\b/i.test(f.endsWith('.svelte') ? markupOf(src) + scriptOf(f, src) : scriptOf(f, src))).map(([f]) => f);
	expect(follows.filter((f) => !(f in POINTER))).toEqual([]);
	expect(allowedStale(POINTER, new Set(follows))).toEqual([]);
	expect(files.filter(([f, src]) => /\bdevice(?:orientation|motion)\b/i.test(f.endsWith('.svelte') ? markupOf(src) + scriptOf(f, src) : scriptOf(f, src))).map(([f]) => f)).toEqual([]);
	expect(declarations.filter((d) => /^(?:animation-timeline|scroll-timeline(?:-[a-z]+)?|view-timeline(?:-[a-z]+)?|animation-range(?:-[a-z]+)?)$/.test(d.prop)).map((d) => `${d.where} ${d.prop}`)).toEqual([]);
	const scrolls = files.filter(([f, src]) => /\bonscroll\b|addEventListener\(\s*['"]scroll(?:end)?['"]/.test(f.endsWith('.svelte') ? markupOf(src) + scriptOf(f, src) : scriptOf(f, src)));
	const moves = (f: string, src: string) =>
		/\.style\.(?:transform|translate|scale|rotate)\b|style\.setProperty\(\s*['"](?:transform|translate|scale|rotate)['"]|\sstyle:(?:transform|translate|scale|rotate)\b/.test(scriptOf(f, src) + markupOf(src)) ||
		declarations.some((d) => d.rule.file === f && /^(?:transform|translate|scale|rotate)$/.test(d.prop));
	expect(scrolls.filter(([f, src]) => moves(f, src)).map(([f]) => f)).toEqual([]);
});

// (e) Every part is loaded: a stylesheet app.css doesn't import styles nothing.
it('app.css imports every part in styles/', () => {
	const app = noComments(readFileSync('src/app.css', 'utf8'));
	const imported = new Set([...app.matchAll(/@import\s+(?:url\()?['"]\.\/styles\/([^'"]+)['"]/g)].map((m) => m[1]));
	expect(readdirSync('src/styles').filter((f) => f.endsWith('.css') && !imported.has(f))).toEqual([]);
});

// (f) A soft shadow is a height, and heights are tokens: a blurred layer that isn't inset is written only in a
// --shadow-* definition, and everything else names one. Rings (no blur) and inset edges are edges, not heights.
const LENGTH = /^(?:-?(?:\d*\.)?\d+(?:px|rem|em)?|calc\([\s\S]*\))$/;
const blurred = (layer: string) => {
	if (/\binset\b/.test(layer)) return false;
	const lengths: string[] = [];
	for (const part of topLevel(layer, ' ')) {
		if (!LENGTH.test(part)) break;
		lengths.push(part);
	}
	return lengths.length >= 3 && !/^-?0*\.?0+(?:px|rem|em)?$/.test(lengths[2]);
};

it('every soft shadow names a --shadow-* token', () => {
	const found = declarations
		.filter((d) => !/^--shadow-/.test(d.prop))
		.filter((d) => d.prop === 'box-shadow' || (d.prop.startsWith('--') && /\b(?:inset|rgba?|hsla?|#[\da-f]{3,8})\b|\d(?:px|rem)/i.test(d.value)))
		.filter((d) => topLevel(d.value).some(blurred))
		.map((d) => `${d.where} ${d.prop}: ${d.value}`);
	expect(found).toEqual([]);
});

// (g) The ground and the dock are fixed layers, and a sticky title line sticks to the viewport: nothing on html,
// body, .app or .main may make a containing block for fixed descendants (transform, filter, contain, will-change,
// container-type, perspective) or a scroll container (any overflow but visible), and html has no background (it would
// paint over the ground's layer under it). Each exception with its reason.
const ROOTS = /^(?:html|body)(?![\w-])|\.(?:app|main)(?![\w-])/;
const ROOT_ALLOWED: Record<string, string> = {
	'html.el-dragging { overflow-x: clip }': 'clip clips without making a scroll container, so sticky and fixed still see the viewport (DragHandle: a held row never widens the page)'
};

it('nothing on html, body, .app or .main breaks fixed or sticky', () => {
	const used = new Set<string>();
	const found = rules
		.flatMap((r) => topLevel(r.selector).filter((s) => ROOTS.test(subject(s))).map((s) => ({ r, s })))
		.flatMap(({ r, s }) =>
			r.decls
				.filter(
					(d) =>
						/^(?:transform|translate|scale|rotate|perspective|filter|backdrop-filter|contain|will-change|container-type|container)$/.test(d.prop) ||
						(/^overflow(?:-[xy]|-block|-inline)?$/.test(d.prop) && !/^visible$/.test(d.value)) ||
						(/^html(?![\w-])/.test(subject(s)) && /^background(?:-color|-image)?$/.test(d.prop))
				)
				.map((d) => ({ key: `${s} { ${d.prop}: ${d.value} }`, where: `${r.file}:${lineOf(r.src, d.at)}` }))
		)
		.filter(({ key }) => (key in ROOT_ALLOWED ? (used.add(key), false) : true))
		.map(({ key, where }) => `${where} ${key}`);
	expect(found).toEqual([]);
	expect(allowedStale(ROOT_ALLOWED, used)).toEqual([]);
	// The same from script: a style written on <html> or <body> in code.
	const ROOT_STYLE = /document\.(?:body|documentElement)\.style\.(?:transform|translate|scale|rotate|perspective|filter|backdropFilter|contain|willChange|container\w*|overflow\w*|background\w*)\b|document\.(?:body|documentElement)\.style\.setProperty\(\s*['"](?:transform|translate|scale|rotate|perspective|filter|backdrop-filter|contain|will-change|container[\w-]*|overflow[\w-]*|background[\w-]*)['"]/;
	expect(files.filter(([f, src]) => ROOT_STYLE.test(scriptOf(f, src))).map(([f]) => f)).toEqual([]);
});

// (h) Motion is opt-in: every animation runs inside a prefers-reduced-motion block (no-preference for the motion,
// reduce for its calmer swap), so the still preference never starts one. `animation: none` turns one off anywhere.
it('every animation sits inside a prefers-reduced-motion block', () => {
	const found = declarations
		.filter((d) => /^animation(?:-name)?$/.test(d.prop) && !/^none$/.test(d.value))
		.filter((d) => !d.rule.context.some((c) => /prefers-reduced-motion/.test(c)))
		.map((d) => `${d.where} ${d.rule.selector} { ${d.prop}: ${d.value} }`);
	expect(found).toEqual([]);
});
