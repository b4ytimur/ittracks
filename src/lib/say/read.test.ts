import { describe, expect, it } from 'vitest';
import { STARTER } from '../units';
import { EXAMPLES } from '../examples';
import { readHabit, sayWords, type Said } from './read';

// What is said, and how it reads back.
const EN: [string, string][] = [
	['read 10 pages', 'Read · 10 pages · every day · any time'],
	['practise scales 10 minutes', 'Practise scales · 10 min · every day · any time'],
	['3 ducks every day', 'Ducks · 3 ducks · every day · any time'],
	['drink 8 glasses of water', 'Drink water · 8 glasses · every day · any time'],
	['drink 2 l of water daily', 'Drink water · 2 l · every day · any time'],
	['run 5 km twice a week', 'Run · 5 km · 2 times a week · any time'],
	['run 5km three times a week', 'Run · 5 km · 3 times a week · any time'],
	['gym 3x a week', 'Gym · just done · 3 times a week · any time'],
	['gym 4 times per week in the evening', 'Gym · just done · 4 times a week · in the evening'],
	['meditate every morning for 15 min', 'Meditate · 15 min · every day · in the morning'],
	['meditate', 'Meditate · just done · every day · any time'],
	['journal before bed', 'Journal · just done · every day · at night'],
	['take vitamins at 8:30', 'Take vitamins · just done · every day · at 08:30'],
	['stretch at 7am', 'Stretch · just done · every day · at 07:00'],
	['call mum on Sundays', 'Call mum · just done · on Sunday · any time'],
	['call mum every Sunday at 6 pm', 'Call mum · just done · on Sunday · at 18:00'],
	['piano on Mon, Wed and Fri', 'Piano · just done · on Monday, Wednesday and Friday · any time'],
	['piano monday/thursday 30 minutes', 'Piano · 30 min · on Monday and Thursday · any time'],
	['spanish on weekdays', 'Spanish · just done · on weekdays · any time'],
	['long walk on weekends 2 hours', 'Long walk · 2 h · on weekends · any time'],
	['water the plants every 3 days', 'Water the plants · just done · every 3 days · any time'],
	['shave every other day', 'Shave · just done · every other day · any time'],
	['clean the fridge monthly', 'Clean the fridge · just done · once a month · any time'],
	['budget once a month', 'Budget · just done · once a month · any time'],
	['weekly review', 'Review · just done · once a week · any time'],
	['deep work 2.5 hours', 'Deep work · 2.5 h · every day · any time'],
	['push ups 20', 'Push ups · 20 · every day · any time'],
	['20 push ups', 'Push ups · 20 · every day · any time'],
	['do 20 push ups in the morning', 'Do push ups · 20 · every day · in the morning'],
	['write three sentences', 'Write · 3 sentences · every day · any time'],
	['log body weight', 'Body weight · to keep track of · every day · any time'],
	['track my weight', 'Weight · to keep track of · every day · any time'],
	['keep track of hours slept', 'Hours slept · to keep track of · every day · any time'],
	['track weight in kg', 'Weight · to keep track of in kg · every day · any time'],
	['track my mood every evening', 'Mood · to keep track of · every day · in the evening'],
	['track weight in kg every morning', 'Weight · to keep track of in kg · every day · in the morning'],
	['track my mood 1-10', 'Mood 1-10 · to keep track of · every day · any time'],
	['log 8 glasses of water', 'Water · 8 glasses · every day · any time'],
	['keep track of steps 10000', 'Steps · 10000 · every day · any time'],
	['drink 8 glasses of water a day', 'Drink water · 8 glasses · every day · any time'],
	['read 20 pages per day', 'Read · 20 pages · every day · any time'],
	['take vitamins 3 times a day', 'Take vitamins · 3 times · every day · any time'],
	['take vitamins twice a day', 'Take vitamins · 2 times · every day · any time'],
	['practise piano 30 minutes 3 times a day', 'Practise piano 3 times a day · 30 min · every day · any time'],
	['track my mood 3 times a day', 'Mood 3 times a day · to keep track of · every day · any time'],
	['no snacking 3 times a day', 'Snacking 3 times a day · to stop'],
	['take iron at 8:00 and 20:00', 'Take iron · just done · every day · at 08:00 and 20:00'],
	['take iron twice a day at 8 and 8', 'Take iron · just done · every day · at 08:00 and 20:00'],
	['take iron twice a day at 8 and 20', 'Take iron · just done · every day · at 08:00 and 20:00'],
	['take 2 tablets of magnesium 8am and 8pm', 'Take magnesium · 2 tablets each time · every day · at 08:00 and 20:00'],
	['eye drops 8am, 2pm and 8pm on weekdays', 'Eye drops · just done · on weekdays · at 08:00, 14:00 and 20:00'],
	['stretch at 9 and 5', 'Stretch · just done · every day · at 09:00 and 17:00'],
	['stretch at 6 and 10 pm', 'Stretch · just done · every day · at 18:00 and 22:00'],
	['insulin at 7:30, 12:30 and 18:45', 'Insulin · just done · every day · at 07:30, 12:30 and 18:45'],
	['walk the dog at 7:15 and at 18:00 for 20 minutes', 'Walk the dog · 20 min each time · every day · at 07:15 and 18:00'],
	['Tablette um 8 und 20 Uhr', 'Tablette · just done · every day · at 08:00 and 20:00'],
	['night shift snack at 22:00 and 4:00', 'Night shift snack · just done · every day · at 22:00 and 04:00'],
	// Three times a day with only two of them said: the words stay.
	['take iron 3 times a day at 8 and 20', 'Take iron 3 times a day · just done · every day · at 08:00 and 20:00'],
	// One time and an amount, and what is no clock.
	['run at 7 and 20 push ups', 'Run and push ups · 20 · every day · at 07:00'],
	['practise bars 2 and 3', 'Practise bars and 3 · 2 · every day · any time'],
	// A tracker asks once a day, and something to stop has no times.
	['log 2 glasses of water at 8 and 20', 'Water · 2 glasses each time · every day · at 08:00 and 20:00'],
	['track blood pressure at 8 and 20', 'Blood pressure at 8 and 20 · to keep track of · every day · any time'],
	['floss once a day', 'Floss · just done · every day · any time'],
	['read 2 books a month', 'Read · 2 books · once a month · any time'],
	['review the budget per week', 'Review the budget · just done · once a week · any time'],
	['meditate 7am', 'Meditate · just done · every day · at 07:00'],
	['meditate 7:30', 'Meditate · just done · every day · at 07:30'],
	['sleep before 11pm', 'Sleep · just done · every day · at 23:00'],
	['go to bed by 23:00', 'Go to bed · just done · every day · at 23:00'],
	['read after 9pm', 'Read · just done · every day · at 21:00'],
	['no phone after 22:00', 'Phone after 22:00 · to stop'],
	['stop snacking after 9pm', 'Snacking after 9pm · to stop'],
	['stretch 12 pm on weekdays', 'Stretch · just done · on weekdays · at 12:00'],
	['weigh in weekly', 'Weigh in · just done · once a week · any time'],
	['less phone in bed', 'Phone in bed · to stop'],
	['cut down on late-night snacks', 'Late-night snacks · to stop'],
	['I want to learn guitar', 'Learn guitar · just done · every day · any time'],
	['stop smoking', 'Smoking · to stop'],
	['quit sugar', 'Sugar · to stop'],
	['no social media', 'Social media · to stop'],
	["don't bite my nails", 'Bite my nails · to stop'],
	['no phone in the evening', 'Phone · to stop'],
	['floss after dinner', 'Floss · just done · every day · in the evening'],
	['duolingo 2 lessons after lunch', 'Duolingo · 2 lessons · every day · in the afternoon'],
	['walk 10000 steps', 'Walk · 10000 steps · every day · any time'],
	['bench press 60 kg', 'Bench press · 60 kg · every day · any time'],
	['sleep 8 hours at night', 'Sleep · 8 h · every day · at night'],
	['1984', '1984 · 1984 · every day · any time'],
	['morning pages', 'Morning pages · just done · every day · any time'],
	['morning block every day at 7', 'Morning block · just done · every day · at 07:00'],
	['evening walk 20 minutes in the evening', 'Evening walk · 20 min · every day · in the evening'],
	['run mornings', 'Run · just done · every day · in the morning'],
	['the sun salutation', 'The sun salutation · just done · every day · any time'],
	// Round 6.
	['back squat 3 sets of 5 at 60 kg on Mon, Wed and Fri', 'Back squat 3 sets of 5 · 60 kg · on Monday, Wednesday and Friday · any time'],
	['bench at 70 kg', 'Bench · 70 kg · every day · any time'],
	['Rust 1 hour on Tue Thu Sat', 'Rust · 1 h · on Tuesday, Thursday and Saturday · any time'],
	['lift weights mon tue thu fri', 'Lift weights · just done · on Monday, Tuesday, Thursday and Friday · any time'],
	['yoga Monday sun salutations', 'Yoga sun salutations · just done · on Monday · any time'],
	['change the bed sheets every 2 weeks', 'Change the bed sheets · just done · every other week · any time'],
	['deep clean every 3 weeks', 'Deep clean · just done · every 3 weeks · any time'],
	['call grandma every fortnight', 'Call grandma · just done · every other week · any time'],
	['replace the water filter on the 1st of every month', 'Replace the water filter on the 1st · just done · once a month · any time'],
	['read a bit before bed every night', 'Read a bit · just done · every day · at night'],
	['6 glasses water', 'Water · 6 glasses · every day · any time'],
	['track my Anki retention %', 'Anki retention · to keep track of in % · every day · any time'],
	['track my Anki retention in %', 'Anki retention · to keep track of in % · every day · any time'],
	['walk 10,000 steps a day', 'Walk · 10000 steps · every day · any time'],
	['Walk 10k steps a day', 'Walk · 10000 steps · every day · any time'],
	['write 1.5k words', 'Write · 1500 words · every day · any time'],
	['10,000 steps', 'Steps · 10000 steps · every day · any time'],
	['run 5k', 'Run · 5 k · every day · any time'],
	['drink 2l water', 'Drink water · 2 l · every day · any time'],
	['drink 1.5 l water a day', 'Drink water · 1.5 l · every day · any time'],
	['take 500 mg magnesium at night', 'Take magnesium · 500 mg · every day · at night'],
	['coffee 2 a day max', 'Coffee · to stop · at most 2 a day'],
	['coffee, 2 cups a day max', 'Coffee · to stop · at most 2 a day'],
	['stay under 2000 calories a day', 'Stay under 2000 calories · to stop'],
	['no more than 3 drinks a week', 'Drinks · to stop · at most 3 a week'],
	['at most 3 drinks a week', 'Drinks · to stop · at most 3 a week'],
	['cut down to 5 cigarettes a day', 'Cigarettes · to stop · at most 5 a day'],
	['no more than 2 coffees', 'Coffees · to stop · at most 2 a day'],
	['limit coffee to 2 a day', 'Coffee · to stop · at most 2 a day'],
	['Limit coffee to 2', 'Coffee · to stop · at most 2 a day'],
	['coffee max 2 a day', 'Coffee · to stop · at most 2 a day'],
	['Drinks at most 3 a week', 'Drinks · to stop · at most 3 a week'],
	['fewer than 3 coffees a day', 'Coffees · to stop · at most 2 a day'],
	['under 3 beers a week', 'Beers · to stop · at most 2 a week'],
	['up to 2 coffees per day', 'Coffees · to stop · at most 2 a day'],
	['2 coffees a day max', 'Coffees · to stop · at most 2 a day'],
	['drink no more than 2 beers a day', 'Beers · to stop · at most 2 a day'],
	['never more than 2 sodas a day', 'Sodas · to stop · at most 2 a day'],
	['keep coffee under 3 a day', 'Coffee · to stop · at most 2 a day'],
	['cut coffee to 2 a day', 'Coffee · to stop · at most 2 a day'],
	['reduce smoking to 10 a day', 'Smoking · to stop · at most 10 a day'],
	['limit alcohol to 3 drinks a week', 'Alcohol · to stop · at most 3 a week'],
	['limit coffee to 2 cups a day', 'Coffee · to stop · at most 2 a day'],
	['limit coffee to 2.5 a day', 'Coffee · to stop · at most 2 a day'],
	['fewer than 1 cigarette a day', 'Cigarette · to stop'],
	['under 2 drinks a week', 'Drinks · to stop · at most 1 a week'],
	['no more than 30 min of TikTok a day', 'No more than 30 min of TikTok · to stop'],
	['keep weight under 80 kg', 'Keep weight under 80 kg · to stop'],
	['read up to 20 pages a day', 'Read up to · 20 pages · every day · any time'],
	['less than 1 hour of TikTok', 'Less than 1 hour of TikTok · to stop'],
	['limit screen time to 30 min a day', 'Limit screen time to 30 min · to stop'],
	['bench max 80 kg on Monday', 'Bench max · 80 kg · on Monday · any time'],
	['meet at 7 in the evening', 'Meet · just done · every day · at 07:00'],
	['', ' · just done · every day · any time']
];
const DE: [string, string][] = [
	['10 Seiten lesen', 'Lesen · 10 Seiten · every day · any time'],
	['lesen 10 Seiten jeden Tag', 'Lesen · 10 Seiten · every day · any time'],
	['drei Enten täglich', 'Enten · 3 Enten · every day · any time'],
	['8 Gläser Wasser trinken', 'Wasser trinken · 8 Gläser · every day · any time'],
	['Tonleitern üben 10 min', 'Tonleitern üben · 10 min · every day · any time'],
	['5 km laufen zweimal die Woche', 'Laufen · 5 km · 2 times a week · any time'],
	['Laufen 5km 3 mal pro Woche', 'Laufen · 5 km · 3 times a week · any time'],
	['Fitnessstudio 4x pro Woche', 'Fitnessstudio · just done · 4 times a week · any time'],
	['meditieren morgens 15 min', 'Meditieren · 15 min · every day · in the morning'],
	['meditieren am Morgen', 'Meditieren · just done · every day · in the morning'],
	['Tagebuch abends', 'Tagebuch · just done · every day · in the evening'],
	['Tagebuch vor dem Schlafen', 'Tagebuch · just done · every day · at night'],
	['Vitamine um 8 Uhr', 'Vitamine · just done · every day · at 08:00'],
	['Vitamine um 8:30', 'Vitamine · just done · every day · at 08:30'],
	['Mama anrufen sonntags', 'Mama anrufen · just done · on Sunday · any time'],
	['Mama anrufen am Sonntag', 'Mama anrufen · just done · on Sunday · any time'],
	['Klavier Mo, Mi und Fr', 'Klavier · just done · on Monday, Wednesday and Friday · any time'],
	['Klavier montags und donnerstags 30 min', 'Klavier · 30 min · on Monday and Thursday · any time'],
	['Spanisch werktags', 'Spanisch · just done · on weekdays · any time'],
	['Spaziergang am Wochenende 2 h', 'Spaziergang · 2 h · on weekends · any time'],
	['Pflanzen gießen alle 3 Tage', 'Pflanzen gießen · just done · every 3 days · any time'],
	['rasieren jeden zweiten Tag', 'Rasieren · just done · every other day · any time'],
	['Haushaltsbuch monatlich', 'Haushaltsbuch · just done · once a month · any time'],
	['Wochenrückblick einmal die Woche', 'Wochenrückblick · just done · once a week · any time'],
	['2,5 h konzentriert arbeiten', 'Konzentriert arbeiten · 2.5 h · every day · any time'],
	['aufhören mit Rauchen', 'Rauchen · to stop'],
	['Rauchen aufhören', 'Rauchen · to stop'],
	['kein Zucker', 'Zucker · to stop'],
	['keine sozialen Medien', 'Sozialen Medien · to stop'],
	['nicht mehr naschen', 'Naschen · to stop'],
	['Ich möchte Gitarre lernen', 'Gitarre lernen · just done · every day · any time'],
	['Liegestütze 20', 'Liegestütze · 20 · every day · any time'],
	['Zahnseide nach dem Essen', 'Zahnseide · just done · every day · in the evening'],
	['10.000 Schritte gehen', 'Gehen · 10000 Schritte · every day · any time'],
	['1,5 l Wasser trinken', 'Wasser trinken · 1.5 l · every day · any time'],
	['10000 Schritte gehen', 'Gehen · 10000 Schritte · every day · any time'],
	['Kreuzheben 60 kg dreimal im Monat', 'Kreuzheben · 60 kg · 3 times a month · any time'],
	['spazieren nachmittags', 'Spazieren · just done · every day · in the afternoon'],
	['So wird es gemacht', 'So wird es gemacht · just done · every day · any time'],
	['Do it yourself', 'Do it yourself · just done · every day · any time'],
	['Wasser trinken 8 Gläser pro Tag', 'Wasser trinken · 8 Gläser · every day · any time'],
	['Vitamine dreimal am Tag', 'Vitamine · 3 times · every day · any time'],
	['Meditieren 7:30', 'Meditieren · just done · every day · at 07:30'],
	['weniger Handy im Bett', 'Handy im Bett · to stop'],
	['Gewicht tracken', 'Gewicht · to keep track of · every day · any time'],
	['Lesen nach 21 Uhr', 'Lesen · just done · every day · at 21:00'],
	['Rauchen aufhören 22:00', 'Rauchen 22:00 · to stop'],
	['Naschen abgewöhnen abends', 'Naschen · to stop'],
	['Lesen 5 am Abend', 'Lesen · 5 · every day · in the evening'],
	['höchstens 2 Kaffee am Tag', 'Kaffee · to stop · at most 2 a day'],
	['Kaffee höchstens 2 am Tag', 'Kaffee · to stop · at most 2 a day'],
	['Fenster putzen alle 2 Wochen', 'Fenster putzen · just done · every other week · any time']
];

