// The depth rules (EL.9, EL.15, EL.17): the page has one ground and modules float on it at rest. Nothing moves at rest,
// hover changes an edge or a colour, no glass, no blur, no parallax, nothing on the ground draws a slab, and nothing on
// a root (html, body, .app, .main) makes a containing block or a scroll container. Every exception is listed with its
// reason; a stale entry fails too, so the lists only shrink.
// Not covered: a style written through document.querySelector(…).style, Object.assign on an element other than a root, a cssText or .style assigned from a variable or built by concatenation, setAttribute('style', …), a style passed in a {...spread}, a { or } in a string inside a markup {expression}, an {expression} in a property name (overflow-{axis}: auto), infinite in a template string spread over lines, a variable event name, actions (use:x) that write styles, <svelte:element this="style">, a class a component is handed and writes beside card or holder (p), a blur radius written as var(), the page's colour through a token in tokens.css that holds it (--ink-inverse).
import { readdirSync, readFileSync } from 'node:fs';
import { expect, it } from 'vitest';

// Every source file but the tests: components, stylesheets, scripts and app.html.
const files = readdirSync('src', { recursive: true, encoding: 'utf8' })
	.map((f) => f.replaceAll('\\', '/'))
	.filter((f) => /\.(?:svelte|css|ts|js|mjs|html)$/.test(f) && !/\.test\.[jt]s$/.test(f))
	.map((f) => [f, readFileSync(`src/${f}`, 'utf8')] as const);
const source = new Map(files);

const lineOf = (src: string, at: number) => src.slice(0, at).split('\n').length;
const blank = (s: string) => s.replace(/[^\n]/g, ' ');
const oneLine = (s: string) => s.trim().replace(/\s+/g, ' ');
const kebab = (name: string) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
const bare = (value: string) => value.replace(/\s*!important\s*$/i, '');
const stale = (allowed: Record<string, string>, used: Iterable<string>) => {
	const seen = new Set(used);
	return Object.keys(allowed).filter((k) => !seen.has(k));
};

// Splits at top-level commas (not inside parentheses or brackets): selector lists and box-shadow layers.
const topLevel = (s: string, sep = ',') => {
	const parts: string[] = [];
	let depth = 0;
	let start = 0;
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '(' || s[i] === '[') depth++;
		else if (s[i] === ')' || s[i] === ']') depth--;
		else if (s[i] === sep && depth === 0) {
			parts.push(s.slice(start, i));
			start = i + 1;
		}
	}
	return [...parts, s.slice(start)].map((p) => p.trim()).filter(Boolean);
};

// A quoted string, past escapes (\'). An unclosed one runs to the end.
const STRING = /"(?:\\[\s\S]|[^"\\])*"?|'(?:\\[\s\S]|[^'\\])*'?/g;
// Index of the quote that closes the string opening at `at`, read as STRING reads it.
const stringEnd = (s: string, at: number) => {
	let i = at + 1;
	while (i < s.length && s[i] !== s[at]) i += s[i] === '\\' ? 2 : 1;
	return i;
};
// CSS with its /* comments */ blanked, so an offset still gives the line. A string holds none: content: "/*" is text.
const noComments = (css: string) => css.replace(new RegExp(String.raw`${STRING.source}|/\*[\s\S]*?(?:\*/|$)`, 'g'), (m) => (m.startsWith('/*') ? blank(m) : m));

type Decl = { prop: string; value: string; at: number };
type Rule = { file: string; src: string; context: string[]; selector: string; decls: Decl[] };
const rules: Rule[] = [];

// Index of the brace that closes the one at `open`, skipping strings.
function closing(css: string, open: number) {
	for (let i = open + 1, depth = 1; i < css.length; i++) {
		const c = css[i];
		if (c === '"' || c === "'") i = stringEnd(css, i);
		else if (c === '{') depth++;
		else if (c === '}' && --depth === 0) return i;
	}
	return css.length;
}

// A nested rule's selector written out against its parent's: & is the parent, and a selector without & is a descendant.
const nest = (parent: string, prelude: string) =>
	topLevel(parent)
		.flatMap((p) => topLevel(prelude).map((s) => (s.includes('&') ? s.replaceAll('&', p) : `${p} ${s}`)))
		.join(', ');
// Inside @scope (X), :scope is X.
const scoped = (context: string[], selector: string) => {
	const root = /^@scope\s*\(((?:[^()]|\([^()]*\))*)\)/i.exec(context.findLast((c) => /^@scope\b/i.test(c)) ?? '')?.[1];
	return root ? selector.replaceAll(':scope', `:is(${root})`) : selector;
};

// Every style rule in a stylesheet, into `rules`, with the at-rules around it (@media, @supports, @keyframes …) and its
// declarations. `base` is where `css` starts in the file, so a declaration's `at` gives its line. A declaration ends at
// a ; outside parentheses, so url(data:…;base64,…) stays one value. Outside a rule (selector null) nothing is declared.
function walk(file: string, src: string, css: string, base: number, context: string[], selector: string | null) {
	const decls: Decl[] = [];
	const declare = (from: number, to: number) => {
		const d = /^(\s*)([\w-]+)\s*:([\s\S]*)$/.exec(css.slice(from, to));
		if (selector !== null && d && d[3].trim()) decls.push({ prop: d[2].startsWith('--') ? d[2] : d[2].toLowerCase(), value: oneLine(d[3]), at: base + from + d[1].length });
	};
	let start = 0;
	let parens = 0;
	for (let i = 0; i < css.length; i++) {
		const c = css[i];
		if (c === '"' || c === "'") i = stringEnd(css, i);
		else if (c === '(') parens++;
		else if (c === ')') parens = Math.max(0, parens - 1);
		else if ((c === ';' && parens === 0) || c === '}') {
			declare(start, i);
			start = i + 1;
		} else if (c === '{') {
			const prelude = css.slice(start, i).trim().replace(/\s+/g, ' ');
			const end = closing(css, i);
			const inner = css.slice(i + 1, end);
			if (prelude.startsWith('@')) walk(file, src, inner, base + i + 1, [...context, prelude], selector);
			else walk(file, src, inner, base + i + 1, context, scoped(context, selector === null ? prelude : nest(selector, prelude)));
			i = end;
			start = end + 1;
			parens = 0;
		}
	}
	declare(start, css.length);
	if (selector !== null) rules.push({ file, src, context, selector, decls });
}

// Svelte's :global(x) styles x itself, so it is unwrapped: a component's :global(body) is a rule on body.
const unglobal = (selector: string) => selector.replace(/:global\(((?:[^()]|\((?:[^()]|\([^()]*\))*\))*)\)/g, '$1');

