// What someone wants to track, as they would say it: "practise scales 10 minutes every weekday in the
// evening". Reads a name, an amount, how often and when, and whether it is something to do, to keep track
// of ("track my mood") or to stop ("less phone in bed"). What it doesn't understand, or reads but can't use
// (a time for something to stop), stays in the name: nothing typed is lost. Units come from the account;
// nothing here knows a kind of tracking.
import { STARTER, type UnitTable } from '../units';
import { listTimes } from '../detail/times';

export type Days = { kind: 'every'; every: number } | { kind: 'days'; days: number[] } | { kind: 'times'; times: number; period: 'week' | 'month' };
export type Part = 'Morning' | 'Afternoon' | 'Evening' | 'Night';
export interface Said {
	name: string;
	amount: number | null;
	unit: string | null;
	days: Days;
	part: Part | null;
	/** HH:MM */
	time: string | null;
	/** Its times after that one, when it is done several times a day ("at 8:00 and 20:00"). */
	more?: string[];
	/** Something to stop. */
	stop: boolean;
	/** Something to keep track of: a number logged, nothing done or missed. */
	track?: boolean;
	/** Something to stop, allowed this many times a day or week ("no more than 3 drinks a week"). */
	limit?: { max: number; period: 'day' | 'week' } | null;
}

// Monday is 0, as everywhere in the app.
const WORKDAYS = [0, 1, 2, 3, 4];
const WEEKEND = [5, 6];
const DAY_WORDS: [string, number][] = [
	['monday|mon|montag|mo', 0],
	['tuesday|tues|tue|dienstag|di', 1],
	['wednesday|wed|mittwoch|mi', 2],
	['thursday|thurs|thur|thu|donnerstag|do', 3],
	['friday|fri|freitag|fr', 4],
	['saturday|sat|samstag|sonnabend|sa', 5],
	['sunday|sun|sonntag|so', 6]
];
const NUMBER_WORDS: Record<string, number> = {};
[
	['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten', 'eleven', 'twelve'],
	['ein', 'zwei', 'drei', 'vier', 'fünf', 'sechs', 'sieben', 'acht', 'neun', 'zehn', 'elf', 'zwölf']
].forEach((list) => list.forEach((w, i) => (NUMBER_WORDS[w] = i + 1)));
Object.assign(NUMBER_WORDS, { eine: 1, einen: 1, einem: 1, a: 1, an: 1 });
const NUM = `(?:\\d+(?:[.,]\\d+)?|${Object.keys(NUMBER_WORDS).filter((w) => w.length > 2).join('|')})`;
const num = (s: string): number => NUMBER_WORDS[s.toLowerCase()] ?? Number(s.replace(',', '.'));

/** "10,000" and "10.000" are ten thousand: groups of three digits after one that isn't a 0. */
const GROUPED = /(?<![\p{L}\d.,])([1-9]\d{0,2})((?:,\d{3})+|(?:\.\d{3})+)(?!\d)/gu;
/** "10k steps": thousands, before a word for what comes in thousands. On its own a k can be kilometres ("run 5k"). */
const THOUSANDS = new RegExp(`(?<![\\p{L}\\d.,])(\\d+(?:[.,]\\d+)?) ?k(?= (?:steps?|words?|characters|calories|kcal|cal|Schritten?|Wörter|Zeichen|Kalorien)(?![\\p{L}]))`, 'giu');
const wholeNumbers = (s: string): string => s.replace(GROUPED, (_, a: string, b: string) => a + b.replace(/[.,]/g, '')).replace(THOUSANDS, (_, n: string) => String(Math.round(num(n) * 1000)));
/** Short units that are one also when your list doesn't have them: "2l water", "1.5 l water", "500 mg". */
const SHORT_UNIT = /^(?:l|ml|cl|dl|g|mg|µg|kcal|cal|kj|oz)$/iu;

