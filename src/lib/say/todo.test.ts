import { describe, expect, it } from 'vitest';
import { readLines, readTodo } from './todo';
import { repeatWords } from '../todos';

// A Thursday.
const TODAY = '2027-01-14';
const said = (s: string) => {
	const r = readTodo(s, TODAY);
	return [r.text, r.date ?? (r.someday ? 'someday' : '-'), r.time ?? ''].join(' | ').replace(/ \| $/, '');
};

const CASES: [string, string][] = [
	['buy milk', 'Buy milk | -'],
	['call the dentist fri 15:00', 'Call the dentist | 2027-01-15 | 15:00'],
	['call the dentist friday at 3pm', 'Call the dentist | 2027-01-15 | 15:00'],
	['call the dentist at 3 on Friday', 'Call the dentist | 2027-01-15 | 15:00'],
	['Friday: call the dentist', 'Call the dentist | 2027-01-15'],
	['call mum tomorrow', 'Call mum | 2027-01-15'],
	['tomorrow 9am pick up the parcel', 'Pick up the parcel | 2027-01-15 | 09:00'],
	['call mum tomorrow about the trip', 'Call mum about the trip | 2027-01-15'],
	['water the plants today', 'Water the plants | 2027-01-14'],
	['take the bins out tonight', 'Take the bins out | 2027-01-14'],
	['return the books the day after tomorrow', 'Return the books | 2027-01-16'],
	['pay rent in 3 days', 'Pay rent | 2027-01-17'],
	['renew passport in two weeks', 'Renew passport | 2027-01-28'],
	['check the boiler in 1 month', 'Check the boiler | 2027-02-14'],
	['tax return by 31 Jan', 'Tax return | 2027-01-31'],
	['tax return by the 31st of January', 'Tax return | 2027-01-31'],
	['tax return Jan 5', 'Tax return | 2028-01-05'],
	['renew the lease 1 Mar 2028', 'Renew the lease | 2028-03-01'],
	['renew the lease 2027-03-01', 'Renew the lease | 2027-03-01'],
	['plan the holiday next week', 'Plan the holiday | 2027-01-18'],
	['haircut next Tuesday', 'Haircut | 2027-01-19'],
	['haircut next fri', 'Haircut | 2027-01-22'],
	['clean the bikes this weekend', 'Clean the bikes | 2027-01-16'],
	['gym bag thursday', 'Gym bag | 2027-01-21'],
	['sort the photos someday', 'Sort the photos | someday'],
	['ring the bank 14:30', 'Ring the bank | 2027-01-14 | 14:30'],
	// German.
	['Zahnarzt anrufen Freitag 15 Uhr', 'Zahnarzt anrufen | 2027-01-15 | 15:00'],
	['Zahnarzt anrufen fr 15:00', 'Zahnarzt anrufen | 2027-01-15 | 15:00'],
	['morgen Müll rausbringen', 'Müll rausbringen | 2027-01-15'],
	['Paket abholen übermorgen', 'Paket abholen | 2027-01-16'],
	['Steuer bis 31.1.', 'Steuer | 2027-01-31'],
	['Reisepass am 3. März', 'Reisepass | 2027-03-03'],
	['Fotos sortieren irgendwann', 'Fotos sortieren | someday'],
	['Keller nächste Woche', 'Keller | 2027-01-18'],
	['Oma um 8 anrufen', 'Oma anrufen | 2027-01-14 | 08:00'],
	// Words that only look like a day or a time stay.
	['book a table for Friday', 'Book a table for Friday | -'],
	['read Friday Night Lights', 'Read Friday Night Lights | -'],
	["plan tomorrow's lunch", "Plan tomorrow's lunch | -"],
	['Tisch für Freitag reservieren', 'Tisch für Freitag reservieren | -'],
	['do the laundry', 'Do the laundry | -'],
	['buy sun cream', 'Buy sun cream | -'],
	['march for the climate', 'March for the climate | -'],
	['buy 3 lemons', 'Buy 3 lemons | -'],
	['pay the bill 24.50', 'Pay the bill 24.50 | -'],
	['meet at 21 Main Street', 'Meet at 21 Main Street | -'],
	['party 31 Feb', 'Party 31 Feb | -'],
	['Friday', 'Friday | -'],
	['tomorrow', 'Tomorrow | -'],
	['15:00', '15:00 | -']
];

