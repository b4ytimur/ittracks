// Days and numbers in this browser's words. Making a format takes a hundred times as long as using it, and a page writes
// hundreds of days (a chart says each of its points), so each format is made once, when it is first needed.

/** Writes a day ("2026-12-26") one way, wherever this runs: a day has no time zone, so it can't turn into the one before. */
export function dayFormat(how: Intl.DateTimeFormatOptions, locale?: string): (day: string) => string {
	let made: Intl.DateTimeFormat | undefined;
	return (day) => (made ??= new Intl.DateTimeFormat(locale, { ...how, timeZone: 'UTC' })).format(Date.parse(`${day.slice(0, 10)}T12:00:00Z`));
}

/** Writes a number one way. */
export function numberFormat(how: Intl.NumberFormatOptions): (n: number) => string {
	let made: Intl.NumberFormat | undefined;
	return (n) => (made ??= new Intl.NumberFormat(undefined, how)).format(n);
}