/** Several clocks in a row: "at 8 and 20", "8am, 2pm and 8pm", "um 8 und 20 Uhr". Each is an hour, with minutes, with a half or both. */
const CLOCK = '(?:(?:at|um|@) )?\\d{1,2}(?:[:.][0-5]\\d)?(?: ?(?:am|pm|uhr)(?!\\p{L}))?';
const CLOCKS = new RegExp(`(?<![\\p{L}\\d.,:])${CLOCK}(?:(?: ?[,&/+] ?|,? (?:and|und) )${CLOCK})+(?![\\p{L}\\d]|[.,:]\\d)`, 'iu');
/** What can follow a plain hour that ends them: "at 8 and 20 with food", and not "at 7 and 20 push ups". */
const AFTER_CLOCKS = /^\s*(?:$|[,.;(]|(?:every|each|on|for|with|before|after|in|jeden|jede|am|im|an|mit|vor|nach|für)(?!\p{L}))/iu;
/** The times said there, in the order they were; null when they can't all be clocks. */
function clocksIn(said: string, after: string): string[] | null {
	const all = [...said.matchAll(/(at |um |@ )?(\d{1,2})(?:[:.](\d{2}))?(?: ?(am|pm|uhr))?/giu)].map((x) => ({ at: !!x[1], h: Number(x[2]), min: x[3], half: x[4]?.toLowerCase(), zero: x[2].startsWith('0') }));
	// Without "at" each has to look like a clock: "2 and 3" are amounts.
	if (!all[0].at && !all.every((c) => c.half || (c.min && said.includes(':')))) return null;
	const last = all[all.length - 1];
	if (!last.half && !last.min && !AFTER_CLOCKS.test(after)) return null;
	const byHalf = (c: (typeof all)[number]) => c.half === 'am' || c.half === 'pm';
	if (all.some((c) => (byHalf(c) ? c.h < 1 || c.h > 12 : c.h > 23))) return null;
	// Said by the 24-hour clock somewhere, every one of them is what it says.
	const whole = all.some((c) => c.half === 'uhr' || c.zero || (!byHalf(c) && c.h > 12));
	const hours: number[] = [];
	all.forEach((c, i) => {
		let h = c.h;
		// "At 6 and 10 pm": both are. "At 8 and 8", "at 9 and 5": the later one is past noon.
		const half = byHalf(c) ? c.half : !whole && all.slice(i + 1).find((x) => x.half)?.half === 'pm' && c.h < all.slice(i + 1).find((x) => x.half)!.h ? 'pm' : undefined;
		if (half) h = (h % 12) + (half === 'pm' ? 12 : 0);
		else if (!whole && i && h <= hours[i - 1] && h + 12 > hours[i - 1] && h < 12) h += 12;
		hours.push(h);
	});
	return [...new Set(hours.map((h, i) => `${String(h).padStart(2, '0')}:${all[i].min ?? '00'}`))];
}

/** Letters on either side end a word, also ä, ö, ü and ß. */
const word = (src: string) => new RegExp(`(?<![\\p{L}\\d])(?:${src})(?![\\p{L}])`, 'iu');

const PARTS: [string, Part][] = [
	['(?:(?:in|on|during) the |every |each |at )mornings?|mornings|morning(?= *$)|morgens|(?:am|jeden) morgen|vormittags|am vormittag|nach dem aufstehen|after waking up', 'Morning'],
	['(?:(?:in|during) the |every |each )afternoons?|afternoons|afternoon(?= *$)|at (?:noon|midday|lunch)|after lunch|nachmittags|am nachmittag|mittags|am mittag', 'Afternoon'],
	['(?:(?:in|during) the |every |each )evenings?|evenings|evening(?= *$)|after work|after dinner|abends|(?:am|jeden) abend|nach der arbeit|nach dem essen', 'Evening'],
	['at night|(?:every|each) night|nightly|before (?:bed|sleep|going to bed)|nachts|in der nacht|vor dem (?:schlafen(?:gehen)?|einschlafen|bett)', 'Night']
];

const tidy = (s: string) =>
	s
		.replace(/\s+/g, ' ')
		.replace(/\s+([,.;])/g, '$1')
		.replace(/^[\s,.;:·–-]+|[\s,.;:·–-]+$/g, '')
		.trim();
const upper = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** Words that belong to what was taken out and mean nothing on their own. */
const LOOSE_END = /(?:\s+(?:for|of|at|on|um|am|von|für|à|etwa|about|per|pro|je))+$/iu;
const LOOSE_START = /^(?:(?:for|of|at|on|um|am|von|für|à|etwa|about|to)\s+)+/iu;

/** Said as something to stop: first ("less phone in bed", "kein Zucker"), or last ("Rauchen aufhören", "naschen nicht mehr"). */
const STOP_FIRST = /^\s*(?:i want to |ich (?:will|möchte) )?(?:stop|quit|give up|no more|avoid|don['’]?t|do not|(?:less|fewer)(?! than)|cut (?:down|back) on|aufhören (?:mit|zu)|schluss mit|kein(?:e|en)?|nicht mehr|weniger(?! als)|verzicht auf|no)(?= )/iu;
const STOP_LAST = / (?:aufhören|abgewöhnen|aufgeben) *$/iu;
const WANT = '\\s*(?:i want to |ich (?:will|möchte) )?';
/** A most, before its number: "no more than", "at most". The verb before it is no part of the name: "drink no more than 2 beers". */
const MOST = '(?:no more than|not more than|never more than|at most|up to|max(?:imum)?\\.?(?: of)?|höchstens|maximal|nicht mehr als|bis zu)';
const TAKES = '(?:(?:stay|drink|have|eat|smoke|trinke[n]?|esse[n]?|rauche[n]?) )?';
/** Said as a limit on something to stop: "no more than 3 drinks a week", "at most 2 coffees", "cut down to 5 a day". */
const LIMIT = new RegExp(`^${WANT}(?:${TAKES}${MOST}|cut (?:down|back) to) (${NUM})(?= )`, 'iu');
const STOP_NOT = / nicht mehr(?= |$)/iu;
/** What a limit runs for, or nothing after it. */
const PERIOD = `(?:a|per|each|every|pro|am|die|in der|jede[n]?) (?:day|week|month|tag|woche|monat)\\b|(?:daily|weekly|täglich)\\b`;
/** What is counted, when a limit names it after its number: "to 2 cups a day", "to 3 drinks a week". One of them is one to log. */
const COUNTED = '(?:cups?|glass(?:es)?|drinks?|cans?|bottles?|pieces?|servings?|times|Tassen?|Gl(?:as|äser)|Flaschen?|Dosen?|Stück|Mal)';
const EACH = `(?: ${COUNTED})?`;
const LOWER = '(?:limit|cut|reduce|lower|keep|begrenze|beschränke|reduziere)';
/** The same limit with what it is for said first: "limit coffee to 2 a day", "coffee max 2 a day". */
const LIMIT_AFTER = [
	new RegExp(`^${WANT}${LOWER} (?!down |back )(.+?) (?:to|at|auf)(?: ${MOST})? (${NUM})${EACH}(?= )(?=\\s*(?:${PERIOD}|$))(.*)$`, 'iu'),
	new RegExp(`^\\s*(?!${TAKES}${MOST})(.+?),? ${MOST} (${NUM})${EACH}(?= )(?=\\s*(?:${PERIOD}|$))(.*)$`, 'iu')
];
/** And with the limit last: "2 coffees a day max", "coffee 2 a day max". */
const LIMIT_LAST = new RegExp(`^${WANT}(${NUM}) (.+?),? (?:max(?:imum)?|at most|tops|höchstens|maximal)\\.?\\s*$`, 'iu');
const LIMIT_BETWEEN = new RegExp(`^\\s*(?!${TAKES}${MOST})(\\D+?),? (${NUM})${EACH} (${PERIOD}),? (?:max(?:imum)?|at most|tops|höchstens|maximal)\\.?\\s*$`, 'iu');
/** Less than a number, which is a most of one less: "fewer than 3 coffees a day", "keep coffee under 3 a day". */
const BELOW = '(?:(?:less|fewer|weniger) (?:than|als)|under|below|unter)';
const LESS_THAN = new RegExp(`^${WANT}${TAKES}${BELOW} (${NUM}) (\\S+)`, 'iu');
const KEEP_BELOW = new RegExp(`^${WANT}${LOWER} (.+?) ${BELOW} (${NUM})${EACH}(?= )(?=\\s*(?:${PERIOD}|$))(.*)$`, 'iu');
/** "Limit coffee to 2 a day" and "fewer than 3 coffees a day" as "at most 2 coffee(s) a day", which is read below. */
function limitFirst(text: string, units: UnitTable): string {
	const most = (n: number, what: string) => (n > 0 ? ` at most ${n} ${what} ` : ` no ${what} `);
	const under = KEEP_BELOW.exec(text);
	if (under && Number.isInteger(num(under[2]))) return most(num(under[2]) - 1, `${under[1].trim()} ${under[3].trim()}`);
	for (const re of LIMIT_AFTER) {
		const m = re.exec(text);
		if (m) return ` at most ${m[2]} ${m[1].trim()} ${m[3].trim()} `;
	}
	const last = LIMIT_LAST.exec(text);
	if (last && !amountOf(last[2], units)) return ` at most ${last[1]} ${last[2].trim()} `;
	const between = LIMIT_BETWEEN.exec(text);
	if (between) return ` at most ${between[2]} ${between[1].trim()} ${between[3].trim()} `;
	const m = LESS_THAN.exec(text);
	const n = m && num(m[1]);
	return m && n && Number.isInteger(n) && n <= COUNTABLE && !units.find(m[2]) ? most(n - 1, text.slice(m.index + m[0].length - m[2].length).trim()) : text;
}
/** More than this isn't counted one by one ("under 2000 calories a day"): such a limit is a name too. */
const COUNTABLE = 100;
/** Whether a number's next word is a unit it is measured in ("30 min of TikTok"), and not what is counted ("3 beers"). */
const amountOf = (after: string, units: UnitTable) => !!units.find(/^\S+/.exec(after.trim())?.[0] ?? '') && !new RegExp(`^${COUNTED}(?= |$)`, 'iu').test(after.trim());
/** A limit on an amount, which a habit to stop doesn't count: "less than 1 hour of TikTok", "limit screen time to 30 min". It is its name. */
const STOP_WHOLE = new RegExp(`^${WANT}(?:(?:${TAKES}(?:${BELOW}|${MOST})) ${NUM} |${LOWER} .+ (?:to|at|auf|${BELOW}) ${NUM} )`, 'iu');

export function readHabit(text: string, units: UnitTable): Said {
	let rest = ` ${wholeNumbers(text.replace(/[“”"„]/g, '').replace(/\s+/g, ' ').trim())} `;
	const out: Said = { name: '', amount: null, unit: null, days: { kind: 'every', every: 1 }, part: null, time: null, stop: false, track: false, limit: null };
	/** Take the first match out of what is left. */
	const take = (re: RegExp): RegExpExecArray | null => {
		const m = re.exec(rest);
		if (m) rest = `${rest.slice(0, m.index)} ${rest.slice(m.index + m[0].length)}`;
		return m;
	};

	// ----- a limit, before its period is read as how often -----
	if (!LIMIT.test(rest)) rest = limitFirst(rest, units);
	const said = LIMIT.exec(rest);
	const limitSaid = said && num(said[1]) <= COUNTABLE && !amountOf(rest.slice(said.index + said[0].length), units) ? said : null;
	if (limitSaid) rest = ` ${rest.slice(limitSaid.index + limitSaid[0].length)}`;

	// ----- how often -----
	const times = (n: string, period: string): void => void (out.days = { kind: 'times', times: Math.min(31, Math.max(1, Math.round(num(n)))), period: /mon/i.test(period) ? 'month' : 'week' });
	let m: RegExpExecArray | null;
	const PER = '(?:a|per|each|every|pro|die|in der|im|jede)';
	const ONCE: Record<string, number> = { once: 1, einmal: 1, twice: 2, zweimal: 2, thrice: 3, dreimal: 3, viermal: 4, fünfmal: 5, sechsmal: 6 };
	/** "3 times a day": every day, done that many times. */
	let perDay = 0;
	/** Its words, for the name when the times aren't what is counted. */
	let perDaySaid = '';
	if ((m = take(word(`(${NUM}) ?(?:x|×|times|mal) ?(?:a|per|each|every|pro|am|jeden) (?:day|tag)`)))) perDay = Math.min(99, Math.max(1, Math.round(num(m[1]))));
	else if ((m = take(word(`(once|twice|thrice|einmal|zweimal|dreimal|viermal|fünfmal|sechsmal) (?:a|per|each|every|pro|am|jeden) (?:day|tag)`)))) perDay = ONCE[m[1].toLowerCase()];
	if (perDay) {
		out.days = { kind: 'every', every: 1 };
		perDaySaid = m![0].trim();
	} else if ((m = take(word(`(${NUM}) ?(?:x|×|times?|mal|days?|tage?) ?${PER} (week|month|woche|monat)`)))) times(m[1], m[2]);
	else if ((m = take(word(`(once|twice|thrice|einmal|zweimal|dreimal|viermal|fünfmal|sechsmal) ${PER} (week|month|woche|monat)`))))
		times(String(ONCE[m[1].toLowerCase()]), m[2]);
	else if ((m = take(word(`(?:every|alle) (${NUM}) (?:days|tage)`)))) out.days = { kind: 'every', every: Math.min(365, Math.max(1, Math.round(num(m[1])))) };
	else if ((m = take(word(`(?:every|alle) (${NUM}) (?:weeks|wochen)`)))) out.days = { kind: 'every', every: Math.min(52, Math.max(1, Math.round(num(m[1])))) * 7 };
	else if (take(word('(?:every |each )?fortnight|fortnightly|alle zwei wochen|alle 14 tage'))) out.days = { kind: 'every', every: 14 };
	else if (take(word('every (?:other|second) day|jeden zweiten tag'))) out.days = { kind: 'every', every: 2 };
	else if (take(word('every (?:other|second) week|jede zweite woche'))) out.days = { kind: 'every', every: 14 };
	else if (take(word('(?:on |every |each )?(?:weekdays?|workdays?|working days?)|werktags|an (?:werktagen|wochentagen)|unter der woche'))) out.days = { kind: 'days', days: WORKDAYS };
	else if (take(word('(?:on |at |every )?(?:the )?weekends?|(?:am|jedes) wochenende'))) out.days = { kind: 'days', days: WEEKEND };
	else if (take(word('every ?day|(?:a|per|each) day|daily|jeden tag|pro tag|am tag|täglich'))) out.days = { kind: 'every', every: 1 };
	else {
		// Named days: "on Mon, Wed and Fri", "montags", "every Sunday". The two-letter ones only in a list or after a word that asks for a day.
		const one = DAY_WORDS.map(([w]) => w).join('|');
		// After a space alone, only a name that can't be another word: "Tue Thu Sat", not "Monday sun salutation".
		const spaced = DAY_WORDS.map(([w]) => w.split('|').filter((x) => x.length > 2 && x !== 'sun').join('|')).join('|');
		const list = word(`(?:(?:on|every|each|am|an|jeden|immer) )?(?:${one})s?\\.?(?:(?: ?[,/&+] ?| and | und )(?:${one})s?\\.?| (?:${spaced})s?\\.?(?![\\p{L}]))*`);
		const found = list.exec(rest);
		const short = found && /^(?:mo|di|mi|do|fr|sa|so|sun|sat|mon|wed)\.?$/i.test(found[0].trim());
		if (found && !short) {
			take(list);
			const days = new Set<number>();
			for (const w of found[0].toLowerCase().match(/\p{L}+/gu) ?? []) {
				const d = DAY_WORDS.find(([ws]) => ws.split('|').some((x) => x === w || `${x}s` === w));
				if (d) days.add(d[1]);
			}
			out.days = { kind: 'days', days: [...days].sort() };
		} else if (take(word('weekly|once a week|(?:a|per|each|every) week|wöchentlich|jede woche|pro woche'))) out.days = { kind: 'times', times: 1, period: 'week' };
		else if (take(word('monthly|(?:a|per|each|every) month|monatlich|jeden monat|pro monat|im monat'))) out.days = { kind: 'times', times: 1, period: 'month' };
	}

	// ----- when -----
	const clock = (hour: string, min: string | undefined, half: string | undefined): string => {
		const h = (Number(hour) % 24) + (/pm/i.test(half ?? '') && Number(hour) < 12 ? 12 : 0) - (/am/i.test(half ?? '') && Number(hour) === 12 ? 12 : 0);
		return `${String(h).padStart(2, '0')}:${min ?? '00'}`;
	};
	// Several of them, for something done at each: a limit and something to stop have no times.
	const several = !limitSaid && ![STOP_FIRST, STOP_LAST, STOP_NOT, STOP_WHOLE].some((re) => re.test(rest)) ? CLOCKS.exec(rest) : null;
	const clocks = several && clocksIn(several[0], rest.slice(several.index + several[0].length));
	/** Their words, for the name of something to keep track of, which asks once a day. */
	let clocksSaid = '';
	if (clocks) {
		take(CLOCKS);
		out.time = clocks[0];
		if (clocks.length > 1) {
			out.more = clocks.slice(1);
			clocksSaid = several[0].trim();
		}
	}
	/** A time read without "at", for the name if the line turns out to be something to stop, which has no time. */
	let bareSaid = '';
	// "at 7", "um 8 Uhr": a clock that can be, and not "at 70 kg".
	const AT = /(?<![\p{L}\d])(?:at|um|gegen|@) (\d{1,2})(?:[:.](\d{2}))? ?(am|pm|uhr)?(?![\p{L}\d]|[.,]\d)/iu;
	const at = clocks ? null : AT.exec(rest);
	const atNext = at && /^ ?(\p{L}+)/u.exec(rest.slice(at.index + at[0].length))?.[1];
	const atHalf = at?.[3] && !/uhr/i.test(at[3]);
	if (at && Number(at[1]) <= (atHalf ? 12 : 23) && !(atHalf && Number(at[1]) === 0) && !(!at[2] && !at[3] && atNext && (units.find(atNext) || STARTER.find(atNext)))) {
		take(AT);
		out.time = clock(at[1], at[2], at[3]);
	} else if (!clocks && ![STOP_FIRST, STOP_LAST, STOP_NOT].some((re) => re.test(rest))) {
		// A time said without "at": "7:30", "7am", "by 23:00", "after 9pm". Only a clock that can be: 7 am, not 20 am; a number alone stays an amount.
		const bare = /(?<![\p{L}\d.,:])(?:(?:by|before|until|after|bis|vor|nach|ab) )?(\d{1,2})(?::([0-5]\d)(?: ?(am|pm|uhr))?| ?(am|pm|uhr)(?! (?:morgen|abend|mittag|nachmittag|vormittag|tag|wochenende)))(?![\p{L}\d])/iu;
		const b = bare.exec(rest);
		const half = b && (b[3] ?? b[4]);
		if (b && Number(b[1]) <= (half && !/uhr/i.test(half) ? 12 : 23) && !(half && !/uhr/i.test(half) && Number(b[1]) === 0)) {
			take(bare);
			out.time = clock(b[1], b[2], half ?? undefined);
			bareSaid = b[0].trim();
		}
	}
	for (const [src, part] of PARTS) {
		if (!take(word(src))) continue;
		if (!out.time) out.part = part;
		// "before bed every night": both say the night.
		while (take(word(src)));
		break;
	}
	take(word('today|heute'));

	// ----- something to stop -----
	if (limitSaid) {
		out.stop = true;
		const max = Math.min(1000, Math.max(0, Math.floor(num(limitSaid[1]))));
		const d = out.days;
		const period = d.kind === 'every' && d.every === 1 ? 'day' : d.kind === 'times' && d.times === 1 && d.period === 'week' ? 'week' : null;
		// A day, unless a week is said. A limit a month, or on some days, isn't one a habit keeps: its words stay in the name.
		if (period) out.limit = { max, period };
		else rest = `${rest} ${limitSaid[0].trim()} ${daysWords(d)} `;
		if (bareSaid) {
			rest = `${rest} ${bareSaid} `;
			out.time = null;
		}
	} else if (STOP_WHOLE.test(rest) || take(STOP_FIRST) || take(STOP_LAST) || take(STOP_NOT)) {
		out.stop = true;
		// Only known to be one once the rest was read ("Rauchen aufhören" with a time after it): the time goes back in the name.
		if (bareSaid) {
			rest = `${rest} ${bareSaid} `;
			out.time = null;
		}
	}
	// ----- something to keep track of -----
	else if (take(/^\s*(?:i want to |i['’]d like to |ich (?:will|möchte) )?(?:keep track of|keep a log of|track|log|measure)(?= )/iu) || take(/ (?:tracken|erfassen|messen|aufzeichnen) ?$/iu)) {
		out.track = true;
		take(/^\s*(?:my|mein(?:e|en)?)(?= )/iu);
	} else take(/^\s*(?:i want to|i['’]d like to|ich (?:will|möchte))(?= )/iu);

	// ----- how much -----
	// "Track my mood 1-10": a scale stays in the name, and is not a number to reach.
	const scale = out.track && /(?<![\p{L}\d.,])\d+ ?(?:-|–|to|bis) ?\d+(?![\p{L}\d])/iu.test(rest);
	if (!out.stop) {
		// "the 1st" is a day of the month, not one "st".
		const all = scale ? [] : [...rest.matchAll(new RegExp(`(?<![\\p{L}\\d.,])(${NUM})(?:( ?)(\\p{L}[\\p{L}%°/]*|%))?(?![\\p{L}\\d])`, 'giu'))].filter((x) => !(x[2] === '' && /^(?:st|nd|rd|th)$/i.test(x[3] ?? '')));
		// A number with a unit you have wins over one with a plain word.
		const pick = all.find((x) => x[3] && units.find(x[3])) ?? all.find((x) => x[3] || /^\d/.test(x[1])) ?? null;
		if (pick) {
			const known = pick[3] ? units.find(pick[3]) : null;
			// A plain word is a unit when it ends what is said, "of" follows, it is a plural ("6 glasses water"), a "%", or it is
			// written as a German noun: "20 push ups" are ups of nothing.
			const next = rest.slice(pick.index! + pick[0].length);
			const plural = /^\p{L}{2,}[^s]s$/iu.test(pick[3] ?? '') && !/(?:us|is)$/i.test(pick[3] ?? '');
			if (pick[3] && !known && pick[3] !== '%' && !SHORT_UNIT.test(pick[3]) && !plural && tidy(next) && !/^\s*(?:of|von|à)\s/iu.test(next) && !/^\p{Lu}/u.test(pick[3])) {
				pick[0] = pick[1];
				pick[3] = '';
			}
			const whole = rest.slice(0, pick.index) + rest.slice(pick.index! + pick[0].length);
			out.amount = num(pick[1]);
			out.unit = known ? known.name : pick[3] ? pick[3] : null;
			// "8 glasses of water": the amount is in glasses, and the water stays. "3 ducks": nothing is left but the ducks.
			if (tidy(whole).replace(LOOSE_START, '').replace(LOOSE_END, '')) rest = `${rest.slice(0, pick.index).replace(/\s(?:for|about|etwa|für|je)\s*$/iu, ' ')} ${rest.slice(pick.index! + pick[0].length).replace(/^\s*(?:of|von|à)\s/iu, ' ')}`;
			else rest = out.unit ?? pick[0];
			if (!Number.isFinite(out.amount) || out.amount <= 0) out.amount = out.unit = null;
		}
		// "Log 8 glasses of water": a number to reach is a habit to do, with that amount.
		if (out.track && out.amount !== null) out.track = false;
		// "Take vitamins 3 times a day": done three times, every day.
		// With its times said as well, those are the times: "twice a day at 8 and 20".
		if (out.more && perDay === out.more.length + 1) perDaySaid = '';
		else if (perDay > 1 && out.amount === null && !out.track && !out.more) {
			out.amount = perDay;
			out.unit = 'times';
			perDaySaid = '';
		}
		// "Track weight in kg": the unit, with no number yet. "Track my retention %": a share.
		if (out.track && !out.unit && (m = / in (\p{L}+) *$/iu.exec(rest)) && units.find(m[1])) {
			out.unit = units.find(m[1])!.name;
			rest = rest.slice(0, m.index);
		} else if (out.track && !out.unit && (m = / (?:in )?% *$/u.exec(rest))) {
			out.unit = '%';
			rest = rest.slice(0, m.index);
		}
	}

	// "Practise piano 30 minutes 3 times a day": the minutes are what is counted, so the times stay in the name.
	if (perDay > 1 && perDaySaid) rest = `${rest} ${perDaySaid} `;
	if (out.track && out.more) {
		rest = `${rest} ${clocksSaid} `;
		out.time = null;
		delete out.more;
	}

	const name = tidy(tidy(rest).replace(LOOSE_END, '').replace(LOOSE_START, ''));
	out.name = upper((name || tidy(text)).slice(0, 120));
	return out;
}

// ----- the sentence it reads back -----

const DAY = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
const same = (a: number[], b: number[]) => a.length === b.length && a.every((x) => b.includes(x));
export function daysWords(d: Days): string {
	if (d.kind === 'every') return d.every === 1 ? 'every day' : d.every === 2 ? 'every other day' : d.every === 14 ? 'every other week' : d.every > 14 && d.every % 7 === 0 ? `every ${d.every / 7} weeks` : `every ${d.every} days`;
	if (d.kind === 'times') return d.times === 1 ? `once a ${d.period}` : `${d.times} times a ${d.period}`;
	if (d.days.length === 7) return 'every day';
	if (same(d.days, WORKDAYS)) return 'on weekdays';
	if (same(d.days, WEEKEND)) return 'on weekends';
	const names = d.days.map((x) => DAY[x]);
	return `on ${names.length > 1 ? `${names.slice(0, -1).join(', ')} and ${names.at(-1)}` : names[0]}`;
}
export const partWords = (s: Pick<Said, 'part' | 'time' | 'more'>): string => (s.time ? `at ${listTimes([s.time, ...(s.more ?? [])])}` : s.part === 'Night' ? 'at night' : s.part ? `in the ${s.part.toLowerCase()}` : 'any time');
export const amountWords = (s: Pick<Said, 'amount' | 'unit' | 'more'>): string => (s.amount === null ? 'just done' : `${s.amount}${s.unit ? ` ${s.unit}` : ''}${s.more?.length ? ' each time' : ''}`);
/** What kind of habit it is, as the read-back says it. */
export type Kind = 'do' | 'track' | 'stop';
export const kindOf = (s: Pick<Said, 'stop' | 'track'>): Kind => (s.stop ? 'stop' : s.track ? 'track' : 'do');
export const KIND_WORDS: Record<Kind, string> = { do: 'to do', track: 'to keep track of', stop: 'to stop' };
/** The line read back. A tracker has no amount, but asks on its days and at its time as a habit does. */
/** "at most 3 a week". */
export const limitWords = (l: NonNullable<Said['limit']>): string => `at most ${l.max} a ${l.period}`;
export const sayWords = (s: Said): string =>
	s.stop ? `${s.name} · to stop${s.limit ? ` · ${limitWords(s.limit)}` : ''}` : [s.name, s.track ? `to keep track of${s.unit ? ` in ${s.unit}` : ''}` : amountWords(s), daysWords(s.days), partWords(s)].join(' · ');