// Said to come back.
const AGAIN: [string, string][] = [
	['water the plants every sunday', 'Water the plants | 2027-01-17 | every Sunday'],
	// It is a Thursday, and it counts.
	['take out the bins every thursday', 'Take out the bins | 2027-01-14 | every Thursday'],
	['take out the bins every thursday 19:00', 'Take out the bins | 2027-01-14 | 19:00 | every Thursday'],
	['take out the bins on Thursdays', 'Take out the bins | 2027-01-14 | every Thursday'],
	['laundry every mon and thu', 'Laundry | 2027-01-14 | every Monday and Thursday'],
	['clean the filter every month', 'Clean the filter | 2027-01-14 | every month on the 14th'],
	['pay rent monthly 1 feb', 'Pay rent | 2027-02-01 | every month on the 1st'],
	['pay rent on the 1st of every month', 'Pay rent | 2027-02-01 | every month on the 1st'],
	['change the sheets every 2 weeks', 'Change the sheets | 2027-01-14 | every 2 weeks'],
	['paper bin every other week', 'Paper bin | 2027-01-14 | every 2 weeks'],
	['water the cactus every 10 days', 'Water the cactus | 2027-01-14 | every 10 days'],
	['weekly shop', 'Shop | 2027-01-14 | every week'],
	['take vitamins every day', 'Take vitamins | 2027-01-14 | every day'],
	['stand-up every weekday 9:30', 'Stand-up | 2027-01-14 | 09:30 | every weekday'],
	['jeden Sonntag Pflanzen gießen', 'Pflanzen gießen | 2027-01-17 | every Sunday'],
	['Müll donnerstags', 'Müll | 2027-01-14 | every Thursday'],
	['Bettwäsche alle 2 Wochen', 'Bettwäsche | 2027-01-14 | every 2 weeks'],
	['tidy everything on friday', 'Tidy everything | 2027-01-15']
];

it('reads weeks counted from a weekday, a month’s day after it, and where a repeat starts', () => {
	const r = (x: string) => {
		const t = readTodo(x, TODAY);
		return [t.text, t.date, t.repeat && repeatWords(t.repeat), t.time].filter(Boolean).join(' | ');
	};
	expect(r('recycling every second tuesday')).toBe('Recycling | 2027-01-19 | every 2 weeks');
	expect(r('the bins every 2nd thursday')).toBe('The bins | 2027-01-14 | every 2 weeks');
	expect(r('recycling every other tuesday from 26 january')).toBe('Recycling | 2027-01-26 | every 2 weeks');
	expect(r('the bins every 2 weeks from 5 february')).toBe('The bins | 2027-02-05 | every 2 weeks');
	expect(r('papier jeden zweiten dienstag ab 26.1.')).toBe('Papier | 2027-01-26 | every 2 weeks');
	expect(r('rent every month on the 1st')).toBe('Rent | 2027-02-01 | every month on the 1st');
	expect(r('miete jeden monat am 1.')).toBe('Miete | 2027-02-01 | every month on the 1st');
	expect(r('book club every 2nd tuesday of the month')).toBe('Book club every 2nd tuesday of the month');
	expect(r('pick up the parcel from tuesday')).toContain('from');
});
it('reads an hour said as a word, after "at"', () => {
	expect(said('call the bank tomorrow at ten')).toBe('Call the bank | 2027-01-15 | 10:00');
	expect(said('lunch with Anna at noon on friday')).toBe('Lunch with Anna | 2027-01-15 | 12:00');
	expect(said('pick her up at three')).toBe('Pick her up | 2027-01-14 | 15:00');
	expect(said('call at ten pm')).toBe('Call | 2027-01-14 | 22:00');
	expect(said('look at two flats')).toBe('Look at two flats | -');
});