// The markup of a component or app.html: <script>, <style> and <!-- comments --> blanked, so an offset still gives the line.
const markupOf = (src: string) => src.replace(/<(script|style)(?=[\s>])[^>]*>[\s\S]*?<\/\1>|<!--[\s\S]*?-->/g, blank);
const markup = new Map(files.filter(([f]) => /\.(?:svelte|html)$/.test(f)).map(([f, src]) => [f, markupOf(src)]));
// A Svelte {expression}, braces nested up to eight deep (a handler's block may hold an if's, a call's object and more).
const nested = (depth: number): string => (depth ? String.raw`\{(?:[^{}]|${nested(depth - 1)})*\}` : String.raw`\{[^{}]*\}`);
const EXPRESSION = nested(7);
// A quoted attribute value, which may hold {expressions} with quotes of their own.
const QUOTED = String.raw`"(?:${EXPRESSION}|[^"{])*"|'(?:${EXPRESSION}|[^'{])*'`;
// A start tag, read past quoted values and {expressions}, and its attributes one by one: a name, and a value or none.
const TAG = new RegExp(String.raw`<([a-zA-Z][\w:.-]*)((?:${QUOTED}|${EXPRESSION}|[^"'{}>])*)>`, 'g');
const ATTRIBUTE = new RegExp(String.raw`([^\s"'{}=/>]+)(?:\s*=\s*(${QUOTED}|${EXPRESSION}|[^\s"'{}>]+))?|${EXPRESSION}`, 'g');
const unquote = (value: string) => value.replace(/^(["'])([\s\S]*)\1$/, '$2');
// An inline style's text: quotes off, each {expression} read as 1 (padded to its own length, so an offset still gives
// the line), comments out.
const inline = (value: string) => noComments(unquote(value).replace(new RegExp(EXPRESSION, 'g'), (m) => blank(m.slice(1)) + '1'));
// An {expression} where a declaration goes, which may hold any declarations: style={s}, style="{s}",
// style="color: red; {extra}" and style="{extra} color: red". One inside a value (--w: {w}px) is read as 1.
const EXPRESSION_DECLARATION = new RegExp(String.raw`(?:^|;)\s*(?:${EXPRESSION}\s*)+(?=;|$|[\w-]+\s*:)`);

// The global stylesheets (app.css, tokens.css, styles/), every <style>, and every inline style in markup as a rule of its
// own, with its element's selector: <main class="main" style="…"> is main.main[style], and svelte:body is body.
// style="…" (or '…'), style:prop and a component's --prop are read (Svelte wraps the component in an element with that
// style, so <Sheet --sheet-shadow="…"> is Sheet[style]). An expression where a declaration goes can't be, nor can the
// shorthand {style}, so either fails on its own. Svelte's transition:, in:, out: and animate: are kept for (h).
const unreadable: string[] = [];
const directives: [file: string, name: string][] = [];
// The classes written beside card or holder in a class="…" (class="card stack hi-setup" gives stack and hi-setup): a
// module's own names, which a scoped rule can reach it by (p).
const besideModule = new Set<string>();
// Whether a compound names a module by one of its own classes (besideModule).
const ownName = (compound: string) => [...compound.matchAll(/\.([\w-]+)/g)].some(([, c]) => besideModule.has(c));
for (const [f, src] of files) {
	if (f.endsWith('.css')) walk(f, src, noComments(src), 0, [], null);
	if (!/\.(?:svelte|html)$/.test(f)) continue;
	for (const m of src.matchAll(/<style(?=[\s>])[^>]*>([\s\S]*?)<\/style>/g)) walk(f, src, noComments(m[1]), m.index + m[0].indexOf('>') + 1, [], null);
	for (const t of (markup.get(f) ?? '').matchAll(TAG)) {
		// Each attribute with where its name starts and where its value's text starts (past the quote).
		const attributes = [...t[2].matchAll(ATTRIBUTE)].map((a) => {
			const at = t.index + 1 + t[1].length + a.index;
			if (/^\{\s*style\s*\}$/.test(a[0])) return { name: 'style', value: a[0], at, textAt: at }; // {style} is style={style}
			return { name: a[1] ?? '', value: a[2], at, textAt: at + a[0].length - (a[2]?.length ?? 0) + 1 };
		});
		const quotedClass = attributes.find((a) => a.name === 'class' && /^["']/.test(a.value ?? ''))?.value ?? '""';
		const classes = quotedClass.slice(1, -1).replace(new RegExp(EXPRESSION, 'g'), ' ').split(/\s+/).filter(Boolean);
		if (classes.includes('card') || classes.includes('holder')) for (const c of classes) if (c !== 'card' && c !== 'holder') besideModule.add(c);
		const selector = `${t[1] === 'svelte:body' ? 'body' : t[1]}${classes.map((c) => `.${c}`).join('')}[style]`;
		for (const { name, value, at, textAt } of attributes) {
			if (name === 'style' && value && EXPRESSION_DECLARATION.test(unquote(value))) unreadable.push(`${f}:${lineOf(src, at)} style=${value}`);
			else if (name === 'style' && value) walk(f, src, inline(value), textAt, [], selector);
			else if (name.startsWith('style:') || name.startsWith('--')) {
				const raw = name.replace(/^style:/, '').replace(/\|important$/, '');
				const prop = raw.startsWith('--') ? raw : raw.toLowerCase(); // a custom property's name is case-sensitive
				rules.push({ file: f, src, context: [], selector, decls: [{ prop, value: value ? oneLine(inline(value)) : '1', at }] });
			} else if (/^(?:transition|in|out|animate):/.test(name)) directives.push([f, name]);
		}
	}
}
for (const r of rules) r.selector = unglobal(r.selector);

// Each declaration with its file:line and its text as `selector { prop: value }`, for failure messages and allowlist keys.
const declarationsOf = (rs: Rule[]) =>
	rs.flatMap((r) => r.decls.map((d) => ({ ...d, rule: r, where: `${r.file}:${lineOf(r.src, d.at)}`, text: `${r.selector} { ${d.prop}: ${d.value} }` })));
const declarations = declarationsOf(rules);
const show = (d: { where: string; text: string }) => `${d.where} ${d.text}`;
// One rule per member of a selector list, so .a, html { … } is judged as .a and as html.
const eachSelector = (rs: Rule[]) => rs.flatMap((r) => topLevel(r.selector).map((selector) => ({ ...r, selector })));

// A selector's last compound: what follows its last combinator outside parentheses.
const lastCompound = (selector: string) => {
	let start = 0;
	for (let i = 0, depth = 0; i < selector.length; i++) {
		if (selector[i] === '(') depth++;
		else if (selector[i] === ')') depth--;
		else if (depth === 0 && /[\s>+~]/.test(selector[i])) start = i + 1;
	}
	return selector.slice(start);
};
// A selector flattened into its alternatives: strings and [attributes] emptied ([data-x="a b"] holds no combinator),
// :not() and :has() emptied (.card:not(.shelf .card) is a .card), :is() and :where() expanded (:is(.card, .holder):hover
// is a .card and a .holder; of an alternative only its own last compound counts, so button:is([inert] *) is a button),
// and any other parentheses emptied. Each is then a list of compounds, and its subject is the last.
const PARENS = String.raw`\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)`;
const flatten = (selector: string): string[] => {
	const flat = selector.replace(STRING, '""').replace(/\[[^\]]*\]/g, '[]').replace(new RegExp(`:(not|has)${PARENS}`, 'gi'), ':$1()');
	const is = new RegExp(`:(?:is|where)(${PARENS})`, 'i').exec(flat);
	if (is) return topLevel(is[1].slice(1, -1)).flatMap((alt) => flatten(flat.slice(0, is.index) + lastCompound(alt) + flat.slice(is.index + is[0].length)));
	return topLevel(flat).map((s) => s.replace(new RegExp(PARENS, 'g'), '()'));
};
const compounds = (flat: string) => flat.trim().split(/\s*[\s>+~]\s*/);
// A selector's subjects. A selector matches if any subject does.
const subjects = (selector: string) => flatten(selector).map((s) => compounds(s).at(-1) ?? '');

// A string in code: '…', "…" or `…`, each read within one line, so a quote in a regex literal (/[",]/) can't swallow
// the lines after it.
const CODE_STRING = /'(?:\\.|[^'\\\n])*'|"(?:\\.|[^"\\\n])*"|`(?:\\.|[^`\\\n])*`/g;
// Script only, comments out: a .ts, .js or .mjs file, or the <script> blocks of a component or app.html. A comment never
// starts inside a string (import.meta.glob('./*.json') is code), and a // comment starts only where no :, quote,
// backtick or backslash comes before it, so https://… stays code.
const scriptOf = (f: string, src: string) => {
	const script = /\.(?:svelte|html)$/.test(f) ? [...src.matchAll(/<script(?=[\s>])[^>]*>([\s\S]*?)<\/script>/g)].map((m) => m[1]).join('\n') : /\.(?:ts|js|mjs)$/.test(f) ? src : '';
	return script.replace(new RegExp(String.raw`${CODE_STRING.source}|/\*[\s\S]*?\*/|(?<![:'"\x60\\])//[^\n]*`, 'g'), (m) => (m.startsWith('/') ? '' : m));
};
const script = new Map(files.map(([f, src]) => [f, scriptOf(f, src)]));
// What a file runs: its script, and the markup of a component or app.html, where handlers, bind: and style: sit.
const code = new Map(files.map(([f]) => [f, (script.get(f) ?? '') + (markup.get(f) ?? '')]));
// Each file whose code (or markup) matches, with what matched; `say` writes one as `file what-matched`.
const filesWhere = (pattern: RegExp, where = code) =>
	[...where].flatMap(([f, c]) => {
		const m = pattern.exec(c);
		return m ? [[f, m[0]] as const] : [];
	});
const say = ([f, what]: readonly [string, string]) => `${f} ${what}`;
// A listener for one of `events`: onx (a handler or a property), on:x, addEventListener('x' …) or svelte/events'
// on(el, 'x' …), with any quote. A bare 'x' string is no listener.
const listener = (events: string) => String.raw`\bon:?(?:${events})\b|\b(?:addEventListener|on)\(\s*(?:[\w.]+\s*,\s*)?['"\x60](?:${events})['"\x60]`;

// The guards read an inline style from style="…" or style:prop; an expression they can't read is not used.
it('inline styles are written so the guards can read them', () => {
	expect(unreadable, 'write style="…" or style:prop so the guards can read it').toEqual([]);
});

// (a) Glass, blur, a fixed background: the rejected looks. No filter, backdrop-filter or mix-blend-mode but none, in CSS
// or from script, and no SVG filter in markup. The ground's texture is a tiled background, never a filter: a data-URI
// tile in a stylesheet's url() isn't markup, which is how its grain is drawn. `fixed` is a whole word (var(--surface-fixed)
// is not one), outside strings and url() (url(/img/fixed.png) is a path).
// The glass properties as CSS names them, and as a script's .style does.
const GLASS_CSS = '(?:-webkit-)?(?:filter|backdrop-filter|mix-blend-mode)';
const GLASS_JS = 'filter|backdropFilter|webkitBackdropFilter|mixBlendMode';
const GLASS = new RegExp(`^${GLASS_CSS}$`);
// A glass property written from script: .style.backdropFilter =, .style['backdrop-filter'] =, setProperty('filter'), or
// a string assigned to .style.cssText or to .style itself (the same thing) that sets one.
const WRITES_GLASS = new RegExp(
	String.raw`\.style(?:\.(?:${GLASS_JS})|\[\s*['"\x60](?:${GLASS_JS}|${GLASS_CSS})['"\x60]\s*\])\s*=(?!=)|\.(?:style|cssText)\s*\+?=(?!=)\s*(?:"[^"\n]*?|'[^'\n]*?|\x60[^\x60]*?)(?<![\w-])${GLASS_CSS}\s*:|\.setProperty\(\s*['"\x60]${GLASS_CSS}['"\x60]`
);
const FIXED = /(?<![\w-])fixed(?![\w-])/i;
const URL_FUNCTION = /url\((?:[^()]|\([^()]*\))*\)/gi;

it('no backdrop-filter, filter or fixed background', () => {
	const found = declarations.filter(
		(d) => (GLASS.test(d.prop) && !/^none$/i.test(bare(d.value))) || (/^background(?:-attachment)?$/.test(d.prop) && FIXED.test(d.value.replace(STRING, '""').replace(URL_FUNCTION, 'url()')))
	);
	expect(found.map(show)).toEqual([]);
	expect(filesWhere(WRITES_GLASS).map(say)).toEqual([]);
	expect(filesWhere(/<fe(?:GaussianBlur|DropShadow)\b|\sfilter\s*=\s*["']?url\(/i, markup).map(say)).toEqual([]);
});

// (b) Hover changes an edge or a colour, never a size, a place or a height. On :hover: no transform, zoom or animation,
// nothing that sizes or places the box, no --elev and no --shadow-* token, no outer box-shadow (an inset ring is an edge
// drawn inside: Chip's track), and no custom property that feeds a transform, zoom or outer shadow (Checkbox's
// --box-edge feeds a border, so it passes). .card:not(:hover) counts as hover too, on purpose: it is the same change
// stated from the other side. A file that listens for the pointer coming over moves nothing either (moves, below):
// Calendar, YearStrip and DaysBlock only show what's under it.
const HOVER = /:hover(?![\w-])/i;
const onHover = rules.filter((r) => HOVER.test(r.selector) && !r.context.some((c) => /^@(?:-webkit-)?keyframes\b/i.test(c)));
const MOVES = /^(?:-webkit-|-moz-)?(?:transform|translate|scale|rotate|zoom)$/; // what moves or grows a box
const SHADOW = /^(?:-webkit-)?box-shadow$/;
const BOX = /^(?:width|height|(?:min|max)-[\w-]+|inline-size|block-size|padding(?:-[\w-]+)?|margin(?:-[\w-]+)?|inset(?:-[\w-]+)?|top|right|bottom|left|font-size)$/;
const inset = (layer: string) => /(?<![\w-])inset(?![\w-])/i.test(layer);
const definitionsOf = (name: string) => declarations.filter((d) => d.prop === name).map((d) => d.value);
// True if a box-shadow value has a layer that isn't inset, looking through custom properties to their definitions.
const outerShadow = (value: string, seen = new Set<string>()): boolean =>
	topLevel(bare(value)).some((layer) => {
		if (/^(?:none|initial|inherit|unset|revert)$/i.test(layer) || inset(layer)) return false;
		const ref = /^var\((--[\w-]+)\s*(?:,[\s\S]*)?\)$/.exec(layer);
		if (!ref) return true;
		if (seen.has(ref[1])) return false;
		seen.add(ref[1]);
		const defs = definitionsOf(ref[1]);
		return defs.length === 0 || defs.some((v) => outerShadow(v, seen));
	});
// A var() of the custom property: var(--y), not var(--y-max).
const usesVar = (name: string) => new RegExp(String.raw`var\(\s*${name}(?![\w-])`);
// True if some declaration feeds the custom property into a transform or zoom, itself or through another custom
// property (--shift: calc(var(--scroll) * -0.3px) with translate: 0 var(--shift)).
const feedsTransform = (name: string, seen = new Set<string>()): boolean => {
	if (seen.has(name)) return false;
	seen.add(name);
	const used = usesVar(name);
	return declarations.some((d) => used.test(d.value) && (MOVES.test(d.prop) || (d.prop.startsWith('--') && feedsTransform(d.prop, seen))));
};
// True if some declaration feeds the custom property into an outer shadow layer, itself or through another custom
// property. Each step judges the layer, so a custom property used in an inset layer (--chosen-shadow: inset … var(--c))
// ends the chain there.
const feedsShadow = (name: string, seen = new Set<string>()): boolean => {
	if (seen.has(name)) return false;
	seen.add(name);
	const used = usesVar(name);
	return declarations.some(
		(d) =>
			(SHADOW.test(d.prop) || d.prop.startsWith('--')) &&
			topLevel(bare(d.value)).some((l) => !inset(l) && used.test(l)) &&
			(SHADOW.test(d.prop) || feedsShadow(d.prop, seen))
	);
};
// True if some declaration feeds the custom property into a transform, zoom or an outer shadow layer.
const feedsMotion = (name: string) => feedsTransform(name) || feedsShadow(name);

// What a file writes that moves something, or undefined: a transform or zoom from code (.style.transform,
// .style['zoom'], setProperty('transform'), cssText or a string assigned to .style, .animate(), style:transform), a custom property it sets that feeds
// one (setProperty('--y') with translate: 0 var(--y) anywhere), or either in its own CSS (its <style> and inline
// styles). A colour or a ring's width is no motion: a day tile's --line-control only shows what's under the pointer. It
// is judged per file, and that is the pattern to follow: a listener sets a class or a state, and the motion lives in a
// stylesheet behind its reduced-motion gate. The band tucks so: Band.svelte listens to the scroll and only toggles
// .tucked, and the translate is in echo-shelf.css.
const WRITES_TRANSFORM = /\.style(?:\.|\[\s*['"`])(?:transform|translate|scale|rotate|zoom|cssText)(?![\w-])|\.style\s*=(?!=)|\.setProperty\(\s*['"`](?:transform|translate|scale|rotate|zoom)['"`]|\.animate\(|\bstyle:(?:transform|translate|scale|rotate|zoom)(?![\w-])/;
const moves = (f: string) => {
	const c = code.get(f) ?? '';
	const written = WRITES_TRANSFORM.exec(c)?.[0] ?? [...c.matchAll(/\.setProperty\(\s*['"`](--[\w-]+)['"`]/g)].find((m) => feedsTransform(m[1]))?.[0];
	const own = declarations.find((d) => d.rule.file === f && (MOVES.test(d.prop) || (d.prop.startsWith('--') && feedsTransform(d.prop))));
	return written ?? (own && show(own));
};
// Each listening file that moves something, as `file listener + what moves`.
const moving = (listening: (readonly [string, string])[]) =>
	listening.flatMap(([f, what]) => {
		const moved = moves(f);
		return moved ? [`${f} ${what} + ${moved}`] : [];
	});

it('hover never moves, grows or lifts anything', () => {
	const found = declarationsOf(onHover).filter(
		(d) =>
			MOVES.test(d.prop) ||
			/^(?:-webkit-|-moz-)?animation(?:-name)?$/.test(d.prop) ||
			BOX.test(d.prop) ||
			d.prop === '--elev' ||
			/(?<![\w-])--shadow-/.test(`${d.prop} ${d.value}`) ||
			(SHADOW.test(d.prop) && outerShadow(d.value)) ||
			(d.prop.startsWith('--') && feedsMotion(d.prop))
	);
	expect(found.map(show)).toEqual([]);
	expect(moving(filesWhere(new RegExp(listener('pointerenter|pointerover|mouseenter|mouseover'))))).toEqual([]);
});

// A module (a card, a holder, the tab bar, the band) changes only its border colour on hover. Strict on purpose: what a
// hover draws on the module, .card:hover::after too, is the module's, and fails.
const MODULES = /\.(?:card|holder|days-card|side-card|year-card|tabbar|band)(?![\w-])/;

it('a module on hover changes only its border colour', () => {
	const modules = eachSelector(onHover).filter((r) => HOVER.test(r.selector) && subjects(r.selector).some((s) => MODULES.test(s)));
	expect(declarationsOf(modules).filter((d) => d.prop !== 'border-color').map(show)).toEqual([]);
});

// (c) Nothing moves at rest. An endless animation is the dust's alone: `infinite` in a CSS value (strings aside) only in
// ground.css's prefers-reduced-motion: no-preference block, and never in a string in code, iterations: Infinity, and SVG's repeatCount="indefinite" all count. A string in code is one in the
// script or in markup's {expressions}: attribute text and copy are words (title="Infinite streak"), and an inline style
// is read as CSS. A frame loop (requestAnimationFrame anywhere in a file's code, or svelte/motion's Spring, Tween,
// spring() and tweened()) runs only where a gesture, a measurement or a one-off reveal needs one, each listed with its reason.
// prefersReducedMotion, from svelte/motion too, is no loop.
const ENDLESS_HOME = 'styles/ground.css'; // where the dust drifts (EL.7): the rule itself, not an exception, so no stale check
// Inside its motion block: a gate that names the preference, with no top-level comma, that lets no reduce user in (h).
const endlessHome = (d: (typeof declarations)[number]) => d.rule.file === ENDLESS_HOME && d.rule.context.some((c) => /^@media\b/i.test(c) && /prefers-reduced-motion/i.test(c) && topLevel(c).length === 1 && allowsAll(c));
const ENDLESS = /(?<![\w-])infinite(?![\w-])/i;
const stringsOf = (f: string) => [script.get(f) ?? '', ...((markup.get(f) ?? '').match(new RegExp(EXPRESSION, 'g')) ?? [])].join('\n').match(CODE_STRING) ?? [];
const LOOP = /\brequestAnimationFrame\b|\bnew\s+(?:Spring|Tween)\b|\b(?:Spring|Tween)\.of\b|\b(?:spring|tweened)\s*[(<]/;
const FRAMES: Record<string, string> = {
	'lib/ui/EditableList.svelte': 'auto-scroll while a held row nears the top or bottom edge, one frame per step, stopped on drop',
	'lib/ui/GroupHeading.svelte': 'one frame to read the stuck top and the pitch before the two IntersectionObservers are set up',
	'lib/talk/TalkCard.svelte': 'how loud it is, drawn while somebody holds the button and talks; it ends with the card',
	'lib/private/decode.ts': 'private names decode once, right after the passcode, then stop; none under reduced motion (PrivateLock)'
};

it('only the ground animates forever; frame loops only where listed', () => {
	expect(declarations.filter((d) => !endlessHome(d) && ENDLESS.test(d.value.replace(STRING, '""'))).map(show)).toEqual([]);
	expect(files.flatMap(([f]) => stringsOf(f).filter((s) => ENDLESS.test(s)).map((s) => `${f} ${s}`))).toEqual([]);
	expect(filesWhere(/\biterations['"]?\s*:\s*(?:Infinity|Number\.POSITIVE_INFINITY)\b/).map(say)).toEqual([]);
	expect(filesWhere(/\brepeatCount\s*=\s*["']?indefinite/i, markup).map(say)).toEqual([]);
	const loops = filesWhere(LOOP);
	expect(loops.filter(([f]) => !(f in FRAMES)).map(say)).toEqual([]);
	expect(stale(FRAMES, loops.map(([f]) => f))).toEqual([]);
});

// (d) No parallax and no tilt: the pointer is followed only where a gesture or a chart's readout needs it, nothing
// listens to the device's motion, no animation runs off the scroll position, and a file that listens to the scroll
// (bind:scrollY, an element's bind:scrollTop and svelte/reactivity/window's scrollY.current too) moves nothing (moves,
// above). A bare 'scroll' string is no listener: EditableList, BoardTabs and list.ts use it as a value.
const POINTER: Record<string, string> = {
	'lib/ui/EditableList.svelte': "dragging a row (DragHandle); touchmove is added by hand so the page doesn't scroll under the held row",
	'lib/stats/ui/BoardTabs.svelte': "dragging a board tab to reorder it; touchmove is added by hand so the page doesn't scroll under the held tab",
	'lib/stats/ui/XY.svelte': "the chart's crosshair and readout follow the pointer over the plot"
};
const DEVICE = /[Dd]evice(?:[Oo]rientation|[Mm]otion)|\b(?:Gyroscope|Accelerometer|\w*OrientationSensor|LinearAccelerationSensor|GravitySensor)\b/;
const SCROLL_DRIVEN = /^(?:animation-timeline|animation-range(?:-[a-z]+)?|scroll-timeline(?:-[a-z]+)?|view-timeline(?:-[a-z]+)?|timeline-scope)$/;

it('no parallax, tilt or scroll-driven motion', () => {
	const follows = filesWhere(new RegExp(listener('pointermove|mousemove|touchmove|pointerrawupdate')));
	expect(follows.filter(([f]) => !(f in POINTER)).map(say)).toEqual([]);
	expect(stale(POINTER, follows.map(([f]) => f))).toEqual([]);
	expect(filesWhere(DEVICE).map(say)).toEqual([]);
	expect(declarations.filter((d) => SCROLL_DRIVEN.test(d.prop)).map(show)).toEqual([]);
	expect(filesWhere(/\b(?:Scroll|View)Timeline\b/).map(say)).toEqual([]);
	expect(moving(filesWhere(new RegExp(String.raw`${listener('scroll|scrollend|wheel')}|\bbind:scroll(?:[XY]|Top|Left)\b|\bscroll[XY]\.current\b`)))).toEqual([]);
});

// (e) Every part is loaded: a stylesheet in styles/ that app.css doesn't import styles nothing. Only an @import before
// app.css's first block counts (a later one is dropped), with ./ or without and in url() or not; styles/ is read all
// the way down.
it('app.css imports every part in styles/', () => {
	const head = noComments(source.get('app.css') ?? '').split('{')[0];
	const imported = new Set([...head.matchAll(/@import\s+(?:url\(\s*)?['"]?(?:\.\/)?styles\/([^'")\s]+)/g)].map((m) => `styles/${m[1]}`));
	expect(files.map(([f]) => f).filter((f) => /^styles\/.+\.css$/.test(f) && !imported.has(f))).toEqual([]);
});

// (f) A soft shadow is a height, and heights are tokens: a blurred layer that isn't inset is written only in a --shadow-*
// defined in tokens.css (a component's own --shadow-mine fails), and everything else names one. A layer's lengths (a
// number with any unit or none, or calc(), min(), max() and clamp()) are x, y, blur and spread, the colour first or
// last; it is blurred if it has three and the third isn't 0. Rings (no blur) and inset edges are edges, not heights. A
// var(--x, fallback) layer is judged by its fallback, the literal it may draw. box-shadow always counts; a custom
// property counts only when the blurred layer holds a colour too, so --pad: 0 4px 12px, --radius-x: 4px 4px 8px 8px and
// --pulse: pulse 1s 0.5s 3 linear are no shadows.
const layers = (value: string): string[] =>
	topLevel(bare(value)).flatMap((layer) => {
		const fallback = /^var\(\s*--[\w-]+\s*,([\s\S]*)\)$/.exec(layer)?.[1];
		return fallback === undefined ? [layer] : layers(fallback);
	});
const LENGTH = /^[-+]?(?:\d*\.)?\d+(?:e[-+]?\d+)?[a-z%]*$|^(?:calc|min|max|clamp)\(/i;
const tokens = (layer: string) => topLevel(layer.replace(/\s+/g, ' '), ' ');
const blurred = (layer: string) => {
	const lengths = tokens(layer).filter((t) => LENGTH.test(t));
	return !inset(layer) && lengths.length >= 3 && !/^[-+]?(?:0*\.)?0+[a-z%]*$/i.test(lengths[2]);
};
// CSS's named colours, transparent and currentColor. Any other word (auto, linear, an animation's name) is no colour.
const NAMED_COLOURS = new Set(
	`aliceblue antiquewhite aqua aquamarine azure beige bisque black blanchedalmond blue blueviolet brown burlywood
	cadetblue chartreuse chocolate coral cornflowerblue cornsilk crimson cyan darkblue darkcyan darkgoldenrod darkgray
	darkgreen darkgrey darkkhaki darkmagenta darkolivegreen darkorange darkorchid darkred darksalmon darkseagreen
	darkslateblue darkslategray darkslategrey darkturquoise darkviolet deeppink deepskyblue dimgray dimgrey dodgerblue
	firebrick floralwhite forestgreen fuchsia gainsboro ghostwhite gold goldenrod gray green greenyellow grey honeydew
	hotpink indianred indigo ivory khaki lavender lavenderblush lawngreen lemonchiffon lightblue lightcoral lightcyan
	lightgoldenrodyellow lightgray lightgreen lightgrey lightpink lightsalmon lightseagreen lightskyblue lightslategray
	lightslategrey lightsteelblue lightyellow lime limegreen linen magenta maroon mediumaquamarine mediumblue
	mediumorchid mediumpurple mediumseagreen mediumslateblue mediumspringgreen mediumturquoise mediumvioletred
	midnightblue mintcream mistyrose moccasin navajowhite navy oldlace olive olivedrab orange orangered orchid
	palegoldenrod palegreen paleturquoise palevioletred papayawhip peachpuff peru pink plum powderblue purple
	rebeccapurple red rosybrown royalblue saddlebrown salmon sandybrown seagreen seashell sienna silver skyblue
	slateblue slategray slategrey snow springgreen steelblue tan teal thistle tomato turquoise violet wheat white
	whitesmoke yellow yellowgreen transparent currentcolor`.split(/\s+/)
);
// A colour: a colour function, a hex, a named colour, or a var() that isn't a length (every definition of a length
// var() is one).
const colour = (token: string) => {
	if (/^(?:#[\da-f]{3,8}|(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color|color-mix|light-dark)\(.*)$/i.test(token)) return true;
	if (/^[a-z]+$/i.test(token)) return NAMED_COLOURS.has(token.toLowerCase());
	const name = /^var\(\s*(--[\w-]+)/.exec(token)?.[1];
	const defs = name ? definitionsOf(name) : [];
	return name !== undefined && !(defs.length > 0 && defs.every((v) => LENGTH.test(v)));
};

it('every soft shadow names a --shadow-* token', () => {
	const found = declarations
		.filter((d) => !(d.prop.startsWith('--shadow-') && d.rule.file === 'tokens.css'))
		.filter((d) => SHADOW.test(d.prop) || d.prop.startsWith('--'))
		.filter((d) => layers(d.value).some((layer) => blurred(layer) && (SHADOW.test(d.prop) || tokens(layer).some(colour))));
	expect(found.map(show)).toEqual([]);
});

// (g) The ground and the dock are fixed layers, and a sticky title line sticks to the viewport: nothing on a root may
// make a containing block for fixed descendants, and html has no background (it would paint over the ground's layer
// under it). A root is html, :root, body, main, .app, .main, or a class the code puts on <html> or <body>. A * is one
// when all before it can be one too: * alone, body > * and html.el-dragging * (a cursor and user-select, so it passes),
// but not .dust > *. After a combinator, a compound of pseudo-classes and [attributes] alone is a * too:
// .app > :not(.ground) is every child but one. A compound before + or ~ is a sibling, not an ancestor, so it can be
// anything: .ground ~ * is .main too. A pseudo-element (.app::before, or the old .app:before) is nobody's ancestor, so
// it is no root. Each property passes only at its initial value. The root rule bans any overflow but visible, so each
// clip is listed with its reason. A style written on <html> or <body> from script is judged by the same list, through
// any alias the file gives either.
// <html> and <body> in a file's code, with whether each is <html>: document.documentElement and document.body (after
// window. or globalThis. too), and any alias the file assigns from either (const root = document.documentElement).
const DOCUMENT = String.raw`(?:\b(?:window|globalThis)\.)?document`;
const rootElements = (c: string): [element: string, html: boolean][] => [
	[String.raw`${DOCUMENT}\.documentElement`, true],
	[String.raw`${DOCUMENT}\.body`, false],
	...[...c.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+(\w+)\s*=\s*${DOCUMENT}\.(documentElement|body)(?![\w.])`, 'g'))].map((m): [string, boolean] => [m[1], m[2] === 'documentElement'])
];
// Every class the code puts on <html> or <body>: each quoted argument of classList.add() or .toggle().
const rootClasses = [...code.values()].flatMap((c) =>
	rootElements(c)
		.flatMap(([element]) => [...c.matchAll(new RegExp(String.raw`(?<![\w.])${element}\.classList\.(?:add|toggle)\(([^)]*)\)`, 'g'))])
		.flatMap((m) => [...m[1].matchAll(/['"`]([\w-]+)['"`]/g)].map((q) => q[1]))
);
const ROOT = new RegExp(String.raw`^(?:html|body|:root|main)(?![\w-])|\.(?:${[...new Set(['app', 'main', ...rootClasses])].join('|')})(?![\w-])`);
// A compound that can be any element: *, or, after a combinator, pseudo-classes and [attributes] alone (as flatten
// leaves them: :not() and []).
const star = (compound: string, i: number) => /^\*(?![\w-])/.test(compound) || (i > 0 && /^(?:\[\]|:[\w-]+(?:\(\))?)+$/.test(compound));
const PSEUDO_ELEMENT = /::|:(?:before|after|first-line|first-letter)(?![\w-])/i;
const rootSubject = (flat: string) => {
	const parts = flat.trim().split(/\s*([\s>+~])\s*/); // each compound, then the combinator after it
	const all = parts.filter((_, i) => i % 2 === 0);
	const subject = all.at(-1) ?? '';
	const could = (c: string, i: number) => ROOT.test(c) || star(c, i) || /[+~]/.test(parts[2 * i + 1]);
	return !PSEUDO_ELEMENT.test(subject) && (ROOT.test(subject) || (star(subject, all.length - 1) && all.slice(0, -1).every(could)));
};
const HTML = /^(?:html|:root)(?![\w-])/;
// What makes a containing block, with the one value that doesn't, its initial value (container and offset have none).
const INITIAL: Record<string, string> = {
	...Object.fromEntries(['transform', 'translate', 'scale', 'rotate', 'perspective', 'filter', 'backdrop-filter', 'contain', 'offset-path'].map((p) => [p, 'none'])),
	'will-change': 'auto',
	'container-type': 'normal',
	'content-visibility': 'visible',
	'transform-style': 'flat',
	container: '',
	offset: ''
};
// True if a property set on a root breaks fixed or sticky. From script (no value) any write of the property does.
const breaksRoot = (prop: string, value: string | undefined, html: boolean) => {
	const p = prop.replace(/^-?webkit-/, '');
	const v = value === undefined ? undefined : bare(value).toLowerCase();
	if (Object.hasOwn(INITIAL, p)) return v !== INITIAL[p];
	if (/^overflow(?:-[xy]|-block|-inline)?$/.test(p)) return v !== 'visible';
	return html && /^background(?:-color|-image)?$/.test(p);
};
const ROOT_ALLOWED: Record<string, string> = {
	'html.el-dragging { overflow-x: clip }': 'clip clips without making a scroll container, so sticky and fixed still see the viewport (DragHandle: a held row never widens the page)'
};
// Each style write on <html> or <body> in a file's code: .style.x =, .style['x'] =, setProperty('x'), a string assigned
// to .style.cssText (or added with +=) or to .style itself, and Object.assign(….style, { … }), on either root or an alias of it or of its style (const s = document.body.style).
const rootWrites = (c: string) => {
	const styles = rootElements(c).map(([element, html]): [string, boolean] => [`${element}\\.style`, html]);
	for (const m of c.matchAll(new RegExp(String.raw`\b(?:const|let|var)\s+(\w+)\s*=\s*${DOCUMENT}\.(documentElement|body)\.style(?![\w.])`, 'g'))) styles.push([m[1], m[2] === 'documentElement']);
	return styles.flatMap(([style, html]) => {
		const s = String.raw`(?<![\w.])${style}`;
		const cssText = String.raw`${s}(?:\.cssText)?\s*\+?=(?!=)\s*('[^'\n]*'|"[^"\n]*"|\x60[^\x60]*\x60|[^;\n]*)`;
		const write = String.raw`${cssText}|${s}(?:\.(\w+)|\[\s*['"\x60]([\w-]+)['"\x60]\s*\])\s*=(?!=)|${s}\.setProperty\(\s*['"\x60]([\w-]+)|Object\.assign\(\s*${s}\s*,\s*(${EXPRESSION})`;
		return [...c.matchAll(new RegExp(write, 'g'))].filter((m) => {
			const list = m[1] ?? m[5]; // cssText's or Object.assign's `prop: value` pairs
			const props = list === undefined ? [m[2] ?? m[3] ?? m[4]] : [...list.matchAll(/([\w-]+)['"]?\s*:/g)].map((p) => p[1]);
			return props.some((p) => breaksRoot(kebab(p), undefined, html));
		});
	});
};

it('nothing on html, body, .app or .main breaks fixed or sticky', () => {
	const found: string[] = [];
	const used = new Set<string>();
	const roots = eachSelector(rules).filter((r) => flatten(r.selector).some(rootSubject));
	for (const d of declarationsOf(roots)) {
		if (!breaksRoot(d.prop, d.value, subjects(d.rule.selector).some((s) => HTML.test(s)))) continue;
		if (d.text in ROOT_ALLOWED) used.add(d.text);
		else found.push(show(d));
	}
	expect(found).toEqual([]);
	expect(stale(ROOT_ALLOWED, used)).toEqual([]);
	expect([...code].flatMap(([f, c]) => rootWrites(c).map((m) => `${f} ${oneLine(m[0])}`))).toEqual([]);
});

// (h) Motion is opt-in: every animation, and every entry motion (@starting-style), sits inside an @media that names
// prefers-reduced-motion and has no top-level comma (a list matches without it). A no-preference gate, or not
// (prefers-reduced-motion: reduce), allows any, unless a `not` or an `or` reaches the preference (either lets a reduce
// user in; one inside another condition, as in (not (forced-colors: active)), doesn't); any other gate is a reduce gate,
// and may only fade: an animation whose keyframes touch opacity alone (a keyframe's own easing aside), or an entry from
// opacity. `animation: none` turns one off anywhere. SVG's own animation elements ignore the preference, so markup has
// none. Motion run from script ignores it too (Svelte's transition:, in:, out: and animate:, .animate(), view
// transitions), so a file that runs one reads it, as EditableList's flip does.
const ANIMATION = /^(?:-webkit-)?animation(?:-name)?$/;
const keyframes = new Map<string, Set<string>>();
for (const r of rules)
	for (const c of r.context) {
		const name = /^@(?:-webkit-)?keyframes\s+(\S+)/i.exec(c)?.[1];
		if (name) keyframes.set(name, new Set([...(keyframes.get(name) ?? []), ...r.decls.map((d) => d.prop)]));
	}
const fadesOnly = (name: string) => keyframes.has(name) && [...(keyframes.get(name) ?? [])].every((p) => p === 'opacity' || p === 'animation-timing-function');
// What a reduce gate allows: animations whose every layer runs a fade, or an entry from opacity.
const fades = (d: Decl) => (ANIMATION.test(d.prop) ? topLevel(bare(d.value)).every((layer) => layer.split(/\s+/).some(fadesOnly)) : d.prop === 'opacity');
const allowsAll = (gate: string) => {
	const own = gate.replace(new RegExp(PARENS, 'g'), (group) => (/prefers-reduced-motion/i.test(group) ? group : '()')); // other conditions emptied
	return !/\bor\b/i.test(own) && (/\bnot\s*\(\s*prefers-reduced-motion\s*:\s*reduce\s*\)/i.test(own) || (/no-preference/i.test(own) && !/\bnot\b/i.test(own)));
};

it('every animation sits inside a prefers-reduced-motion block', () => {
	const motion = declarations.filter((d) => (ANIMATION.test(d.prop) && !/^none$/i.test(bare(d.value))) || d.rule.context.some((c) => /^@starting-style\b/i.test(c)));
	const found = motion.filter((d) => {
		const gates = d.rule.context.filter((c) => /^@media\b/i.test(c) && /prefers-reduced-motion/i.test(c) && topLevel(c).length === 1);
		if (gates.some(allowsAll)) return false;
		return gates.length === 0 || !fades(d);
	});
	expect(found.map(show)).toEqual([]);
	expect(filesWhere(/<(?:animate(?:Transform|Motion)?|set)(?=[\s/>])/, markup).map(say)).toEqual([]);
	const scripted = [...directives, ...filesWhere(/\.animate\(|\bstartViewTransition\b/)];
	expect(scripted.filter(([f]) => !/prefersReducedMotion|prefers-reduced-motion/.test(code.get(f) ?? '')).map(say)).toEqual([]);
});

// (i) Nothing on the ground draws a slab (EL.9). The page's colour is the ground's, so a fill of it elsewhere is a slab
// over the page, and the title line and a heading take it only while rows pass under them. Every declaration outside
// tokens.css whose value names --surface-page is listed by its text, `selector { prop: value }`, with its reason: in a
// stylesheet, a <style> or an inline style, whatever the property. A custom property that holds it counts too
// (--x: var(--surface-page) paints wherever --x does). An entry inside an at-rule is keyed with it, so the heading's
// scroll-state fill moved or copied out of its @container query fails, and so does a listed fill moved into one.
const PAGE = /(?<![\w-])--surface-page(?![\w-])/;
const PAGE_ALLOWED: Record<string, string> = {
	'body { background: var(--surface-page) }': 'the ground itself',
	'.titlebar.stuck { background: var(--surface-page) }': 'the title line fills only while it is pinned over scrolled rows (TitleLine)',
	'.group-heading.near > .backdrop, .group-heading.stuck > .backdrop { background: var(--surface-page) }':
		"a heading's fill, a pitch before it sticks and while it is stuck, never at rest (GroupHeading)",
	'@container scroll-state(stuck: top) { .group-heading > .backdrop { background: var(--surface-page) } }': "a heading's fill where the browser says it is stuck",
	'.ghost-slot { background: var(--surface-page) }': 'the ghost slot keeps its fill (EmptyState)',
	'.md code { background: var(--surface-page) }': 'a code well in Markdown: its edge and fill set code apart from the words around it',
	'.md pre { background: var(--surface-page) }': 'a code block in Markdown, a well like code',
	'.card-settings { background: var(--surface-page) }': "a Stats card's dialog (a new card, all settings), in the top layer over its scrim (CardGrid)",
	'.sheet:has(.sheet-part, .card.ways) { background: var(--surface-page) }': "a phone's sheet whose questions are cards is their ground, in the top layer over its scrim (SheetPart, WayGroups)",
	'.sheet-foot { background: var(--surface-page) }': "the button on a long sheet's lower edge stands on the sheet's own ground, so the form going by under it never shows through (SlipForm)",
	'.private-lock { background-color: var(--surface-page) }': "the passcode's lock screen, the ground over the whole page in the top layer (PrivateLock)",
	'.focus-screen { background-color: var(--surface-page) }': "the focus timer's full screen, the ground over the whole page under the band (FocusScreen)",
	'.guide { background-color: var(--surface-page) }': 'a log that leads through itself, the ground over the whole window (Guide)',
	':root:has(.elist > li[data-gliding]) .elist:not(.selecting) > li.done:not(.holder, .dragging, .just-done) > .card:not(.shelf .card), :root:has(.elist > li[data-gliding]) .elist:not(.selecting) > li.skipped:not(.holder, .dragging) > .card:not(.shelf .card) { background: var(--surface-page) }':
		'finished rows fill only while a row glides, so no row shows through one as it passes or settles (ListRow, EditableList)',
	'.pv-screen { background: var(--ground-vignette), var(--ground-dots) center top / var(--ground-pitch) var(--ground-pitch), var(--ground-grain) 0 0 / 256px 256px, var(--surface-page) }':
		"the theme editor's preview: a screen's ground, in the theme being edited (Preview)",
	'@media (max-width: 63.999rem) { .te-preview { background: var(--surface-page) } }':
		"the theme editor's preview on a phone, pinned at the top over the colours scrolling under it",
	'@keyframes row-lift { from { background-color: var(--surface-page) } }':
		"a finished row's lift fades in from the page, so the rows under it never show through (ListRow, DragHandle)"
};

it('the page colour fills only where listed', () => {
	const found: string[] = [];
	const used = new Set<string>();
	const twice: string[] = [];
	for (const d of declarations.filter((d) => d.rule.file !== 'tokens.css' && PAGE.test(d.value))) {
		const text = d.rule.context.reduceRight((t, at) => `${at} { ${t} }`, d.text); // the at-rules around it, outermost first
		if (!(text in PAGE_ALLOWED)) found.push(`${d.where} ${text}`);
		else if (used.has(text)) twice.push(`${d.where} ${text}`);
		else used.add(text);
	}
	expect(found).toEqual([]);
	expect(twice, 'an entry is one declaration').toEqual([]);
	expect(stale(PAGE_ALLOWED, used)).toEqual([]);
});

// (n) A float is set, never drawn (EL.2, R1.1). One composer draws a row card's shadow (the chosen ring over its height),
// one a holder's height and one a block card's, and every other rule sets only --picked, --elev or --matte, so no float
// rule can take Held's lift or the ink chosen ring away. A box-shadow on a .card or a .holder anywhere else, by those names
// or by a class written beside them in markup (.variant), fails, but for Held's own rules (a .dragging in every
// alternative of the selector, outside :not()), the done rule's none (EL.5) and a popover's own shadow-popover (.pop: a
// popover has no height, EL.2).
const COMPOSERS: Record<string, string> = {
	'styles/list-row.css .elist > li > .card': 'var(--picked, 0 0 transparent), var(--elev, 0 0 transparent)',
	'styles/nested-row.css :is(.elist > .holder, .holder:has(> .card))': 'var(--elev, 0 0 transparent)',
	'app.css .card': 'var(--elev, 0 0 transparent)'
};

it("one composer draws a row card's shadow, one a holder's and one a block card's", () => {
	const FLOATS = /\.(?:card|holder)(?![\w-])/;
	const found: string[] = [];
	const seen = new Set<string>();
	for (const r of eachSelector(rules)) {
		const alternatives = flatten(r.selector);
		if (!alternatives.some((a) => FLOATS.test(compounds(a).at(-1) ?? '') || ownName(compounds(a).at(-1) ?? ''))) continue;
		for (const d of r.decls.filter((d) => SHADOW.test(d.prop))) {
			const key = `${r.file} ${r.selector}`;
			if (!r.context.length && COMPOSERS[key] === bare(d.value)) {
				seen.add(key);
				continue;
			}
			const held = alternatives.every((a) => /\.dragging(?![\w-])/.test(a));
			const done = bare(d.value) === 'none' && alternatives.every((a) => compounds(a).some((c) => /^li\.(?:done|skipped)(?![\w-])/.test(c)));
			const popover = bare(d.value) === 'var(--shadow-popover)';
			if (!held && !done && !popover) found.push(`${r.file}:${lineOf(r.src, d.at)} ${r.selector} { ${d.prop}: ${d.value} }`);
		}
	}
	expect(found, 'set --picked, --elev or --matte instead').toEqual([]);
	expect(stale(COMPOSERS, seen), 'each composer draws its shadow, at the top level').toEqual([]);
});

// (o) Words on the ground stand over the floats' shadows (EL.3): each is positioned at z 1 by a rule of its own file, at
// the top level, so a neighbour's shadow never paints over it. The days head and the view sentence are stacking contexts
// at z 1, so each rises to z-heading while a menu of its own is open, and the menu opens over what follows it.
const GROUND_WORDS: [file: string, selector: string][] = [
	['routes/(app)/+page.svelte', '.timeline .when'],
	['routes/(app)/+page.svelte', '.timeline > .now-line'],
	['routes/(app)/+page.svelte', '.later-head'],
	['routes/(app)/+page.svelte', '.day-note-way'],
	['routes/(app)/+page.svelte', '.all-done'],
	['routes/(app)/+page.svelte', '.fits-line'],
	['lib/ViewSentence.svelte', '.view-sentence'],
	['styles/empty-state.css', '.empty-range'],
	['styles/empty-state.css', '.empty-filtered'],
	['styles/title-line.css', '.hint-line'],
	['styles/days.css', '.days-head'],
	['styles/log-screen.css', '.lg-heading'],
	['styles/notice.css', '.notice:not(:is(.card, .shelf, dialog) .notice)']
];
const RISES: [file: string, selector: string][] = [
	['styles/days.css', ".days-head:has(.days-pick[aria-expanded='true'], .days-more > [aria-expanded='true'])"],
	['lib/ViewSentence.svelte', ".view-sentence:has(.word-button[aria-expanded='true'])"]
];

it('words on the ground stand at z 1, over the floats', () => {
	const top = eachSelector(rules.filter((r) => !r.context.length));
	const last = (file: string, selector: string, prop: string) =>
		top
			.filter((r) => r.file === file && r.selector === selector)
			.flatMap((r) => r.decls.filter((d) => d.prop === prop).map((d) => bare(d.value)))
			.at(-1);
	const low = GROUND_WORDS.filter(([f, s]) => last(f, s, 'position') !== 'relative' || last(f, s, 'z-index') !== '1');
	expect(low.map(([f, s]) => `${f} ${s}`)).toEqual([]);
	const stuck = RISES.filter(([f, s]) => last(f, s, 'z-index') !== 'var(--z-heading)');
	expect(stuck.map(([f, s]) => `${f} ${s}`), 'rises to z-heading while its menu is open').toEqual([]);
});

// (p) A float's height is set in a few places, so a module can't float by a rule of its own: a --shadow-float-* is named
// only in the files listed (tokens.css defines them, and a theme's css.ts writes them again in its colour; focus-tab.css for the timer's pin, at the dock's height;
// the theme editor's Preview draws a screen's floats), in a declaration or in code. No card, holder, days card, year card or side card sets
// isolation, by those names or by a class written beside card or holder in markup (.su-lines, .elsewhere, .variant): a stacking context on a
// module would trap its menus under the next module (menu.css lifts the open row).
const FLOAT_FILES = [
	'tokens.css',
	'styles/list-row.css',
	'styles/nested-row.css',
	'styles/day-list.css',
	'styles/sheet-part.css',
	'styles/days.css',
	'styles/page-frame.css',
	'styles/echo-shelf.css',
	'styles/focus-tab.css',
	'app.css',
	'lib/themes/css.ts',
	'lib/themes/Preview.svelte'
];
const FLOAT = /(?<![\w-])--shadow-float-[\w-]*/;

it('only the listed files name a float height, and no module sets isolation', () => {
	const named = declarations.filter((d) => !FLOAT_FILES.includes(d.rule.file) && FLOAT.test(`${d.prop} ${d.value}`)).map(show);
	const scripted = filesWhere(FLOAT, script).filter(([f]) => !FLOAT_FILES.includes(f)).map(say);
	expect([...named, ...scripted]).toEqual([]);
	const own = (s: string) => [...s.matchAll(/\.([\w-]+)/g)].some(([, c]) => besideModule.has(c));
	const isolating = eachSelector(rules).filter((r) => subjects(r.selector).some((s) => /\.(?:card|holder|days-card|year-card|side-card)(?![\w-])/.test(s) || own(s)));
	expect(declarationsOf(isolating).filter((d) => d.prop === 'isolation' && bare(d.value) !== 'auto').map(show)).toEqual([]);
});

// (q) A :has() above a selector's subject makes the browser check that ancestor again whenever anything inside it changes
// in a way some :has() might see (a hover, a heading sticking), and restyle what the rest of the selector reaches. With a
// subject that names nothing (* or only :not()), that is the whole subtree: `.main:not(:has(.page-cols)) > :not(…)`
// restyled every element on the page at each scroll step of a long list. So such a subject names a class, an id, an
// attribute or an element; a :has() that only decides a value sets it on its own subject (PageFrame's --left-column).
// Selectors are split at top-level combinators; a parenthesised group (:not(…), :has(…), :is(…)) counts as no name.
const compoundsOf = (alternative: string) => {
	const out: string[] = [];
	let depth = 0;
	let start = 0;
	const s = alternative.replace(STRING, '""').replace(/\[[^\]]*\]/g, '[]');
	for (let i = 0; i < s.length; i++) {
		if (s[i] === '(') depth++;
		else if (s[i] === ')') depth--;
		else if (depth === 0 && /[\s>+~]/.test(s[i])) {
			out.push(s.slice(start, i));
			start = i + 1;
		}
	}
	return [...out, s.slice(start)].filter((c) => c.trim());
};
const namesSomething = (compound: string) => /[.#[]|^[a-z]/i.test(compound.replace(new RegExp(`::?[\\w-]+(?:${PARENS})?`, 'g'), ''));

it('a :has() above a subject never reaches a subject that names nothing', () => {
	const found = eachSelector(rules).filter((r) => {
		const parts = compoundsOf(r.selector);
		return parts.slice(0, -1).some((c) => c.includes(':has(')) && !namesSomething(parts.at(-1) ?? '');
	});
	expect(found.map((r) => `${r.file}:${lineOf(r.src, r.decls[0]?.at ?? 0)} ${r.selector}`)).toEqual([]);
});
