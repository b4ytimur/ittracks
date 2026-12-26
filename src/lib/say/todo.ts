// A one-off as someone would type it: "call the dentist fri 15:00", "return the parcel by 18 Jan", "passport someday".
// Reads the day and the time, in English and German, and leaves the rest as the to-do's words. Like the habit box
// (read.ts), what it doesn't understand stays in the words, and so does what stands in quotes: nothing typed is lost. A day is only read where it can't
// be part of what is meant: "tomorrow" anywhere, a weekday or a date at the start or the end, or after "on" or "by".
import { addDays, weekday, weekStart, type ISODate } from '../engine/dates';
import { firstDay, type Repeat } from '../todos';

export interface SaidTodo {
	text: string;
	/** All of it as it was typed, for when nothing in it was about when. */
	whole: string;
	/** The day it is for; null when none was said. */
	date: ISODate | null;
	/** By that day, not on it: "by Friday"; "before Friday" is by the day before. */
	by: boolean;
	/** HH:MM */
	time: string | null;
	/** Said to be for no day in particular ("someday"). */
	someday: boolean;
	/** Said to come back: "every Sunday", "monthly". Its date is then the first of its days, today too. */
	repeat: Repeat | null;
	/** Things to tick inside it, said after a colon: "Packing: socks, charger". */
	items: string[];
}

// Monday is 0, as everywhere in the app. The short ones that are words of their own ("so", "do", "mi", "sun", "sat") are
// only read as days at the end of what is typed.
const DAYS: [string, number][] = [
	['monday|mon|montag|mo', 0],
	['tuesday|tues|tue|dienstag|di', 1],
	['wednesday|wed|mittwoch|mi', 2],
	['thursday|thurs|thur|thu|donnerstag|do', 3],
	['friday|fri|freitag|fr', 4],
	['saturday|sat|samstag|sonnabend|sa', 5],
	['sunday|sun|sonntag|so', 6]
];
const ALL = DAYS.map(([w]) => w).join('|');
const LONG = DAYS.map(([w]) => w.split('|').filter((x) => x.endsWith('day') || x.endsWith('tag') || x === 'sonnabend' || x === 'mittwoch').join('|')).join('|');
const dayOf = (w: string) => DAYS.find(([ws]) => ws.split('|').includes(w.toLowerCase()))![1];

const MONTHS = ['jan|january|januar|jänner', 'feb|february|februar', 'mar|march|mär|märz', 'apr|april', 'may|mai', 'jun|june|juni', 'jul|july|juli', 'aug|august', 'sep|sept|september', 'oct|october|okt|oktober', 'nov|november', 'dec|december|dez|dezember'];
const MONTH = MONTHS.join('|');
const monthOf = (w: string) => MONTHS.findIndex((ws) => ws.split('|').includes(w.toLowerCase())) + 1;

const NUMBERS: Record<string, number> = { a: 1, an: 1, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, ein: 1, eine: 1, einem: 1, einer: 1, zwei: 2, drei: 3, vier: 4, fünf: 5, sechs: 6, sieben: 7 };
const HOURS: Record<string, string> = { one: '1', two: '2', three: '3', four: '4', five: '5', six: '6', seven: '7', eight: '8', nine: '9', ten: '10', eleven: '11', twelve: '12', noon: '12:00', midday: '12:00', eins: '1', zwei: '2', drei: '3', vier: '4', fünf: '5', sechs: '6', sieben: '7', acht: '8', neun: '9', zehn: '10', elf: '11', zwölf: '12' };
const NUM = `\\d{1,3}|${Object.keys(NUMBERS).join('|')}`;
const num = (s: string) => NUMBERS[s.toLowerCase()] ?? Number(s);

/** A word on its own: a letter, a digit, an apostrophe or a hyphen beside it makes it part of another ("tomorrow's"). */
const PRE = '(?<![\\p{L}\\d\'’-])';
const POST = '(?![\\p{L}\\d\'’-])';
/** What can lead into a day. "for" and "für" stay in the words, as what is meant can be about that day: "book a table for Friday". */
const INTO = '(?:(?:due(?: on| by)?|on|by|until|till|before|am|bis(?: zum)?|vor(?: dem)?) )';
const BY = /^\s*(?:due|by|until|till|before|bis|vor)\s/i;
const BEFORE = /^\s*(?:before|vor)\s/i;