describe('readTodo', () => {
	it.each(AGAIN)('%s', (typed, want) => {
		const r = readTodo(typed, TODAY);
		expect(r.repeat ? `${said(typed)} | ${repeatWords(r.repeat)}` : said(typed)).toBe(want);
	});
	it.each(CASES)('%s', (typed, want) => expect(said(typed)).toBe(want));
	it('keeps no more than 200 letters', () => expect(readTodo('a'.repeat(400), TODAY).text).toHaveLength(200));
});

describe('a list said in one go', () => {
	it('is two things and more after a colon, and its name can say when', () => {
		expect(readTodo('packing: socks, charger, passport', TODAY)).toMatchObject({ text: 'Packing', date: null, items: ['Socks', 'Charger', 'Passport'] });
		expect(readTodo('Shopping tomorrow: milk, bread', TODAY)).toMatchObject({ text: 'Shopping', date: '2027-01-15', items: ['Milk', 'Bread'] });
	});
	it('is none with one thing after it, nor a time’s colon', () => {
		expect(readTodo('reminder: call mum', TODAY)).toMatchObject({ text: 'Reminder: call mum', items: [] });
		expect(readTodo('dentist 9:30, bring the card', TODAY).items).toEqual([]);
	});
	it('reads several lines typed as one', () => {
		expect(readLines('eggs, , milk;bread ')).toEqual(['Eggs', 'Milk', 'Bread']);
	});
});

it('takes a time that has gone by today for the next day', () => {
	const at = (x: string) => readTodo(x, TODAY, '17:10');
	expect(at('call the bank at 10')).toMatchObject({ date: '2027-01-15', time: '10:00' });
	expect(at('call the bank 18:00')).toMatchObject({ date: TODAY, time: '18:00' });
	expect(at('call the bank today 10:00')).toMatchObject({ date: TODAY });
	// A Thursday: the next weekday is Friday.
	expect(at('standup notes every weekday 9:30')).toMatchObject({ date: '2027-01-15', time: '09:30' });
	expect(readTodo('call the bank at 10', TODAY)).toMatchObject({ date: TODAY });
});
it('knows by a day from on it', () => {
	const r = (x: string) => {
		const t = readTodo(x, TODAY);
		return `${t.text} | ${t.by ? 'by ' : ''}${t.date}`;
	};
	expect(r('return the parcel by tuesday')).toBe('Return the parcel | by 2027-01-19');
	expect(r('birthday card before wednesday')).toBe('Birthday card | by 2027-01-19');
	expect(r('tax form due 31 jan')).toBe('Tax form | by 2027-01-31');
	expect(r('paket zurück bis freitag')).toBe('Paket zurück | by 2027-01-15');
	expect(r('geschenk vor dem 20.1.')).toBe('Geschenk | by 2027-01-19');
	expect(r('return the parcel on tuesday')).toBe('Return the parcel | 2027-01-19');
	expect(r('call before 5pm')).toBe('Call before 5pm | null');
	expect(readTodo('rent every month by the 5th', TODAY)).toMatchObject({ by: false });
});
it('leaves a name alone: in quotes, or a title', () => {
	const w = (x: string) => {
		const t = readTodo(x, TODAY);
		return `${t.text} | ${t.date}`;
	};
	expect(w('watch "the day after tomorrow" friday')).toBe('Watch "the day after tomorrow" | 2027-01-15');
	expect(w('read “Tomorrow, and Tomorrow”')).toBe('Read “Tomorrow, and Tomorrow” | null');
	expect(w('watch The Day After Tomorrow')).toBe('Watch The Day After Tomorrow | null');
	expect(readTodo('call mum tomorrow at 5pm', TODAY).whole).toBe('Call mum tomorrow at 5pm');
});
it('reads a day of the month alone, and every year', () => {
	expect(said('dentist 30th at 8:00')).toBe('Dentist | 2027-01-30 | 08:00');
	expect(said('rent on the 3rd')).toBe('Rent | 2027-02-03');
	expect(said("plan mum's 30th")).toBe("Plan mum's 30th | -");
	expect(readTodo("Leo's birthday every year on 3 march", TODAY)).toMatchObject({ text: "Leo's birthday", date: '2027-03-03', repeat: { kind: 'year', month: 3, day: 3 } });
});
it('splits the last of a row said with "and"', () => {
	expect(readTodo('shopping: bread, cheese and olives', TODAY).items).toEqual(['Bread', 'Cheese', 'Olives']);
	expect(readLines('oats, milk, and stamps')).toEqual(['Oats', 'Milk', 'Stamps']);
	expect(readLines('mac and cheese')).toEqual(['Mac and cheese']);
});