describe('what is said', () => {
	it.each(EN)('%s', (text, said) => expect(sayWords(readHabit(text, STARTER))).toBe(said));
	it.each(DE)('%s', (text, said) => expect(sayWords(readHabit(text, STARTER))).toBe(said));

	it('keeps every word that was typed, somewhere', () => {
		const filler = /^(?:of|for|at|on|in|the|every|each|day|days|daily|a|per|and|to|i|want|um|am|und|die|der|dem|pro|vor|nach|mal|im|jeden|tag|tage|alle|mit|ich|möchte|uhr|pm|am|times?|x|week|month|woche|monat)$/i;
		for (const [text] of [...EN, ...DE]) {
			const s = readHabit(text, STARTER);
			if (s.stop) continue;
			const back = `${s.name} ${s.amount ?? ''} ${s.unit ?? ''} ${JSON.stringify(s.days)} ${s.part ?? ''} ${s.time ?? ''}`.toLowerCase();
			for (const w of text.toLowerCase().match(/\p{L}{4,}/gu) ?? []) if (!filler.test(w) && !back.includes(w.slice(0, 3))) expect(['once', 'twice', 'three', 'drei', 'zweimal', 'dreimal', 'einmal', 'weekly', 'monthly', 'monatlich', 'other', 'zweiten', 'minutes', 'hours', 'weekdays', 'werktags', 'weekends', 'wochenende', 'before', 'after', 'dinner', 'lunch', 'schlafen', 'essen', 'abends', 'morgen', 'morgens', 'nachmittags', 'täglich', 'sundays', 'sunday', 'sonntag', 'sonntags', 'monday', 'thursday', 'montags', 'donnerstags', 'night', 'want', 'track', 'keep', 'tracken', 'before', 'abend', 'hour', 'weeks', 'wochen', 'fortnight']).toContain(w);
		}
	});
	it('never takes a number that can’t be a clock for a time', () => {
		expect(readHabit('push ups 20 am', STARTER).time).toBeNull();
		expect(readHabit('deep work 2.5 hours', STARTER).time).toBeNull();
		expect(readHabit('read 10 pages', STARTER).time).toBeNull();
	});
	it('keeps a time said with something to stop in its name, as that has no time', () => {
		for (const text of EXAMPLES.sayStop)
			for (const at of ['after 22:00', 'after 9pm', 'by 7am']) {
				const s = readHabit(`${text} ${at}`, STARTER);
				expect(s.stop, text).toBe(true);
				expect(s.time, text).toBeNull();
				expect(s.name.toLowerCase(), text).toContain(at);
			}
	});
	it('never takes a short word for a day, nor a number out of a word', () => {
		expect(readHabit('do laundry', STARTER).days).toEqual({ kind: 'every', every: 1 });
		expect(readHabit('mp3 sorting', STARTER).name).toBe('Mp3 sorting');
	});
});