const real = (y: number, m: number, d: number): ISODate | null => {
	const at = new Date(Date.UTC(y, m - 1, d));
	return at.getUTCMonth() === m - 1 && at.getUTCDate() === d ? at.toISOString().slice(0, 10) : null;
};
/** A day and month with no year: the next one there is, from today on. */
const coming = (m: number, d: number, today: ISODate): ISODate | null => {
	const y = Number(today.slice(0, 4));
	const now = real(y, m, d);
	return now && now >= today ? now : real(y + 1, m, d);
};
const year = (s: string) => (s.length === 2 ? 2000 + Number(s) : Number(s));

const tidy = (s: string) =>
	s
		.replace(/\s+/g, ' ')
		.replace(/\s+([,.;:!?])/g, '$1')
		.replace(/^[\s,;:·–-]+|[\s,;:·–-]+$/g, '')
		.trim();

/** The first letter large, as a name is. */
export const upper = (s: string) => (s.charAt(0).toUpperCase() + s.slice(1)).slice(0, 200);
/** Several lines typed as one: "eggs, milk, bread". */
export const readLines = (typed: string): string[] => {
	const l = typed.split(/[,;\n]/).map(tidy).filter(Boolean);
	// The last of a row said with "and" is two: "bread, cheese and olives". With no comma it may be one thing: "mac and cheese".
	const last = l.length > 1 ? tidy(l.at(-1)!.replace(/^(?:and|und)\s+/i, '')).split(/\s+(?:and|und)\s+/i) : [];
	return (last.length ? [...l.slice(0, -1), ...(last.length === 2 ? last : [last.join(' and ')])] : l).map(upper);
};

/** `clock`: the time it is (HH:MM), if today is the day by it: what is said for an earlier time is for the next day. */
export function readTodo(typed: string, today: ISODate, clock: string | null = null): SaidTodo {
	// Two things and more after a colon make a list; its name can say when. A time's colon has digits round it.
	const list = /^([^:]{2,80}[^:\d]):\s*(.+)$/s.exec(typed.trim());
	const items = list ? readLines(list[2]) : [];
	return items.length > 1 ? { ...readOne(list![1], today, clock), items } : readOne(typed, today, clock);
}