it('reads every example of the guide as it says', () => {
	const r = (x: string) => {
		const t = readTodo(x, TODAY);
		return [t.text, t.someday ? 'someday' : t.date && `${t.by ? 'by ' : ''}${t.date}`, t.time, t.repeat && repeatWords(t.repeat), ...t.items].filter(Boolean).join(' | ');
	};
	expect(r('buy milk')).toBe('Buy milk');
	expect(r('return the parcel by friday')).toBe('Return the parcel | by 2027-01-15');
	expect(r('birthday card before wednesday')).toBe('Birthday card | by 2027-01-19');
	expect(r('call the dentist mon 15:00')).toBe('Call the dentist | 2027-01-18 | 15:00');
	expect(r('pay the plumber friday evening at 7')).toBe('Pay the plumber | 2027-01-15 | 19:00');
	expect(r('water the plants every sunday')).toBe('Water the plants | 2027-01-17 | every Sunday');
	expect(r('the bins every second tuesday from 5 january')).toBe('The bins | 2027-01-19 | every 2 weeks');
	expect(r('rent every month on the 1st')).toBe('Rent | 2027-02-01 | every month on the 1st');
	expect(r('Leo’s birthday every year on 3 march')).toBe('Leo’s birthday | 2027-03-03 | every year on 3 March');
	expect(r('watch that film someday')).toBe('Watch that film | someday');
	expect(r('Shopping: milk, bread and eggs')).toBe('Shopping | Milk | Bread | Eggs');
	expect(r('watch "Next Friday"')).toBe('Watch "Next Friday"');
});

it('takes a part of the day with its day, and a time into it', () => {
	const r = (x: string) => {
		const t = readTodo(x, '2026-12-25', '18:10');
		return [t.text, t.date && `${t.by ? 'by ' : ''}${t.date}`, t.time, t.repeat && repeatWords(t.repeat)].filter(Boolean).join(' | ');
	};
	expect(r('call the insurance Monday morning at nine')).toBe('Call the insurance | 2026-12-28 | 09:00');
	expect(r('call the insurance monday at nine in the morning')).toBe('Call the insurance | 2026-12-28 | 09:00');
	expect(r('call mum sunday evening at 8')).toBe('Call mum | 2026-12-27 | 20:00');
	expect(r('party at 9 tonight')).toBe('Party | 2026-12-25 | 21:00');
	expect(r('stretch every evening at 9')).toBe('Stretch | 2026-12-25 | 21:00 | every day');
	expect(r('bins on tuesday mornings')).toBe('Bins in the morning | 2026-12-29 | every Tuesday');
	expect(r('call the bank on monday the 28th at nine')).toBe('Call the bank | 2026-12-28 | 09:00');
	expect(r('Mama anrufen heute Abend um 8')).toBe('Mama anrufen | 2026-12-25 | 20:00');
	expect(r('Arzt Montag früh um 9')).toBe('Arzt | 2026-12-28 | 09:00');
	// With no time, it is all there is to say when in that day, so it stays.
	expect(r('call mum sunday evening')).toBe('Call mum in the evening | 2026-12-27');
	expect(r('Mama anrufen morgen Nachmittag')).toBe('Mama anrufen am Nachmittag | 2026-12-26');
	// A name's words are a name's.
	for (const name of ['Read Friday Night Lights', 'Watch Saturday Night Live', 'Buy night cream', 'Read good morning vietnam', 'Call in the morning', 'Buy about 5 apples', 'Read Tuesdays with Morrie']) expect(r(name)).toBe(name);
});