// Words that belong to how often or when, and never to a name.
const LEFTOVER = /\b(?:a day|per day|per week|per month|a week|a month|times|daily|weekly|monthly|every|each|at \d|\d{1,2}:\d{2}|\d ?(?:am|pm))\b/i;
/** Whether a line reads as it means: a name with nothing of the schedule left in it, its number, and its days. */
function sensible(text: string, s: Said) {
	expect(s.name.trim(), text).not.toBe('');
	expect(s.name, text).not.toMatch(LEFTOVER);
	if (/^(?:less|stop|no|quit)\b/i.test(text)) return expect(s.stop, text).toBe(true);
	if (/^track\b/i.test(text)) return expect(s.track, text).toBe(true);
	expect(s.stop || s.track, text).toBe(false);
	const n = /(\d+(?:\.\d+)?) (?!times)(?:l\b|\p{L})/u.exec(text.replace(/\b\d+ times a week|at \d{1,2}:\d{2}/g, ''));
	if (n) expect(s.amount, text).toBe(Number(n[1]));
	if (/weekdays/.test(text)) expect(s.days, text).toEqual({ kind: 'days', days: [0, 1, 2, 3, 4] });
	if (/weekends/.test(text)) expect(s.days, text).toEqual({ kind: 'days', days: [5, 6] });
	if (/(\d+) times a week/.test(text)) expect(s.days, text).toEqual({ kind: 'times', times: Number(/(\d+) times a week/.exec(text)![1]), period: 'week' });
	if (/twice a week/.test(text)) expect(s.days, text).toEqual({ kind: 'times', times: 2, period: 'week' });
	if (/every other day/.test(text)) expect(s.days, text).toEqual({ kind: 'every', every: 2 });
	if (/a day|daily|every (?:evening|night|morning)/.test(text)) expect(s.days, text).toEqual({ kind: 'every', every: 1 });
	if (/Mondays and Thursdays/.test(text)) expect(s.days, text).toEqual({ kind: 'days', days: [0, 3] });
	if (/at (\d{1,2}:\d{2})/.test(text)) expect(s.time, text).toBe(/at (\d{1,2}:\d{2})/.exec(text)![1].padStart(5, '0'));
}

describe('the examples the box shows', () => {
	it.each([...EXAMPLES.say])('%s reads as it means', (text) => sensible(text, readHabit(text, STARTER)));
	it('reads every line its hints put together', () => {
		for (const how of EXAMPLES.sayHow)
			for (const when of EXAMPLES.sayWhen) {
				sensible(`${how} ${when}`, readHabit(`${how} ${when}`, STARTER));
				for (const at of EXAMPLES.sayAt) sensible(`${how} ${when} ${at}`, readHabit(`${how} ${when} ${at}`, STARTER));
			}
		for (const how of EXAMPLES.sayHow) for (const at of EXAMPLES.sayAt) sensible(`${how} ${at}`, readHabit(`${how} ${at}`, STARTER));
		for (const text of [...EXAMPLES.sayStop, ...EXAMPLES.sayTrack]) sensible(text, readHabit(text, STARTER));
	});
});