function readOne(typed: string, today: ISODate, now: string | null): SaidTodo {
	// What stands in quotes is a name: it is out of sight while the rest is read.
	const names: string[] = [];
	const hide = (q: string) => String.fromCharCode(0xe100 + names.push(q) - 1);
	const back = (t: string) => t.replace(/[\uE100-\uE1FF]/g, (c) => names[c.charCodeAt(0) - 0xe100] ?? '');
	const r = readWords(tidy(typed).replace(/"[^"]+"|“[^”]+”|„[^“”]+[“”]|«[^»]+»/g, hide), today, now);
	return { ...r, text: upper(back(r.text)), whole: upper(back(r.whole)) };
}

// A part of the day beside its day: "Monday morning", "tomorrow evening", "Montag früh". With a name's capital it is a name's.
const PARTS: [RegExp, 'am' | 'pm', string][] = [
	[/^(?:morning)$/, 'am', 'in the morning'],
	[/^(?:afternoon)$/, 'pm', 'in the afternoon'],
	[/^(?:evening)$/, 'pm', 'in the evening'],
	[/^(?:night)$/, 'pm', 'at night'],
	[/^(?:früh|morgen|vormittag)$/i, 'am', 'am Morgen'],
	[/^(?:nachmittag)$/i, 'pm', 'am Nachmittag'],
	[/^(?:abend|nacht)$/i, 'pm', 'am Abend']
];
const PART = 'morning|afternoon|evening|night|[Ff]rüh|[Mm]orgen|[Vv]ormittag|[Nn]achmittag|[Aa]bend|[Nn]acht';
const TODAY_WORD = 'today|this|heute';
const caseless = (src: string) => src.replace(/[a-zäöü]/g, (c) => `[${c}${c.toUpperCase()}]`);
const BESIDE = new RegExp(`${PRE}(${caseless(`${ALL}|day|weekday|tomorrow|tmrw|tmr|morgen|übermorgen|${TODAY_WORD}`)})s?,? (${PART})${POST}`, 'u');
const APART = new RegExp(`${PRE}(?:in the (morning|afternoon|evening)|at (night)|am ([Mm]orgen|[Vv]ormittag|[Nn]achmittag|[Aa]bend))${POST}`, 'u');
const MORNINGS = new RegExp(`${PRE}(${caseless(LONG)}) (morning|afternoon|evening|night)s${POST}`, 'gu');
/** The half of the day a word for tonight, or for every day at its time, puts a time in. */
const LATE = new RegExp(`${PRE}(?:tonight|(?:every|each) ?(?:evening|night)|nightly|jeden abend)${POST}`, 'iu');
const EARLY = new RegExp(`${PRE}(?:(?:every|each) ?morning|jeden morgen)${POST}`, 'iu');

function readWords(said: string, today: ISODate, now: string | null): SaidTodo {
	const whole = tidy(said);
	const plain = (part?: 'am' | 'pm') => readParts(whole, whole, today, now, part);
	// "Tuesday mornings" are the mornings of Tuesdays.
	const typed = whole.replace(MORNINGS, '$1s $2');
	const beside = BESIDE.exec(typed);
	const m = beside ?? APART.exec(typed);
	if (!m) return plain(LATE.test(whole) ? 'pm' : EARLY.test(whole) ? 'am' : undefined);
	const word = beside ? m[2] : (m[1] ?? m[2] ?? m[3]);
	const [, half, words] = PARTS.find(([re]) => re.test(word))!;
	const isToday = !!beside && new RegExp(`^(?:${TODAY_WORD})$`, 'i').test(m[1]);
	// Read without it, "this" standing for today. If its day then is no day but a name's, or no day or time was said at all, it is a word like the others.
	const without = `${typed.slice(0, m.index)}${beside ? (isToday ? 'today' : m[0].slice(0, -word.length)) : ''}${typed.slice(m.index + m[0].length)}`;
	const r = readParts(tidy(without), whole, today, now, half);
	if (beside && !isToday ? new RegExp(`${PRE}${m[1]}`, 'iu').test(r.text) || !(r.date || r.repeat) : !(r.date || r.time)) return plain();
	// With no time beside it, it is the only word on when in that day, so it stays; today's To-dos are for today anyway.
	return r.time || isToday || r.text === upper(tidy(without)) ? r : { ...r, text: upper(`${r.text} ${words}`) };
}

function readParts(typed: string, whole: string, today: ISODate, now: string | null, part?: 'am' | 'pm'): SaidTodo {
	/** Nothing read: all of it is the to-do. */
	const asTyped = (): SaidTodo => ({ text: upper(whole), whole, date: null, by: false, time: null, someday: false, repeat: null, items: [] });
	let rest = ` ${typed} `;
	const out: SaidTodo = { text: '', whole, date: null, by: false, time: null, someday: false, repeat: null, items: [] };
	const take = (re: RegExp): RegExpExecArray | null => {
		const m = re.exec(rest);
		if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)} `;
		return m;
	};

	const at = (src: string) => new RegExp(`${PRE}(?:${src})${POST}`, 'iu');
	let m: RegExpExecArray | null;

	// ----- how it comes back, wherever it is said: "every" is about nothing else -----
	const WD = `(?:${ALL})`;
	/** The weekday a repeat counts its weeks from: "every second Tuesday". */
	let from: number | null = null;
	if ((m = take(at(`(?:every|each|jeden) (?:(other|second|2nd|zweiten|2\\.)|(?:third|3rd|dritten|3\\.)|(fourth|4th|vierten|4\\.)) (${WD})(?! (?:of|in|im|des) )`)))) {
		from = dayOf(m[3]);
		out.repeat = { kind: 'every', every: m[1] ? 14 : m[2] ? 28 : 21 };
	} else if ((m = take(at(`(?:on the |the )?(\\d{1,2})(?:st|nd|rd|th) (?:of )?(?:every|each) month|(?:every|each) (\\d{1,2})(?:st|nd|rd|th)(?: of the month)?(?! ${WD}${POST})|(?:jeden|am) (\\d{1,2})\\. (?:jeden|des|im) monats?|(?:(?:every|each) month|monthly),? (?:on )?(?:the )?(\\d{1,2})(?:st|nd|rd|th)?(?! ?(?:of )?(?:${MONTH})${POST})|(?:jeden monat|monatlich) am (\\d{1,2})\\.?`)))) {
		const day = Number(m[1] ?? m[2] ?? m[3] ?? m[4] ?? m[5]);
		if (day >= 1 && day <= 31) out.repeat = { kind: 'month', day };
	} else if ((m = take(at(`(?:every|each|jeden|jede|immer) (${WD}s?(?:(?: ?[,/&+] ?| and | und )${WD}s?)*)`)))) {
		const days = [...new Set((m[1].toLowerCase().match(/\p{L}+/gu) ?? []).flatMap((w) => DAYS.filter(([ws]) => ws.split('|').some((x) => x === w || `${x}s` === w)).map(([, d]) => d)))].sort();
		out.repeat = { kind: 'days', days };
	} else if ((m = take(at(`on (${LONG})s`)) ?? take(new RegExp(`^\\s+(${LONG})s${POST}|${PRE}(${LONG})s[.!]?\\s*$`, 'iu')))) out.repeat = { kind: 'days', days: [dayOf(m[1] ?? m[2])] };
	else if (take(at('(?:every|each) (?:weekday|workday|working day)|(?:on )?weekdays|werktags'))) out.repeat = { kind: 'days', days: [0, 1, 2, 3, 4] };
	else if (take(at('(?:every|each) weekend|jedes wochenende'))) out.repeat = { kind: 'days', days: [5] };
	else if (take(at('(?:every (?:other|second) week|every fortnight|fortnightly|jede zweite woche|alle 14 tage)'))) out.repeat = { kind: 'every', every: 14 };
	else if (take(at('(?:every (?:other|second) day|jeden zweiten tag)'))) out.repeat = { kind: 'every', every: 2 };
	else if ((m = take(at(`(?:every|alle) (${NUM}) (days|weeks|tage|wochen)`)))) out.repeat = { kind: 'every', every: Math.max(1, Math.min(365, num(m[1]) * (/^w/i.test(m[2]) ? 7 : 1))) };
	else if (take(at('(?:every|each) week|weekly|jede woche|wöchentlich'))) out.repeat = { kind: 'every', every: 7 };
	else if (take(at('(?:every|each) year|yearly|annually|jedes jahr|jährlich'))) out.repeat = { kind: 'year', month: Number(today.slice(5, 7)), day: Number(today.slice(8)) };
	else if (take(at('(?:every|each) month|monthly|jeden monat|monatlich'))) out.repeat = { kind: 'month', day: Number(today.slice(8)) };
	else if (take(at('(?:every|each) ?(?:day|morning|evening|night)|daily|nightly|(?:jeden) (?:tag|morgen|abend)|täglich'))) out.repeat = { kind: 'every', every: 1 };

	// ----- the time, next: what is left then starts or ends with its day -----
	const clock = (h: string, min: string | undefined, half: string | undefined): string | null => {
		const am = /^a/i.test(half ?? '');
		const pm = /^p/i.test(half ?? '');
		if (Number(h) > (am || pm ? 12 : 23) || ((am || pm) && Number(h) === 0)) return null;
		const hour = (Number(h) % (am || pm ? 12 : 24)) + (pm ? 12 : 0);
		return `${String(hour).padStart(2, '0')}:${min ?? '00'}`;
	};
	// "at ten", "at noon": the hour as a word, only after "at" and where nothing it could count follows ("at two shops").
	rest = rest.replace(new RegExp(`${PRE}(at|um) (${Object.keys(HOURS).join('|')})(?= ?(?:am|pm|uhr|o'clock|[.!]|$)|\\s*$| (?:on |tomorrow|today|every |${LONG}))(?: o'clock)?`, 'iu'), (_, w: string, h: string) => `${w} ${HOURS[h.toLowerCase()]}`);
	// "before 5pm" stays in the words: at five it would be too late.
	const TIME = new RegExp(`${PRE}(?<!(?:before|vor) )(?:(?:(?:at |um )?(?:around|about|gegen|ca\\.?)|at|by|from|um|ab|bis|@) ?)?(?:(\\d{1,2}):([0-5]\\d)(?: ?(am|pm|a\\.m\\.|p\\.m\\.|uhr))?|(\\d{1,2}) ?(am|pm|a\\.m\\.|p\\.m\\.|uhr)|(?<=(?:at|um|@) ?)(\\d{1,2}))(?![\\p{L}\\d'’]|[.,:/-]\\d| ?[€$£%])`, 'iu');
	const t = TIME.exec(rest);
	// "at 21 Main Street" is a place: a number alone is a time only at the end or before a small word or a day.
	const next = t?.[6] ? /^ ?(\p{L}+)/u.exec(rest.slice(t.index + t[0].length))?.[1] : undefined;
	if (t && !(next && /^\p{Lu}/u.test(next) && !new RegExp(`^(?:${ALL})$`, 'iu').test(next))) {
		// "at 3" is the afternoon: nothing on a list is for three in the morning unless it says so.
		const bare = t[6];
		const hour = Number(t[1] ?? t[4] ?? bare);
		const half = t[3] ?? t[5];
		// "At nine" in the evening is 21:00; "at 9" beside no part of the day is the morning's.
		const named = !/^[ap]/i.test(half ?? '') && part === 'pm' && hour > 0 && hour < 12 ? 'pm' : half;
		const said = clock(t[1] ?? t[4] ?? bare, t[2], named ?? (bare && !part && Number(bare) >= 1 && Number(bare) <= 6 && !/um /i.test(t[0]) ? 'pm' : undefined));
		if (said) {
			take(TIME);
			out.time = said;
		}
	}

	// ----- the day -----
	/** At the start or the end of what is left, or after "on" or "by" anywhere. */
	const into = out.repeat ? INTO.replace('(?:due', '(?:from|starting(?: on| from)?|beginning(?: on)?|ab(?: dem)?|due') : INTO;
	const edge = (src: string) => [new RegExp(`^\\s+${into}?(?:${src})${POST}`, 'iu'), new RegExp(`(?<!(?:for|für) )${PRE}${into}?(?:${src})[.!]?\\s*$`, 'iu'), new RegExp(`${PRE}${into}(?:${src})${POST}`, 'iu')];
	/** What was read as the day, with what led into it. */
	let led = '';
	const takeEdge = (src: string) => {
		for (const re of edge(src)) {
			const m = re.exec(rest);
			// Alone it is the to-do itself: "Friday" says what to call it, and nothing about when.
			if (m && tidy(rest.replace(m[0], ' '))) {
				led = m[0];
				return take(re);
			}
		}
		return null;
	};
	m = null;
	const wd = weekday(today);
	/** Every regex below has its groups counted from 1. */
	const later = at('(?:the )?day after tomorrow|übermorgen');
	// "The Day After Tomorrow" is a film.
	if (!/Day After/.test(rest) && take(later)) out.date = addDays(today, 2);
	else if (!/Day After/.test(rest) && takeEdge('tomorrow|tmrw|tmr|morgen')) out.date = addDays(today, 1);
	else if (!/Day After/.test(rest) && take(at('tomorrow'))) out.date = addDays(today, 1);
	else if (takeEdge('today|tonight|this evening|heute(?: abend)?')) out.date = today;
	else if (takeEdge('some ?day|one day|irgendwann|eines tages')) out.someday = true;
	else if ((m = takeEdge(`in (${NUM}) (days?|weeks?|months?|tag(?:en)?|wochen?|monat(?:en)?)`))) {
		const n = Math.min(999, num(m[1]));
		if (/^m/i.test(m[2])) {
			const [y, mo, d] = today.split('-').map(Number);
			const last = new Date(Date.UTC(y, mo + n, 0)).getUTCDate();
			out.date = new Date(Date.UTC(y, mo - 1 + n, Math.min(d, last))).toISOString().slice(0, 10);
		} else out.date = addDays(today, n * (/^w/i.test(m[2]) ? 7 : 1));
	} else if (takeEdge('next week|nächste woche')) out.date = addDays(weekStart(today), 7);
	else if (takeEdge('(?:this|the|at the|on the) weekend|(?:am |dieses )wochenende')) out.date = wd >= 5 ? today : addDays(weekStart(today), 5);
	else if ((m = takeEdge('(\\d{4})-(\\d{2})-(\\d{2})')) && (out.date = real(Number(m[1]), Number(m[2]), Number(m[3])))) void 0;
	else if ((m = takeEdge(`(?:(?:${ALL})\\.?,? )?(?:the )?(\\d{1,2})(?:st|nd|rd|th|\\.)? (?:of )?(${MONTH})\\.?(?:,? (\\d{4}))?`))) out.date = m[3] ? real(Number(m[3]), monthOf(m[2]), Number(m[1])) : coming(monthOf(m[2]), Number(m[1]), today);
	else if ((m = takeEdge(`(?:(?:${ALL})\\.?,? )?(${MONTH})\\.? (\\d{1,2})(?:st|nd|rd|th)?(?:,? (\\d{4}))?`))) out.date = m[3] ? real(Number(m[3]), monthOf(m[1]), Number(m[2])) : coming(monthOf(m[1]), Number(m[2]), today);
	else if ((m = takeEdge('(\\d{1,2})\\.(\\d{1,2})\\.(\\d{4}|\\d{2})?'))) out.date = m[3] ? real(year(m[3]), Number(m[2]), Number(m[1])) : coming(Number(m[2]), Number(m[1]), today);
	else if ((m = takeEdge(`(?<!['’]s )(?:(?:${ALL})\\.?,? )?(?:the )?([12]?\\d|3[01])(?:st|nd|rd|th)`))) {
		// "the 30th": of this month, or of the next one that has it.
		const [y, mo] = today.split('-').map(Number);
		for (let i = 0; i < 3 && !(out.date && out.date >= today); i++) out.date = real(y + Math.floor((mo - 1 + i) / 12), ((mo - 1 + i) % 12) + 1, Number(m[1]));
	} else if ((m = takeEdge(`(?:next|nächsten?) (${ALL})\\.?`))) out.date = addDays(weekStart(today), 7 + dayOf(m[1]));
	else if ((m = takeEdge(`(?:(?:this|coming|diesen|kommenden) )?(${LONG})`) ?? endDay())) {
		// The next one, never today: on a Friday, "Friday" is a week away, and "today" says today.
		out.date = addDays(today, ((dayOf(m[1]) - wd + 6) % 7) + 1);
	}

	/** A short name of a day, only as the last word: "so" and "do" mean something else anywhere before it. */
	function endDay() {
		const re = new RegExp(`(?<!(?:for|für) )${PRE}${into}?(${ALL})\\.?\\s*$`, 'iu');
		const f = re.exec(rest);
		if (!f || !tidy(rest.slice(0, f.index))) return null;
		led = f[0];
		return take(re);
	}

	// A date that can't be ("31 Feb") was taken out for nothing: all of it stays as it was typed.
	if (m && !out.date) return asTyped();
	if (out.repeat) {
		out.someday = false;
		// Said with a day, that is its first; a month then goes by that day.
		if (out.date && out.repeat.kind === 'month') out.repeat = { kind: 'month', day: Number(out.date.slice(8)) };
		if (out.date && out.repeat.kind === 'year') out.repeat = { kind: 'year', month: Number(out.date.slice(5, 7)), day: Number(out.date.slice(8)) };
		if (out.repeat.kind === 'every') {
			const { every } = out.repeat;
			let start = out.date ?? today;
			// "From 5 January" said on the 14th is the one just gone, not next year's: it goes on from there.
			if (start > addDays(today, 183)) {
				const [y, mo, d] = start.split('-').map(Number);
				start = real(y - 1, mo, d) ?? start;
			}
			// "Every second Tuesday" counts from a Tuesday, today too.
			if (from !== null) start = addDays(start, (from - weekday(start) + 7) % 7);
			while (start < today) start = addDays(start, every);
			out.date = start;
		} else out.date = firstDay(out.repeat, out.date ?? today);
	}
	// A time is of a day: with none said it is today's, or tomorrow's once it has gone by. What repeats starts on its next day.
	const gone = !!out.time && !!now && out.time <= now;
	if (out.time && !out.date) {
		out.date = gone ? addDays(today, 1) : today;
		out.someday = false;
	} else if (gone && out.date === today && out.repeat && !led && !(out.repeat.kind === 'every' && out.repeat.every > 1)) out.date = firstDay(out.repeat, addDays(today, 1));
	if (out.date && BY.test(led) && !out.repeat) {
		if (BEFORE.test(led)) out.date = out.date > today ? addDays(out.date, -1) : today;
		out.by = true;
	}
	const text = tidy(rest);
	// Only a day and a time: those words are the to-do.
	if (!text) return asTyped();
	out.text = upper(text);
	return out;
}
