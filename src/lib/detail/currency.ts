// The money a new cost or jar starts in: the currency of the place the browser's language names, as its symbol.
// A language with no place ("de") takes its most likely one; none known leaves the unit empty, to type.

const EURO = ['AT', 'BE', 'CY', 'DE', 'EE', 'ES', 'FI', 'FR', 'GR', 'HR', 'IE', 'IT', 'LT', 'LU', 'LV', 'MT', 'NL', 'PT', 'SI', 'SK'];
const BY_PLACE: Record<string, string> = {
	...Object.fromEntries(EURO.map((p) => [p, 'EUR'])),
	US: 'USD', CA: 'CAD', MX: 'MXN', BR: 'BRL', AR: 'ARS', CL: 'CLP', CO: 'COP', PE: 'PEN',
	GB: 'GBP', CH: 'CHF', SE: 'SEK', NO: 'NOK', DK: 'DKK', IS: 'ISK', PL: 'PLN', CZ: 'CZK', HU: 'HUF', RO: 'RON', BG: 'BGN', UA: 'UAH', TR: 'TRY',
	JP: 'JPY', CN: 'CNY', KR: 'KRW', IN: 'INR', ID: 'IDR', TH: 'THB', VN: 'VND', PH: 'PHP', MY: 'MYR', SG: 'SGD', HK: 'HKD', TW: 'TWD',
	AU: 'AUD', NZ: 'NZD', ZA: 'ZAR', NG: 'NGN', KE: 'KES', EG: 'EGP', IL: 'ILS', SA: 'SAR', AE: 'AED'
};

/** The currency symbol for a language tag ("en-GB" → "£"), or '' when its place has none known here. */
export function currencySymbol(locale: string | undefined): string {
	if (!locale) return '';
	try {
		const place = new Intl.Locale(locale).maximize().region;
		const code = place && BY_PLACE[place];
		if (!code) return '';
		return new Intl.NumberFormat(locale, { style: 'currency', currency: code, currencyDisplay: 'narrowSymbol' }).formatToParts(1).find((p) => p.type === 'currency')?.value ?? '';
	} catch {
		return '';
	}
}

/** This browser's own, for a cost or jar just added. */
export const myCurrency = (): string => currencySymbol(globalThis.navigator?.language);
